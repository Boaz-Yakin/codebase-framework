# API Route 핸들러 패턴
<!-- 적용 스택: Next.js 15 (App Router) + Supabase Auth -->
<!-- 다른 스택 사용 시: api-route-express.md 등으로 별도 파일 작성 권장 -->

## 기본 구조 (표준 패턴)

```typescript
// app/api/{resource}/{action}/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { {ServiceName}Service } from '@/services/{service}.service'
import { handleApiError } from '@/lib/api/error-handler'

// 1. 요청 스키마 정의 (Zod)
const RequestSchema = z.object({
  field1: z.string().min(1),
  field2: z.number().positive(),
})

export async function POST(request: NextRequest) {
  try {
    // 2. 인증 검증 (보호된 라우트의 경우 - Next.js 15: await createClient())
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // 3. 요청 파싱 & 검증
    const body: unknown = await request.json()
    const parsed = RequestSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    // 4. 비즈니스 로직 (Service 레이어 위임 & Result 패턴 처리)
    const result = await {ServiceName}Service.create(parsed.data, user.id)
    if (!result.success) {
      return handleApiError(result.error)
    }

    // 5. 성공 응답
    return NextResponse.json(result.data, { status: 201 })

  } catch (error) {
    // 6. 예외 처리
    return handleApiError(error)
  }
}
```

## GET 요청 (안전한 쿼리 파라미터 검증)

`parseInt()`를 직접 쓰면 `?page=abc`(`NaN`)나 `?page=-5`(음수) 입력 시 DB `.range()` 쿼리가 깨진다. 쿼리 파라미터도 반드시 Zod 스키마로 강제 변환·범위 제한한다.

```typescript
const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const parsed = PaginationQuerySchema.safeParse({
      page: searchParams.get('page') ?? undefined,
      limit: searchParams.get('limit') ?? undefined,
    })
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid query parameters', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const result = await {ServiceName}Service.findMany(user.id, parsed.data)
    if (!result.success) {
      return handleApiError(result.error)
    }

    return NextResponse.json(result.data)
  } catch (error) {
    return handleApiError(error)
  }
}
```

## 동적 라우트 파라미터

```typescript
// app/api/{resource}/[id]/route.ts
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }  // Next.js 15: params is async
) {
  const { id } = await params
  // ...
}
```

## 주의사항 (Next.js 15)

> [!WARNING]
> Next.js 15에서 `params`, `searchParams`, `cookies()`, `headers()`는 모두 **async**이다.
> 반드시 `await`로 언래핑해야 한다.
