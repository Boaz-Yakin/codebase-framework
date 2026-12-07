이 프로젝트의 변경 사항을 리뷰하라.

## 1. 변경 범위 확인
먼저 아래 명령으로 실제 변경된 파일만 파악하라 (전체 레포를 불필요하게 스캔하지 마라):
```bash
git status --short
git diff --name-only main...HEAD
```

## 2. 기준 문서 확인
- `AGENTS.md` (CRITICAL 규칙)
- `docs/01_PRD.md` (Out of Scope 여부)
- `docs/02_ADR.md` (기술 스택 및 아키텍처 제약)
- `docs/03_TRD.md` (구현 대상 기능의 설계·에러 처리·보안 체크리스트)
- `.knowledge/patterns/error-handling.md`, `.knowledge/patterns/service-layer.md` (해당 레이어 수정 시)

## 3. 자동 검증 실행
```bash
node scripts/validate-arch.mjs
node scripts/sync-docs.mjs
```
(`package.json`과 `node_modules`가 존재하면 `npm run type-check`, `npm run lint`, `npm test`도 함께 실행한다.)

## 4. 체크리스트
1. **아키텍처 준수**: `AGENTS.md` 디렉토리 구조 및 `validate-arch.mjs` 5대 규칙 통과 여부
2. **기술 스택 & 스코프 준수**: `docs/02_ADR.md` 이탈 및 `docs/01_PRD.md` Out of Scope 구현 여부
3. **보안 & 에러 처리**: 5xx DB 에러 원문 마스킹(`expose: false`), RLS `WITH CHECK`, 클라이언트 시크릿 미노출
4. **테스트 커버리지**: 새 기능 및 TRD 에러 시나리오에 대한 유닛/통합 테스트 존재 및 통과 여부
5. **문서 동기화**: `docs/03_TRD.md` Status 및 `task.md` 반영 여부

## 출력 형식

| 항목 | 결과 | 비고 |
|------|------|------|
| 아키텍처 준수 | ✅/❌ | {상세} |
| 기술 스택 & 스코프 | ✅/❌ | {상세} |
| 보안 & 에러 처리 | ✅/❌ | {상세} |
| 테스트 & 빌드 | ✅/❌ | {상세} |
| 문서 동기화 | ✅/❌ | {상세} |

위반 사항이 있으면 파일 경로·라인 번호와 함께 구체적인 수정 방안을 제시하라.
