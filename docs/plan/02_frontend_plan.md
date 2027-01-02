# jblog 프론트엔드 기획서

> 버전 v0.7.29 · 작성일 2026-11-20 · 개정 2027-01-01: §6·§9 글별 공유 이미지의 모양(시안 A)·주소·없는 글자 처리, About `Person` 항목(M5-05 G2, 개발자 결정) · 개정 2027-01-01: §7.2 대시보드 구성과 순서 규칙(M5-04, 시안 A 개발자 결정) · 개정 2027-01-01: §9 화면 보안 헤더의 적용 범위(M5-03) · 개정 2027-01-01: §5.1-a 글꼴을 미리 받지 않음(M5-02 G2, 개발자 결정), §8 첫 화면의 그림만 먼저 받음(M5-02) · 개정 2027-01-01: §5.1-a Pretendard도 글자 범위별 조각으로 나눔(M5-01, #30) · 개정 2027-01-01: §6·§9 글별 공유 이미지는 커버 없는 글만, §7.2 관리자 첫 화면은 대시보드, §9 화면 보안 헤더(M5-00 G1·G2, 개발자 결정) · 개정 2026-12-31: §10 M5 시험은 스위치 없이 조회수·좋아요가 화면에 없음을 확인(M4-12 G2, 개발자 결정) · 개정 2026-12-31: §2·§5.1-a 글꼴을 빌드 때 Google에서 받지 않고 저장소에 넣은 파일로 씀(FIX-115 G2, 개발자 결정) · 개정 2026-12-30: §7.2 프로필 미리보기 세부(M4-U8b) · 개정 2026-12-30: §7.2 미디어 사용처 보기 세부(M4-U8f) · 개정 2026-12-30: §7.2 미디어 검색 세부, 영상 보류(M4-U8d, 개발자 결정) · 개정 2026-12-30: §7.2 미디어 상세에서 사용처 보기(M4-U8f G2, 개발자 결정) · 개정 2026-12-30: §7.2 미디어 화면에서 직접 올리기·다운로드·크게 보기, 영상(M4-U8a G2, 개발자 결정) · 개정 2026-12-30: §7.3 편집기 보기 이름을 편집·나란히·미리보기로, 발행 글의 작업본 안내 바를 상태 표시와 저장 시각으로 바꿈(M4-U6 G2, 개발자 결정) · 개정 2026-12-28: §7.1 로그인 화면 좌우 분할, §7.2 관리자 화면 UI 개선(메뉴 전체 여닫기, 그룹별 접기 제거, ⋯ 메뉴, 프로젝트·미디어 카드, 프로필 미리보기)(M4-U0 G2, 개발자 결정) · 개정 2026-12-27: §9 링크 공유용 기본 이미지·설명을 M5에서 당김(FEAT-273 G2, 개발자 결정) · 개정 2026-12-27: §7.2 관리자 메뉴를 그룹으로 묶어 접고 펼침, 기술스택 화면을 About용·프로젝트용으로 나눔(M4-09c G2, 개발자 결정) · 개정 2026-12-27: §5.3 본문 표는 상자 안에서 가로 스크롤, 칸 안은 단어 단위 줄바꿈(FIX-266 G2, 개발자 결정) · 개정 2026-12-26: §4 Footer·글 하단 작성자 소개는 프로필 조회가 실패하면 그 부분만 생략, Footer 소개는 `intro`(M4-07b G2, 개발자 결정) · 개정 2026-12-26: §6.5 About 경력 설명은 줄이지 않고 전부 보여 준다, 기술 로고는 전체(M4-07a G2, 개발자 결정) · 개정 2026-12-26: §6.4 프로젝트 상세의 기간 표시·정보 패널·빈 값 규칙(M4-06b G2, 개발자 결정) · 개정 2026-12-26: §6.4 기술 필터 칩은 카드에 보이는 기술만, 주소·없는 기술 404(M4-06a G2, 개발자 결정) · 개정 2026-12-26: §6.1 Home 포트폴리오 데이터 조회 실패는 오류, Featured 프로젝트는 앞 4개(M4-05c) · 개정 2026-12-25: Home 포트폴리오 섹션을 관리자가 섹션별로 켜고 끈다(처음은 꺼짐) — §4, §6.1, §7.2 메뉴 설정 화면(M4-05a G2, 개발자 결정, 백엔드 v0.5.5 §5.1-d) · 개정 2026-12-25: §9 브라우저 탭 아이콘(`icon.svg`·`favicon.ico`·`apple-icon.png`), 로고 마크 `LogoMark`(FEAT-233 G2, 개발자 결정, UI §5.1) · 개정 2026-12-25: 포트폴리오 데이터가 없을 때 그 섹션을 그리지 않는다 — §6.1 Hero·기술 행·Featured Projects 생략과 h1 규칙, Featured Projects가 없으면 Hero "프로젝트 보기"는 `/projects`, §6.3 작성자 소개 생략, §6.4 빈 상태·이전 slug 404, §6.5 프로필 없으면 404 · §7.2 프로젝트·경력·기술스택 정렬은 위·아래 버튼(`dnd-kit` 제거)·프로젝트 slug 변경 확인 · §3 그라디언트 Light 전용 stop(M4-00 G2, M4 계획 §6 G1 결정 1·3·4·6, 개발자 결정) · 개정 2026-12-23: §5.1-b 사용 가능한 버튼은 손가락 커서(전역), §7.3 수동 임시저장 결과 토스트(FIX-222 G2, 개발자 결정) · 개정 2026-12-23: §5.3 문단 안 줄바꿈 한 번을 `<br>`로 그린다 — `remark-breaks`를 커스텀 remark 플러그인 뒤·`remark-rehype` 앞에 둔다(FIX-218 G2, 개발자 결정) · 개정 2026-12-23: 공개 화면 테마를 관리자가 정한다 — 공개 Navbar 전환 버튼 제거, §4 `site-settings` 레이아웃 fetch, §5.2, §7.2 메뉴 설정 화면에 테마 선택, §8 테마 적용 규칙(공개·관리자 분리) (M4-T1 G2, 개발자 결정, 백엔드 v0.5.1 §5.1-d) · 개정 2026-12-11: 운영 배포 대응 — §4 경로 라우팅 표(운영 = Ingress·Cloudflare), 읽기 전용 실행과 캐시 저장 위치, 헬스 경로 `/healthz`, §5.3 `/uploads` 제공 주체, §11 컨테이너(UID 10001·`HOME=/tmp`·HEALTHCHECK 없음·빌드 인자), §12 FE-14 (M-Deploy 1차 MD1-00 G2, 개요 v0.16 D6·§6-a) · 개정 2026-12-08: §5.2·§7.2 Home 메뉴도 켜고 끄기 — 로고는 Home을 꺼도 `/` 링크 유지(M3-19b G2, 개발자 결정, 백엔드 v0.4.1 §5.1-c) · 개정 2026-12-07: 카테고리 관리·활성과 공개 메인메뉴 활성 — §4 레이아웃 fetch `site-menus` 태그, §5.2 Navbar·Footer 메뉴 활성, §6.2 비활성 카테고리, §7.2 카테고리·메뉴 설정 화면, §7.3 에디터의 비활성 카테고리 표시(M3-16 G2, 개발자 결정, 백엔드 v0.4.0 §5.1-a~c) · 개정 2026-12-06: §6.2 Blog 목록 상단 Overlay 카드는 Featured 글이 있을 때만 — 없으면 최신 글로 대신하지 않고 카드를 생략(M3-12d G2, 개발자 결정) · 개정 2026-12-05: §7.3 충돌 확인창의 비교는 `diff`(jsdiff) 줄 단위로 계산하고 관리자 에디터에서만 불러온다(M3-12b G2, 개발자 결정) · 개정 2026-12-04: §7.3 업로드 중 표시 — placeholder `![업로드 중...](uploading-<n>)`(번호는 본문에 남은 표시와 겹치지 않게), 렌더러는 이 주소의 이미지를 요청하지 않고 "업로드 중…" 상자로 그린다(M3-12a Codex r1 G2, 개발자 결정) · 개정 2026-12-03: §5.3 Markdown 확장 문법(이미지 폭·정렬 `{width=… align=…}`, 갤러리 `:::gallery`) · §7.3 도구 모음 [이미지 배치]·[갤러리], 이미지 선택 창(내 컴퓨터에서 = 자동 업로드 / 업로드한 이미지에서 고르기, 커버·본문 공용) · §7.2 미디어 화면을 M4에서 M3로 당김(M3-11b·M3-12 분할 G2, 개발자 결정) · 개정 2026-12-02: §7.1 refresh 조정 — 잠금을 기다려 얻은 탭은 알림이 없어도 refresh 전에 `GET /api/auth/me`로 쿠키가 이미 갱신됐는지 확인(알림 지연 시 새 refresh 쿠키로 회전이 두 번 일어나는 문제, M3-10 Codex r1 G2, 개발자 결정) · 개정 2026-11-29: §7.3 비공개 전환 확인창(작업본 합침·폐기 선택, M2-12 G2, 개발자 결정) · 개정 2026-11-27: §6.2 목록 로딩 UI — `loading.tsx` 대신 필터 전환 중 그리드 스켈레톤(M2-07 G2, 개발자 결정) · 개정 2026-11-26: §5.3·§8 `/uploads` 이미지는 일반 `<img>` + 서버 WebP(M2-05 G2, 개발자 결정) · 개정 2026-11-24: §4 빌드와 데이터 — 빌드는 API 무의존, 상세 사전 생성 제거(M2 G1 결정 6, 개발자 승인) · 개정 2026-11-21: 디렉터리 구조를 기능별(`features/`)로 전환 (§3, 개요 D26), `revalidateTag` 시그니처 확인 완료 (§4, 개요 Q5)
> 스택: **Next.js (App Router) + React + TypeScript + Tailwind CSS v4**
> 화면/토큰/컴포넌트 스펙의 기준: [UI 디자인 기획서](../ui_design/ui_design_spec.md) · API 계약: [백엔드 기획서 §4](./01_backend_plan.md#4-api-명세)

---

## 1. 역할과 범위

| 영역 | 내용 |
|---|---|
| 공개 사이트 | Home, Blog 목록/상세, Projects 목록/상세, About, Search, 404. SEO와 성능 최우선 |
| 관리자 (`/admin`) | 로그인, 대시보드, 글/프로젝트/경력/기술스택/카테고리/프로필 관리, Markdown 에디터, 미디어 |
| 공통 | Light/Dark 테마, 반응형(4단계), Markdown 렌더링, 조회수·좋아요 UI (M6, 기능 스위치 `FEATURE_REACTIONS`) |

---

## 2. 기술 스택 상세

| 용도 | 라이브러리 | 비고 |
|---|---|---|
| 프레임워크 | Next.js (App Router, React Server Components) | `output: "standalone"` (Docker용) |
| 스타일 | Tailwind CSS v4 | `@theme`에 디자인 토큰 등록, 다크모드는 `@custom-variant dark ([data-theme=dark] &)` |
| 유틸 | `clsx` + `tailwind-merge` (`cn()`), `class-variance-authority` | 컴포넌트 variant 정의 |
| 테마 | `next-themes` (`attribute="data-theme"`) | |
| 폰트 | `next/font/local`, 저장소에 넣은 파일(`frontend/src/assets/fonts`, 2026-12-31 G2, #115): Work Sans(400·500·600·700), Source Serif 4(400·400 italic, =Source Serif Pro 후속), Plus Jakarta Sans(400·600·700·800), Poppins(400·500·600·700), JetBrains Mono(400), **Noto Serif KR(400·700, 글 상세 본문 한글)** / 한글 산세리프: Pretendard Variable(`next/font/local`, woff2) | 필요한 weight만 로드. Noto Serif KR은 글/프로젝트 상세 페이지에서만 로드 (§5.1-a) |
| 아이콘 | `lucide-react` (UI), `simple-icons` (기술스택/브랜드 로고) | 모두 `currentColor` |
| 관리자 UI | shadcn/ui (Button, Input, Dialog, Table, Select, Toast(sonner), Tabs, DropdownMenu) | 관리자 전용. 공개 사이트는 디자인 기획서 기반 자체 컴포넌트 |
| 서버 상태 | TanStack Query (관리자, 좋아요/조회수 클라이언트 부분) | 공개 페이지 데이터는 RSC `fetch` |
| 폼 | React Hook Form + Zod (+ `@hookform/resolvers`) | |
| API 타입 | `openapi-typescript` + `openapi-fetch` | `backend/openapi.json`에서 생성한 `frontend/src/generated/api-types.ts` (수동 수정 금지). 타입 안전한 fetch 클라이언트 |
| Markdown | `unified`, `remark-parse`, `remark-gfm`, `remark-rehype`, `rehype-slug`, `rehype-autolink-headings`, `@shikijs/rehype`(듀얼 테마), `rehype-sanitize`, `rehype-react` | `frontend/src/lib/markdown` (공개 페이지·에디터 프리뷰가 함께 쓰는 프론트엔드 내부 모듈) |
| 에디터 | `@uiw/react-codemirror` + `@codemirror/lang-markdown` | |
| 날짜 | `date-fns` (+ `ko` locale) | |
| 테스트 | Vitest, @testing-library/react, MSW(API 모킹), Playwright | |

---

## 3. 디렉터리 구조

```
frontend/src/                         # frontend/ 루트에는 public/, e2e/, package.json, next.config.ts 등
├── app/
│   ├── (site)/                       # 공개 사이트 레이아웃 그룹 (Navbar + Footer)
│   │   ├── layout.tsx
│   │   ├── page.tsx                  # Home
│   │   ├── blog/
│   │   │   ├── page.tsx              # 목록 (?category, ?tag, ?page)
│   │   │   └── [slug]/page.tsx       # 상세
│   │   ├── projects/
│   │   │   ├── page.tsx
│   │   │   └── [slug]/page.tsx
│   │   ├── about/page.tsx
│   │   └── search/page.tsx
│   ├── admin/
│   │   ├── login/page.tsx
│   │   └── (protected)/              # AdminShell (사이드바) + 인증 확인
│   │       ├── layout.tsx
│   │       ├── page.tsx              # 대시보드
│   │       ├── posts/ (page, new, [id]/edit)
│   │       ├── projects/ ...
│   │       ├── experiences/ ...
│   │       ├── tech-stacks/ ...
│   │       ├── categories/ ...
│   │       ├── media/page.tsx
│   │       ├── profile/page.tsx
│   │       └── preview/[id]/page.tsx # 드래프트 미리보기
│   ├── internal/revalidate/route.ts  # 백엔드 webhook 수신 (운영: Cloudflare가 /internal 외부 차단, 개요 §6-a)
│   ├── feed.xml/route.ts             # RSS
│   ├── sitemap.ts · robots.ts
│   ├── not-found.tsx · error.tsx
│   ├── layout.tsx                    # <html>, ThemeProvider, 폰트
│   └── globals.css                   # Tailwind + 토큰
├── features/                         # 기능(도메인)별 폴더. 기능 하나의 화면·훅·fetch·스키마를 한곳에 둔다 (개요 D26)
│   ├── posts/
│   │   ├── components/               # PostCardGrid, PostCardOverlay, FeaturedHeroCard, AuthorMeta, PostGrid, LoadMoreGrid, CategoryChips, Toc
│   │   ├── admin/                    # 글·카테고리 관리 화면 조각: PostTable, PostForm, MarkdownEditor, PublishPanel, ConflictDialog
│   │   ├── hooks/                    # useAdminPosts, useDraftAutosave
│   │   ├── api.ts                    # 서버용 fetch 함수 (lib/api/server.ts + 캐시 태그 posts·post:<slug>)
│   │   └── schemas.ts                # Zod 폼 스키마
│   ├── reactions/                    # LikeButton, ViewTracker, useLike (FEATURE_REACTIONS)
│   ├── projects/                     # ProjectCard (+ admin/, hooks/, api.ts, schemas.ts)
│   ├── profile/                      # ProfileHero, TechLogoRow, ExperienceItem, ContactSection, AuthorInfoBox (+ admin/: 프로필·경력·기술스택 편집)
│   ├── media/                        # 관리자 미디어 라이브러리
│   └── search/                       # 검색 결과 목록
├── components/                       # 여러 기능이 함께 쓰는 것만 둔다
│   ├── ui/                           # Atom: Badge, Button, Avatar, Input, ThemeToggle, Icon
│   ├── layout/                       # Navbar, MobileMenu, SearchBox, Footer, PageInfo, Container, Section
│   ├── markdown/                     # MarkdownRenderer, CodeBlock(복사 버튼), Callout, MdImage
│   ├── protection/                   # CopyGuard (공개 사이트 복사 방지)
│   └── admin/                        # AdminShell, DataTable, ImageUploader, TagInput, SortableList (관리자 공용 UI)
├── lib/
│   ├── api/
│   │   ├── server.ts                 # RSC용: API_INTERNAL_URL + next: { tags } (+ /internal/* 원문 조회 시 X-Internal-Key)
│   │   └── client.ts                 # 브라우저용: /api + credentials + X-Requested-With 헤더 + 401 시 refresh 재시도
│   ├── markdown/                     # remark/rehype 파이프라인 (§5.3)
│   ├── seo.ts                        # generateMetadata 헬퍼
│   ├── env.ts                        # 환경변수 스키마 검증, process.env를 읽는 유일한 곳 (개요 §6-b)
│   └── format.ts                     # 날짜, 읽는시간
├── generated/                        # api-types.ts (backend/openapi.json에서 생성, 수동 수정 금지)
└── middleware.ts                     # /admin/** 진입 시 jb_at JWT 검증(jose), 실패 시 /admin/login?next=

# frontend/next.config.ts: rewrites(/api → localhost:4000, dev), images.remotePatterns
```

**계층 규칙 (개요 D26)** — 의존은 위에서 아래로만 흐른다. 아래 규칙은 ESLint로 오류 처리한다 (M0-02).

| 계층 | import할 수 있는 것 | 하지 않는 것 |
|---|---|---|
| `app/` (라우트) | `features/*`, `components/*`, `lib/*`, `generated/` | 비즈니스 로직 작성. `page.tsx`는 데이터를 가져와 기능 컴포넌트에 넘기는 조립만 한다 |
| `features/<기능>/` | 같은 기능 내부, `components/*`, `lib/*`, `generated/` | **다른 기능 import 금지.** 두 기능이 한 화면에 필요하면 `app/`에서 조립한다 (예: 글 상세 = `posts` + `reactions` + `profile`의 AuthorInfoBox) |
| `components/`, `lib/` | `components/*`, `lib/*`, `generated/` | `features/*`·`app/` import 금지 |

- **배럴 파일(`index.ts`)을 두지 않는다.** 서버 컴포넌트와 `'use client'` 컴포넌트를 한 파일에서 다시 내보내면 클라이언트 번들에 서버 코드가 섞이거나 트리 셰이킹이 깨질 수 있다. 파일 경로로 직접 import한다.
- 처음엔 한 기능에서만 쓰던 것을 두 번째 기능이 필요로 하면, 다른 기능에서 가져오지 않고 `components/`·`lib/`로 옮긴다.
- 관리자 화면 조각은 `features/<기능>/admin/`에 둔다. 공개 화면과 같은 기능의 fetch·스키마를 함께 쓰기 위해서다. 관리자 전용 공용 UI(shadcn/ui 기반)는 `components/admin/`.
- 기능 폴더의 하위 구성(`components/`·`admin/`·`hooks/`·`api.ts`·`schemas.ts`)은 필요한 것만 만든다.

---

## 4. 라우팅 & 렌더링 전략

| 경로 | 렌더링 | 캐시 / 무효화 | 데이터 |
|---|---|---|---|
| `/` | RSC + ISR | tags `posts`, `projects`, `profile`, `tech-stacks` | profile, tech-stacks(home), projects(featured), posts(featured 1 + latest 6) |
| `/blog` | RSC + ISR | tag `posts` | `searchParams.category / tag / page` → posts. **Load More**는 클라이언트 컴포넌트가 다음 페이지를 추가 fetch |
| `/blog/[slug]` | RSC, 요청 시 렌더 + 데이터 캐시. `generateStaticParams`를 두지 않는다. 요청마다 렌더하고 반복 계산은 fetch 데이터 캐시(`revalidate: 3600` + 태그)가 막는다 (아래 "빌드와 데이터", 2026-11-28 M2-08 정정: `(site)` 레이아웃이 요청 시 데이터를 쓰므로 빈 `generateStaticParams`의 "첫 요청 때 정적 생성"은 동작하지 않는다) | tags `posts`, `post:<slug>` | 내부 API `/internal/posts/:slug` **한 번 호출**로 메타+원문+이전/다음+관련 글을 같은 버전으로 받음. `redirectTo`가 오면 `permanentRedirect()`. **조회수/좋아요는 클라이언트 아일랜드** (`FEATURE_REACTIONS` 켜졌을 때만) |
| `/projects`, `/projects/[slug]` | RSC + ISR | tags `projects`, `project:<slug>`, `tech-stacks` | 상세는 `/internal/projects/:slug` 한 번 호출 |
| `/about` | RSC + ISR | tags `profile`, `experiences`, `tech-stacks` | |
| `/search` | 동적 SSR (`no-store`) | — | `?q` |
| `/admin/**` | 클라이언트 렌더링 (CSR) | `no-store` | TanStack Query |
| `/feed.xml` | Route Handler + ISR | tag `posts` | |
| `/sitemap.xml` | Route Handler + ISR | tags `posts`, `projects` | 글과 프로젝트 URL 모두 포함 |

- **공개 메인메뉴 활성** (2026-12-07 M3-16): `(site)` 레이아웃이 `GET /api/site-menus`를 tag `site-menus`로 받아 Navbar·모바일 메뉴·Footer Quick Link에 넘긴다(모든 공개 페이지). 조회가 실패하면 오류 페이지 대신 **모든 메뉴를 보인다** — 메뉴 숨김은 부가 기능이라 사이트 전체를 오류로 만들지 않는다(위 "조회 실패는 오류" 원칙의 예외)
- **공개 화면 테마** (2026-12-23 M4-T1): `(site)` 레이아웃이 `GET /api/site-settings`를 tag `site-settings`로 받아 공개 화면 테마를 정한다(§8). 조회가 실패하면 오류 페이지 대신 `SYSTEM`(방문자 기기 설정)으로 그린다 — 메뉴와 같은 예외
- **Footer 소개·연락처와 글 하단 작성자 소개** (2026-12-26 M4-07b G2, 개발자 결정): `(site)` 레이아웃과 글 상세가 `GET /api/profile`을 tag `profile`로 받는다. 프로필이 없거나 **조회가 실패하면 그 부분만 생략**한다 — 메뉴·테마와 같은 예외. `/about`과 Home 프로필 섹션은 조회 실패가 오류 그대로다. Footer 소개는 `intro`, 연락처는 `email`과 첫 번째 GitHub 링크다
- **Home 포트폴리오 섹션 표시** (2026-12-25 M4-05a): Home이 같은 `GET /api/site-settings`(tag `site-settings`)의 `showHomeProfile`·`showHomeTechStacks`·`showHomeProjects`를 쓴다. 조회가 실패하거나 필드가 없으면 꺼짐으로 본다(초기값과 같음)

**빌드와 데이터 (2026-11-24 개발자 결정, M2 계획 G1 결정 6)**
- 빌드는 API에 의존하지 않는다. 일반 빌드와 Docker 빌드는 백엔드 없이 돈다. 그래서 데이터 페이지는 빌드 때 사전 생성하지 않는다.
  - 데이터 페이지는 요청 시 렌더한다.
  - 같은 결과를 반복 계산하지 않도록 fetch 데이터 캐시(`revalidate: 3600` + 태그)를 쓴다.
- 표의 "RSC + ISR"은 이 방식을 뜻한다. 태그 무효화와 즉시 만료 규칙은 그대로다. 달라지는 점은 상세 첫 방문 1회가 느려지는 것뿐이다.
- 조회가 실패하면 빈 목록으로 숨기지 않고 오류로 처리한다(오류 페이지 또는 5xx).

**캐시 원칙: 이벤트 기반 갱신이 기본, 시간 기반 갱신은 보조**
- **기본**: 백엔드가 공개 상태를 바꾸는 이벤트(발행, 예약 시각 도달, 비공개 전환, 삭제, slug 변경 등)마다 outbox를 거쳐 정확한 태그를 무효화한다 ([백엔드 §5.7](./01_backend_plan.md#57-캐시-정책--무효화)).
- **보조**: 모든 공개 fetch에 `revalidate: 3600`을 건다. 이것은 무효화가 오래 실패했을 때 데이터가 무한정 오래되지 않게 하는 장치일 뿐이다. 시간 기반 재검증은 만료 후 들어온 요청이 갱신을 일으키고 그 요청에는 이전 응답을 줄 수 있으므로, **노출 지연의 상한으로 표현하지 않는다**.
- 완료 기준(서버 무효화 완료 / 새 요청 / 이미 열린 화면 / 브라우저 캐시)은 [백엔드 §5.7-⑤](./01_backend_plan.md#57-캐시-정책--무효화)를 따른다.

**Revalidate Webhook** (`app/internal/revalidate/route.ts`)
```ts
// POST { tags: string[] }, header x-revalidate-secret
if (req.headers.get('x-revalidate-secret') !== process.env.REVALIDATE_SECRET) return 401;
for (const t of body.tags) revalidateTag(t, { expire: 0 });   // 즉시 만료: 다음 요청은 stale 없이 새로 생성
```
- webhook은 **즉시 만료** 정책을 쓴다. 기본(stale-while-revalidate) 정책은 무효화 후 첫 요청에 이전 응답을 줄 수 있어서 "무효화 이후 새 요청은 최신"이라는 기준을 깨기 때문이다.
- `revalidateTag`의 단일 인자 형태는 폐기 예정이다. **Next.js 16.4.6에서 확인 완료 (M0-05, 2026-11-21)**: 시그니처 `revalidateTag(tag, profile)`, `profile`이 `{ expire: 0 }`이면 즉시 만료, `"max"`면 stale-while-revalidate. Server Function·Route Handler에서만 호출할 수 있다. 위 예시가 이 형태다 ([공식 문서](https://nextjs.org/docs/app/api-reference/functions/revalidateTag)).
- 이 webhook은 서버 캐시만 지운다. 이미 열린 브라우저 화면은 갱신하지 않는다.

**경로 라우팅 규칙** (요청을 누가 받는가)

| 경로 | 운영 (Cloudflare → NGINX Ingress, 개요 §6-a) | 로컬 (`pnpm dev`) |
|---|---|---|
| `/api/*` | NestJS | Next.js `rewrites` → `localhost:4000` |
| `/mcp` (M7) | NestJS (M7 때 Ingress 경로 추가를 관리자에게 요청) | 직접 `localhost:4000/mcp` |
| `/uploads/*` | NestJS (저장소에서 읽어 응답, 백엔드 §5.5) | Next.js `rewrites` → `localhost:4000/uploads` (운영과 같은 backend 라우트) |
| `/internal/*` | **외부 차단**: Cloudflare 규칙이 403. backend의 `/internal/*`는 Ingress 경로 밖. web↔api는 클러스터 내부 주소로만 호출 | 외부 노출 없음 (각 서버 포트로 직접 호출) |
| `/healthz` | Next.js (플랫폼 probe 전용, 아래) | Next.js |
| 그 외 `/` | Next.js | Next.js |

Next.js 쪽에는 `/api/*`·`/uploads/*` Route Handler를 두지 않는다. 그래서 두 경로는 항상 NestJS가 받는다. 확인 기준: E2E에서 `GET /internal/revalidate`와 `GET /internal/posts/x`가 외부 주소로 404인지 검사한다(로컬). 운영의 외부 403은 관리자 시험(docs/06 T-J9)으로 확인한다.

**운영 실행 조건** (2026-12-11 M-Deploy 1차, 개요 §6-a)
- **읽기 전용 루트 파일시스템**: Next.js가 실행 중 쓰는 캐시(ISR 결과·fetch 데이터 캐시·route 캐시, `.next/cache`와 `.next/server/app` 아래 갱신분)를 **사용자 정의 `cacheHandler`**로 `/tmp`(또는 메모리)에 둔다. 이미지 최적화기는 쓰지 않으므로(§5.3 일반 `<img>`) `images.unoptimized`로 캐시 쓰기를 없앤다. 이미지 루트에 쓰는 경로가 하나라도 남으면 운영에서 오류로 종료되므로, 읽기 전용 실행 시험(`docker run --read-only --tmpfs /tmp --user 10001`)으로 확인한다.
- 캐시는 파드 안에만 있고 파드가 바뀌면 사라진다(다시 만들어진다). 태그 무효화가 한 파드에만 닿으므로 **frontend 복제는 1개**로 운영한다. 롤링 교체 중 잠시 두 파드가 공존하는 동안의 갱신은 운영 시험(docs/06 T-J1)으로 확인한다.
- **`GET /healthz`**: 플랫폼 startup·readiness·liveness probe가 쓴다. backend를 호출하지 않고 200(`no-store`)만 응답한다 — backend가 내려가도 frontend가 재시작되지 않게.

**예약 발행**: 예약 시각이 지나면 백엔드의 1분 주기 작업이 캐시 갱신 이벤트를 만들고, 작업자가 처리한 뒤부터 새 요청에 노출된다 (정상 상태에서 예약 시각 후 1분 남짓). 공개 전에 해당 slug로 들어온 요청이 404로 캐시돼도, 같은 무효화(`post:<slug>`)로 지워진다.

**Load More와 캐시**: Load More는 브라우저가 공용 API(`/api/posts?page=n`, `max-age=60`)를 직접 부른다. 따라서 페이지를 연 뒤 발행된 글은 새로고침 전까지 목록 앞쪽에 나타나지 않고, 페이지 경계에서 글이 겹칠 수 있다. 추가된 아이템은 slug 기준으로 중복을 제거한다.

---

## 5. 디자인 시스템 구현

### 5.1 토큰 → Tailwind 매핑 (`globals.css`)

UI 기획서 §3.3 시맨틱 토큰을 CSS 변수로 정의하고, Tailwind `@theme`에서 참조한다.

```css
@import "tailwindcss";
@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));

:root {
  --bg: #FFFFFF;  --bg-subtle: #F6F6F7;  --surface: #FFFFFF;  --surface-2: #F6F6F7;
  --border: #E8E8EA;  --border-strong: #DCDDDF;
  --text-strong: #181A2A;  --text-body: #3B3C4A;  --text-muted: #696A75;  --text-subtle: #696A75;  /* muted: AA 대비 위해 원본 #97989F → #696A75 (UI §3.3) */
  --nav-text: #3B3C4A;  --input-bg: #F4F4F5;  --input-placeholder: #696A75;  /* 원본 #A1A1AA → AA 대비 (UI §9) */
  --footer-bg: #F6F6F7;  --footer-link: #3B3C4A;
  --toggle-track: #E8E8EA;
}
[data-theme="dark"] {
  --bg: #181A2A;  --bg-subtle: #242535;  --surface: #181A2A;  --surface-2: #242535;
  --border: #242535;  --border-strong: #3B3C4A;
  --text-strong: #FFFFFF;  --text-body: #BABABF;  --text-muted: #97989F;  --text-subtle: #97989F;
  --nav-text: #FFFFFF;  --input-bg: #242535;  --input-placeholder: #97989F;
  --footer-bg: #141624;  --footer-link: #BABABF;
  --toggle-track: #4B6BFB;
}

@theme inline {
  --color-bg: var(--bg);            --color-bg-subtle: var(--bg-subtle);
  --color-surface: var(--surface);  --color-surface-2: var(--surface-2);
  --color-border: var(--border);    --color-border-strong: var(--border-strong);
  --color-strong: var(--text-strong); --color-body: var(--text-body);
  --color-muted: var(--text-muted);   --color-subtle: var(--text-subtle);
  --color-primary: #4B6BFB;
  --radius-sm: 5px; --radius-md: 6px; --radius-lg: 12px;
  --shadow-md: 0 12px 24px -6px rgb(24 26 42 / 0.12);
  --font-sans: var(--font-work-sans), Pretendard, sans-serif;
  --font-serif: var(--font-source-serif), var(--font-noto-serif-kr), serif;
  --font-jakarta: var(--font-plus-jakarta), Pretendard, sans-serif;
  --font-display: var(--font-poppins), Pretendard, sans-serif;
  --font-mono: var(--font-jetbrains-mono), monospace;
  --breakpoint-tablet: 768px; --breakpoint-laptop: 1024px; --breakpoint-desktop: 1280px;
}
```

- 그라디언트 3종은 유틸리티 클래스로 정의한다: `.text-gradient-primary/orange/blue` (UI 기획서 §3.4, 값은 M1에서 Figma로 확정). Light 테마는 더 진한 stop을 쓰는 별도 값이다(UI §3.4, 2026-12-25 M4-00 — 값은 M4-04에서 대비 시험과 함께 정한다).
- 타이포 토큰은 `@utility`로 정의한다: `text-h1`(36/40 600), `text-h3`(24/28 600), `text-b4`(16/24) 등. 반응형 축소는 유틸 내부에 미디어쿼리로 처리한다.
- **규칙**: 컴포넌트에서 hex 하드코딩 금지. ESLint 커스텀 룰 또는 `stylelint`로 `#[0-9a-f]{3,6}` 사용을 경고한다.

### 5.1-a 한글 본문 폰트

| 용도 | 영문 | 한글 | 로딩 범위 |
|---|---|---|---|
| UI 전반 | Work Sans | Pretendard Variable | 전 페이지 |
| 글/프로젝트 상세 본문 | Source Serif 4 (400, 400 italic) | **Noto Serif KR (400, 700)** | `blog/[slug]`, `projects/[slug]`, 관리자 에디터 프리뷰에서만 (`next/font`를 해당 layout에서 import) |
| 인용문 | Source Serif 4 Italic | Noto Serif KR 400 (한글은 이탤릭이 없으므로 기울이지 않음) | 위와 같음 |

- 한글 폰트는 유니코드 범위별 조각 파일로 두어, 실제로 쓰인 글자 범위만 내려받는다.
- 글꼴 파일은 빌드 때 받지 않고 저장소에 둔다. 같은 요청에도 Google이 가끔 다른 파일을 줘서 빌드마다 글자 모양이 달라졌다(#115). 라틴 조각은 `next/font/local`로 선언하고, 나머지 조각은 글꼴 폴더의 `subsets.css`가 선언한다. **글꼴은 미리 받지(preload) 않는다**(2027-01-01 M5-02 G2, 개발자 결정): 첫 화면을 그리는 CSS·커버 그림과 회선을 나눠 써서 LCP를 늦춘다. 처음 방문할 때는 크기를 맞춘 대체 글꼴로 잠깐 보였다가 바뀐다. Noto Serif KR은 굵기 400·700이 같은 가변 파일이라 `400 700` 범위로 한 번만 선언한다(글 상세의 화면을 막는 CSS를 절반으로 줄임). 글꼴·굵기를 바꿀 때는 `frontend/scripts/fetch-fonts.mjs`(Pretendard는 `fetch-pretendard.mjs`)로 다시 받고 기준 이미지를 확인한다.
- Pretendard는 공식 분할본 92개를 쓴다. 분할본에 없는 글자 2,307자(⌘·✓·₩ 등 기호, 그리스·키릴 문자 등)는 같은 전체 글꼴에서 잘라 보충 조각 2개로 둔다(2027-01-01 M5-01, #30).
- 본문 폰트 로딩 전후 레이아웃 흔들림을 줄이기 위해 `adjustFontFallback`을 켠다.

### 5.1-b 버튼 커서 (2026-12-23 개발자 결정 G2, FIX-222)
Tailwind CSS v4 preflight는 `button`의 커서를 `default`로 둔다. `globals.css`의 `@layer base` 규칙 하나로 사용 가능한 `button`·`[role="button"]`에 `cursor: pointer`를 준다(`:disabled`·`aria-disabled="true"` 제외). 공개·관리자 화면 공통이며 컴포넌트마다 클래스를 붙이지 않는다.

### 5.2 컴포넌트 ↔ 디자인 매핑

| 컴포넌트 | UI 기획서 | 타입 | Props (요약) |
|---|---|---|---|
| `Navbar` | §5.1 | Client(메뉴) + Server(셸) | 테마 전환 버튼 없음(2026-12-23 M4-T1). `active: Route`, `menus`(활성 메뉴만, 2026-12-07 M3-16. Home도 끌 수 있고 꺼도 로고는 `/` 링크, 2026-12-08 M3-19b) |
| `ThemeToggle` | §5.1 | Client | — (`role="switch"`). **관리자 화면(AdminShell)에서만** 쓴다(2026-12-23 M4-T1) |
| `Badge` | §5.2 | Server | `variant: solid\|soft`, `size: md\|lg`, `href?` |
| `AuthorMeta` | §5.3 | Server | `date`, `readingMinutes`, `size: md\|sm`, `onImage?` |
| `PostCardGrid` | §5.4 | Server | `post: PostSummary` |
| `FeaturedHeroCard` | §5.5 | Server | `post` |
| `PostCardOverlay` | §5.6 | Server | `post` |
| `PageInfo` | §5.7 | Server | `title`, `breadcrumb[]` |
| `Button` | §5.8 | Server/Client | `variant: primary\|outline\|icon\|pillSolid\|pillOutline`, `asChild` |
| `Footer` | §5.9 | Server | categories(동적, 활성만), profile, Quick Link `menus`(Navbar와 같은 활성 메뉴) |
| `ProfileHero` | §6.1 | Server | `profile` (headline의 `**강조**` → gradient span). CTA: 프로젝트 보기 / 기술 글 읽기 + 보조 링크(이력서, 연락하기) |
| `TechLogoRow` | §6.2 | Server | `items: TechStack[]` |
| `ProjectCard` | §6.3 | Server | `project` (썸네일 + 이름 + **한 줄 요약 · 역할 · 핵심 기술 3개**) |
| `ExperienceItem` | §6.4 | Server | `experience` |
| `ContactSection` | §6.5 | Server | `profile` |
| `AuthorInfoBox` | §6.6 | Server | `profile`, `width: full\|article` |
| `LikeButton` | 신규 | Client | `slug`, 초기값 (낙관적 업데이트) |
| `ViewTracker` | 신규 | Client | `slug` (마운트 시 1회 `POST views`, 렌더 없음) |
| `Toc` | UI §7.3 | Client | `headings[]` (IntersectionObserver로 현재 섹션 하이라이트) |
| `LoadMoreGrid` | UI §7.2 | Client | `initial`, `query` |

### 5.3 Markdown 렌더링 (`frontend/src/lib/markdown`)

```
contentMd
 → remark-parse → remark-gfm → (커스텀) remark-callout, remark-image-caption, remark-code-title, 이미지 배치·갤러리(M3-11b)
 → remark-breaks (문단 안 줄바꿈 한 번 → <br>, FIX-218)
 → remark-rehype → rehype-slug → rehype-autolink-headings
 → @shikijs/rehype { themes: { light: 'github-light', dark: 'github-dark-dimmed' } }
 → rehype-sanitize (커스텀 스키마: shiki 클래스/스타일 허용)
 → rehype-react (컴포넌트 매핑: pre→CodeBlock, img→MdImage(`<img>`, 아래 참고), a→외부링크 target=_blank rel=noopener)
```
- 같은 파이프라인을 **공개 상세 페이지(RSC)와 관리자 에디터 프리뷰(Client)** 가 함께 쓴다. 프리뷰에서는 shiki를 lazy-load하고 300ms debounce를 건다.
- 헤딩 목록은 `extractHeadings()`로 따로 뽑아 TOC에 전달한다.
- **표** (2026-12-27 개발자 결정 G2, FIX-266): 표가 본문보다 넓으면 표를 감싼 상자 안에서만 가로로 스크롤한다(페이지는 넘치지 않는다). 칸 안의 한글은 단어 단위로 줄을 바꾼다
- **줄바꿈** (2026-12-23 개발자 결정 G2, FIX-218): 문단·목록 항목·인용문·콜아웃 안에서 Enter 한 번은 그 자리에서 줄을 바꾼다(`<br>`). 표준 Markdown(CommonMark·GFM)은 이를 띄어쓰기로 그려 Enter를 두 번 눌러야 줄이 바뀌었다. 빈 줄은 지금처럼 새 문단이고, 코드 블록 안은 원문 그대로다. `remark-breaks`는 커스텀 플러그인 뒤에 둔다: 갤러리·콜아웃 판정이 원래 줄을 text로 읽기 때문이다.
- `MdImage`: **일반 `<img loading="lazy" decoding="async">`를 쓴다**(2026-11-26 개발자 결정, M2-05 G2). `/uploads/*`는 운영에서 Next.js가 아니라 backend가 제공하므로(처음 설계는 Nginx) Next 이미지 최적화기가 상대 경로 원본을 가져올 수 없다(standalone·E2E에서 404 확인). 이미지 최적화는 업로드할 때 백엔드가 만드는 WebP(백엔드 §5.5, M3)로 대신한다. 카드 썸네일 등 `/uploads/*` 이미지 전체에 같은 방식을 쓴다. M7 비공개 미디어도 브라우저가 원본을 직접 받으므로 이 방식과 맞는다.
- **확장 문법** (2026-12-03 개발자 결정 G2, M3-11b — 원문을 표준 Markdown에 가깝게 두고 자주 쓰는 배치만 지원한다. 블록 편집기·자유 배치는 하지 않는다)
  - 이미지 폭·정렬: `![설명](주소){width=50% align=center}`. 이미지 바로 뒤(공백 없이)의 `{키=값 …}`만 배치 표시로 읽는다. 값은 허용 목록만(폭 `25%`·`33%`·`50%`·`75%`·`100%`, 정렬 `left`·`center`·`right`), 목록 밖 키·값은 무시한다. 문단에 그 이미지만 있을 때(캡션 이미지 포함) 적용하고, 글자와 섞인 이미지·표·헤딩 안에서는 표시만 지우고 적용하지 않는다. 글 감싸기(float)는 없고 좁은 화면은 폭 100%(UI 기획 §7.3)
  - 갤러리: 한 줄 전체가 `:::gallery`인 줄과 `:::`인 줄 사이에 이미지 2~3장(한 줄에 하나, 빈 줄 허용)만 있으면 가로로 나란히 놓는다. 문서 최상위에서만 읽는다. 닫히지 않았거나, 이미지가 아닌 내용이 섞였거나, 1장·4장 이상이면 바꾸지 않고 적은 그대로 보여 준다(작성자가 미리보기에서 바로 알아챈다)
  - 배치 표시와 갤러리 표시 줄은 자동 요약·읽기 시간에 들어가지 않는다(백엔드 §5.1). sanitize는 이 기능이 만드는 정해진 클래스만 허용한다
- 본문 스타일은 `.prose-jblog` 클래스에 정의한다: UI 기획서 §7.3 (Source Serif 20/32, h2 Work Sans 24/28, Quote 스타일, 문단 간격 32, 이미지 radius 12, 코드블록 스타일).

---

## 6. 페이지 상세

### 6.1 Home
섹션 순서는 UI 기획서 §7.1을 따른다: ProfileHero → TechLogoRow → Featured Projects(2열) → FeaturedHeroCard(**조건부**) → Latest Post(6) → View All Post. 데이터는 병렬로 가져온다 (`Promise.all`).
- FeaturedHeroCard는 `isFeatured` 글이 있고 **발행 글이 4개 이상**일 때만 렌더링한다. 아니면 생략하고 Latest Post가 바로 이어진다.
- Hero의 "기술 글 읽기"는 `/blog`로, "프로젝트 보기"는 `#projects`(Home 섹션 앵커)로 이동한다. Featured Projects 섹션이 없으면(아래) "프로젝트 보기"는 `/projects`로 간다 — 버튼 모양은 그대로다(2026-12-25 M4-00 G2, 개발자 결정).
- **섹션 표시 설정** (2026-12-25 M4-05a G2, 개발자 결정, 백엔드 §5.1-d): ProfileHero·TechLogoRow·Featured Projects는 관리자가 **켠 것만**, 그리고 데이터가 있을 때만 그린다. 처음은 모두 꺼짐이다. 끈 섹션은 아래 "데이터가 없을 때"와 똑같이 생략하고(h1 규칙, "프로젝트 보기" → `/projects` 포함) 그 데이터도 조회하지 않는다. `/about`·`/projects`와 메뉴에는 영향이 없다
- **데이터가 없을 때** (2026-12-25 M4-00, 백엔드 §5.1-e): 없는 데이터의 섹션은 그리지 않는다. 빈 제목만 남기지 않는다.
  - 프로필 없음(`404 PROFILE_NOT_FOUND`): ProfileHero 생략. 오류 페이지가 아니다. 이력서·연락하기 보조 링크는 값이 있는 것만 그린다
  - 기술스택(`home=true`) 0개: TechLogoRow 생략. 공개 Featured 프로젝트 0개: Featured Projects 섹션(`#projects`)과 "View All Projects" 생략
  - 모두 없으면 지금 화면(FeaturedHeroCard 조건부 → Latest Post)과 같다
  - **h1은 언제나 1개**: Hero가 있으면 Hero 헤드라인이 보이는 h1이고 지금의 숨긴 h1(`sr-only`)은 그리지 않는다. Hero를 생략하면 숨긴 h1을 그대로 둔다
- **조회 실패** (2026-12-26 M4-05c에서 확정): 켠 섹션의 데이터(프로필·기술스택·프로젝트) 조회가 실패하면(5xx·연결 실패) §4 "조회 실패는 오류"대로 오류 화면이다. "없음"으로 숨기지 않는다. 섹션 표시 설정(`site-settings`)의 실패나 빠진 필드는 모두 꺼짐으로 본다(테마와 같은 조회 한 번을 함께 쓴다).
- Featured 프로젝트가 5개 이상이면 관리자가 정한 순서의 앞 4개만 그린다(UI §7.1 "2~4개").

### 6.2 Blog 목록
- **비활성 카테고리** (2026-12-07 M3-16): `/api/categories`가 활성 카테고리만 주므로 칩·Footer Category에서 빠지고, `?category=<비활성 slug>`는 없는 카테고리와 같이 404다. 그 카테고리의 글은 API가 목록·상세에서 뺀다(백엔드 §5.1-a). 카드·상세의 카테고리 배지는 바꿀 필요가 없다(숨겨진 글은 오지 않는다)
- `PageInfo` → `CategoryChips`(링크, `?category=`) → `PostCardOverlay`(Featured 글 1개, 필터 없는 1페이지에만. **Featured 글이 없으면 카드를 생략**하고 최신 글로 대신하지 않는다 — 기본 상태는 Featured 글 없음, 2026-12-06 개발자 결정 G2, M3-12d) → `PostGrid`(9) → `LoadMoreGrid`
- **태그 탐색**: 상세 페이지와 카드의 태그 Badge는 `/blog?tag=<slug>`로 연결한다. 태그 필터 상태에서는 PageInfo 제목을 `#태그명`으로, Breadcrumb을 `Home / Blog / #태그명`으로 표시하고 Overlay 카드는 숨긴다. `category`와 `tag`는 동시에 쓰지 않는다 (마지막 선택이 우선).
- Load More를 누르면 URL에 `?page=n`을 `replaceState`로 반영한다. 새로고침하면 1~n 페이지를 SSR로 다시 그린다.
- 로딩 UI: **`loading.tsx`를 두지 않는다.** 카테고리 칩·태그 링크로 목록을 바꾸는 클라이언트 전환 중에만 그리드 자리에 카드 스켈레톤 9개를 보여 준다. 주소로 바로 들어오는 첫 요청은 완성된 HTML을 받는다 (2026-11-27 개발자 결정, M2-07 G2)
  - 이유: 경로 단위 `loading.tsx`는 응답을 먼저 보내기 시작하므로 ① `notFound()`가 상태 코드를 바꾸지 못해 없는 카테고리·태그가 404가 아니라 200으로 나가고 ② 자바스크립트가 꺼진 환경(일부 검색 로봇 포함)에서는 목록 대신 스켈레톤만 보인다

### 6.3 Blog 상세
- `generateMetadata`: title, description(excerpt), OG(이미지 = cover. 없으면 글별 공유 이미지 §9), canonical, `article:published_time`
- JSON-LD `BlogPosting`
- 레이아웃: Badge → h1 → AuthorMeta(+읽는시간, 조회수) → Cover → Markdown → 태그(`/blog?tag=` 링크) → LikeButton → AuthorInfoBox → Prev/Next → Related(3)
- ≥1280px: 우측 sticky TOC (800 본문 + 200 TOC, 본문은 중앙 유지)
- 프로필이 없으면 AuthorInfoBox를 생략한다(§6.1 데이터가 없을 때, 2026-12-25 M4-00).
- `ViewTracker`가 마운트 시 조회를 기록한다. `LikeButton`은 `GET reactions`로 초기화한 뒤 낙관적으로 토글한다. 반응 API 호출은 `cache: 'no-store'`이며, 서버 페이지 캐시에 방문자별 값이 섞이지 않도록 반드시 클라이언트에서만 호출한다.

### 6.4 Projects / 상세
- **열 수 (페이지별 확정)**

  | 위치 | desktop(≥1280) | laptop | tablet | mobile |
  |---|---|---|---|---|
  | Home Featured Projects (810 폭 섹션) | **2열**, gap 30 (원본 디자인) | 2열 | 2열 | 1열 |
  | `/projects` 목록 (1216 컨테이너) | **3열**, gap 20 (카드 폭 392 = 블로그 카드) | 3열 | 2열 | 1열 |

- 목록 상단에 기술스택 필터 칩 (2026-12-26 M4-06a G2, 개발자 결정)
  - 칩은 "All" + **공개 프로젝트 카드에 보이는 기술**(프로젝트마다 앞 3개)만, 기술스택 순서대로 보여 준다. 그래서 칩을 누르면 항상 결과가 있다. 어느 프로젝트에서든 4번째 이후로만 쓴 기술은 칩에 없다. 공개 프로젝트가 0개면 칩을 그리지 않는다
  - 주소는 `/projects?tech=<slug>`이고 결과는 그 기술을 쓰는 프로젝트 전부다(4번째 이후로 쓴 것 포함). 등록되지 않은 slug는 404다(§6.2 카테고리와 같은 규칙). 등록됐지만 칩에 없는 기술로 바로 들어오면 그 칩을 더해 선택 상태로 보여 준다
- 공개 프로젝트가 0개면 빈 상태 "아직 프로젝트가 없습니다" + Home 링크(UI §7.4, 글 목록 빈 상태와 같은 모양). 기술스택 필터 결과가 0개일 때도 같다
- 없는·비공개·이전 slug의 상세는 404다. 이전 slug는 새 slug로 보내지 않는다(백엔드 §5.1-e, 2026-12-25 M4-00)
- 상세: 메타 패널(기간, 역할, 기술스택 Badge, GitHub/Demo pill 버튼) + Markdown 본문. 본문은 권장 구조(개요 → 해결한 문제 → 기술 선택 이유 → 내가 맡은 부분 → 트러블슈팅 → 성과 → 회고)를 따른다. 관리자에서 새 프로젝트를 만들면 이 구조의 템플릿이 본문에 미리 채워진다.
  - 기간은 `2025.09 – 진행 중`, 끝난 것은 `2025.02 – 2025.07`처럼 연.월로 표시한다(2026-12-26 M4-06b G2, 개발자 결정). About의 경력 기간도 같은 형식이다. 정보 패널의 모양은 UI §7.4
  - 값이 없는 항목은 줄째 생략하고, 보일 항목이 하나도 없으면 패널을 그리지 않는다. 본문이 없으면 본문·목차를 생략한다

### 6.5 About
AuthorInfoBox → TechLogoRow → Experience(타임라인) → ContactSection(`id="contact"`, Navbar Contact 앵커)
- 프로필이 없으면 `/about`은 404다. 프로필이 있으면 기술스택·경력이 0개인 섹션만 생략한다(2026-12-25 M4-00, 백엔드 §5.1-e). 입력을 마칠 때까지 관리자는 메뉴 설정(§7.2)으로 Projects·About·Contact를 숨겨 둔다

- 경력 설명은 줄 수를 자르지 않고 입력한 줄바꿈까지 전부 보여 준다(2026-12-26 M4-07a G2, 개발자 결정). 기간은 §6.4와 같은 형식이다
- 기술 로고는 Home 노출 여부와 관계없이 등록한 기술스택 전부다. 소개문은 프로필의 `bio`를 쓴다

### 6.6 Search
`SearchBox`(Navbar)에서 Enter → `/search?q=`. 결과 개수를 표시하고 PostGrid를 재사용한다. 결과가 없으면 빈 상태 일러스트와 카테고리 링크를 보여준다.

---

## 7. 관리자 페이지

### 7.1 인증 흐름

로그인은 **GitHub OAuth + 허용 목록**(본인 1명)이다. 상세 설계: [04 Part 1](./04_access_control_and_content_protection.md).

```
middleware.ts (서버, /admin/** 단, /admin/login 제외)
  → jb_at JWT 서명·만료 검증
     ├ 유효 → 통과
     └ 없음/만료 → /admin/login?next=...

/admin/login
  → 먼저 POST /api/auth/refresh 조용히 시도 → 성공 시 next로 이동
  → 실패 시 [GitHub로 로그인] 버튼 → /api/auth/github
  → ?error=not_allowed 이면 "허용되지 않은 계정입니다" 표시
  (화면 배치는 로고가 있는 좌우 분할 — UI §7.9, 2026-12-28 M4-U0 G2. 인증 흐름은 그대로)

/admin/(protected)/layout.tsx (client)
  → useQuery(GET /api/auth/me)
     ├ 200 → 렌더
     └ 401 → POST /api/auth/refresh → 성공 시 재시도 / 실패 시 /admin/login?next=...
lib/api/client.ts: 모든 요청 credentials:'include', 'X-Requested-With: jblog',
                   401 응답 시 refresh 1회 시도 후 원요청 재시도 (아래 "refresh 조정")
```

**refresh 조정 (같은 탭 · 여러 탭)** — [백엔드 §5.6 회전의 원자성·동시 갱신 유예](./01_backend_plan.md#56-인증-상세)

```
401 수신
 → (같은 탭) 진행 중인 refresh Promise가 있으면 그것을 기다린다
 → (여러 탭) navigator.locks.request('jb-auth-refresh', async () => {
       잠금을 얻은 뒤, 다른 탭이 방금 갱신했는지 확인:
         BroadcastChannel('jb-auth')로 받은 마지막 갱신 시각이 401을 받은 시각 이후면 → refresh 생략
         잠금을 바로 얻지 못하고 기다렸다면 → GET /api/auth/me
                   ├ 200 → refresh 생략 (앞 탭이 이미 회전해 쿠키가 바뀜. 알림보다 확실하다)
                   └ 그 밖 → 아래 refresh로
         아니면 → POST /api/auth/refresh
                   ├ 200 → BroadcastChannel로 "갱신 완료(시각)" 알림
                   ├ 409 REFRESH_IN_PROGRESS → 1초 대기 후 원 요청 재시도 (다른 탭/요청이 이미 회전함)
                   └ 401 → 로그인 페이지
     })
 → 원 요청 1회 재시도. 그래도 401이면 로그인 페이지
```
- 알림(BroadcastChannel)과 잠금 넘김은 도착 순서가 보장되지 않는다. 알림이 늦으면 다음 탭이 **이미 바뀐 새 refresh 쿠키**로 refresh를 보내고, 서버는 이를 정상 회전으로 처리해 회전이 두 번 일어난다(10초 유예는 이전 토큰 재사용에만 적용). 앞 탭은 잠금을 풀기 전에 새 쿠키를 이미 받았으므로, 기다린 탭의 `me` 확인은 결과가 확정적이다 (2026-12-02 M3-10 Codex r1, 개발자 결정).
- Web Locks API를 지원하지 않는 환경에서는 같은 탭 Promise 공유만 하고, 서버의 10초 유예가 탭 간 충돌을 흡수한다.
- 갱신 관련 재시도도 원 요청당 1회로 제한한다 (무한 재시도 방지).
- 관리자 페이지에는 `robots: noindex`, 응답 헤더 `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`를 지정한다.
- 설정 > 보안 화면: 최근 로그인 기록, 활성 세션 목록/폐기, "모든 기기에서 로그아웃".

### 7.1-a 공개 사이트 복사 방지

`(site)` 레이아웃에만 적용하고 `/admin`에는 적용하지 않는다. 상세: [04 Part 2](./04_access_control_and_content_protection.md).

- 루트 래퍼에 `.content-protected`: `user-select: none`, `-webkit-touch-callout: none`, 이미지 드래그 금지, 인쇄 시 본문 숨김
- `CopyGuard`(Client): `copy`/`cut`/`contextmenu`/`dragstart`/`selectstart` 차단, `Cmd/Ctrl + C·X·A·S·P` 차단 (입력 요소와 `.allow-select` 영역은 예외, `Cmd+F` 허용), 차단 시 안내 토스트(3초 1회)
- **연락처 예외**: 이메일 주소, 소셜 링크 텍스트(ContactSection, Footer Info, AuthorInfoBox)는 `.allow-select`로 선택·복사를 허용한다. 이메일 옆에는 "주소 복사" 버튼도 둔다.
- `CodeBlock`: 드래그 선택은 막고 **복사 버튼**(`navigator.clipboard.writeText`)으로만 복사
- 공유: 글 상단 "링크 복사" 버튼 (URL만)
- 인쇄는 계속 차단한다. 채용 검토용 자료는 Hero/About의 **이력서 PDF 다운로드**로 제공한다.
- 본문 원문(`contentMd`)은 RSC가 서버에서 `/internal/*` 원문 API로 받아 렌더링한다. 브라우저가 호출할 수 있는 API에는 원문이 없다.

### 7.2 화면 목록

| 화면 | 주요 기능 |
|---|---|
| 공통 배너 | 캐시 갱신 실패가 있으면 모든 관리자 화면 상단에 "캐시 갱신 실패 N건 – [재시도]" |
| 대시보드 | 관리자 첫 화면(`/admin`)이고 메뉴 맨 위에 그룹 없이 둔다(2027-01-01 G1). 배치는 UI §7.8 (2027-01-01 M5-04, 개발자 결정)<br>• **글 수**: 전체·발행·초안·예약·편집 중. 누르면 글 목록의 그 탭<br>• **이어 쓸 글**: 초안과 편집 중인 글을 마지막 저장 순서로 최대 5개(편집 중인 글은 작업본의 저장 시각, 백엔드 §4.4 `draftUpdatedAt`)<br>• **예약 글**: 공개가 빠른 순서로 최대 5개와 남은 날짜(한국 날짜 기준)<br>• **공개 사이트 반영**: 실패 N건 / 반영 중 N건 / 모두 반영됨과 마지막 시각. 재시도는 공통 배너가 하고 카드에 버튼을 또 두지 않는다<br>• 영역마다 따로 불러오고 따로 실패한다<br>**M6 (`FEATURE_REACTIONS` 켜짐)**: 누적 조회수/좋아요, 최근 30일 조회 라인차트(Recharts), 인기 글 Top5 추가. 차트와 카드에 **"조회수 = 하루 단위 고유 방문 조회"** 툴팁 |
| 글 목록 | DataTable: 상태 탭(전체/발행/초안/예약/**편집 중**), 검색, 정렬, 행 액션(편집/미리보기/발행 토글/삭제 확인). "편집 중" = 발행 글에 작업본이 있는 상태 |
| 글 편집 | §7.3 에디터 |
| 프로젝트 | 목록(순서: 위·아래 버튼, 공개 상태) + 폼(썸네일 업로드, **카드용 한 줄 요약(60자)**, 기간, 역할, 링크, 기술스택 멀티셀렉트(카드에는 앞 3개 노출), Markdown 본문(권장 구조 템플릿 프리필)). slug를 바꾸면 저장 전에 "이전 주소는 더 이상 열리지 않습니다" 확인을 받는다(백엔드 §5.1-e) |
| 경력 | 목록(순서: 위·아래 버튼) + 폼(회사, 로고, 직함, 기간, Present 체크, 설명) |
| 관리자 메뉴 (2026-12-27 M4-09c G2, 개발자 결정) | 상위 메뉴 5개로 묶는다: **블로그**(글·카테고리), **프로젝트**(프로젝트·기술스택), **About**(프로필·경력·기술스택), **공통**(미디어), **설정**(메뉴 설정·보안 설정). 768 이상 사이드바에서는 그룹을 항상 모두 펼쳐 둔다(2026-12-28 M4-U0 G2. 처음 결정은 상위 메뉴를 눌러 접고 펼치기). 768 미만은 지금처럼 가로 메뉴이고, 접지 않고 그룹 이름을 앞에 붙인다. 아래 행의 "AdminShell 메뉴"는 이 그룹 안의 하위 메뉴다 |
| 관리자 화면 UI (2026-12-28 M4-U0 G2, 개발자 결정) | 배치·부품·색은 UI §3.3-a·§5.10·§7.8을 따른다. API·데이터·저장 규칙은 바꾸지 않는다<br>• **메뉴 여닫기**: 768 이상에서 사이드바 전체를 아이콘만 남기고 닫을 수 있다. 처음은 열림. 고른 상태는 이 브라우저에 저장해 화면을 옮기거나 새로고침해도 유지하고, 새로고침 때 열렸다 닫히는 깜빡임이 없어야 한다. 저장값을 읽지 못하면 열림<br>• **⋯ 메뉴**: 글 목록의 미리보기·발행·비공개·삭제와 글 편집의 작업본 폐기·비공개로 전환을 넣는다. 각 작업의 확인창·막힘 조건은 그대로다<br>• **프로젝트 목록·미디어**는 표 대신 카드, **프로필**은 Home 소개 영역 미리보기를 함께 보여 준다. 미리보기는 저장하지 않은 입력값으로 그리고 서버에 보내지 않는다. 미리보기 안의 버튼·링크는 동작하지 않고 포커스를 받지 않는다. 헤드라인·소개문이 비면 미리보기 자리에 안내를 보인다(M4-U8b)<br>• 빠른 이동(⌘K)은 넣지 않는다 |
| 기술스택 | 이름, simple-icons 키 검색/미리보기, 순서(위·아래 버튼). **About용(`/admin/tech-stacks/about`)과 프로젝트용(`/admin/tech-stacks/project`) 화면이 따로 있고 목록도 따로다**(2026-12-27 M4-09c G2, 백엔드 §5.1-e). Home 노출 토글은 About용에만, 프로젝트 수는 프로젝트용에만 있다 |
| 정렬 방식 (2026-12-25 M4-00 G2) | 프로젝트·경력·기술스택 순서는 카테고리 화면과 같은 **위·아래 버튼**으로 바꾼다(키보드로도 되고 새 의존성이 없다, 처음 기획은 `dnd-kit` 드래그). 그사이 목록이 바뀌어 순서 요청이 `409`면 최신 목록을 다시 불러온다(백엔드 §5.1-e) |
| 카테고리 | **M3-18에서 만든다**(2026-12-07 개발자 결정 G2, M4 FE-10에서 당김, 백엔드 §5.1-b). AdminShell 메뉴 "카테고리"(`/admin/categories`)<br>• 표: 순서(위·아래 버튼 — 키보드로도 바꿀 수 있고 새 의존성이 없다), 이름, slug, 글 수, 활성 스위치, [편집]·[삭제]. 위에 [새 카테고리]<br>• 생성·편집 대화상자: 이름(필수), slug(비우면 자동), 활성<br>• 활성 끄기: 글이 있으면 "글 N개가 공개 사이트에서 숨겨집니다" 확인 후 반영. 켜기는 바로 반영<br>• 삭제: `postCount`와 `draftOnlyCount`가 모두 0이면 확인 한 번. 아니면 세 가지 중 고른다(기본 선택 없음, 작업본만 고른 글이 있으면 그 수도 표시). 확인 한 번으로 보냈는데 `409 CATEGORY_HAS_POSTS`가 오면(그사이 참조가 생김) 응답의 수로 선택 화면을 연다 — [카테고리 없음으로] / [다른 카테고리로 이동](대상 선택, 비활성은 "(비활성)" 표시) / [글까지 삭제](삭제될 글 N개 경고 + 카테고리 이름을 입력해야 [삭제] 활성, N을 `expectedPostCount`로 보낸다. `409 CATEGORY_POSTS_CHANGED`면 새 수로 다시 확인받는다). 순서가 그사이 바뀌어 `409 CATEGORY_ORDER_OUTDATED`면 최신 목록을 다시 불러온다 |
| 메뉴 설정 | **M3-20에서 만든다**(2026-12-07 개발자 결정 G2, 백엔드 §5.1-c). AdminShell 메뉴 "메뉴 설정"(`/admin/settings/menus`). Home·Blog·Projects·About·Contact 활성 스위치(즉시 반영. Home 스위치는 2026-12-08 M3-19b G2로 더함 — Home을 꺼도 로고는 `/` 링크). 끈 메뉴는 공개 메뉴에서만 빠지고 페이지는 주소로 열린다는 안내<br>• **공개 화면 테마**(2026-12-23 M4-T1 G2, 백엔드 §5.1-d): 같은 화면 아래 칸에 라이트·다크·기기 설정 중 하나를 고르는 선택(라디오, 즉시 반영). "공개 화면에만 적용되고 관리자 화면 테마는 오른쪽 위 버튼으로 따로 바꾼다" 안내. AdminShell 메뉴 이름·항목은 바꾸지 않는다<br>• **Home 포트폴리오 섹션**(2026-12-25 M4-05b G2, 백엔드 §5.1-d): 같은 화면에 프로필 소개·기술 로고·대표 프로젝트 스위치 3개(메뉴 스위치와 같은 모양, 즉시 반영). "켜도 입력한 내용이 없으면 보이지 않는다", "Home에만 적용되고 About·Projects 페이지는 그대로다" 안내 |
| 프로필 | 이름, 직함, Hero 헤드라인(`**강조**` 문법 안내), 소개문, Bio, 아바타, 이력서(PDF 업로드 `kind=document` 또는 외부 URL 입력), 소셜 링크 반복 입력 |
| 미디어 | 이미지/문서 탭, URL 복사, 사용처 수 표시, "미사용" 필터. 삭제 시 사용 중이면 사용처 목록과 함께 거부 안내. **M3-12c에서 만든다**(2026-12-03 개발자 결정, M4 FE-10에서 당김). M4의 프로젝트·경력·프로필 사용처는 그 저장 API가 생길 때 표시된다<br>• **직접 올리기·다운로드·크게 보기**(2026-12-30 G2, 개발자 결정, M4-U8a): 보고 있는 탭의 형식을 버튼으로 고르거나 화면에 끌어 놓아 올린다. 여러 파일은 차례로 올리고, 실패한 파일만 이유와 함께 알린다. 다운로드는 저장된 파일을 원래 이름으로 받는다(이미지는 변환된 WebP, GIF는 그대로). 이미지는 큰 창으로 보고 이전·다음으로 옮긴다. PDF는 다운로드만 한다(M4-U8f에서 상세 창을 더한다)<br>• **검색**(2026-12-30 G2, 개발자 요청, M4-U8d): 파일 이름의 일부로 찾는다. 글 목록 검색처럼 입력을 멈추면 찾고 Enter는 바로 찾는다. 보고 있는 탭 안에서 "미사용만"과 함께 쓰고, 검색어는 주소에 담는다. 결과가 없으면 "검색 결과가 없습니다." 검색 중에 파일을 올리면 올린 파일이 보이도록 검색어를 지우고 1쪽으로 간다<br>• **사용처 보기**(2026-12-30 G2, 개발자 결정, M4-U8f): 목록 카드는 사용처 개수만 보인다. 미디어 상세(크게 보기 창)에서 구체적인 사용처를 보이고, 누르면 그 관리자 편집 화면으로 이동한다(글·프로젝트는 제목, 경력은 회사 이름, 프로필은 "프로필". 경력은 경력 관리 화면으로 간다). 작업본에서 쓰면 "수정본"으로 구분한다. 없으면 "사용하는 곳이 없습니다." PDF도 상세 창을 열고 미리보기 자리에 문서 아이콘을 둔다. 삭제가 거부될 때의 사용처도 같은 모양으로 보인다. 기록만 남고 대상이 없으면 "삭제된 항목"으로 적고 이동하지 않는다. 사용처를 불러오지 못해도 파일은 볼 수 있고 다시 시도할 수 있다<br>• **영상 — 보류**(2026-12-30 개발자 결정, 백엔드 §5.5. M4-V2): 영상 탭, 올리기 진행률, 큰 창에서 재생, 다운로드. MP4·WebM만, 90MB까지. MOV는 MP4로 바꿔 올리라고 안내한다<br>• **본문 영상 — 보류**(같은 결정, M4-V3): 편집기에서 영상을 넣고 공개 글·프로젝트에서 재생한다. 자동 재생하지 않는다. 문법은 M4-V3에서 정한다 |

### 7.3 Markdown 에디터 (`MarkdownEditor`)

```
┌ PublishPanel(우측 사이드 또는 상단) ──────────────────────────────┐
│ 제목 · slug · 카테고리 · 태그(TagInput) · 요약 · 커버 · Featured · SEO │
│ 상태 / 발행일시(예약) · [임시저장] [미리보기] [발행]                   │
└──────────────────────────────────────────────────────────────────┘
┌ Toolbar: H2 H3 B I Link Code Quote Image 배치 Gallery Table ┬ [편집 | 나란히 | 미리보기] ┐
│ CodeMirror (markdown, 줄바꿈, Tab 들여쓰기)      │ MarkdownRenderer(.prose-jblog)│
└───────────────────────────────────────────────┴──────────────────────────┘
```
- **이미지**: 붙여넣기/드롭 → `![업로드 중...](uploading-<n>)` placeholder 삽입(`n`은 본문에 이미 있는 표시와 겹치지 않는 번호) → `POST /api/admin/media` → URL로 치환. Markdown 렌더러(미리보기·공개 공통)는 `uploading-<숫자>` 주소의 이미지를 요청하지 않고 "업로드 중…" 상자로 그린다 (2026-12-04 개발자 결정 G2, M3-12a)
  - **이미지 선택 창** (2026-12-03 개발자 결정 G2, M3-12a): 탭 두 개 — [내 컴퓨터에서](파일을 고르거나 끌어 놓으면 바로 `POST /api/admin/media`로 업로드하고 그 이미지를 선택) / [업로드한 이미지](`GET /api/admin/media?kind=image` 최신순 썸네일·페이지 이동, 눌러서 선택). 커버 칸의 [이미지 선택]과 도구 모음 이미지 버튼이 같은 창을 쓴다. 커버는 고른 이미지 URL이 커버가 되고(미리보기·[제거]), 본문은 커서 위치에 `![원본 파일 이름](URL)`을 넣는다
  - **[배치]** (M3-11b): 폭(25·33·50·75·100%)·정렬(왼쪽·가운데·오른쪽)을 골라 커서가 있는 이미지의 배치 표시를 넣거나 바꾼다. 커서에 이미지가 없으면 배치 표시가 붙은 이미지 틀을 넣는다. **[Gallery]**: 이미지 2~3줄을 선택했으면 `:::gallery`·`:::`로 감싸고, 아니면 이미지 두 장짜리 갤러리 틀을 넣는다
- **수동 임시저장 토스트** (2026-12-23 개발자 결정 G2, FIX-222): [임시저장] 버튼·`Ctrl/Cmd+S`로 저장하면 화면 아래 가운데에 3초 토스트를 띄운다 — 저장함 "임시저장되었습니다", 바뀐 내용이 없음 "이미 저장된 상태입니다". 실패·제목 없는 새 글·충돌·잠금 중과 자동저장·발행 전 저장에는 띄우지 않는다(기존 상태 글씨·오류 안내가 맡는다). 영역은 늘 두는 `role="status"`이고 포커스를 옮기지 않는다. 모양은 공개 `CopyGuard` 토스트와 같다. 브라우저 `alert()`는 쓰지 않는다
- **저장 규칙 (공개본과 작업본 분리, [백엔드 §5.1](./01_backend_plan.md#51-글-상태--저장--발행))**

  | 글 상태 | 자동저장 (30초, 변경 시) | 주 버튼 | 공개 페이지 영향 |
  |---|---|---|---|
  | 초안 (한 번도 발행 안 함) | `PATCH /admin/posts/:id` | [발행] | 없음 |
  | 발행/예약된 글 | `PUT /admin/posts/:id/draft` (작업본) | **[수정사항 발행]** · [작업본 폐기] | **없음** — 수정사항 발행을 눌러야 반영 |

  - 로컬 복구용으로 입력 후 2초 debounce로 `localStorage`(키 `draft:<id|new>`)에도 저장한다. 이탈 시 미저장 경고(`beforeunload`).
  - 발행 글의 작업본은 위쪽 작업 줄에 상태 표시("발행"·"예약" + "편집 중")와 "마지막 저장 hh:mm"으로 알린다. 긴 안내 바는 두지 않는다 (2026-12-30 M4-U6 G2, 개발자 결정). 배치는 UI §7.8
  - 발행 글을 처음 편집하면 첫 자동저장이 작업본을 **생성**한다. 이때 **편집을 시작할 때 불러온 공개본 version을 `expectedPostVersion`으로 보낸다**. 이미 다른 탭에서 만든 작업본이 있으면 `409 DRAFT_EXISTS`와 함께 그 작업본을 불러올지 묻고, 그사이 공개본이 바뀌었으면 `409 POST_CHANGED`와 함께 최신 공개본을 보여주고 내 변경을 diff로 비교해 다시 적용할지 묻는다.
  - 예약 글의 수정사항 발행은 내용만 바꾸고 예약 시각은 유지된다. 버튼 문구를 "수정사항 저장(예약 유지)"으로 표시한다.

- **PublishPanel 필드별 동작 (발행/예약된 글)** — [백엔드 §5.1 필드별 반영 규칙](./01_backend_plan.md#51-글-상태--저장--발행)

  | 필드 | UI 동작 |
  |---|---|
  | 제목, 요약, 본문, 커버, 카테고리, 태그, SEO | 작업본에 자동저장. 옆에 "수정사항 발행 시 반영" 표시. 카테고리 선택에는 비활성 카테고리도 "(비활성)"을 붙여 나오고, 고르면 "이 카테고리는 비활성이라 발행해도 공개 사이트에 보이지 않습니다" 안내(초안도 같다, 2026-12-07 M3-16) |
  | Featured | 토글 즉시 반영 ("즉시 반영" 라벨) |
  | slug | 읽기 전용 + [주소 변경] 버튼 → 다이얼로그("이전 주소는 새 주소로 이동합니다. 사용한 주소는 다시 쓸 수 없습니다") → 즉시 반영 |
  | 예약 시각 | 예약 글만 편집 가능, [예약 변경] 버튼으로 즉시 반영. 이미 공개된 글은 발행일 표시만 |

  초안(한 번도 발행 안 한 글)은 모든 필드를 한 번에 저장한다.
- **충돌 처리**: 모든 저장 요청에 버전을 보낸다 (작업본 최초 생성은 `expectedPostVersion`, 그 외 작업본 요청은 **`draftId` + `expectedVersion`**). 에디터는 응답으로 받은 `draftId`를 상태에 보관한다.
  - 비교(diff)는 `diff`(jsdiff) 패키지로 본문을 줄 단위로 계산한다. 관리자 에디터에서만 불러와 공개 사이트 번들에 들어가지 않게 한다 (2026-12-05 개발자 결정 G2, M3-12b1)
  - `409 VERSION_CONFLICT`: 자동저장을 멈추고 다이얼로그 — [서버 버전 불러오기] / [내 버전으로 덮어쓰기(확인 후 재저장)] / 두 버전 diff 보기
  - `409 DRAFT_REPLACED`: "다른 곳에서 작업본이 폐기되고 새로 만들어졌습니다" — 내 편집 내용을 로컬에 보관한 채 새 작업본을 불러오고, diff로 비교해 다시 적용할지 묻는다. 이전 ID로 자동 재시도하지 않는다
  - `409 DRAFT_BASE_OUTDATED`(작업본을 만든 뒤 공개본이 바뀜): 공개본 변경 diff를 보여주는 **강제 발행 확인창**. 사용자가 [그래도 발행]을 누르면 확인창에 표시한 공개본 version을 `confirmedPostVersion`으로 보낸다. 그사이 공개본이 또 바뀌어 다시 409가 오면 확인창을 새 내용으로 갱신해 재확인을 받는다
- **비공개 전환**: 작업본이 없으면 확인창 한 번으로 `unpublish`. 작업본이 있으면 확인창에서 [작업본을 본문에 합치고 비공개] / [작업본을 버리고 비공개] 중 하나를 고르게 하고(기본 선택 없음), `mergeDraft`·`draftId`·`expectedDraftVersion`을 함께 보낸다. 오류 처리는 위 충돌 처리와 같다(`DRAFT_BASE_OUTDATED`는 강제 확인창). 비공개 뒤에는 작업본이 없으므로 에디터는 초안 저장(`PATCH`) 흐름으로 돌아간다 ([백엔드 §5.1](./01_backend_plan.md#51-글-상태--저장--발행), 2026-11-29 M2-12 G2)
- **단축키**: `Cmd+S` 저장, `Cmd+Enter` 발행 다이얼로그, `Cmd+B/I/K`
- **스크롤 동기화**: 나란히 보기에서 에디터 ↔ 프리뷰 비율 동기화 (P1)
- 프리뷰는 공개 페이지와 같은 테마 토큰을 쓰므로, 관리자 화면 안에서 Light/Dark 결과를 모두 확인할 수 있다.

---

## 8. 반응형 & 테마 체크포인트

- 브레이크포인트: `tablet 768` / `laptop 1024` / `desktop 1280` (UI 기획서 §4.2). 모바일 우선으로 작성한다.
- 모바일 Navbar: 햄버거 → 전체화면 시트(`Dialog`), 포커스 트랩, ESC로 닫기, 열린 동안 body 스크롤 잠금
- 썸네일은 `aspect-ratio`로 자리를 먼저 잡고(레이아웃 흔들림 방지) `<img loading="lazy">`로 받는다(§5.3 MdImage 결정과 같음). 예외로 **화면 맨 위에 오는 그림은 먼저 받는다**(2027-01-01 M5-02): 맨 앞 하나는 `fetchpriority="high"`, 맨 위 목록의 첫 줄(3장)은 지연 없이 받는다. 화면 폭별 크기 변형은 백엔드 WebP 변형(M3)이 생기면 `srcset`으로 붙인다
- 테마: `next-themes` `defaultTheme="system"`, `enableSystem`, `disableTransitionOnChange=false`. `<html suppressHydrationWarning>`. 토글 아이콘은 hydration 이후 렌더한다 (`mounted` 체크)
- **공개·관리자 테마 분리** (2026-12-23 M4-T1 G2, 백엔드 §5.1-d)
  - 공개 화면(`(site)`·404 등 관리자 밖): 관리자 설정 `publicTheme`만 따른다. `LIGHT`·`DARK`는 그 테마로 고정, `SYSTEM`은 `prefers-color-scheme`. 방문자 저장값(`localStorage.theme` 등 예전 값)은 **읽지 않는다**. 전환 버튼 없음
  - 관리자 화면(`/admin/**`): 지금처럼 전환 버튼과 저장값을 쓴다. 저장 키는 공개 화면과 섞이지 않게 관리자 전용 키로 한다
  - 세 값 모두 첫 화면이 깜빡이지 않는다(FOUC 없음, UI §8-2). 설정 변경은 캐시 이벤트(`site-settings`) 처리 뒤 새 요청부터 반영된다(백엔드 §5.7-⑤)
- 로고와 Shiki 코드블록은 CSS 변수와 `[data-theme]` 선택자로 Light/Dark 전환 (JS 불필요)

---

## 9. SEO / 성능 / 접근성

| 항목 | 구현 |
|---|---|
| 메타 | `generateMetadata` (title 템플릿 `%s | jblog`), canonical, OG/Twitter 카드 |
| 탭 아이콘 (2026-12-25 FEAT-233) | Next 파일 규칙으로 `src/app/`에 둔다 — 공개·관리자 모든 페이지에 나온다. `icon.svg`(로고 마크, `@media (prefers-color-scheme: dark)`로 Dark 색 — 탭 막대는 사이트 테마 설정이 아니라 브라우저·OS 테마를 따르므로), `favicon.ico`(16·32, Light 색, SVG 아이콘을 못 쓰는 브라우저용), `apple-icon.png`(180, Light 색, 모서리는 기기가 둥글린다). PNG·ICO는 마크 SVG를 브라우저로 렌더링해 만든다(ImageMagick 자체 SVG 변환은 원호 획을 빠뜨림) |
| 기본 공유 이미지 (2026-12-27 FEAT-273 G2, 개발자 결정) | `public/og-default.png` 1200×630: 배경 `#181A2A`, 가운데에 로고 마크 + "jblog", 아래에 "개발자 Jason의 기술 블로그". Home·글 목록·프로젝트 목록·About과 따로 정하지 않은 모든 페이지가 쓴다. 커버 있는 글은 커버, 프로젝트 상세는 썸네일이다. 사이트 설명(`description`)도 같은 문구다(About은 프로필 소개, 글·프로젝트는 각자의 요약). 파일을 바꿀 때는 이름도 바꾼다(메신저가 주소로 캐시함) |
| 글별 OG 이미지 (M5-05) | **커버가 없는 글만** 만든다(2027-01-01 G1, 개발자 결정). 커버가 있는 글은 커버를 쓴다. 1200×630 PNG, 시안 A(2027-01-01 개발자 결정): Dark 토큰 배경, 위에 카테고리 배지와 글 제목(왼쪽 정렬, 최대 세 줄), 아래에 로고와 "개발자 Jason의 기술 블로그". 대체 텍스트는 글 제목이다. 주소는 `/blog/<slug>/share-image.png?v=<제목·카테고리로 만든 값>`이라 내용이 바뀌면 주소도 바뀐다(메신저가 주소로 캐시함). 파일 규칙(`opengraph-image.tsx`)은 커버 있는 글까지 덮으므로 쓰지 않는다. 비공개·없는 글과 커버 있는 글의 이 주소는 404, 이전 slug는 새 주소로 308, 응답은 저장하지 않는다(`no-store`). 글꼴(Pretendard)에 없는 글자(이모지·한자 등)는 **빼고 그린다**(개발자 결정): `next/og`가 이런 글자를 외부(Google Fonts·jsDelivr)에서 받으려 하기 때문이다. 남는 글자가 없으면 기본 공유 이미지로 보낸다 |
| 화면 보안 헤더 (M5-03, 2027-01-01 G2, 개발자 결정) | 공개·관리자 화면의 HTML 응답에 기본 헤더만 넣는다: 다른 사이트의 틀 안에 표시 금지(`X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy: frame-ancestors 'self'`), 파일 형식 추측 금지(`X-Content-Type-Options: nosniff`), 이동할 때 보내는 주소 정보 제한(`Referrer-Policy: strict-origin-when-cross-origin`). 스크립트를 제한하는 CSP는 넣지 않는다. 이동·404·RSS·정적 파일 등 frontend가 보내는 다른 응답에도 같이 붙는다. `/api`·`/uploads` 응답 헤더는 backend가 정하므로 제외한다(helmet) |
| 구조화 데이터 | `Person`(About: 이름·직함·소개·사진·소셜 주소. 이메일·이력서 주소는 넣지 않는다), `BlogPosting`(상세), `BreadcrumbList` |
| 사이트맵/RSS | `sitemap.ts`(글, 프로젝트), `/feed.xml` (최근 20개, 전문 대신 요약) |
| 민감 정보 | 비밀값(`REVALIDATE_SECRET`, `INTERNAL_API_KEY`, `JWT_ACCESS_SECRET`)은 `frontend/.env.local`로만 주입하고 하드코딩하지 않는다. 환경변수는 `frontend/src/lib/env.ts` 한 곳에서 스키마 검증 후 읽는다. **`NEXT_PUBLIC_` 변수에는 비밀값을 넣지 않는다** (브라우저 번들에 포함됨). 비밀값은 서버 컴포넌트·Route Handler·middleware에서만 사용. 상세: [개요 §6-b](./00_overview.md#6-b-민감-정보-관리-규칙-필수) |
| 성능 목표 | Lighthouse(모바일) Performance ≥ 90, LCP < 2.5s, CLS < 0.1. Hero/커버 이미지는 `priority`, 폰트 `display: swap` + subset |
| 번들 | 에디터, Shiki(클라이언트), Recharts는 `/admin`에서만 `dynamic import` |
| 접근성 | UI 기획서 §9 준수. 키보드 내비게이션, 포커스 링, `aria-*`, 이미지 alt 필수(관리자 업로드 시 alt 입력 유도). axe 자동 검사(Playwright) |

---

## 10. 테스트 전략

| 레벨 | 도구 | 대상 |
|---|---|---|
| 단위 | Vitest | Markdown 파이프라인(콜아웃, 캡션, 코드 타이틀, sanitize로 `<script>` 제거), format 유틸, headline `**강조**` 파서 |
| 컴포넌트 | Vitest + Testing Library + MSW | LikeButton(낙관적 업데이트/롤백), ThemeToggle, LoadMoreGrid, MarkdownEditor(이미지 붙여넣기 → 업로드 → 치환) |
| E2E (M5, 운영 오픈 기준) | Playwright (docker compose로 api+db 띄움) | 방문자: Home→글 상세→태그 필터→프로젝트 상세 / 관리자: 로그인→글 작성→이미지 업로드→발행→공개 페이지 반영 확인. 좋아요·조회수 UI가 화면에 없음(스위치 `FEATURE_REACTIONS`와 껐을 때의 시험은 M6) |
| E2E (M6) | Playwright, `FEATURE_REACTIONS=true` | 꺼져 있으면 UI가 렌더링되지 않음(`false`로 따로 실행) / 방문자: 글 상세→좋아요 토글→새로고침 후 유지, 조회수 증가 / 관리자: 대시보드 통계 표시 |
| 시각 회귀 | Playwright `toHaveScreenshot` | **UI 기획서 §11 디자인 검수** 기준을 따른다. ① 원본에 있는 컴포넌트: Figma 원본과 ±2px 비교 ② 재구성한 페이지: 토큰·간격 규칙 준수 확인 후 승인한 스크린샷을 기준 이미지로 확정 → 이후 회귀 검사 (페이지 × 5개 뷰포트 × Light/Dark) |
| 접근성 | `@axe-core/playwright` | 주요 페이지 serious/critical 위반 0 |
| 접근 통제 | Playwright | 비로그인 `/admin/**` → 로그인 페이지로 이동, 관리자 HTML 미노출, 비허용 계정 에러 표시 |
| 복사 방지 | Playwright | 본문 선택/`Cmd+C`/우클릭/인쇄 차단, 코드 복사 버튼 동작, 이메일·연락처 선택 허용, 검색창·관리자 에디터는 정상 ([04 §2.5](./04_access_control_and_content_protection.md)) |
| 편집/캐시 | Playwright | 발행 글 편집 중 자동저장 후 공개 페이지가 바뀌지 않음 → 수정사항 발행 후 **이벤트 처리 완료를 기다린 뒤** 새 요청에 반영, 두 탭 동시 편집 시 충돌 다이얼로그, 예약 글이 예약 시각 후 이벤트 처리 뒤 노출, slug 변경 후 이전 주소 301·재사용 거부, 태그 이름 변경 후 상세의 태그 표시 갱신, 프로젝트 공개 후 사이트맵 포함, `/internal/*` 외부 404 |

---

## 11. 컨테이너

```
Dockerfile (multi-stage): deps → build(turbo build --filter=web) → runner(node:24-alpine, .next/standalone + static + public)
runner: USER 10001, HOME=/tmp, PORT는 실행 시 주입(운영 8080), HEALTHCHECK 없음(플랫폼 probe가 /healthz)
빌드 인자: NEXT_PUBLIC_SITE_URL(운영 https://jblog.jsnspace.com). API_INTERNAL_URL은 빌드 때 형식 검사만 하고 실행 값은 env에서 읽는다
실행 환경변수: API_INTERNAL_URL(운영 http://jblog-backend:8080), NEXT_PUBLIC_SITE_URL, 비밀값 INTERNAL_API_KEY·JWT_ACCESS_SECRET·REVALIDATE_SECRET
next.config.ts: cacheHandler(/tmp 또는 메모리), images.unoptimized
```
- 운영 값과 비밀값 주입 방식은 개요 §6-a.

---

## 12. 작업 분해 (WBS)

| ID | 작업 | 마일스톤 |
|---|---|---|
| FE-01 | Next.js 앱 생성, Tailwind v4, ESLint/Prettier, 폰트, next-themes, api-types 연동 | M0 |
| FE-02 | 디자인 토큰(globals.css), 타이포 유틸, Atom 컴포넌트, `/dev/components` 확인 페이지 | M1 |
| FE-03 | Navbar(+모바일 메뉴, 검색, 토글), Footer, Container/Section, PageInfo | M1 |
| FE-04 | `frontend/src/lib/markdown` 파이프라인 + `.prose-jblog` 스타일 | M2 |
| FE-05 | Blog 목록/상세/검색, 태그 필터(`?tag=`), PostCard 3종, LoadMore, TOC, 원문 내부 API 연동, slug 301 처리, SEO(메타/OG/JSON-LD) | M2 |
| FE-05a | 복사 방지: `.content-protected`, `CopyGuard`, 연락처 `.allow-select` 예외, 코드블록 복사 버튼, 인쇄 차단, 링크 복사 버튼 (SEC-06) | M2 |
| FE-06 | Admin 인증: middleware(JWT 검증), GitHub 로그인 페이지, AdminShell, API 클라이언트(refresh 재시도), 보안 설정 화면 (SEC-03·04) | M3 |
| FE-07 | 글 관리 + MarkdownEditor + 이미지 업로드 + **초안/작업본 분리 자동저장 + 수정사항 발행 + 충돌 다이얼로그** + 미리보기 | M3 |
| FE-08 | `/internal/revalidate` route, 캐시 갱신 실패 배너, sitemap, RSS | M3 |
| FE-09 | ProfileHero(새 CTA), TechLogoRow, ProjectCard(요약·역할·기술), Experience, Contact, AuthorInfoBox → Home/Projects/About | M4 |
| FE-10c | 관리자 카테고리 화면(생성·수정·순서·활성·삭제 때 글 처리), 에디터 비활성 표시, 메뉴 설정 화면과 공개 메뉴 반영 — 2026-12-07 개발자 결정으로 FE-10에서 당김 | M3 (M3-18·M3-20) |
| FE-10 | 포트폴리오 관리자 폼 (프로필+이력서 PDF, 프로젝트+본문 템플릿, 경력, 기술스택, 미디어 사용처. 카테고리는 FE-10c) | M4 |
| FE-12 | 시각 회귀(컴포넌트/페이지 기준 분리) + 디자인 차이 수정, E2E(M5 범위), axe, Lighthouse 튜닝, Dockerfile | M5 |
| FE-14 | 운영 배포 대응: 읽기 전용 실행(`cacheHandler`·`images.unoptimized`), `/healthz`, Dockerfile UID 10001·`HOME=/tmp` (개요 §6-a) | M-Deploy 1차 |
| FE-11 | `FEATURE_REACTIONS` 스위치, ViewTracker, LikeButton, 대시보드 통계(조회수 정의 표시), M6 E2E | M6 |
| FE-13 | AI 초안함, 프로필 제안 diff 승인, MCP 설정(토큰/연결 스니펫/작성 가이드/활동 로그), AI 배지·발행 체크리스트 — [03_ai_authoring_mcp_plan.md §7](./03_ai_authoring_mcp_plan.md) | M7 |
