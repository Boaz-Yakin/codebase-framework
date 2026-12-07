# Service 레이어 패턴
<!-- 적용 스택: Next.js 15 (App Router) + Supabase (PostgreSQL) -->
<!-- 다른 스택 사용 시: service-layer-prisma.md, service-layer-drizzle.md 등으로 별도 파일 작성 권장 -->
<!-- 모든 비즈니스 로직과 DB 접근은 이 레이어를 통한다 -->

## 기본 구조

> [!IMPORTANT]
> - `Result` 타입은 `@/types/result`에서 import한다 (서비스 파일마다 중복 정의 금지).
> - 단건 조회/수정 시 Supabase `.single()`은 0건일 때 `PGRST116` 에러를 반환하므로 **`.maybeSingle()`**을 사용해야 `NotFoundError(404)`가 정상 반환된다.
> - DB 원본 에러(`error.message`)는 클라이언트에 노출하지 않고 `new DatabaseError(error)`의 `cause`로만 전달한다.

```typescript
// services/{resource}.service.ts
import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { DatabaseError, NotFoundError } from '@/types/errors'
import type { Result } from '@/types/result'
import type { {Resource}, Create{Resource}Input, Update{Resource}Input } from '@/types/{resource}'

export const {Resource}Service = {

  async findById(id: string): Promise<Result<{Resource}>> {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from('{table_name}')
      .select('*')
      .eq('id', id)
      .maybeSingle()

    if (error) return { success: false, error: new DatabaseError(error) }
    if (!data) return { success: false, error: new NotFoundError('{Resource}') }
    return { success: true, data }
  },

  async findMany(
    userId: string,
    options?: { limit?: number; page?: number }
  ): Promise<Result<{ items: {Resource}[]; total: number }>> {
    const supabase = await createClient()
    const limit = Math.min(Math.max(options?.limit ?? 20, 1), 100)
    const page = Math.max(options?.page ?? 1, 1)

    const { data, error, count } = await supabase
      .from('{table_name}')
      .select('*', { count: 'exact' })
      .eq('user_id', userId)
      .range((page - 1) * limit, page * limit - 1)
      .order('created_at', { ascending: false })

    if (error) return { success: false, error: new DatabaseError(error) }
    return { success: true, data: { items: data ?? [], total: count ?? 0 } }
  },

  async create(input: Create{Resource}Input, userId: string): Promise<Result<{Resource}>> {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from('{table_name}')
      .insert({ ...input, user_id: userId })
      .select()
      .single()

    if (error) return { success: false, error: new DatabaseError(error) }
    return { success: true, data }
  },

  async update(
    id: string,
    input: Update{Resource}Input,
    userId: string
  ): Promise<Result<{Resource}>> {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from('{table_name}')
      .update({ ...input, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)  // 소유권 검증
      .select()
      .maybeSingle()

    if (error) return { success: false, error: new DatabaseError(error) }
    if (!data) return { success: false, error: new NotFoundError('{Resource}') }
    return { success: true, data }
  },

  async delete(id: string, userId: string): Promise<Result<void>> {
    const supabase = await createClient()
    const { error } = await supabase
      .from('{table_name}')
      .delete()
      .eq('id', id)
      .eq('user_id', userId)  // 소유권 검증

    if (error) return { success: false, error: new DatabaseError(error) }
    return { success: true, data: undefined }
  }
}
```

## 핵심 원칙

1. **단일 책임**: 각 Service는 하나의 도메인 리소스만 담당한다.
2. **소유권 검증**: `update`/`delete`는 항상 `user_id`를 조건에 포함한다 (RLS 이중 보호).
3. **에러 마스킹**: `throw` 대신 `Result` 타입으로 반환하며, DB 원본 에러는 `DatabaseError(error)`의 `cause`로 감싸 외부 노출을 차단한다.
4. **404 정확성**: 단건 조회/수정은 `.maybeSingle()`을 사용해 0건일 때 500이 아닌 `NotFoundError(404)`를 반환한다.
5. **타입 안전성**: 입력/출력 타입을 명시한다. `any` 금지.
