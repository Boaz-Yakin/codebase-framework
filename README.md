# Custom Harness Framework

AI 에이전트(Antigravity, Gemini, Claude Code, Cursor 등)가 프로젝트를 일관된 컨텍스트로 이해하고, 기획부터 설계, 구현, 검증까지 높은 품질로 개발할 수 있도록 가드레일과 자동 검증 파이프라인을 제공하는 범용 프레임워크입니다.

## 핵심 철학

> "AI가 *맥락을 잃지 않고* 개발할 수 있도록 구조를 만드는 것"
>
> 좋은 코드는 좋은 설계 문서에서 나온다. AI 에이전트가 임의로 Over-engineer 하거나 Scope를 벗어나지 않도록, 명확한 문서(Design-First)와 크로스 플랫폼 자동 검증 장치를 제공한다.

---

## 디렉토리 구조

```
.
├── AGENTS.md                # ⭐ AI 규칙 단일 원본 (SSOT — 수정 후 sync-agent-rules.mjs 실행)
├── CLAUDE.md                # Claude Code 메인 컨텍스트 (AGENTS.md에서 자동 동기화)
├── GEMINI.md                # Antigravity / Gemini 메인 컨텍스트 (AGENTS.md에서 자동 동기화)
├── task.md                  # 프로젝트 작업 단계별 추적 (AI가 실시간 업데이트)
├── docs/
│   ├── 01_PRD.md            # Product Requirements Document (무엇을, 왜 만드는가?)
│   ├── 02_ADR.md            # Architecture Decision Record (어떤 구조로?)
│   ├── 03_TRD.md            # Technical Requirements Document (어떻게 구현하는가?)
│   ├── 04_UI_GUIDE.md       # 활성 UI/UX 디자인 가이드 (기본값: amazon-commerce)
│   └── ui-presets/          # 도메인별 UI 프리셋 (amazon-commerce, b2b-saas, minimal)
├── .claude/
│   ├── settings.json        # 크로스 플랫폼 Stop 검증 훅 & PreToolUse 위험 명령 차단 훅
│   ├── loop.md              # Claude Code `/loop` (및 Antigravity `/schedule`·`/goal`) 기본 체크리스트
│   ├── commands/
│   │   ├── harness.md       # `/harness` Phase/Step 설계 및 생성 슬래시 커맨드
│   │   └── review.md        # `/review` 변경분 기반 아키텍처·보안 리뷰 커맨드
│   └── hfw.jsonc            # 선택: oh-my-claudecode /autopilot 워크플로우 설정
├── .knowledge/
│   ├── README.md            # 지식 인덱스
│   ├── patterns/            # 검증된 코드 패턴 (API, Service, Error, Server Actions, Env, Testing)
│   └── gotchas/             # 실전 함정 & 주의사항 (Hydration, RLS, Server-Client 경계)
├── scripts/
│   ├── init-project.mjs     # 크로스 플랫폼 프로젝트 초기화 & UI 프리셋 적용
│   ├── execute.mjs          # Phase/Step 자율 실행 루프 (독립 세션, 3회 자가교정, 외부 검증 게이트)
│   ├── validate-arch.mjs    # 아키텍처 규칙 위반 자동 검사 (Node.js)
│   ├── sync-docs.mjs        # 문서 일관성 검사 (--strict 옵션 지원)
│   ├── sync-agent-rules.mjs # AGENTS.md -> CLAUDE.md / GEMINI.md 동기화
│   ├── hook-stop.mjs        # Claude Code Stop 검증 훅 (무한루프 방지 내장)
│   ├── hook-guard.mjs       # Claude Code PreToolUse 위험 명령 차단 훅 (exit 2)
│   └── *.ps1 / *.sh         # 기존 셸 명령어 호환용 래퍼 스크립트
├── tests/
│   └── framework.test.mjs   # 검증/동기화/초기화 스크립트 회귀 테스트 (node:test)
├── .githooks/
│   ├── commit-msg           # Conventional Commits 강제 훅 (선택)
│   └── pre-push             # 푸시 전 아키텍처·규칙 동기화 자동 검사 (선택)
└── .github/workflows/
    └── validate.yml         # GitHub Actions 자동 검증 CI 파이프라인
```

