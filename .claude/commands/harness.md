이 프로젝트는 Custom Harness Framework를 사용한다. 아래 워크플로우에 따라 Phase / Step 기반 자율 실행 계획을 수립하고 파일을 생성하라.

---

## 워크플로우

### A. 탐색
먼저 아래 문서를 순서대로 읽고 기획·아키텍처·패턴을 파악한다:
- `AGENTS.md` (CRITICAL 아키텍처 규칙)
- `docs/01_PRD.md` (MVP 범위 및 Out of Scope)
- `docs/02_ADR.md` (기술 스택 및 결정 사항)
- `docs/03_TRD.md` (기능별 API/DB/에러/테스트 세부 설계)
- `docs/04_UI_GUIDE.md` (UI 컴포넌트 작업 포함 시)
- `.knowledge/README.md` 및 관련 패턴·주의사항 문서

### B. 논의
구현을 위해 구체화하거나 기술적으로 결정해야 할 사항이 있으면 사용자에게 먼저 제시하고 합의한다. Out of Scope 항목은 추가하지 않는다.

### C. Step 설계
사용자가 구현 계획 작성을 지시하면 여러 step으로 나뉜 초안을 작성해 승인을 요청한다.

설계 원칙:
1. **Scope 최소화** — 하나의 step은 하나의 레이어/모듈만 다룬다 (예: 타입 정의 → 서비스 레이어 → API 라우트 → UI 컴포넌트).
2. **자기완결성** — 각 `step{N}.md`는 독립된 새 에이전트 세션에서 실행된다. "이전 대화에서 논의한 대로" 같은 외부 참조를 금지하고 필요한 정보를 모두 적는다.
3. **사전 준비 강제** — 읽어야 할 문서(`docs/03_TRD.md`, `.knowledge/patterns/...`)와 이전 step 산출물 경로를 명시한다.
4. **시그니처 수준 지시** — 인터페이스/시그니처와 핵심 제약(보안, 5xx 에러 마스킹, RLS, `any` 금지 등)만 명시하고 내부 구현은 에이전트 재량에 맡긴다.
5. **실행 가능한 AC** — 추상적 서술 대신 실행 가능한 검증 커맨드(`node scripts/validate-arch.mjs`, `npm run type-check`, `npm test` 등)를 명시한다.
6. **단일 커밋 주체** — step 세션 안에서는 `git commit`을 실행하지 않는다. 오케스트레이터(`scripts/execute.mjs`)가 독립 검증 게이트 통과 후 자동으로 커밋한다.
7. **네이밍** — `name`은 kebab-case slug로 1~2단어로 표현한다 (예: `core-types`, `auth-service`, `login-ui`).

### D. 파일 생성
사용자가 승인하면 아래 파일들을 생성한다.

#### D-1. `phases/index.json` (전체 Phase 현황)
이미 존재하면 `phases` 배열에 새 항목을 추가한다.
```json
{
  "phases": [
    {
      "dir": "0-mvp",
      "status": "pending"
    }
  ]
}
```

#### D-2. `phases/{task-name}/index.json` (Phase 상세)
```json
{
  "project": "<프로젝트명>",
  "phase": "<task-name>",
  "steps": [
    {
      "step": 0,
      "name": "core-types",
      "status": "pending",
      "verify": ["node scripts/validate-arch.mjs"]
    },
    {
      "step": 1,
      "name": "auth-service",
      "status": "pending",
      "verify": ["node scripts/validate-arch.mjs", "npm run type-check", "npm test"]
    }
  ]
}
```
- `verify` (선택): 오케스트레이터가 step 완료 선언 후 독립 실행할 검증 커맨드 목록. 생략 시 `validate-arch.mjs` + `package.json`의 `type-check`/`test`가 자동 실행된다.
- 타임스탬프(`created_at`, `started_at`, `completed_at`, `failed_at`, `blocked_at`)는 `scripts/execute.mjs`가 자동 기록하므로 생성 시 넣지 않는다.

#### D-3. `phases/{task-name}/step{N}.md` (각 step마다 1개)
```markdown
# Step {N}: {이름}

## 읽어야 할 파일
- `docs/02_ADR.md`
- `docs/03_TRD.md` (해당 TRD 섹션)
- `.knowledge/patterns/{관련패턴}.md`
- {이전 step에서 생성/수정된 파일 경로}

## 작업
{구체적인 구현 지시: 파일 경로, 인터페이스/시그니처, 에러 처리 및 보안 규칙}

## Acceptance Criteria
```bash
node scripts/validate-arch.mjs
npm run type-check
npm test
```

## 검증 절차
1. 위 AC 커맨드를 직접 실행해 모두 통과함을 확인한다.
2. `AGENTS.md`의 5대 CRITICAL 규칙 위반이 없는지 확인한다.
3. 결과에 따라 `phases/{task-name}/index.json`의 해당 step을 업데이트한다 (유효한 JSON 유지):
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 해결 불가 오류 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요(API 키, 외부 인증, 수동 설정) → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단
4. **직접 `git commit`을 실행하지 마라.** (오케스트레이터가 검증 후 커밋함)

## 금지사항
- {X를 하지 마라. 이유: Y}
- 기존 테스트를 깨뜨리지 마라
```

### E. 실행
```bash
# 드라이런으로 프롬프트/순서 사전 확인
node scripts/execute.mjs {task-name} --dry-run

# 순차 실행 (독립 세션 + 3회 자가 교정 + 독립 검증 게이트 + 2단계 커밋)
node scripts/execute.mjs {task-name}

# 완료 후 원격 브랜치 푸시까지 수행
node scripts/execute.mjs {task-name} --push

# 특정 에이전트 CLI 또는 단일 스텝 지정
node scripts/execute.mjs {task-name} --agent claude --step 1
```

### 에러 / 차단 복구
- **`error` 발생 시**: 깨진 코드는 커밋되지 않고 워킹트리에 보존된다. 원인 확인 후 `phases/{task-name}/index.json`에서 해당 step의 `status`를 `"pending"`으로 되돌리고 `error_message`를 삭제한 뒤 재실행한다.
- **`blocked` 발생 시**: `blocked_reason`을 해결한 뒤 `status`를 `"pending"`으로 바꾸고 `blocked_reason`을 삭제해 재실행한다.
