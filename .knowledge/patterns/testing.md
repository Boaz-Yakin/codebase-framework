# 테스트 작성 패턴 (Vitest + Playwright)
<!-- 적용 스택: TypeScript + Vitest + Playwright -->

## 테스트 계층 기준

| 계층 | 도구 | 대상 | 목표 |
|------|------|------|------|
| **Unit** | Vitest | `services/`, `lib/`, Zod 스키마 | 비즈니스 로직·에러 분기·엣지 케이스 검증 |
| **Integration** | Vitest | `app/api/` Route Handlers | 인증·입력 검증·HTTP 상태 코드 검증 |
| **E2E** | Playwright | 핵심 사용자 플로우 (PRD P0 기준) | 실제 브라우저에서 로그인→핵심 작업→결과 확인 |

## 1. Service 레이어 유닛 테스트 (Vitest — `any` 금지)

```typescript
// src/services/__tests__/item.service.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ItemService } from '../item.service'
import { NotFoundError, DatabaseError } from '@/types/errors'

const mockMaybeSingle = vi.fn()
const mockEq = vi.fn(() => ({ maybeSingle: mockMaybeSingle }))
const mockSelect = vi.fn(() => ({ eq: mockEq }))
const mockFrom = vi.fn(() => ({ select: mockSelect }))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({ from: mockFrom })),
}))

describe('ItemService.findById', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('존재하는 ID 조회 시 success: true와 데이터를 반환한다', async () => {
    const item = { id: '1', title: 'Test', user_id: 'u1' }
    mockMaybeSingle.mockResolvedValueOnce({ data: item, error: null })

    const result = await ItemService.findById('1')
    expect(result).toEqual({ success: true, data: item })
  })

  it('레코드가 없으면 NotFoundError(404)를 반환한다', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })

    const result = await ItemService.findById('missing-id')
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error).toBeInstanceOf(NotFoundError)
      expect(result.error.statusCode).toBe(404)
    }
  })

  it('DB 오류 시 원본 메시지를 노출하지 않는 DatabaseError(500)를 반환한다', async () => {
    mockMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: { message: 'relation "secret_table" does not exist' },
    })

    const result = await ItemService.findById('1')
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error).toBeInstanceOf(DatabaseError)
      expect(result.error.expose).toBe(false)
    }
  })
})
```

## 2. E2E 핵심 플로우 테스트 (Playwright)

```typescript
// e2e/auth.spec.ts
import { test, expect } from '@playwright/test'

test('잘못된 자격증명 입력 시 제네릭 에러 메시지를 표시한다', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('이메일').fill('invalid@example.com')
  await page.getByLabel('비밀번호').fill('wrong-password')
  await page.getByRole('button', { name: '로그인' }).click()

  await expect(page.getByRole('alert')).toBeVisible()
})
```

## 핵심 원칙
- 테스트 코드에서도 프로덕션과 동일하게 `any` 사용을 피하고, 필요한 필드만 모킹한다.
- UI 테스트는 CSS 클래스 대신 `getByRole`, `getByLabel`, `getByText` 등 접근성 로케이터를 우선 사용한다.
- TRD의 `5. Error Handling` 표에 적힌 모든 에러 시나리오가 최소 1개 테스트 케이스로 커버되어야 한다.