---

## 핵심 문서

| 문서 | 목적 | 언제 작성하는가? |
|------|------|----------------|
| [01_PRD.md](docs/01_PRD.md) | 제품 목표, 사용자, MVP 스코프, Out of Scope | 프로젝트 시작 시 |
| [02_ADR.md](docs/02_ADR.md) | 기술 스택, 아키텍처 결정 및 근거 | 중요한 기술 결정 시마다 |
| [03_TRD.md](docs/03_TRD.md) | 기능별 세부 설계 (API, 데이터 모델, 에러 처리) | 기능 구현 전 (Design-First) |
| [04_UI_GUIDE.md](docs/04_UI_GUIDE.md) | 색상, 타이포그래피, 컴포넌트 패턴 (`docs/ui-presets/`로 교체 가능) | 컴포넌트 작성 전 |

---

## AI 에이전트 개발 워크플로우

### 1. 기본 개발 사이클

```
1. 기획 → docs/01_PRD.md 작성
2. 설계 → docs/02_ADR.md + docs/03_TRD.md 작성
3. 구현 → 코드 작성 (AGENTS.md CRITICAL 규칙 및 .knowledge/ 패턴 준수)
4. 검증 → node scripts/validate-arch.mjs && node scripts/sync-docs.mjs
5. 문서화 → PRD/ADR/TRD 변경사항 및 task.md 반영
```

### 2. AI 규칙 단일 원본(SSOT) 관리
- 규칙 변경은 **`AGENTS.md` 한 곳에서만** 수행합니다.
- 수정 후 아래 명령어를 실행하면 `CLAUDE.md`와 `GEMINI.md`가 자동으로 동기화됩니다:
  ```bash
  node scripts/sync-agent-rules.mjs
  ```

### 3. Harness 자율 실행 루프 (`execute.mjs` & 훅 & `/loop`)

이 프레임워크는 **3가지 레벨의 자동 검증 루프**를 제공합니다:

1. **Phase/Step 자율 실행 루프 (`scripts/execute.mjs` + `.claude/commands/harness.md`)**
   - `/harness` 커맨드로 `phases/{phase}/index.json`과 독립된 `step0.md`, `step1.md`… 파일을 설계합니다.
   - `execute.mjs`가 매 스텝마다 **새 독립 에이전트 세션**을 실행(`stdin` 프롬프트 파이핑으로 Windows 8KB 제한 회피)하고, 에이전트가 `completed`를 선언하더라도 **오케스트레이터가 `validate-arch.mjs` 및 검증 커맨드를 독립 재실행**해 통과 시에만 커밋합니다.
   - 실패 시 워킹트리 상태(`git status`/`git diff --stat`)와 실제 에러 로그를 피드백하며 최대 3회 자가 교정합니다. (최종 실패 시 깨진 코드는 `feat` 커밋하지 않고 워킹트리에 보존)
   ```bash
   node scripts/execute.mjs 0-mvp --dry-run            # 실행 계획/프롬프트 미리보기
   node scripts/execute.mjs 0-mvp                      # 순차 실행 (기본: claude CLI)
   node scripts/execute.mjs 0-mvp --agent gemini       # gemini / codex CLI 선택 가능
   node scripts/execute.mjs 0-mvp --step 1 --push      # 특정 스텝 실행 또는 완료 후 푸시
   ```
2. **세션 안전·검증 훅 (`.claude/settings.json`)**
   - `PreToolUse (Bash)` → `scripts/hook-guard.mjs`: `rm -rf`/`-fr`, `git push --force`/`-f`, `git reset --hard`, `DROP TABLE` 등 위험 명령을 `exit 2`로 즉시 차단.
   - `Stop` → `scripts/hook-stop.mjs`: 세션 종료 전 `validate-arch.mjs` + `package.json` 검증을 자동 실행 (`stop_hook_active` 무한루프 방지 및 `HARNESS_EXECUTOR=1` 중복 실행 방지 내장).
