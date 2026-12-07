# UI/UX 디자인 가이드 — B2B SaaS / 대시보드 프리셋
<!-- 프리셋: b2b-saas | 프로젝트: {프로젝트명} -->
<!-- 적용 방법: node scripts/init-project.mjs --name "프로젝트명" --ui-preset b2b-saas -->

> [!IMPORTANT]
> **디자인 시스템 프리셋: B2B SaaS / 업무용 대시보드 (Neutral Light)**
> 업무용 관리 콘솔, 데이터 테이블, 폼 중심 SaaS 애플리케이션을 위한 기본 가이드입니다.
> AI 에이전트는 UI 작성 시 아래 토큰·안티패턴 규칙을 준수합니다.

---

## 디자인 원칙

1. **데이터 가독성 최우선**: 테이블, 숫자, 상태 배지를 명확한 대비와 정렬(`tabular-nums`)로 표현한다.
2. **명확한 작업 위계**: 화면당 Primary CTA는 1개로 제한하고, 파괴적 액션(삭제 등)은 별도 확인 단계를 둔다.
3. **일관된 여백과 경계**: 1px 미세 경계선(`border-subtle`)과 4px 단위 스페이싱(`4, 8, 12, 16, 24`)으로 정돈된 밀도를 유지한다.
4. **접근성 기본값**: WCAG 2.1 AA 대비(4.5:1 이상), 키보드 내비게이션, `focus-visible` 링 필수.

---

## AI 슬롭 안티패턴 — 절대 사용 금지

- `backdrop-filter: blur()` / Glassmorphism 남용 금지
- 텍스트 그라데이션, 네온 글로우, 배경 gradient orb(`blur-3xl`) 금지
- 보라/인디고 AI 클리셰 그라데이션 금지
- 모든 요소에 일괄 `rounded-2xl` 적용 금지 (입력/버튼 `6px~8px`, 카드 `8px~10px`)
- 무의미한 무한 애니메이션 및 0.4초 이상 트랜지션 금지

---

## 색상 시스템

| 카테고리 | 토큰 | 값 | 사용처 |
|----------|------|-----|--------|
| 배경 | `bg-page` | `#F8FAFC` | 전체 앱 캔버스 |
| 배경 | `bg-surface` | `#FFFFFF` | 카드, 테이블, 모달, 사이드바 |
| 배경 | `bg-subtle` | `#F1F5F9` | 테이블 헤더, 비활성 입력, 호버 |
| 텍스트 | `text-primary` | `#0F172A` | 제목, 본문, 핵심 지표 |
| 텍스트 | `text-secondary` | `#475569` | 레이블, 보조 메타 정보 |
| 텍스트 | `text-muted` | `#64748B` | 플레이스홀더, 부가 안내 |
| 액션 | `action-primary` | `#1D4ED8` | 주요 CTA 버튼 (흰색 텍스트, 대비 6.7:1) |
| 액션 | `action-primary-hover` | `#1E40AF` | 주요 CTA hover |
| 테두리 | `border-subtle` | `#E2E8F0` | 카드, 구분선, 테이블 행 |
| 테두리 | `border-default` | `#CBD5E1` | 입력 필드, 보조 버튼 |
| 테두리 | `border-focus` | `#2563EB` | 포커스 외곽선 (`ring-2 ring-blue-500/20`) |
| 시맨틱 | `status-success` | `#15803D` | 성공, 활성 상태 |
| 시맨틱 | `status-warning` | `#B45309` | 경고, 주의 필요 |
| 시맨틱 | `status-error` | `#B91C1C` | 오류, 삭제/파괴적 액션 |

```css
:root {
  --bg-page: #F8FAFC;
  --bg-surface: #FFFFFF;
  --bg-subtle: #F1F5F9;
  --text-primary: #0F172A;
  --text-secondary: #475569;
  --action-primary: #1D4ED8;
  --action-primary-hover: #1E40AF;
  --border-subtle: #E2E8F0;
  --border-default: #CBD5E1;
  --border-focus: #2563EB;
  --status-success: #15803D;
  --status-warning: #B45309;
  --status-error: #B91C1C;
}
```

---

## 타이포그래피 & 레이아웃

- **폰트**: `'Pretendard Variable', 'Inter', system-ui, -apple-system, sans-serif` / 숫자는 `font-variant-numeric: tabular-nums`
- **앱 셸**: 좌측 고정 사이드바(`w-60`) + 상단 컨텍스트 바(`h-14`) + 콘텐츠 영역(`max-w-[1400px]`, `p-6`)
- **컴포넌트 규격**:
  - Primary Button: `bg-action-primary text-white rounded-md px-3.5 py-2 text-sm font-medium hover:bg-action-primary-hover`
  - Secondary Button: `bg-white border border-default text-primary rounded-md px-3.5 py-2 text-sm font-medium hover:bg-bg-subtle`
  - Input: `bg-white border border-default rounded-md px-3 py-2 text-sm focus:border-focus focus:ring-2 focus:ring-blue-500/20 outline-none`
  - Table: 헤더 `bg-bg-subtle text-xs font-semibold uppercase tracking-wide text-secondary`, 행 `border-b border-subtle hover:bg-bg-subtle/60`

---

## 접근성 체크리스트

- [ ] 모든 텍스트 대비 4.5:1 이상 충족
- [ ] 테이블/폼 입력에 명시적 `<label>` 또는 `aria-label` 연결
- [ ] 상태 표시(성공/경고/오류)는 색상과 텍스트/아이콘을 함께 제공
- [ ] 모달은 포커스 트랩 및 `Esc` 닫기 지원

---

## Change Log

| 날짜 | 변경 내용 |
|------|----------|
| {YYYY-MM-DD} | `b2b-saas` 프리셋 적용 |
