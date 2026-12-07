# Project Maintenance & Verification Loop
<!-- Claude Code: `/loop` (또는 `/loop 5m`) 실행 시 기본 반복 지침으로 자동 로드됨 -->
<!-- Antigravity: `/schedule` 또는 `/goal` 실행 시 본 체크리스트를 참조 -->

아래 검증 항목을 순서대로 실행하고 상태를 점검하라.

1. 아키텍처 규칙 검사:
   ```bash
   node scripts/validate-arch.mjs
   ```
2. AI 규칙 및 문서 동기화 검사:
   ```bash
   node scripts/sync-agent-rules.mjs --check
   node scripts/sync-docs.mjs
   ```
3. `package.json`과 `node_modules`가 존재하는 경우, 등록된 프로젝트 검증 스크립트(`type-check`, `lint`, `test`)를 실행한다.

## 응답 규칙 (토큰 절약)
- **모든 검사가 통과하고 새로 조치할 사항이 없으면**: 한 줄로 `"OK — 모든 검증 통과 (변경 필요 없음)"`만 출력하고 종료하라.
- **실패 또는 회귀가 발견되면**: 실패한 항목, 파일 경로/라인, 원인을 간결히 요약하고 최소 범위로 수정한 뒤 다시 검증하라.
- Out of Scope 기능 추가나 임의 리팩토링은 금지한다.