3. **세션 주기 검증 루프 (`.claude/loop.md`)**
   - Claude Code에서는 `/loop` 또는 `/loop 5m` 실행 시 `.claude/loop.md`를 자동 로드해 주기적 검증을 수행합니다.
   - Antigravity에서는 `/schedule` 또는 `/goal` 명령으로 동일한 체크리스트를 자율 반복할 수 있습니다.
   - *(선택)* `.claude/hfw.jsonc`는 Claude Code용 [oh-my-claudecode](https://github.com/Yeachan-Heo/oh-my-claudecode) 플러그인의 `/autopilot` 워크플로우 설정입니다.

---

## 아키텍처 및 문서 검증 스크립트

모든 핵심 스크립트는 **Node.js 18+ 단일 구현(`.mjs`)**으로 작성되어 Windows / macOS / Linux에서 동일하게 동작합니다. (기존 `.ps1` / `.sh` 경로도 얇은 래퍼로 호환됩니다.)

```bash
# 크로스 플랫폼 권장 실행
node scripts/validate-arch.mjs        # 아키텍처 규칙 위반 검사
node scripts/sync-docs.mjs            # 문서 일관성 검사 (필수 문서 누락 시 실패)
node scripts/sync-docs.mjs --strict   # 경고(미작성 플레이스홀더, 미매핑 기능 등)도 실패 처리
node scripts/sync-agent-rules.mjs --check  # AI 규칙 파일 동기화 확인

# 프레임워크 스크립트 자체 회귀 테스트
node --test tests/framework.test.mjs
```

### `validate-arch.mjs` 검사 항목
- ✅ Client Component에서 외부 API 직접 호출 금지 (`fetch`, 템플릿 리터럴, `axios`/`ky`/`got`)
- ✅ 시크릿 환경 변수 클라이언트 번들 노출 금지 (점 표기, 브래킷 접근, 구조 분해 할당 모두 탐지)
- ✅ TypeScript `any` 타입 사용 금지 (`: any`, `as any`, `Record<string, any>`, `any[]` 등, 주석/문자열 오탐 제외)
- ✅ DB 직접 접근 (`services/` 레이어 우회) 금지 (Supabase `from`/`rpc`/`auth.admin`, Prisma, Drizzle, Knex)
- ✅ `console.log` 프로덕션 코드 잔류 경고 (`.ts`/`.tsx`/`.js`/`.jsx`)

---

## 새 프로젝트에 적용하는 방법

1. **이 레포를 복사하거나 템플릿으로 생성한다.**
2. **초기화 스크립트를 실행하여 프로젝트명, UI 프리셋, 디렉토리 구조를 자동 세팅한다:**
   ```bash
   # 기본 실행 (amazon-commerce UI 가이드 유지)
   node scripts/init-project.mjs --name "내프로젝트" --author "작성자"

   # 비커머스 프로젝트용 UI 프리셋 선택 (b2b-saas 또는 minimal)
   node scripts/init-project.mjs --name "내프로젝트" --author "작성자" --ui-preset b2b-saas

   # 기존 PowerShell / Bash 래퍼도 동일 지원
   powershell -ExecutionPolicy Bypass -File scripts/init-project.ps1 -ProjectName "내프로젝트" -Author "작성자" -UiPreset "b2b-saas"
   bash scripts/init-project.sh "내프로젝트" "작성자" "b2b-saas"
   ```
3. **(선택) 로컬 Git Hooks 활성화 (Conventional Commits + 푸시 전 자동 검증):**
   ```bash
   git config core.hooksPath .githooks
   ```
4. **`AGENTS.md`의 기술 스택 섹션을 프로젝트에 맞게 조정한 뒤 `node scripts/sync-agent-rules.mjs`로 동기화한다.**
5. **`docs/01_PRD.md`부터 순서대로 기획 및 요구사항을 작성한다.**
6. **AI 에이전트에게 "docs 문서를 읽고 시작해"라고 지시한다.**
7. 개발 중 새로운 패턴이나 함정 발견 시 `.knowledge/` 폴더에 지속적으로 축적한다.
