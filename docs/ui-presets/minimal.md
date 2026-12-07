# UI/UX 디자인 가이드 — 미니멀 프리셋
<!-- 프리셋: minimal | 프로젝트: {프로젝트명} -->
<!-- 적용 방법: node scripts/init-project.mjs --name "프로젝트명" --ui-preset minimal -->

> [!IMPORTANT]
> **디자인 시스템 프리셋: Minimal Editorial / Utility**
> 콘텐츠 중심 웹앱, 문서 도구, 경량 유틸리티 MVP를 위한 최소주의 디자인 가이드입니다.

---

## 디자인 원칙

1. **콘텐츠 중심 여백**: 읽기 폭(`max-w-3xl` ~ `max-w-5xl`)을 제한해 가독성을 극대화한다.
2. **단색 위계**: 무채색 팔레트 + 단일 액센트 컬러만 사용해 장식을 배제한다.
3. **빠르고 단순한 인터랙션**: 불필요한 카드 중첩과 그림자를 제거하고 선(`1px solid`)과 타이포그래피로 구조를 만든다.

---

## AI 슬롭 안티패턴 — 절대 사용 금지

- Glassmorphism(`backdrop-filter: blur()`), 네온 글로우, 배경 gradient orb 금지
- 텍스트 그라데이션, 과도한 보라/인디고 장식 금지
- 과도한 `rounded-2xl` 남발 및 0.3초 이상 지연되는 장식 애니메이션 금지

---

## 색상 시스템

| 토큰 | 값 | 사용처 |
|------|-----|--------|
| `bg-page` | `#FFFFFF` | 페이지 기본 배경 |
| `bg-subtle` | `#F5F5F4` | 코드 블록, 보조 패널, 호버 |
| `text-primary` | `#1C1917` | 제목, 본문 |
| `text-secondary` | `#57534E` | 날짜, 설명, 보조 텍스트 |
| `action-primary` | `#18181B` | 주요 CTA 버튼 (흰색 텍스트) |
| `action-primary-hover` | `#27272A` | 주요 CTA hover |
| `text-link` | `#0F766E` | 본문 링크 (밑줄) |
| `border-subtle` | `#E7E5E4` | 구분선, 카드 테두리 |
| `status-error` | `#DC2626` | 입력 오류, 경고 |
| `status-success` | `#15803D` | 저장 완료, 성공 |

---

## 타이포그래피 & 레이아웃

- **폰트**: `'Pretendard Variable', system-ui, -apple-system, sans-serif`, 모노스페이스 `'JetBrains Mono', monospace`
- **본문 크기**: `16px` (`leading-7`), 캡션 `13px`, 페이지 제목 `28px~32px font-semibold`
- **최대 너비**: 읽기 화면 `max-w-[760px]`, 목록/유틸 화면 `max-w-[1080px]`
- **Radius**: 버튼/입력 `6px`, 패널 `8px`

---

## 접근성 체크리스트

- [ ] 텍스트 대비 4.5:1 이상 충족
- [ ] 모든 인터랙티브 요소에 명확한 `focus-visible` 아웃라인 유지
- [ ] 시맨틱 HTML(`main`, `nav`, `article`, `button`) 준수

---

## Change Log

| 날짜 | 변경 내용 |
|------|----------|
| {YYYY-MM-DD} | `minimal` 프리셋 적용 |
