# jblog UI 디자인 기획서 (Portfolio + Blog)

> 버전 v0.6.29 · 작성일 2026-11-20 · 개정 2027-01-02: §7.3 표 머리글·인용문·콜아웃 안의 인라인 코드 배경(FIX-359 G2, 개발자 결정) · 개정 2027-01-01: §7.8 대시보드 배치와 메뉴(M5-04, 시안 A 개발자 결정) · 개정 2026-12-31: §3.3-a·§5.10 꺼진 스위치 색(M4-U9a0 G2, 개발자 결정) · 개정 2026-12-30: §7.8 프로필 배치 세부(M4-U8b) · 개정 2026-12-30: §7.8 미디어 상세 창의 사용처 자리(M4-U8f) · 개정 2026-12-30: §7.8 미디어 검색 칸 자리(M4-U8d) · 개정 2026-12-30: §7.8 미디어 상세의 사용처 목록(M4-U8f G2, 개발자 결정) · 개정 2026-12-30: §7.8 미디어 화면에 올리기·다운로드·크게 보기(M4-U8a G2, 개발자 결정) · 개정 2026-12-30: §7.8 글 수정 작업 줄의 상태 표시와 편집기 보기 이름(M4-U6 G2, 개발자 결정) · 개정 2026-12-29: §5.10 관리자 표가 가로로 스크롤될 때 768 이상에서는 행 작업 칸을 오른쪽에 고정(M4-U4 G2, 개발자 결정) · 개정 2026-12-28: §7.9 로그인 오른쪽 면의 Dark 색을 `--color-admin-canvas`로(왼쪽 면과 같은 색이라 구분이 사라짐, M4-U2 G2, 개발자 결정) · 개정 2026-12-28: §3.3-a 관리자 전용 토큰, §5.10 관리자 공통 부품, §7.8 관리자 화면·§7.9 관리자 로그인 배치(M4-U0 G2, 개발자 결정) · 개정 2026-12-28: §5 pill 버튼 52px와 §6.1 Hero CTA 64px의 충돌 정리, §11 포트폴리오 원본과의 의도된 차이 기록(M4-11 G2, 개발자 결정) · 개정 2026-12-27: §7.3 본문 표(가로 스크롤 상자·단어 단위 줄바꿈, FIX-266 G2, 개발자 결정) · 개정 2026-12-26: §5.9 Footer 소개는 프로필 `intro`, 연락처는 카드에만(M4-07b G2, 개발자 결정) · 개정 2026-12-26: §6.4 경력 설명은 전부 표시, §5.9·§6.5 Footer 카드는 이메일 + GitHub로 통일, §6.5 Contact 소개문 제거, §7.5 About 배치(M4-07a G2, 개발자 결정) · 개정 2026-12-26: §7.4 프로젝트 상세 정보 패널(테두리 있는 표)·배치 순서(M4-06b G2, 개발자 결정) · 개정 2026-12-26: §6.1 아바타 원 구성·이미지가 없을 때, §6.2 로고를 찾을 수 없을 때·hover 원색 규칙, §6.3 라벨 연도(M4-05c) · 개정 2026-12-25: §3.5·§6.3 프로젝트 카드 글자 토큰 3종(라벨 10/12, 프로젝트명 16/20, 작은 배지 12/16) — 원본 추정 범위 안에서 값을 정함(M4-05c0) · 개정 2026-12-25: §7.1 Home 포트폴리오 섹션은 관리자가 켠 것만 그린다(처음은 꺼짐, M4-05a G2, 개발자 결정) · 개정 2026-12-25: §3.4 그라디언트 Light 글자 값 확정(글자 전용 `--gradient-text-*`), 표의 추정값을 구현값(M1-02 스크린샷 추출)으로 맞춤(M4-04, #31, M4 계획 §6 결정 6) · 개정 2026-12-25: §5.1 Logo — 글자 로고 앞에 로고 마크("코드 커서": 둥근 사각형 + 흰 j + 강조색 커서, Navbar 28px·Footer 20px), §5.9 카피라이트 로고, §11-4 의도된 차이, 브라우저 탭 아이콘(FEAT-233 G2, 개발자 결정) · 개정 2026-12-25: 포트폴리오 데이터가 없을 때 그 섹션을 생략 — §7.1 Home 조건부 섹션, §6.1 Featured Projects가 없으면 "프로젝트 보기" → `/projects`, §7.4 빈 상태, §7.5 프로필 없으면 404 · §3.4·§9·§11-4 그라디언트 글자는 Light 테마 전용으로 더 진한 stop(각 3:1 이상, Dark는 그대로, #31, 의도된 차이에 추가)(M4-00 G2, M4 계획 §6 G1 결정 1·6, 개발자 결정) · 개정 2026-12-23: 공개 화면 테마를 관리자가 정한다 — §5.1 공개 Navbar에서 Theme Toggle 제거(관리자 화면만), §8-1 기본값 규칙, §11-4 의도된 차이에 추가(M4-T1 G2, 개발자 결정) · 개정 2026-12-07: §11-6 CI 수동 실행 작업으로 기준 이미지 만들기(M3-13b0, 개발자 결정) · 개정 2026-12-03: §7.3 본문 이미지 폭·정렬(25·33·50·75·100%, 왼쪽·가운데·오른쪽, 좁은 화면 100%)·갤러리(2~3장, gap 16, 좁은 화면 세로) 추가(M3-11b G2, 개발자 결정) · 개정 2026-11-29: §5.5 FeaturedHero 플로팅 카드 배지 ↔ 제목 간격 20(M2-11 G2, 개발자 결정) · 개정 2026-11-27: §7.2 목록 로딩 스켈레톤은 필터 전환 중에만(M2-07 G2, 개발자 결정) · 개정 2026-11-24: §3.3·§7.3 코드 블록 배경 토큰 `code-bg`, 인라인 코드·링크 글자 `primary-text`(M2-02) · 개정 2026-11-24: §11-6 시각 회귀 운용(실행 환경·허용 오차, M1 결과 보정) · 개정 2026-11-22: §3.3·§5.1·§5.9 Footer 카드 토큰(`footer-card`)·Contact Me 카드 확정·하단 정책 링크 제외·글자 로고(M1-10, 개발자 결정) · 개정 2026-11-22: §3.3·§9·§11 강조색 글자 대비 토큰과 추가 토큰(M1-08, 개발자 결정) · 개정 2026-11-22: §11 M1 한시 대체 비교(개발자 결정) · 개정 2026-11-20 ([기획 검토 피드백](../plan/feedback/2026-11-20_plan_review.md) 반영: 메타 텍스트 대비, Hero CTA, 프로젝트 카드 정보 보강, Featured 조건부, 프로젝트 목록 열 수, 태그 필터, 연락처 복사 예외, 검수 기준 분리)
> 목적: 개인 포트폴리오 겸 기술 블로그 웹서비스의 UI 기준 문서. 프론트엔드 구현과 디자인 QA의 단일 기준(Single Source of Truth)으로 사용한다.

---

## 0. 참고 디자인 소스

| 구분 | Figma 파일 | fileKey | 주요 노드 |
|---|---|---|---|
| 블로그 (MetaBlog) | [Free Blog Template – Modern & Creative](https://www.figma.com/design/GXKVmfDrGbtIySaHmc8X7z/?node-id=1-2) | `GXKVmfDrGbtIySaHmc8X7z` | Home Light `2101:19307` / Dark `2143:5510`<br>Blog Listing Light `2101:21306` / Dark `2143:5414`<br>Single Post Light `2101:21570` / Dark `2143:5373`<br>Author Page Light `2101:21786` / Dark `2143:5278` |
| 포트폴리오 | [Developer Portfolio Website Design](https://www.figma.com/design/CoblNVbMcS3zrts9kMls7W/?node-id=0-1) | `CoblNVbMcS3zrts9kMls7W` | Web Design `14:4` (다크 단일 테마, 1440px) |

참고 스크린샷 (Figma MCP로 추출, `./references/`):

> 이 스크린샷들은 **로컬 전용**이다. 공개 저장소에 올리지 않으므로 `.gitignore`로 제외되어 있다. 저장소를 새로 받은 환경에서는 아래 이미지가 보이지 않으며, 필요하면 §0 표의 Figma 노드에서 `get_screenshot`으로 다시 추출해 같은 경로에 저장한다.

| 블로그 Home (Light) | 블로그 Home (Dark) | 포트폴리오 Home |
|---|---|---|
| ![](./references/blog-home-light.png) | ![](./references/blog-home-dark.png) | ![](./references/portfolio-home.png) |

| Blog Listing | Single Post | Author Page |
|---|---|---|
| ![](./references/blog-listing-light.png) | ![](./references/blog-single-post-light.png) | ![](./references/blog-author-light.png) |

### 데이터 신뢰도 표기

이 문서의 수치는 Figma MCP(`get_variable_defs`, `get_design_context`, `get_metadata`)로 읽은 실제 값이다. 예외는 아래 표기로 구분한다.

- **(확정)**: Figma 변수 또는 노드 스타일에서 직접 추출한 값 (표기 생략 시 기본값)
- **(추정)**: 스크린샷이나 레이어 좌표로 역산한 값. 구현 전에 Figma Dev Mode에서 확인해야 한다 (→ [§10 미확정 항목](#10-미확정-항목--후속-확인-필요))

> Figma MCP Starter 플랜 호출 한도에 걸려 포트폴리오 노드의 상세 스타일(폰트/그라디언트 값)과 블로그 다크 navbar를 추출하지 못했다. 이 항목들은 (추정)으로 표기했다.

---

## 1. 디자인 조합 전략

두 템플릿의 성격이 다르므로 **블로그 템플릿을 디자인 시스템의 뼈대**로 삼고, **포트폴리오 템플릿은 콘텐츠 섹션(모듈)** 으로 이식한다.

| 항목 | 채택 소스 | 이유 |
|---|---|---|
| 디자인 토큰 (색상 스케일, 타이포, 그림자, radius) | 블로그 | 변수 체계가 갖춰져 있고 Light/Dark 두 테마가 모두 정의되어 있음 |
| 레이아웃 그리드 (컨테이너 1216px, 3열 카드) | 블로그 | 블로그 목록과 상세 페이지에 최적화되어 있음 |
| Navbar / Footer / 테마 토글 / 검색 | 블로그 | 다크모드 스위치가 내장되어 있음 |
| Hero(아바타, 대형 헤드라인, CTA), 기술 스택 로고, 프로젝트 카드, 경력 타임라인, Contact | 포트폴리오 | 개인 브랜딩 영역 |
| 포인트 그라디언트 (헤드라인 강조, 섹션 타이틀) | 포트폴리오 | 개성 있는 액센트. 블로그 Primary(#4B6BFB)와 함께 사용 |

**조정 원칙**
1. 포트폴리오의 고유 배경색(`#161513`, 카드 `#2A2A2A`)은 쓰지 않는다. 블로그 Secondary 스케일로 대체해 전 페이지의 톤을 통일한다 (§3.3 매핑표).
2. 포트폴리오는 다크 전용이므로 Light 버전을 블로그 Light 토큰으로 새로 정의한다.
3. 블로그 템플릿의 광고 영역(`o-ads-space`)은 개인 사이트에 맞지 않아 제거한다. 그 자리는 섹션 간격으로만 유지한다.
4. 포트폴리오 섹션의 콘텐츠 폭(810px)은 블로그 컨테이너(1216px) 안에서 중앙 정렬해 그대로 유지한다. 원본의 좁은 폭과 집중감을 보존하기 위해서다.

---

## 2. 정보 구조 (IA) & 라우트

```
/                     Home        — 포트폴리오 Hero + 기술스택 + Featured Projects + Latest Posts
/blog                 Blog 목록   — Page Info + Featured(overlay) + 카드 그리드 + Load More
/blog?category=xxx    카테고리 필터
/blog/[slug]          글 상세     — Article(800px) + 이전/다음 글 + 관련 글
/projects             프로젝트    — 프로젝트 카드 3열 그리드 (Home의 Featured Projects는 2열)
/projects/[slug]      프로젝트 상세 (Single Post 레이아웃 재사용)
/about                About       — Author Info 박스 + Experience 타임라인 + 기술스택 + Contact
/search?q=            검색 결과   — Blog 목록 그리드 재사용
```

**Navbar 메뉴**: `Home` · `Blog` · `Projects` · `About` · `Contact`(About 페이지의 #contact 앵커)
(원본 메뉴 Home/Blog/Single Post/Pages/Contact를 개인 사이트에 맞게 변경)

---

## 3. 디자인 토큰

### 3.1 색상 – 블로그 원본 변수 (확정)

| Token | Hex | 비고 |
|---|---|---|
| `Theme 1/Primary` | `#4B6BFB` | 버튼, 활성 배지, 링크 |
| `White` | `#FFFFFF` | |
| `Secondary/50` | `#F6F6F7` | Light 서브 배경 (Quote, Author 박스, Footer) |
| `Secondary/100` | `#E8E8EA` | Light 보더, 토글 트랙, Ads 배경 |
| `Secondary/200` | `#DCDDDF` | |
| `Secondary/300` | `#BABABF` | Dark 푸터 링크 텍스트 |
| `Secondary/400` | `#97989F` | 원본의 메타 텍스트 (작성자, 날짜) – 이 프로젝트에서는 Dark 메타 텍스트에만 사용 (Light는 §3.3, §9) |
| `Secondary/500` | `#696A75` | 서브 텍스트, 소셜 버튼 배경 |
| `Secondary/600` | `#3B3C4A` | Light 본문/메뉴 텍스트, Dark 인풋 보더 |
| `Secondary/700` | `#242535` | Dark 보더, Dark 서브 배경 (뉴스레터 박스) |
| `Secondary/800` | `#181A2A` | Light 제목 텍스트, Dark 페이지/카드 배경 |
| `Secondary/900` | `#141624` | Dark 푸터 배경 |
| 검색 인풋 bg | `#F4F4F5` | Light (Tailwind zinc-100 계열) |
| 검색 placeholder | `#A1A1AA` | Light 원본. 이 프로젝트에서는 대비 기준 때문에 `--color-input-placeholder`(`#696A75`)로 대체 (§9) |
| 이미지 오버레이 | `rgba(20,22,36,0.4)` | Hero/Overlay 카드 이미지 딤 처리 |
| Badge (soft) bg | `rgba(75,107,251,0.05)` | 카드 내 카테고리 배지 |

### 3.2 색상 – 포트폴리오 원본 변수 (확정)

| Token | Hex | 이 프로젝트에서의 처리 |
|---|---|---|
| `Background Color` | `#161513` | 사용 안 함 → `--color-bg` |
| `Card Color` | `#2A2A2A` | 사용 안 함 → `--color-surface-2` |
| `Primary Color` | `#FFFFFF` | Dark 텍스트 `--color-text-strong` |
| `Secondary Text` | `#C5C5C5` | 사용 안 함 → `--color-text-body` |
| `Light Grey` | `#8491A0` | 사용 안 함 → `--color-text-muted` |
| `Orange Gradient` | (값 미추출) | `--gradient-orange` (추정값 §3.4) |
| `Blue Gradient` | (값 미추출) | `--gradient-blue` (추정값 §3.4) |
| `Primary Gradient` | (값 미추출) | `--gradient-primary` (추정값 §3.4) |

### 3.3 시맨틱 토큰 (Light / Dark) — 구현 기준

CSS 변수로 정의하고, `<html data-theme="light|dark">`로 전환한다.

| Semantic Token | Light | Dark | 출처 |
|---|---|---|---|
| `--color-bg` | `#FFFFFF` | `#181A2A` | 블로그 Home L/D |
| `--color-bg-subtle` | `#F6F6F7` | `#242535` | Author 박스, Quote, Footer 영역 |
| `--color-surface` (카드) | `#FFFFFF` | `#181A2A` | `m-post-card-grid` L/D (확정) |
| `--color-surface-2` (프로젝트 카드 하단바, 뉴스레터) | `#F6F6F7` | `#242535` | 블로그 Footer 뉴스레터(Dark 확정) / Light (추정) |
| `--color-border` | `#E8E8EA` | `#242535` | 카드 보더 L/D (확정) |
| `--color-border-strong` | `#DCDDDF` | `#3B3C4A` | 인풋 보더 (Dark 확정) |
| `--color-text-strong` (제목) | `#181A2A` | `#FFFFFF` | (확정) |
| `--color-text-body` (본문) | `#3B3C4A` | `#BABABF` | Light 확정 / Dark (추정) |
| `--color-text-muted` (메타) | **`#696A75`** | `#97989F` | Dark 확정 / **Light는 접근성(AA) 기준으로 원본 `#97989F`에서 변경** (§9) |
| `--color-text-subtle` | `#696A75` | `#97989F` | Author 서브타이틀 |
| `--color-nav-text` | `#3B3C4A` | `#FFFFFF` | Light 확정 / Dark (추정, 스크린샷 기준) |
| `--color-primary` | `#4B6BFB` | `#4B6BFB` | (확정) |
| `--color-primary-soft` | `rgba(75,107,251,0.05)` | `rgba(75,107,251,0.05)` | (확정) |
| `--color-input-bg` | `#F4F4F5` | `#242535` | Light 확정 / Dark (추정) |
| `--color-input-placeholder` | **`#696A75`** | `#97989F` | 원본 Light `#A1A1AA`(≈2.3:1)는 대비 미달이라 변경 (§9) |
| `--color-footer-bg` | `#F6F6F7` | `#141624` | Light (추정, 스크린샷) / Dark 확정 |
| `--color-footer-link` | `#3B3C4A` | `#BABABF` | Light (추정) / Dark 확정 |
| `--color-toggle-track` | `#E8E8EA` | `#4B6BFB` | Light 확정 / Dark (추정, 스크린샷) |
| `--color-overlay` | `rgba(20,22,36,0.4)` | `rgba(20,22,36,0.4)` | (확정) |
| `--color-primary-strong` | `#4361EE` | `#4361EE` | **추가 (M1-08, §9)**: 채운 배경(Button primary, Badge solid, Avatar 이니셜) — 흰 글자 5.0:1 |
| `--color-primary-text` | `#4361EE` | `#7B93FF` | **추가 (M1-08, §9)**: 강조색 글자(링크, soft 배지 글자) |
| `--color-on-primary` | `#FFFFFF` | `#FFFFFF` | 추가 (M1-08): `primary-strong` 위 글자·아이콘 |
| `--color-danger` | `#C81E1E` | `#F87171` | 추가 (M1-08): 입력 오류 글자·테두리 |
| `--color-icon-button-bg` | `#696A75` | `#696A75` | 추가 (M1-08): Button `icon` 배경(§5.8 원본 값을 토큰화, 흰 아이콘 5.4:1) |
| `--color-toggle-knob` · `--color-toggle-knob-icon` | `#FFFFFF` · `#181A2A` | 같음 | 추가 (M1-08): 테마 토글 노브와 해·달 아이콘 |
| `--color-footer-card` | `#FFFFFF` | `#242535` | **추가 (M1-10)**: Footer 오른쪽 카드 배경. Light는 `surface-2`가 `footer-bg`와 같아 카드가 보이지 않아 분리(참고 스크린샷 흰 상자) / Dark는 `surface-2` 확정값과 같음 |
| `--color-code-bg` | `#F6F6F7` | `#141624` | **추가 (M2-02)**: 코드 블록 배경(§7.3). Light는 `bg-subtle`과 같은 값이지만 용도가 달라 분리 |

### 3.3-a 관리자 전용 토큰 (2026-12-28 M4-U0 G2, 개발자 결정)

관리자 화면에서만 쓴다. 공개 화면의 토큰 값은 바꾸지 않는다. 여기에 없는 색은 §3.3 토큰을 그대로 쓴다(본문 판 배경은 `--color-surface`, 글자는 `--color-text-*`, 주 버튼은 `--color-primary-strong`, 위험은 `--color-danger`).

| Semantic Token | Light | Dark | 사용처 |
|---|---|---|---|
| `--color-admin-canvas` | `#F3F2F1` | `#12141F` | 사이드바와 본문 판 바깥 바탕 |
| `--color-admin-active` | `#E5E3E1` | `#242535` | 사이드바에서 지금 화면의 메뉴 배경. 위 글자는 `--color-text-strong`만 쓴다(Light에서 `text-muted`는 4.19:1로 미달) |
| `--color-admin-line` | `#EBEAE8` | `#242535` | 본문 판·카드 테두리, 표의 줄 구분선 |
| `--color-status-success-bg` · `-text` | `#E4F5EA` · `#17633A` | `#17362A` · `#8FE0B0` | 발행, 공개, 로그인 성공, 진행 중 |
| `--color-status-warning-bg` · `-text` | `#FDF0D5` · `#7D4A00` | `#3B2E14` · `#F7CF82` | 예약, Featured |
| `--color-status-neutral-bg` · `-text` | `#EEEDEB` · `#4A4B59` | `#2D3043` · `#C5C7D3` | 초안, 비공개, 미사용, 새 글 |
| `--color-status-draft-bg` · `-text` | `#EFEAFD` · `#5636B8` | `#2F2850` · `#C7B6FF` | 편집 중(발행 글의 작업본) |
| `--color-status-info-bg` · `-text` | `#E5ECFF` · `#2C47C4` | `#262F58` · `#ADBCFF` | 현재 세션, 사용 N곳 |
| `--color-status-danger-bg` · `-text` | `#FDE8E8` · `#A31616` | `#40222A` · `#FFAAAA` | 거부, 오류, 위험 버튼 |
| `--color-switch-off` (2026-12-31 M4-U9a0 G2, 개발자 결정) | `#CFCDCA` | `#696A75` | 꺼진 스위치의 바탕. 켜짐은 `--color-primary-strong`. 테마 전환 버튼은 지금처럼 `--color-toggle-track`(§5.1)을 쓴다 |

상태 글자 대비는 두 테마 모두 6:1 이상이다. 상태는 색만으로 구분하지 않고 항상 글자를 함께 쓴다.

### 3.4 그라디언트 (포트폴리오 액센트) — (추정)

포트폴리오 변수에 이름(`Orange/Blue/Primary Gradient`)만 있고 값은 추출되지 않았다. 스크린샷 기준 추정값을 쓰고, 구현 전 Figma에서 실제 stop 값을 확인한다.

| Token | 사용처 | 추정값 |
|---|---|---|
| `--gradient-primary` | Hero 헤드라인 강조어("about it!"), 아바타 배경 | `linear-gradient(90deg, #FF8660 0%, #B348D8 100%)` |
| `--gradient-orange` | "PROJECTS" 섹션 타이틀 | `linear-gradient(180deg, #F77B53 0%, #E0582E 100%)` |
| `--gradient-blue` | "EXPERIENCE" 섹션 타이틀 | `linear-gradient(180deg, #4CA2F6 0%, #2581DC 100%)` |

위 값은 M1-02에서 참고 스크린샷의 색을 추출한 구현값이다(처음 추정값에서 바뀜, Figma 확인은 #27).

**글자용 값** (M4-04, 2026-12-25). 글자는 `--gradient-text-*`를 쓰고, 아바타 배경처럼 글자가 아닌 곳은 위 `--gradient-*`를 양 테마에서 그대로 쓴다. Light는 원본과 색조·채도가 같고 밝기만 낮다.

| Token | Light | Light 대비(`#FFFFFF`) | Dark | Dark 대비(`#181A2A`) |
|---|---|---|---|---|
| `--gradient-text-primary` | `linear-gradient(90deg, #FF4E17 0%, #B348D8 100%)` | 3.30 · 4.34 | `--gradient-primary`와 같음 | 7.24 · 3.96 |
| `--gradient-text-orange` | `linear-gradient(180deg, #F55927 0%, #CD481E 100%)` | 3.31 · 4.62 | `--gradient-orange`와 같음 | 6.49 · 4.59 |
| `--gradient-text-blue` | `linear-gradient(180deg, #288FF4 0%, #1F72C4 100%)` | 3.32 · 4.93 | `--gradient-blue`와 같음 | 6.40 · 4.31 |

적용 방식: `background: var(--gradient-text-*); -webkit-background-clip: text; color: transparent;` (유틸 `text-gradient-*`)
~~그라디언트는 양 테마에서 동일하게 쓴다.~~ → **Light 테마는 더 진한 stop을 쓴다**(2026-12-25 M4-00 G2, 개발자 결정, #31). 위 추정값의 시작 색은 흰 배경에서 큰 글자 기준(3:1)에 못 미친다(primary 2.38:1, orange 2.65:1, blue 2.69:1). 그래서 Light는 그라디언트 느낌(색상 방향)을 유지하면서 **각 stop이 Light 배경(`--color-bg`) 위 3:1 이상**인 별도 값을 쓰고, Dark는 위 값을 그대로 쓴다. Light 값은 위 "글자용 값" 표다(M4-04). 아바타 배경 원(글자 아님)은 비텍스트 장식이라 이 규칙의 대상이 아니다.

### 3.5 타이포그래피 (확정 — 블로그 변수)

| Token | Family | Weight | Size / Line-height | 사용처 |
|---|---|---|---|---|
| `Heading/h1/Semibold` | Work Sans | 600 | 36 / 40 | Hero 카드 제목, 글 상세 제목, Overlay 카드 제목 |
| `Heading/h3/Bold` | Work Sans | 700 | 24 / 28 | 섹션 타이틀 ("Latest Post") |
| `Heading/h3/Semibold` | Work Sans | 600 | 24 / 28 | 카드 제목, 본문 H2 |
| `Heading/h4/Semibold` | Work Sans | 600 | 20 / 24 | 뉴스레터 제목 |
| `Body/b2/Medium` | Work Sans | 500 | 20 / 28 | Author 이름 |
| `Body/b3/Regular` | Work Sans | 400 | 18 / 26 | Author 소개문 |
| `Body/b4/Regular` | Work Sans | 400 | 16 / 24 | 메뉴, 날짜, 일반 텍스트 |
| `Body/b4/Medium` | Work Sans | 500 | 16 / 24 | 작성자명, 버튼 |
| `Body/b5/Regular` | Work Sans | 400 | 14 / 20 | 소형 메타 |
| `Body/b5/Medium` | Work Sans | 500 | 14 / 20 | 배지 |
| `Article/lg/Regular` | Source Serif Pro | 400 | 20 / 32 | 글 본문 |
| `Article/quote/Regular` | Source Serif Pro | 400 Italic | 24 / 32 | 인용문 |
| `text-xl/Bold` | Plus Jakarta Sans | 700 | 20 / 28 | 푸터 로고 텍스트 |
| `text-lg/Semi Bold` | Plus Jakarta Sans | 600 | 18 / 28 | 푸터 컬럼 제목 |
| `text-base/Regular` | Plus Jakarta Sans | 400 | 16 / 24 | 푸터 본문/링크 |
| `text-base/Semi Bold` | Plus Jakarta Sans | 600 | 16 / 24 | 푸터 라벨(Email:, Phone:) |

**포트폴리오 섹션용 Display 타이포 — (추정)**: 원본 폰트는 Poppins 계열로 보인다 (스크린샷 기준).

| Token | Family | Weight | Size / LH | 사용처 | 근거 |
|---|---|---|---|---|---|
| `Display/hero` | Poppins | 700 | 56 / 64 | Hero 헤드라인 2줄 | Title 레이어 670×127 |
| `Display/section` | Poppins | 700 | 32 / 36 | PROJECTS / EXPERIENCE 타이틀 | 레이어 높이 36 |
| `Label/eyebrow` | Poppins | 500 | 20 / 30, letter-spacing 0.2em | "EXPERIENCE WITH" | 레이어 208×30 |
| `Body/intro` | Poppins | 400 | 18 / 27 | Hero 소개문 4줄 | About Me 679×108 |
| `Title/exp` | Poppins | 600 | 20 / 28 | 경력 항목 제목 | |
| `Body/exp` | Poppins | 400 | 14 / 22 | 경력 설명 | |
| `Label/project` | Poppins | 600 | 10 / 12, uppercase는 화면에서 | 프로젝트 카드 라벨(역할 · 연도) | §6.3 원본 라벨 8–10px의 위쪽 값(2026-12-25 M4-05c0) |
| `Title/project` | Poppins | 700 | 16 / 20 | 프로젝트 카드 이름 | §6.3 |
| `Badge/sm` | Work Sans | 500 | 12 / 16 | 프로젝트 카드 기술 배지 | §6.3 |

> **폰트 결정**: Work Sans(UI), Source Serif Pro(본문), Plus Jakarta Sans(푸터/로고), Poppins(포트폴리오 Display) 4종을 쓴다. 본문 serif 스택에는 한글 본문 폰트 Noto Serif KR 변수(`--font-noto-serif-kr`)가 들어간다. 이 변수는 글 상세에서만 정의되고, 다른 페이지에서는 기존 serif로 떨어진다(M2-05, 2026-11-26 개발자 수용). 검색 placeholder의 Inter는 Work Sans 14/20으로 대체한다 (육안 차이 미미, 폰트 1종 절감).
> 한글: 각 영문 폰트 뒤에 `Pretendard`를 fallback으로 지정한다. 본문 세리프의 한글은 `Noto Serif KR`(400·700)이며, 글/프로젝트 상세 페이지에서만 로드한다. 한글은 이탤릭이 없으므로 인용문의 한글은 기울이지 않는다 (로딩 방식: [프론트엔드 §5.1-a](../plan/02_frontend_plan.md#51-a-한글-본문-폰트)).

### 3.6 Radius / Shadow / Spacing (확정)

| Token | 값 | 사용처 |
|---|---|---|
| `--radius-sm` | 5px | 검색 인풋 |
| `--radius-md` | 6px | 배지, 버튼, 카드 썸네일, 인풋 |
| `--radius-lg` | 12px | 카드, Hero 이미지, Quote, Author 박스, 아티클 이미지 |
| `--radius-full` | 100px | 테마 토글, 아바타(28~80px), 포트폴리오 CTA 버튼 (추정) |
| `--shadow-md` | `0 12px 24px -6px rgba(24,26,42,0.12)` | Hero 플로팅 카드 |
| `--shadow-toggle` | `0 1px 1px rgba(0,0,0,0.12)` | 토글 노브 |

Spacing 스케일 (블로그에서 실제 쓰인 값): `4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64 · 80`

---

## 4. 레이아웃 & 그리드

### 4.1 Desktop 기준 (블로그 원본 1920px 프레임)

| 항목 | 값 |
|---|---|
| 컨테이너 최대 폭 | **1216px** (좌우 352px 여백 @1920) |
| Navbar | 높이 100px, `padding: 32px 0`, 내부 폭 1218px |
| Navbar → 콘텐츠 간격 | 24px |
| 섹션 간 간격 | 80px (Hero 하단 → 다음 섹션) |
| 섹션 타이틀 → 그리드 | 32px |
| 카드 그리드 | 3열, 카드 392px, gap 20px (가로·세로) |
| 아티클 폭 | 800px 중앙 정렬, 블록 간 32px |
| 포트폴리오 섹션 폭 | 810px 중앙 정렬 (원본 1440 프레임 기준 좌우 315px) |
| Footer | `padding: 64px 352px 0`, 상단 콘텐츠 ↔ 카피라이트 64px |

### 4.2 반응형 브레이크포인트

| 이름 | 범위 | 컨테이너 | 카드 그리드 (블로그, `/projects`) | Home Featured Projects (810 섹션) | 비고 |
|---|---|---|---|---|---|
| `desktop` | ≥ 1280px | 1216px | 3열 / gap 20 | 2열 / gap 30 | 원본 그대로 |
| `laptop` | 1024–1279px | 100% − 64px (좌우 32) | 3열 / gap 20 | 2열 / gap 24 | 카드 폭 유동 |
| `tablet` | 768–1023px | 100% − 48px (좌우 24) | 2열 / gap 20 | 2열 / gap 20 | Navbar 메뉴 → 햄버거 |
| `mobile` | < 768px | 100% − 32px (좌우 16) | 1열 / gap 16 | 1열 / gap 16 | 아래 모바일 규칙 적용 |

**모바일 규칙**
- Navbar: 로고 + (검색 아이콘, 테마 토글, 햄버거). 검색 인풋은 아이콘으로 접고, 탭하면 전체폭 오버레이로 연다. 메뉴는 우측 드로어 또는 전체화면 시트.
- 타이포 축소: h1 36/40 → **28/34**, h3 24/28 → **20/26**, Display/hero 56/64 → **36/44**, Display/section 32 → **24**, Article 본문 20/32 → **18/30**.
- Hero(블로그형 플로팅 카드): 이미지 높이 600 → 240. 카드는 이미지 아래로 `-48px` 겹치고, 폭 `calc(100% − 32px)`, padding 40 → 24.
- Overlay 카드(Blog 목록 Featured): 높이 450 → 320, padding 40 → 20.
- 카드 썸네일: 고정 240px 대신 `aspect-ratio: 3 / 2` (360×240 비율 유지).
- 아티클 이미지 462px → `aspect-ratio: 800 / 462`.
- Footer: 4컬럼 → 1열 스택 (About → Quick Link·Category 2열 → Newsletter 전체폭). 카피라이트 영역은 세로 스택, 가운데 정렬.
- 터치 타겟은 최소 44×44px. 테마 토글(48×28)은 히트 영역을 padding으로 확장한다.

---

## 5. 공통 컴포넌트 명세

### 5.1 Navbar (`o-navbar`) — 블로그 `2147:4183`

```
[Logo 158×36] ──118px── [Menu: gap 40, w 667, 가운데 정렬] ──21px── [Search 166×36] ──40px── [Toggle 48×28]
원본 배치. 공개 Navbar는 Toggle 없이 Search에서 끝난다(2026-12-23, 아래 표)
```

| 요소 | 스펙 |
|---|---|
| 컨테이너 | `padding: 32px 0`, 내부 flex, align center |
| Logo | **로고 마크 + 글자 로고**(2026-12-25 FEAT-233 G2, 개발자 결정 — 시안 5종 중 C "코드 커서". 처음 결정은 글자 로고만, M1-10). 마크 28×28 ─8─ 글자 "jblog"(Plus Jakarta Sans 700 20/28, `--color-text-strong`), 링크 높이 44(터치 타겟). 마크(viewBox 32): 둥근 사각형 rx 8 — Light `--color-text-strong`, Dark `--color-surface-2` + 테두리 1.5px `--color-border-strong`(Dark 배경과 구분) / 글자 j(획 3.4, 둥근 끝)와 점 `--color-on-primary` / 오른쪽 아래 커서 6.5×2.6 `--color-primary-text`. 마크는 장식(`aria-hidden`), 링크 이름은 "jblog 홈" |
| 메뉴 아이템 | Work Sans 400 16/24, `--color-nav-text`. Active: `--color-primary` + 500 weight (원본에 없음, 추가) |
| Hover | `--color-primary`, transition 150ms |
| Search | bg `--color-input-bg`, radius 5, `padding: 8px 8px 8px 16px`, gap 12, 아이콘 16px. placeholder `--color-input-placeholder`. `aria-label="검색"`. Enter 시 `/search?q=` |
| Theme Toggle | **공개 Navbar에는 두지 않는다**(2026-12-23 M4-T1 G2 — 공개 테마는 관리자가 정함, §8). Search가 Navbar 오른쪽 끝이 된다. 관리자 화면(AdminShell)의 전환 버튼에만 아래 스펙을 쓴다. 트랙 48×28 radius 100. 노브 24×24 white, margin 2, shadow-toggle, 내부 아이콘 14px (Light: sunny ☀ / Dark: moon ☾). Dark일 때 노브가 오른쪽으로 이동 (translateX 20px, 200ms ease) |
| Sticky | 스크롤 시 상단 고정, 배경 `--color-bg` + 하단 1px `--color-border` (원본에 없음, UX상 추가) |

### 5.2 Badge (`a-badge`)

| Variant | 배경 | 텍스트 | Padding | 사용처 |
|---|---|---|---|---|
| `solid` | `#4B6BFB` | `#FFFFFF` | 4px 10px (lg: 6px 12px) | Hero 카드, Overlay 카드, 글 상세 |
| `soft` | `rgba(75,107,251,0.05)` | `#4B6BFB` | 4px 10px | 카드 그리드 |

공통: Work Sans 500 14/20, radius 6.

### 5.3 Author Meta (`a-author` + Date)

- 아바타 36px 원형 (상세 페이지: 28px), 아바타 ↔ 이름 gap 12 (상세: 8)
- 이름 Work Sans 500 16/24, 날짜 Work Sans 400 16/24, 둘 다 `--color-text-muted` (상세: 14/20, `#696A75`)
- 이름 ↔ 날짜 gap 20 (상세: 24)
- 개인 블로그는 작성자가 1명이므로 카드에서는 **날짜 + 읽는 시간(“5 min read”)** 으로 대체할 수 있다. 원본 레이아웃(아바타 자리)은 유지한다.

### 5.4 Post Card Grid (`m-post-card-grid`) — `2141:2688` / Dark `2143:5531`

| 속성 | 값 |
|---|---|
| 크기 | 392×488 (desktop) |
| 컨테이너 | bg `--color-surface`, border 1px `--color-border`, radius 12, padding 16, gap 16 |
| 썸네일 | 360×240, radius 6, object-fit cover |
| Content | padding 8, gap 20 |
| Heading | gap 16: Badge(soft) → 제목 h3/Semibold 24/28 `--color-text-strong`, 최대 3줄 clamp |
| Hover (추가) | 카드 `translateY(-4px)` + `--shadow-md`, 썸네일 `scale(1.03)` (overflow hidden) |

### 5.5 Featured Hero Card (Home) — `2101:19788` / Dark `2143:5515`

- 이미지 1216×600, radius 12, Light는 오버레이 `rgba(20,22,36,0.4)` 적용 (Dark 원본은 오버레이 없음 → 양 테마 모두 적용해 통일)
- 플로팅 카드: `left: 64px; top: 360px` (이미지 하단에서 64px 돌출), 폭 598, padding 40, gap 24(단 배지 ↔ 제목은 20, 모든 폭 — M2-11 대체 비교 결과, 개발자 결정), radius 12, border 1px `--color-border`, bg `--color-surface`, shadow-md
- 내용: Badge(solid) → h1 36/40 제목 → Author Meta
- 이 블록 총 높이 664px, 다음 섹션까지 80px

### 5.6 Overlay Post Card (Blog 목록 Featured) — `2147:4133`

- 1216×450, radius 12, overflow hidden, padding 40, 콘텐츠는 하단 정렬 (`justify-content: flex-end`)
- 배경 이미지 + 오버레이 `rgba(20,22,36,0.4)`
- Badge(solid) → 제목 h1 36/40 white (max-width 720) → Author Meta (white). 이름 ↔ 날짜 gap 20

### 5.7 Page Info (`o-page-info`) — Blog 목록 상단

- 높이 100, 가운데 정렬. 제목(“Page Title”, h3/Bold 계열) + Breadcrumb (`Home` · `Link One`)
- Breadcrumb: Work Sans 16/24, 현재 위치 `--color-text-muted`, 구분자 세로선 (추정)

### 5.8 Button (`a-button`)

| Variant | 스펙 | 사용처 |
|---|---|---|
| `primary` | bg `#4B6BFB`, text white, Work Sans 500 16/24, padding 12px 20px, radius 6 | Subscribe, 폼 제출 |
| `outline` | border 1px `--color-border-strong`, text `--color-text-body`, padding 12px 20px, radius 6 | View All Post, Load More (원본 142×48) |
| `icon` | bg `#696A75`, padding 8, radius 6, 아이콘 16 white | 소셜 링크 (Author 박스) |
| `pill-solid` (포트폴리오) | bg `--color-text-strong`, text `--color-bg`, radius full, h 52(Home Hero CTA만 64, §6.1), padding 0 24 (추정) | “Get In Touch” |
| `pill-outline` (포트폴리오) | border 2px `--color-text-strong`, text `--color-text-strong`, radius full (추정) | “Download CV” |

### 5.9 Footer (`o-footer`) — Dark `2147:3818`

```
[Info 289px] ─20─ [Links 495px: Quick Link ─80─ Category] ─20─ [Newsletter 392px]
──────────────── border-top 1px ────────────────
[Logo + jblog / © 2026 ...]   (정책 링크 없음 — M1-10)
```

- 컨테이너: bg `--color-footer-bg`, border-top 1px `--color-border`, padding-top 64, 상하 블록 gap 64
- 컬럼 제목: Plus Jakarta Sans 600 18/28 `--color-text-strong`. 컬럼 제목 ↔ 리스트 gap 24, 리스트 아이템 gap 8
- 링크 Plus Jakarta 400 16/24 `--color-footer-link`
- Info: About 소개 (w 280, `--color-text-muted`, 프로필 `intro` — 2026-12-26 M4-07b G2). 이메일·GitHub는 Info에 겹쳐 두지 않고 아래 “Contact Me” 카드에만 둔다. 이메일·GitHub 텍스트는 복사 방지 예외(선택 가능)
- **동적 값**(Email·GitHub·Category, M1-10 개발자 결정): 컴포넌트가 값을 넘겨받고 **값이 없으면 그 항목·칸을 숨긴다**. API 연결은 M2~M3. `/dev/components`에서만 예시 값으로 표시
- Quick Link: Home, Blog, Projects, About, Contact, RSS
- Category: 블로그 카테고리 상위 6개 (동적)
- **Newsletter 박스**: bg `--color-footer-card`(M1-10), padding 32, radius 12, gap 30. 제목 h4 20/24, 설명 16/24 muted, 인풋 320px (padding 12 16, radius 6, border `--color-border-strong`, bg `--color-bg`, mail 아이콘 20) + Subscribe 버튼(primary, full width), 인풋 ↔ 버튼 gap 8.
  → 뉴스레터는 MVP 제외(개요 범위)이므로 같은 박스를 **“Contact Me” 카드**(이메일 + GitHub)로 **대체한다(확정, M1-10)**. 박스 크기·여백·배경은 위와 같다
- 카피라이트: padding 32 0, 로고 + 저작권 문구(gap 2). 로고는 §5.1 마크 + 글자, 마크 20×20(2026-12-25 FEAT-233). 원본 우측의 Terms·Privacy·Cookie 링크는 **넣지 않는다**(정책 페이지가 IA에 없음, M1-10 개발자 결정)

---

### 5.10 관리자 공통 부품 (2026-12-28 M4-U0 G2, 개발자 결정)

관리자 화면에만 쓴다. 공개 화면의 Button·Badge(§5.2·§5.8) 모양은 바꾸지 않는다.

| 부품 | 규칙 |
|---|---|
| 주 버튼 | 화면마다 하나(저장, 발행, 새 글 등). bg `--color-primary-strong`, 흰 글자, 높이 44, radius 8, 왼쪽 아이콘 18 |
| 보조 버튼 | 흰 배경 + 1px `--color-border-strong`, 높이 44, radius 8 |
| 글자 버튼 | 테두리·배경 없음(지우기, 취소, 주소 변경) |
| 위험 버튼 | `status-danger` 배경·글자(폐기, 모두 로그아웃). 되돌릴 수 없는 작업의 확인창은 지금 규칙 그대로 |
| 아이콘 버튼 | 44×44, 테두리 없음, 아이콘 19 `--color-text-muted`. `aria-label`에 대상 이름을 넣고 마우스를 올리면 이름을 보인다. 삭제 아이콘도 회색이고 확인창에서 위험을 알린다 |
| ⋯ 메뉴 | 행의 작업이 3개 이상이면 자주 쓰는 1개만 아이콘으로 두고 나머지는 ⋯ 메뉴에 넣는다. 2개 이하면 모두 아이콘. 키보드로 열고(Enter·Space) 고르고(화살표) 닫는다(Esc, 포커스는 ⋯ 버튼으로). 새 의존성을 넣지 않는다 |
| 상태 표시 | §3.3-a `status-*` 배경 + 글자, 높이 26, radius 6, 앞에 점 7(Featured·사용 N곳·미사용은 점 없음) |
| 탭 | 글자 + 아래 2px 선(지금 탭은 `--color-primary-text`) |
| 표 | 바깥 테두리와 머리글 배경 없이 줄 사이 1px `--color-admin-line`. 제목 칸은 제목 + 보조 글자 두 줄. 표가 넘쳐 가로로 스크롤될 때 768 이상에서는 행 작업 칸(편집·⋯·삭제)을 오른쪽에 고정하고, 768 미만에서는 고정하지 않는다(2026-12-29 M4-U4 G2, 개발자 결정) |
| 카드 | 1px `--color-admin-line`, radius 12, 안쪽 여백 20~24, 그림자 없음 |
| 스위치 | 48×28, 터치 44. 켜짐 바탕 `--color-primary-strong`, 꺼짐 바탕 `--color-switch-off`(2026-12-31 M4-U9a0 G2, 개발자 결정. 전에는 테마 전환 버튼과 같은 색이라 Dark에서 켜짐과 꺼짐이 모두 파란색이었다). 동그라미는 두 상태 모두 흰색 |
| 입력칸 | 흰 배경(`--color-surface`) + 1px `--color-border-strong`, 높이 46, radius 8. 이름은 위, 안내는 아래 |

## 6. 포트폴리오 섹션 컴포넌트 (포트폴리오 템플릿 이식)

원본 1440 프레임 좌표 기준. 섹션 폭 810px, 가운데 정렬.

### 6.1 Profile Hero (`s-profile-hero`) — avatar `19:97`, Title `19:109`, About `19:110`, Actions `19:99`

| 요소 | 원본 위치/크기 | 스펙 |
|---|---|---|
| 아바타 | 251×223 @ y180 | 원형 아바타(≈200px) + 배경 원에 `--gradient-primary`. 이미지는 사용자 본인 사진/일러스트로 교체. 배경 원 200px 안에 아바타 184px을 가운데 두어 그라디언트가 8px 테두리로 보인다. 이미지가 없으면 이름 첫 글자(2026-12-26 M4-05c) |
| 헤드라인 | 670×127 @ y444 (아바타 아래 ~41px) | Display/hero 56/64, 2줄 가운데 정렬. 강조 단어에 `--gradient-primary` text-clip. 색 `--color-text-strong` |
| 소개문 | 679×108 @ y610 (헤드라인 아래 ~39px) | Body/intro 18/27, `--color-text-body`, 4줄 가운데 정렬 |
| CTA 버튼 | 417×64 @ y772 (소개문 아래 ~54px) | **높이 64**(2026-12-28 M4-11 G2, 다른 화면의 pill 버튼은 52). 버튼 모양·크기·배치는 원본 그대로, **문구와 목적지만 변경**: `pill-solid` **"프로젝트 보기"**(→ Home `#projects`. Featured Projects 섹션이 없으면 → `/projects`, 2026-12-25 M4-00) + `pill-outline` **"기술 글 읽기"**(→ `/blog`), gap ≈16. 방문자가 첫 화면에서 두 핵심 콘텐츠로 바로 이동하게 한다 (§7.1 근거) |
| 보조 링크 (추가) | CTA 아래 16px | 텍스트 링크 2개를 가운데 정렬로 둔다: "이력서 다운로드"(PDF) · "연락하기"(→ `/about#contact`). Body/b4 16/24, `--color-text-muted`, hover `--color-primary`, 사이에 `·` 구분자. 원본의 Get In Touch / Download CV 역할을 이어받는다 |
| 상단 여백 | Navbar(82) 아래 ~98px | Home 첫 섹션 padding-top 96px |

### 6.2 Tech Stack (`s-tech-stack`) — `19:105`, Logos `19:100`

- Eyebrow “EXPERIENCE WITH” (Label/eyebrow, uppercase, letter-spacing 넓게, `--color-text-body`), CTA 아래 ~88px
- 로고 행: 447×42, 로고 5개(높이 42) 가로 나열, gap ≈60. Eyebrow 아래 48px
- 로고는 단색 SVG(`currentColor`)로 받아 테마별 색상(`--color-text-muted`, hover 시 원색)을 적용
- 데이터: `{ name, icon }[]`. 모바일에서는 줄바꿈되는 flex-wrap, gap 24
- 아이콘 키에 맞는 로고가 없으면 이름을 글자로 보여 준다(2026-12-26 M4-05c). hover 원색이 Light·Dark 어느 배경에서든 3:1에 못 미치면(예: 검은 로고) 원색 대신 `--color-text-strong`을 쓴다

### 6.3 Project Card (`m-project-card`) — `19:102`, `19:103`

| 속성 | 값 |
|---|---|
| 크기 | 390×301 (2열, gap 30) |
| 구성 | 상단 썸네일 390×≈235 + 하단 정보 바 ≈66px |
| 컨테이너 | radius 12 (추정), overflow hidden, bg `--color-surface-2` |
| 정보 바 | padding 12 16 (추정). 원본 구성: 상단 라벨 “CLICK HERE TO VISIT” (Poppins 600 8–10px uppercase, `--color-text-muted`), 하단 프로젝트명 (Poppins 700 16, `--color-text-strong`), 우측 ↗ 아이콘 16px |
| 정보 바 확장 (추가) | 포트폴리오로서의 정보량을 위해 원본 라벨 자리를 **역할**로 바꾸고 아래 두 줄을 추가한다 (정보 바 높이 ≈66 → ≈112px, 카드 총 높이 ≈347px). ① 라벨: 역할 · 시작 연도 (예: "BACKEND · 2025", 없는 값은 빼고 둘 다 없으면 줄 생략) — 원본 라벨 스타일 그대로 ② 프로젝트명 — 원본 그대로 ③ **한 줄 요약** (해결한 문제, Work Sans 14/20 `--color-text-body`, 1줄 말줄임, 최대 60자) ④ **핵심 기술 Badge 3개** (soft, 12/16, gap 6). 위아래 요소 간격 4/8 |
| Light 모드 | 원본에 없음. bg `--color-surface` + border 1px `--color-border` |
| Hover | ↗ 아이콘 `translate(2px,-2px)`, 카드 shadow-md |
| 링크 | 카드 전체 클릭 → `/projects/[slug]`. 외부 데모 링크는 상세 페이지에 둔다 |

섹션 타이틀 “PROJECTS”: Display/section + `--gradient-orange`, 가운데 정렬. 타이틀 ↔ 카드 gap ≈27px(원본 y1143→1206에서 높이 36 제외). 구현값 **28px**.

### 6.4 Experience Timeline (`s-experience`) — Title `19:108`, Section `19:107`

- 타이틀 “EXPERIENCE”: Display/section + `--gradient-blue`, 가운데 정렬. 타이틀 ↔ 리스트 gap ≈57 → 구현값 **56px**
- 리스트 810×448, 항목 3개, 항목 간 ≈48px
- 항목 구조:
  ```
  [회사로고 24] ─12─ [직함 at 회사 (Title/exp)]                 [기간 (14/20, muted)]
  [설명 (Body/exp, --color-text-muted), 전부 표시]
  ```
  제목행 ↔ 설명 gap 16
- 데이터: `{ company, logo, role, period, description }[]`
- 설명은 입력한 줄바꿈까지 전부 보여 준다(2026-12-26 M4-07a G2). 원본의 3줄은 짧게 쓰라는 작성 기준이다. 로고가 없으면 로고 자리를 비우지 않고 생략한다. mobile은 기간을 제목 아래 줄에 둔다(gap 4)

### 6.5 Contact (`s-contact`) — 포트폴리오 Footer `19:104`

- 원본 위치는 페이지 최하단(footer 위)이며 배경이 살짝 밝은 다크 블록. 이 프로젝트에서는 About 페이지 하단의 `#contact` 섹션으로 둔다.
- 배경 `--color-bg-subtle`, 섹션 padding 64 0
- 제목 “Contact” (Work Sans 600 24/28), 이메일 링크(메일 아이콘 16 + 텍스트 + "주소 복사" 아이콘 버튼 16), 소셜 아이콘 행(24px, gap 24: GitHub, LinkedIn, X, YouTube 등), 이력서 다운로드 링크
- 이메일과 소셜 링크 텍스트는 **복사 방지 예외**로 선택·복사할 수 있다 ([접근 통제 §2.1](../plan/04_access_control_and_content_protection.md))
- 블로그 Footer의 “Contact Me” 카드(§5.9)에는 이메일과 GitHub만 둔다. 다른 소셜 링크는 이 섹션과 Author Info Box에만 둔다(2026-12-26 M4-07a G2, 개발자 결정)
- 원본의 소개문은 넣지 않는다(2026-12-26 M4-07a G2, 개발자 결정)

### 6.6 Author Info Box (`o-author-info`) — 블로그 `2101:21791`

About 페이지 상단과 글 상세 하단의 “작성자 소개”에 재사용한다.

- 1216 폭, bg `--color-bg-subtle`, padding 48, radius 12, 내부 콘텐츠 668px 가운데 정렬, gap 24
- 아바타 64px + (이름 b2/Medium 20/28 `--color-text-strong`, 직함 b5 14/20 `#696A75`) gap 16
- 소개문 b3 18/26 `--color-text-body` 가운데 정렬
- 소셜 버튼 (icon variant) gap 8

---

## 7. 페이지별 화면 설계

### 7.1 Home `/`

| 순서 | 섹션 | 소스 | 핵심 스펙 |
|---|---|---|---|
| 1 | Navbar | 블로그 | §5.1 |
| 2 | Profile Hero | 포트폴리오 | §6.1, padding-top 96 |
| 3 | Tech Stack | 포트폴리오 | §6.2, Hero와 88px 간격 |
| 4 | Featured Projects (2~4개, `id="projects"`) | 포트폴리오 | §6.3, **2열**(810 폭), 섹션 간격 80, 하단 “View All Projects” outline 버튼 |
| 5 | Featured Post (**조건부**) | 블로그 | §5.5 Hero Card. Featured 글이 있고 **발행 글이 4개 이상일 때만** 표시. 아니면 생략하고 6번이 바로 이어진다 |
| 6 | Latest Post (6개, 3×2) | 블로그 | 타이틀 “Latest Post” h3/Bold 24/28, 타이틀 ↔ 그리드 32, §5.4 |
| 7 | View All Post 버튼 | 블로그 | outline, 그리드 아래 32, 가운데 |
| 8 | Footer | 블로그 | §5.9, 위 섹션과 100px 간격 |

**섹션 표시 설정** (2026-12-25 M4-05a G2, 개발자 결정): 2·3·4번은 관리자가 섹션별로 켜고 끈다. 처음은 모두 꺼짐이고, 끈 섹션은 아래 "데이터가 없을 때"와 같은 모양으로 생략한다.

**데이터가 없을 때** (2026-12-25 M4-00 G2, 개발자 결정): 2~4번은 데이터가 있을 때만 그린다. 프로필이 없으면 2번, Home 노출 기술스택이 0개면 3번, 공개 Featured 프로젝트가 0개면 4번(“View All Projects” 포함)을 생략한다. 빈 제목만 남기지 않고 다음 섹션이 바로 이어진다. 모두 없으면 5번(조건부)·6번부터 시작한다. 2번이 없을 때 첫 섹션의 위 여백은 지금 Home과 같다.

**Home 구성 근거**: 첫 화면은 “누구인가”(포트폴리오 Hero), 스크롤하면 “무엇을 했나”(프로젝트), 이어서 “무엇을 쓰나”(블로그) 순서로 읽힌다. 블로그 원본의 Hero 카드는 5번 Featured Post로 옮겨 블로그 영역의 시작점 역할을 한다.

**방문자별 이동 경로**
| 방문자 | 주로 확인하는 것 | 첫 화면에서의 경로 |
|---|---|---|
| 채용 담당자 | 역할, 성과, 연락처, 이력서 | Hero "프로젝트 보기" → 프로젝트 카드(역할·요약·기술) → 상세 / 보조 링크 "이력서 다운로드", "연락하기" |
| 동료 개발자 | 문제 해결 과정, 코드 | Hero "기술 글 읽기" → `/blog` / 프로젝트 상세의 트러블슈팅 |

모바일에서는 Hero와 큰 이미지 때문에 글 목록이 화면 아래로 밀리므로, Hero CTA가 블로그와 프로젝트로 바로 가는 입구 역할을 한다.

### 7.2 Blog 목록 `/blog`

1. Navbar
2. Page Info (제목 “Blog”, Breadcrumb Home / Blog) — navbar 아래 24
3. **카테고리 필터 칩 (추가)**: Badge `soft` 형태 가로 스크롤 리스트. 선택 시 `solid`. Page Info 아래 24
   - **태그 필터** `?tag=<slug>`: 글 상세·카드의 태그를 누르면 진입한다. Page Info 제목은 `#태그명`, Breadcrumb `Home / Blog / #태그명`, 칩 영역 대신 "태그 필터 해제 ✕" 칩 1개를 보여주고, Overlay 카드는 숨긴다
4. Overlay Post Card (최신 1개) — 1216×450, 위 블록과 48 간격
5. 카드 그리드 3열 × 3행 (9개) — Overlay 아래 48 (원본 722→770)
6. Load More 버튼 (outline, 그리드 아래 32) — 클릭 시 9개씩 추가 로드. 페이지네이션 URL은 `?page=` 쿼리로 동기화
7. Footer (원본의 Ads 영역은 제거)

빈 상태: “아직 글이 없습니다” + Home 링크. 로딩: 카드 스켈레톤 (썸네일/제목 2줄/메타, bg `--color-bg-subtle`, shimmer). 카테고리·태그 필터를 바꾸는 화면 전환 중에만 그리드 자리에 9개를 보여 준다. 첫 방문은 완성된 화면을 받는다 ([프론트 §6.2](../plan/02_frontend_plan.md#62-blog-목록), 2026-11-27 개발자 결정).

### 7.3 글 상세 `/blog/[slug]` — `2101:22009`

| 요소 | 스펙 |
|---|---|
| 레이아웃 | 800px 중앙, navbar 아래 32, 블록 간 gap 32 |
| Blog Info | Badge(solid, padding 6 12) → gap 16 → 제목 h1 36/40 → gap 20 → Author Meta(작은 사이즈) + 읽는 시간 |
| 커버 이미지 | 800×462, radius 12 |
| 본문 p | Source Serif Pro 20/32 `--color-text-body`. 문단 간격 32 (원본은 빈 줄 1개 = 32px) |
| 본문 h2 | Work Sans 600 24/28 `--color-text-strong`, 아래 본문과 gap 16 |
| 본문 h3 (추가) | Work Sans 600 20/24 |
| Quote | bg `--color-bg-subtle`, border-left 4px `--color-border`, padding 32, radius 12, Source Serif Pro Italic 24/32 `--color-text-strong` |
| 본문 이미지 | 폭 100%, radius 12, 캡션(추가) 14/20 muted 가운데 |
| 본문 이미지 폭·정렬 (추가, M3-11b) | 원문에서 이미지 바로 뒤 `{width=50% align=center}`로 지정. 폭은 본문 폭(800) 기준 25·33·50·75·100%(기본 100%), 정렬은 left·center·right(폭만 지정하면 center). 글 감싸기(float) 없음 — 이미지 옆에 글이 흐르지 않는다. mobile(< 768)은 지정과 무관하게 폭 100%. 캡션은 이미지 폭에 맞춘다 |
| 갤러리 (추가, M3-11b) | `:::gallery` … `:::` 안의 이미지 2~3장을 같은 폭으로 가로 배치, gap 16, 위쪽 맞춤, 비율 유지(자르지 않음). 항목별 캡션은 본문 이미지 캡션과 같다. mobile(< 768)은 세로로 쌓고 gap 16. 블록 위아래 간격은 문단 간격(32)과 같다 |
| 코드 블록 (추가) | 기술 블로그 필수 요소. bg `--color-code-bg`(M2-02), border 1px `--color-border`, radius 12, padding 20 24, JetBrains Mono 14/22, 우측 상단 복사 버튼 |
| 표 (추가) | 폭 100%, 칸 padding 12 16, 아래 테두리 1px `--color-border`, 제목 칸 bg `--color-bg-subtle`. 본문보다 넓으면 표 상자 안에서만 가로 스크롤, 칸 안은 단어 단위 줄바꿈 (FIX-266, 2026-12-27) |
| 인라인 코드 (추가) | bg `--color-primary-soft`, color `--color-primary-text`(§9 강조색 글자), padding 2 6, radius 4. 회색 배경(`--color-bg-subtle`)인 표 머리글·인용문·콜아웃 안에서는 bg `--color-surface`(명암비 4.5 이상, FIX-359, 2027-01-02) |
| 링크 | `--color-primary-text`(§9 강조색 글자), underline offset 3px |
| 하단 | 태그 목록(soft badge, 각각 `/blog?tag=<slug>` 링크) → Author Info Box(§6.6, 폭 800으로 축소) → 이전/다음 글 2열 카드 → 관련 글 3개(카드 그리드) |
| 목차 TOC (추가) | ≥1280px에서만 아티클 우측 sticky (폭 200, 14/20 muted, 현재 항목 primary) |

### 7.4 Projects `/projects`

1. Navbar → Page Info (“Projects”)
2. 섹션 타이틀 “PROJECTS” (gradient-orange) — 선택 사항, Page Info와 중복되면 생략
3. Project Card **3열 그리드** (1216 컨테이너, 카드 392 = 블로그 카드 폭, gap 20). tablet 2열, mobile 1열. (Home의 Featured Projects는 원본대로 810 폭 2열)
4. 기술 스택 필터 칩 (추가)

빈 상태 (2026-12-25 M4-00): 공개 프로젝트가 없거나 필터 결과가 없으면 “아직 프로젝트가 없습니다” + Home 링크 — 글 목록 빈 상태(§7.2)와 같은 모양.

**프로젝트 상세** `/projects/[slug]`: Single Post 레이아웃을 재사용하고, 상단에 메타 테이블(기간, 역할, 기술 스택 배지, GitHub/Demo 버튼)을 추가한다.

- 순서: 제목(h1) → 정보 패널 → 큰 이미지(썸네일, 800×462, radius 12) → 본문. 블록 간 gap 32, ≥1280px에서 목차(§7.3)
- 정보 패널 (2026-12-26 M4-06b G2): border 1px `--color-border`, radius 12, padding 24(mobile 16). 왼쪽 항목 이름(폭 80, 14/20 `--color-text-muted`), 오른쪽 값(16/24 `--color-text-body`), 열 간격 16, 줄 간격 16. 이름과 값의 첫 줄은 글자 기준선을 맞춘다
- 항목은 기간 · 역할 · 기술 스택(soft 배지 전부, 고른 순서, 간격 8). 맨 아래 24 간격으로 버튼: GitHub `pill-solid`, Demo `pill-outline`, 간격 12

### 7.5 About `/about`

1. Navbar
2. Author Info Box (§6.6) — 이름, 직함, 소개, 소셜
3. Tech Stack (§6.2)
4. Experience Timeline (§6.4)
5. Contact (§6.5, `id="contact"`)
6. Footer

배치 (2026-12-26 M4-07a): navbar 아래 32, 섹션 간격 80(mobile 40). Author Info Box의 이름이 h1이다. Contact는 화면 전체 폭 배경이고 Footer와 바로 이어진다.

데이터가 없을 때 (2026-12-25 M4-00): 프로필이 없으면 `/about`은 404(§7.7). 프로필이 있으면 기술스택·경력이 0개인 섹션만 생략한다.

### 7.6 Search `/search?q=`

Page Info(“Search: {q}”, 결과 개수) + 카드 그리드. 결과 없음 상태 제공.

### 7.7 404

가운데 정렬: Display/hero “404” (gradient-primary) + 설명 + Home 버튼(pill-solid).

---

### 7.8 관리자 화면 (2026-12-28 M4-U0 G2, 개발자 결정)

공개 디자인 원본이 없는 화면이라 §11의 B(규칙 준수)로 검수한다.

- **틀**: 바탕 `--color-admin-canvas`. 왼쪽 사이드바 240, 오른쪽에 바탕에서 10 띄운 본문 판(`--color-surface`, 1px `--color-admin-line`, radius 14). 사이드바와 본문 사이에 구분선을 두지 않는다
- **사이드바**: 위에 로고 마크 + "jblog 관리자". 그룹 이름(13px, `--color-text-muted`) 아래에 아이콘 17 + 메뉴 이름. 맨 위에 그룹 이름 없이 "대시보드"(2027-01-01 M5-04), 그 아래 그룹 5개와 메뉴 구성은 그대로 두고 **항상 모두 펼쳐 둔다**(그룹별로 접는 기능은 없앤다, 처음 결정은 2026-12-27 M4-09c)
- **메뉴 여닫기**: 본문 판 위쪽 줄의 맨 왼쪽 버튼으로 사이드바 전체를 여닫는다. 닫으면 너비 68에 아이콘만 남고(그룹 사이 구분선), 아이콘마다 "그룹 메뉴" 이름(예: "About 기술스택", 그룹이 없는 대시보드는 "대시보드")을 `aria-label`과 마우스 안내로 준다. 768 미만은 가로 메뉴를 그대로 쓰고 이 버튼을 두지 않는다
- **위쪽 줄**: 여닫기 버튼, 현재 위치("블로그 / 글", 대시보드는 "대시보드"), 테마 전환, 계정, 로그아웃(아이콘 버튼)
- **제목 줄**: h1 26px 700 + 짧은 안내 한 줄, 오른쪽에 주 버튼

| 화면 | 배치 |
|---|---|
| 대시보드 | 제목 줄 오른쪽에 [새 글]. 글 수 다섯 칸을 선으로 나눈 한 상자(숫자 26px 700, 좁으면 줄을 바꿈). 아래는 1024 이상 3:2 두 열: 왼쪽 "이어 쓸 글", 오른쪽 "예약 글"과 "공개 사이트 반영". 미만은 한 열. 줄 전체가 편집 화면 링크이고, 오른쪽에 상태 표시나 남은 날짜(`status-warning-text`)를 둔다(2027-01-01 M5-04, 개발자 결정) |
| 글 목록 | 표. 제목 아래에 카테고리, 상태, 발행일, 수정일. 행 작업은 편집 아이콘 + ⋯ 메뉴(미리보기, 발행·비공개로 전환, 삭제) |
| 새 글·글 수정 | 위에 상태·저장 안내와 임시저장·발행 줄. 왼쪽에 제목과 본문 편집기, 오른쪽(본문 판 폭의 약 1/4)에 카드 3개(분류 / 커버와 요약 / 주소와 검색 노출). SEO 칸은 접어 두고, 그 칸에 입력 오류가 있으면 펼친다. 작업본 폐기·비공개로 전환은 ⋯ 메뉴. 작업본이 있으면 "편집 중" 표시와 마지막 저장 시각을 작업 줄에 보이고 따로 안내 바를 두지 않는다. 편집기 보기는 편집·나란히·미리보기 밑줄 탭(2026-12-30 M4-U6 G2, 개발자 결정) |
| 카테고리·기술스택·경력 | 표. 순서 번호 + 위·아래 아이콘 버튼, 편집·삭제 아이콘 |
| 프로젝트 목록 | 카드(최소 폭 330, 자동 열 수). 썸네일 16:9, 상태, 제목, 한 줄 요약, 아래에 순서와 편집·삭제. 썸네일이 없으면 점선 상자 |
| 프로젝트 편집 | 글 수정과 같은 배치. 오른쪽 카드 4개(공개 설정 / 썸네일 / 기간과 링크 / 기술스택) |
| 미디어 | 이미지 탭은 카드(최소 폭 300): 미리보기, 파일 이름, 크기·업로드일, 사용처, 다운로드·주소 복사·삭제 아이콘. 문서 탭은 같은 카드에서 미리보기 대신 문서 아이콘. 제목 줄 오른쪽에 올리기 버튼, 화면 전체가 끌어 놓는 자리. 탭 줄 오른쪽에 "미사용만"과 검색 칸(글 목록과 같은 모양, 1024 미만은 아랫줄 전체 폭). 이미지 미리보기를 누르면 화면을 거의 채우는 큰 창(2026-12-30 M4-U8a G2, 개발자 결정). 큰 창에 사용처 목록(누르면 편집 화면으로 이동)을 두고(1024 이상은 오른쪽 280 폭, 미만은 미리보기 아래, 길면 그 안에서 스크롤) 문서도 같은 창을 연다(2026-12-30 M4-U8f G2, 개발자 결정) |
| 프로필 | 왼쪽에 아바타·기본 정보·소개·소셜 링크 카드, 오른쪽(34%, 최소 288)에 **Home 소개 영역 미리보기**(입력 중인 값을 저장 전에 보여 줌)와 이력서 카드. 저장 버튼은 제목 줄 오른쪽. 미리보기는 §6.1 Hero와 같은 내용을 카드 크기로 줄여 그린다(원 122, 헤드라인 26). 1024 미만은 한 열 |
| 메뉴 설정 | 왼쪽 공개 메뉴, 오른쪽 Home 포트폴리오 섹션·공개 화면 테마(선택지마다 작은 그림) |
| 보안 설정 | 활성 세션 카드, 최근 로그인 기록 표, 모든 기기에서 로그아웃 카드 |

768 미만에서는 두 열이 한 열로 바뀌고 표는 지금처럼 표 안에서만 가로로 스크롤한다.

### 7.9 관리자 로그인 `/admin/login` (2026-12-28 M4-U0 G2, 개발자 결정)

좌우 분할. 로그인 방식(GitHub만)과 안내 문구는 바꾸지 않는다.

- **왼쪽 면**(전체 폭의 약 46%): 배경 `#181A2A`(두 테마 같음). 위에 로고 마크 40 + 글자 "jblog"(§5.1 로고 글꼴 28), 아래에 "개발자 Jason의 기술 블로그"(32px 700, 흰색). 배경에 로고의 j를 크게 잘라 넣고(장식, `aria-hidden`) 커서만 `--color-primary-strong`
- **오른쪽 면**: Light `--color-surface`, Dark `--color-admin-canvas`(2026-12-28 M4-U2 G2, 개발자 결정. Dark `surface`는 왼쪽 면과 같은 `#181A2A`라 두 면이 구분되지 않는다). h1 "관리자 로그인"(30px 700), "허용된 GitHub 계정으로만 로그인할 수 있습니다.", [GitHub로 로그인](높이 54, radius 12, bg `--color-text-strong`, 글자 `--color-bg`)
- **상태**: 오류는 버튼 위에 `status-danger` 상자(`role="alert"`). 로그인 상태 확인 중·이동 중에는 버튼 자리에 안내 글자
- **좁은 화면**: 두 면을 나란히 둘 폭이 안 되면 왼쪽 면이 위(높이 약 260)로 올라가고 아래에 로그인 칸이 온다
- 왼쪽 면의 고정 색(`#181A2A`, 장식 j `#2A2D45`)은 M4-U1에서 토큰으로 만든다(§8-3 hex 금지)

---

## 8. 테마 (Light / Dark) 구현 규칙

1. **기본값** (2026-12-23 M4-T1 G2로 바꿈): 공개 화면은 관리자 설정(라이트 · 다크 · 기기 설정)을 따르고 방문자 저장값을 쓰지 않는다. 기기 설정이면 `prefers-color-scheme`, 알 수 없으면 Light. 관리자 화면만 관리자 저장값 → `prefers-color-scheme` → Light. (처음 규칙: 사용자 저장값(`localStorage.theme`) → `prefers-color-scheme` → Light)
2. **FOUC 방지**: `<head>`의 인라인 스크립트가 렌더 전에 `document.documentElement.dataset.theme`를 설정한다 (Next.js라면 `next-themes` 또는 동등한 처리).
3. **토큰 정의**:
   ```css
   :root, [data-theme="light"] { --color-bg:#FFFFFF; --color-surface:#FFFFFF; --color-border:#E8E8EA; --color-text-strong:#181A2A; --color-text-body:#3B3C4A; /* … §3.3 */ }
   [data-theme="dark"]         { --color-bg:#181A2A; --color-surface:#181A2A; --color-border:#242535; --color-text-strong:#FFFFFF;  --color-text-body:#BABABF; /* … */ }
   ```
   컴포넌트에는 시맨틱 토큰만 쓴다. Hex 하드코딩은 금지한다.
4. **전환 애니메이션**: `background-color, color, border-color` 200ms ease. `prefers-reduced-motion`이면 생략한다.
5. **에셋**: 로고는 Light/Dark 2종이거나 `currentColor` SVG. 기술 스택/소셜 아이콘은 `currentColor`. 코드 하이라이트 테마도 2종 (Light: github-light, Dark: github-dark-dimmed 계열).
6. `color-scheme: light dark`를 선언해 스크롤바와 폼 컨트롤도 테마를 따르게 한다.

---

## 9. 접근성 & 품질 기준

- 색 대비 WCAG AA: 모든 텍스트 4.5:1 이상 (큰 텍스트 3:1). 날짜·작성자 같은 메타 텍스트도 정보를 전달하므로 예외가 아니다.
  - **결정**: Light 모드의 `--color-text-muted`를 원본 `#97989F`(on `#FFFFFF` ≈2.9:1, 미달)에서 **`#696A75`(≈5.4:1)** 로 바꾼다. §11 디자인 검수에서 허용 차이로 취급한다.
  - Dark 모드는 원본 `#97989F` on `#181A2A`(≈5.9:1)로 기준을 충족하므로 그대로 둔다.
  - **placeholder도 텍스트이므로 대비 기준(4.5:1) 대상이다.** 원본 Light 검색 placeholder `#A1A1AA` on `#F4F4F5`는 ≈2.3:1로 미달이라 **`#696A75`(≈4.9:1)** 로 바꾼다. Dark는 `#97989F` on `#242535`(≈5.3:1)로 충족한다. `aria-label`은 접근 가능한 이름을 위한 것이며 시각적 대비 요구를 대신하지 않는다.
  - **강조색 글자 대비 (2026-11-22 개발자 결정, M1-08)**: 원본 `#4B6BFB`는 흰 글자를 올리면 4.38:1, 흰 배경 위 글자로 4.38:1, Dark 배경 위 글자로 3.93:1로 미달이다. 그래서 `#4B6BFB`(`--color-primary`)는 **글자가 아닌 용도**(테두리·포커스 링·토글 트랙·큰 장식, 비텍스트 기준 3:1)에만 쓰고, 채운 배경 위 흰 글자는 `--color-primary-strong`(`#4361EE`), 강조색 글자는 `--color-primary-text`(Light `#4361EE` / Dark `#7B93FF`)를 쓴다.
  - 원본 대비 색상 변경은 이 네 가지(메타 텍스트, placeholder, 강조색 글자·채운 배경, Light 그라디언트 글자 stop — §3.4, 2026-12-25 M4-00)뿐이다.
- 그라디언트 텍스트는 Display 사이즈(≥24px 굵게, 기준 3:1)로만 쓴다. Light 테마는 각 stop이 배경 위 3:1 이상인 진한 값을 쓰고(§3.4, 2026-12-25 M4-00, #31), Dark는 원본 추정값 그대로다. 각 stop의 Light·Dark 대비를 시험한다(M4-04).
- 포커스 링: `outline: 2px solid var(--color-primary); outline-offset: 2px` (모든 인터랙티브 요소).
- 테마 토글: `role="switch"`, `aria-checked`, `aria-label="다크 모드 전환"`.
- 이미지: 모든 썸네일에 `alt`. 장식 이미지는 `alt=""`.
- 성능: 썸네일은 `next/image` 등으로 반응형 srcset + lazy-load. 폰트는 `font-display: swap`, 필요한 weight만 subset.

---

## 10. 미확정 항목 – 후속 확인 필요

Figma MCP 호출 한도(Starter 플랜) 때문에 다음 값은 추정치다. 구현 착수 전 Figma Dev Mode 또는 MCP 재호출로 확정한다.

| # | 항목 | 확인할 노드 | 현재 처리 |
|---|---|---|---|
| 1 | 포트폴리오 폰트 패밀리/사이즈 | `CoblNV…` `19:109`, `19:110`, `19:105`, `19:107` | Poppins 추정 |
| 2 | 그라디언트 3종 stop 값 | 포트폴리오 변수 `Orange/Blue/Primary Gradient` | §3.4 추정값 |
| 3 | 프로젝트 카드 radius/정보바 패딩 | `19:102` | 12 / 12·16 추정 |
| 4 | CTA 버튼 크기/보더 두께 | `19:99` | h52, border 2 추정 |
| 5 | Dark navbar (메뉴 색, 검색 bg, 토글 상태) | 블로그 `2147:4046` | §3.3 추정값 |
| 6 | Light footer 배경/링크 색 | 블로그 `2101:21809` | `#F6F6F7` / `#3B3C4A` 추정 |
| 7 | Page Info / Breadcrumb 상세 | 블로그 `2101:21310` | §5.7 |
| 8 | Outline 버튼 보더 색 | 블로그 `2147:4287` | `--color-border-strong` 추정 |
| 9 | Dark 본문 텍스트 색 | 블로그 Single Post Dark `2143:5373` | `#BABABF` 추정 |

---

## 11. 구현 후 디자인 검수 (원본 대비 차이 수정 프로세스)

구현이 끝나면 아래 절차로 원본과 비교하고 차이를 수정한다. 결과는 작업별 기록(`docs/work/<마일스톤>/tasks/<작업ID>.md`의 인계 노트)과 마일스톤 결과(`docs/work/<마일스톤>/report.md`)에 남긴다 ([협업 아키텍처 §9](../plan/05_collaboration_architecture.md#9-정보-전달-방식)). 실행은 Test Agent, 차이 수정은 Frontend Agent가 맡는다.

1. **스크린샷 캡처**: Playwright로 각 페이지를 1920 / 1440 / 1024 / 768 / 375 폭, Light/Dark로 캡처한다.
2. **원본 비교**
   - 블로그 유래 페이지: 1920 Light/Dark 캡처 ↔ `references/blog-*.png` (또는 Figma `get_screenshot` 재추출)
   - 포트폴리오 유래 섹션: 1440 Dark 캡처 ↔ `references/portfolio-home.png`
   - 오버레이 diff(`pixelmatch` 등)로 차이 영역을 시각화한다.
3. **체크리스트** (컴포넌트별 ✅/❌)
   - [ ] 색상: 배경/텍스트/보더가 §3.3 토큰과 일치 (DevTools computed 값 확인)
   - [ ] 폰트: family / weight / size / line-height가 §3.5와 일치
   - [ ] 간격: 컨테이너 1216, 카드 392×488, gap 20, 섹션 간격 80, 패딩 16/8/40/48/64
   - [ ] Radius 6/12, shadow-md
   - [ ] 레이아웃: 요소 순서, 정렬, 줄바꿈 위치
   - [ ] 반응형: 브레이크포인트별 열 수와 타이포 축소, 가로 스크롤 없음
   - [ ] 테마: 토글 동작, 새로고침 시 유지, FOUC 없음, 모든 컴포넌트 Dark 대응
4. **검수 기준은 대상에 따라 둘로 나눈다.** 이 프로젝트는 두 템플릿을 재구성하므로, 원본 페이지와 통째로 픽셀 비교할 수 없다.

   | 대상 | 예시 | 기준 |
   |---|---|---|
   | **A. 원본에 그대로 있는 컴포넌트** | Navbar, PostCardGrid, FeaturedHeroCard, PostCardOverlay, Article 본문, AuthorInfoBox, Footer, ProfileHero(문구 제외), TechLogoRow, ExperienceItem | 같은 뷰포트(1920 또는 1440)에서 **컴포넌트 단위로 잘라** Figma 원본과 비교. 위치/크기 **±2px**, 색상 정확히 일치. 폰트 렌더링 차이는 제외 |
   | **B. 재구성·변경한 부분** | Home 섹션 조합, `/projects` 3열, ProjectCard 정보 바 확장, Hero 보조 링크, 카테고리/태그 칩, 코드블록, TOC, 관리자 화면 | 픽셀 비교 대신 **규칙 준수** 확인: 사용한 색·폰트·간격·radius가 모두 §3 토큰인지, 섹션 간격(80)·그리드 gap·컨테이너 폭이 §4를 따르는지. 확인 후 승인한 스크린샷을 **기준 이미지**로 확정하고, 이후 변경은 시각 회귀(Playwright)로 검사 |
   | **의도된 차이 목록** | Light `--color-text-muted` `#97989F`→`#696A75`, Light 검색 placeholder `#A1A1AA`→`#696A75`, 강조색 채운 배경·글자 `#4B6BFB`→`#4361EE`(Dark 글자 `#7B93FF`, §9), Hero CTA 문구, ProjectCard 정보 바 확장, 광고 영역 제거, 공개 Navbar의 Theme Toggle 제거(2026-12-23), Light 그라디언트 글자의 진한 stop(§3.4, 값은 M4-04, 2026-12-25), 데이터가 없을 때 Home·About 섹션 생략(§7.1·§7.5, 2026-12-25), Navbar·Footer 로고 마크 추가(§5.1, 2026-12-25), 포트폴리오 컴포넌트의 원본과 다른 값(아래 표, 2026-12-28) | 차이로 보고하지 않는다. 목록에 없는 차이만 수정 대상이다 |

   **포트폴리오 컴포넌트의 의도된 차이** (2026-12-28 M4-11 G2, 개발자 결정: 기획서 값을 유지한다). 원본 값은 참고 스크린샷에서 잰 근삿값이다.

   | 항목 | 기획서(구현) | 원본 |
   |---|---|---|
   | 페이지 배경, 소개문·Eyebrow 글자, 경력 기간·설명 글자, 기술 로고 색 | 블로그와 같은 §3.3 토큰 | 포트폴리오 템플릿 전용 색 |
   | Hero 강조 단어 그라디언트의 오른쪽 끝 색 | `#B348D8`(§3.4) | 약 `#9B34FE` |
   | 아바타 원 지름, 그라디언트 방향 | 200, 90deg | 약 213, 대각선 약 135deg |
   | 아바타 원 ↔ 헤드라인 | 40 | 약 52 |
   | 아바타·CTA 묶음·Eyebrow 가로 위치 | 가운데 | 왼쪽으로 약 6·14·6 치우침 |
   | Eyebrow 폭(자간) | 약 224 | 약 206 |
   | 경력 섹션 제목, 경력 항목 제목 크기 | 32, 20 | 약 36, 약 22 |
   | 경력 항목 왼쪽 끝 ↔ 제목 글자 | 36(로고 24 + 간격 12) | 약 51 |
   | 경력 항목 제목행 ↔ 설명 | 16 | 5~6 더 큼 |
   | 경력 목록 폭 | 810 | 약 800 |

5. **수정 → 재캡처 → 재비교**를 A는 허용 오차 이내가 될 때까지, B는 규칙 위반이 없을 때까지 반복한다.
6. **시각 회귀 운용** (2026-11-24 개발자 승인, M1-05·M1 report §9). 운용 절차는 [협업 §4.3-a](../plan/05_collaboration_architecture.md#43-a-테스트-환경-책임-c16)를 따른다.
   - **실행 환경**: 고정 컨테이너(`scripts/visual/`)에서 실행한다.
     - Playwright 공식 이미지를 태그와 digest로 고정한다.
     - Node 버전은 `.nvmrc`를 따른다.
     - 플랫폼은 **linux/amd64**로, CI 러너와 같다.
   - **명령**: `pnpm test:visual`(비교), `pnpm test:visual:update`(기준 이미지 갱신)
     - **CI에서 기준 이미지 만들기** (2026-12-07 개발자 결정, M3-13b0): 로컬에서 시각 회귀를 돌리지 않으므로 GitHub Actions의 수동 실행 작업 "시각 회귀 기준 이미지 생성"(`.github/workflows/visual-baseline.yml`)을 쓴다. 브랜치를 고르고 `grep`(대상 테스트 이름)·`mode`(`missing` 없는 것만 / `all` 전체)를 넣어 실행 → 아티팩트 `visual-baseline-<run_id>`를 받아 저장소 루트에 풀어 커밋한다(커밋은 사람이). 기존 기준 이미지를 비교하다 실패하면 아무것도 내보내지 않으므로 `grep`으로 대상을 좁힌다. 아티팩트는 Merge 뒤 지운다
   - **허용 오차**: `threshold: 0`, `maxDiffPixels: 15`(`frontend/playwright.config.ts`)
     - 근거: 로컬 amd64 에뮬레이션과 CI 네이티브 실행 사이에 안티앨리어싱 차이가 최대 12픽셀 났다(CI run 45028268322).
     - 이 값에서도 시험용 변경은 검출된다. 가장 작은 변경이 245픽셀 차이였다.
     - 값을 바꾸면 이 항목을 고친다.
   - **고정할 것**:
     - 저작권 연도처럼 날짜에 따라 바뀌는 부분은 마스크로 가린다.
     - 전환 애니메이션은 끝날 때까지 기다린 뒤 캡처한다.

> **M1 한시 대체 비교** (2026-11-22 개발자 결정, M1 계획 G1): Figma MCP 한도로 원본 재추출이 안 되는 동안 A 대상은 로컬 참고 스크린샷(`references/`, 원본 1920px의 축소본)과 비교한다. 캡처를 참고 스크린샷 폭으로 축소해 같은 영역을 비교하고, 위치·크기는 축소 이미지 기준 ±2px, 색은 채널별 ±3 이내로 판정한다. 판정할 수 없는 항목은 "원본 확인 불가"로 기록한다. Figma 접근이 되면 위 4번의 A 기준(±2px)으로 다시 비교한다 (Issue #27).

---

## 12. 컴포넌트 목록 (구현 체크리스트)

| 분류 | 컴포넌트 | 출처 | 우선순위 |
|---|---|---|---|
| Atom | Badge(solid/soft), Button(primary/outline/icon/pill-solid/pill-outline), Avatar, Input, SearchInput, ThemeToggle, Icon | 블로그 + 포트폴리오 | P0 |
| Molecule | AuthorMeta, PostCardGrid, PostCardOverlay, ProjectCard, ExperienceItem, TechLogoRow, Newsletter/ContactCard, Breadcrumb | 혼합 | P0 |
| Organism | Navbar(+MobileMenu), Footer, FeaturedHeroCard, PostGrid, ProfileHero, ExperienceSection, ContactSection, AuthorInfoBox, Article(본문 렌더러), TOC | 혼합 | P0~P1 |
| Template | HomePage, BlogListPage, PostDetailPage, ProjectsPage, AboutPage, SearchPage, NotFound | — | P0~P1 |
