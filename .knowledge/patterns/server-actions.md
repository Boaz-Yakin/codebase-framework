# Server Actions 패턴
<!-- 적용 스택: Next.js 15 (App Router) + Zod + Supabase Auth -->

> [!WARNING]
> Server Actions(`'use server'`)는 내부적으로 공개 HTTP POST 엔드포인트로 동작한다.
> 호출자가 누구든 임의의 페이로드로 호출할 수 있으므로 **인증 확인 → Zod 검증 → Service 위임 → 캐시 무효화** 순서를 반드시 지킨다.

## 표준 구조

```typescript
// app/{feature}/actions.ts
'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { {Resource}Service } from '@/services/{resource}.service'

const Create{Resource}Schema = z.object({
  title: z.string().trim().min(1, '제목을 입력하세요').max(120),
})

export type ActionResult<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string } }

export async function create{Resource}Action(
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  // 1. 인증 검증
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) {
    return { success: false, error: { code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' } }
  }

  // 2. 입력 검증 (Zod)
  const parsed = Create{Resource}Schema.safeParse({
    title: formData.get('title'),
  })
  if (!parsed.success) {
    return {
      success: false,
      error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '입력값이 올바르지 않습니다.' },
    }
  }

  // 3. Service 레이어 위임 (Action 안에서 DB 직접 호출 금지)
  const result = await {Resource}Service.create(parsed.data, user.id)
  if (!result.success) {
    // 5xx 내부 원인은 서버 로그만 기록하고 안전한 메시지만 반환
    if (!result.error.expose) {
      console.error('[createAction]', result.error.code, result.error.cause)
      return { success: false, error: { code: result.error.code, message: '처리 중 오류가 발생했습니다.' } }
    }
    return { success: false, error: { code: result.error.code, message: result.error.message } }
  }

  // 4. 캐시 무효화
  revalidatePath('/{feature}')
  return { success: true, data: { id: result.data.id } }
}
```

## 핵심 체크리스트
- [ ] `AppError` 클래스 인스턴스를 그대로 반환하지 않는다 (Next.js 직렬화 불가 → `{ code, message }` 평면 객체로 변환).
- [ ] Action 파일 내부에서 `supabase.from()` 등 DB 직접 호출 금지 — 반드시 `services/` 레이어 경유.
- [ ] 변경 성공 후 `revalidatePath()` 또는 `revalidateTag()`로 UI 캐시를 동기화한다.
