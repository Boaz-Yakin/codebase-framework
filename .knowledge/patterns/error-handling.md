# 에러 처리 패턴
<!-- 적용 스택: TypeScript + Next.js (프레임워크 독립적 원칙, 다른 스택에도 적용 가능) -->
<!-- 프로젝트 전반의 일관된 에러 처리 전략 -->

## 에러 계층 구조

> [!IMPORTANT]
> **5xx 내부 오류는 절대 원본 `error.message`를 클라이언트에 노출하지 않는다.**
> DB 오류, 외부 API 원문 등은 `cause`로 보관해 서버 로그/Sentry에만 기록하고, 클라이언트에는 안전한 제네릭 메시지만 반환한다.

```typescript
// types/errors.ts

export interface AppErrorOptions {
  cause?: unknown
  expose?: boolean // true일 때만 클라이언트에 message 그대로 노출 (기본값: statusCode < 500)
}

// 기본 애플리케이션 에러
export class AppError extends Error {
  public readonly expose: boolean

  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number = 500,
    options?: AppErrorOptions
  ) {
    super(message, { cause: options?.cause })
    this.name = 'AppError'
    this.expose = options?.expose ?? statusCode < 500
  }
}

// 도메인별 에러 (4xx — 사용자에게 안전하게 노출 가능)
export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 'VALIDATION_ERROR', 400, { expose: true })
  }
}

export class AuthenticationError extends AppError {
  constructor(message = 'Unauthorized') {
    super(message, 'AUTHENTICATION_ERROR', 401, { expose: true })
  }
}

export class AuthorizationError extends AppError {
  constructor(message = 'Forbidden') {
    super(message, 'AUTHORIZATION_ERROR', 403, { expose: true })
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string) {
    super(`${resource} not found`, 'NOT_FOUND', 404, { expose: true })
  }
}

// 인프라/DB 에러 (5xx — 내부 원인만 로그로 남기고 클라이언트에는 일반 메시지 반환)
export class DatabaseError extends AppError {
  constructor(cause?: unknown, message = 'Database operation failed') {
    super(message, 'DB_ERROR', 500, { cause, expose: false })
  }
}
```

## API Route 및 Service 레이어 에러 연동 (Result 패턴)

`Result<T, E>`는 `src/types/result.ts` 한 곳에서만 정의하고 모든 Service에서 import한다.  
Service 레이어는 예외를 던지지 않고 `Result<T, AppError>`를 반환하며, API Route 또는 Server Action에서 `handleApiError`를 통해 일관된 HTTP 응답으로 변환한다.

```typescript
// types/result.ts
import type { AppError } from './errors'

export type Result<T, E = AppError> =
  | { success: true; data: T }
  | { success: false; error: E }
```

```typescript
// lib/api/error-handler.ts
import { NextResponse } from 'next/server'
import { AppError } from '@/types/errors'

export function handleApiError(error: unknown) {
  if (error instanceof AppError) {
    if (!error.expose || error.statusCode >= 500) {
      // 내부 상세 원인(cause 포함)은 서버 로그/Sentry에만 기록
      console.error(`[AppError:${error.code}]`, error.message, error.cause)
      // Sentry.captureException(error)
      return NextResponse.json(
        { error: 'Internal server error', code: error.code },
        { status: error.statusCode }
      )
    }

    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.statusCode }
    )
  }

  // 예상치 못한 에러는 Sentry에 기록하고 제네릭 메시지 반환
  console.error('[Unexpected Error]', error)
  // Sentry.captureException(error)

  return NextResponse.json(
    { error: 'Internal server error', code: 'INTERNAL_ERROR' },
    { status: 500 }
  )
}
```

## Client Component에서 에러 처리

```typescript
// 패턴: try-catch + toast 알림
import { toast } from 'sonner' // 또는 다른 토스트 라이브러리

async function handleSubmit(data: FormData) {
  try {
    const result = await someAction(data)
    if (!result.success) {
      toast.error(result.error.message)
      return
    }
    toast.success('저장되었습니다')
  } catch (error) {
    // 네트워크 오류 등 예상치 못한 에러
    toast.error('오류가 발생했습니다. 잠시 후 다시 시도해주세요.')
    console.error(error)
  }
}
```

## 절대 하면 안 되는 것

```typescript
// ❌ DB/내부 에러 메시지에 민감 정보 노출
return { success: false, error: new AppError(dbError.message, 'DB_ERROR', 500) } // 스키마·제약조건 노출 위험
return NextResponse.json({ error: error.message })

// ❌ 에러 무시
try { ... } catch (e) {}

// ❌ any 타입으로 에러 처리
} catch (e: any) { console.log(e.message) }

// ✅ 올바른 방법
} catch (error: unknown) {
  if (error instanceof Error) {
    // 타입 가드 후 안전하게 처리
  }
}
```
