# 환경 변수 검증 패턴 (Boot-time Validation)
<!-- 적용 스택: TypeScript + Next.js 15 + Zod -->

## 왜 필요한가?
`process.env.SOME_KEY!`처럼 비단언(non-null assertion)을 남발하면 배포 후 특정 라우트가 호출되는 시점에야 `undefined` 런타임 장애가 발생한다.  
Zod 스키마로 서버/클라이언트 환경 변수를 분리 검증하면 누락된 키를 **앱 기동/빌드 시점에 즉시 감지**하고, 시크릿 키가 클라이언트로 유입되는 사고도 차단한다.

## 1. 클라이언트 공개 환경 변수 (`NEXT_PUBLIC_*`)

```typescript
// src/lib/env.client.ts
import { z } from 'zod'

const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
})

// Next.js 번들러가 치환할 수 있도록 개별 프로퍼티로 명시 전달
export const clientEnv = clientEnvSchema.parse({
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
})
```

## 2. 서버 전용 환경 변수 (`server-only`)

```typescript
// src/lib/env.server.ts
import 'server-only'
import { z } from 'zod'

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  AUTH_SECRET: z.string().min(32),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
})

export const serverEnv = serverEnvSchema.parse({
  DATABASE_URL: process.env.DATABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  AUTH_SECRET: process.env.AUTH_SECRET,
  NODE_ENV: process.env.NODE_ENV,
})
```

## 핵심 규칙
- `serverEnv`는 반드시 `import 'server-only'`를 포함해 Client Component에서 import 시 빌드 타임에 차단한다.
- `.env.example`에 새 키를 추가할 때 반드시 해당 스키마에도 함께 등록한다.
- 클라이언트 번들에서는 `process.env[key]` 동적 접근이 치환되지 않으므로, `env.client.ts`처럼 정적 프로퍼티 참조를 유지한다.
