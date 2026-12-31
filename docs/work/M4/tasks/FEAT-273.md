# FEAT-273 링크 공유용 기본 이미지·설명 (Issue #273)

- 마일스톤: M4(계획 밖 추가, 개발자 요청) · 이슈: #273 · 브랜치: `feat/FEAT-273-default-share-image` (`dev` `83b8f053`에서 생성)
- 실행 방식: 서브에이전트 조합 — test-engineer(테스트 선작성) → frontend-dev(구현) → test-engineer(독립 검증)
- 참여 역할: test-engineer, frontend-dev
- 난도·모델: 낮음 → Sonnet
- 결정(G2, 개발자 2026-12-27): 시안 A, 문구 "개발자 Jason의 기술 블로그"(이미지·링크 설명 공통). 글마다 제목이 든 이미지는 M5에 그대로 둔다
- 계약 기준: API 변경 없음
- 참조: 프론트 v0.7.14 §9·§6.3, `app/layout.tsx`, `app/(site)/{page,blog/page,projects/page,about/page}.tsx`, `features/posts/lib/post-metadata.ts`, `features/projects/lib/project-metadata.ts`
- 쓰기 범위
  - test-engineer: `frontend/**/*.spec.ts(x)`, `frontend/e2e/**`, `frontend/test/**`
  - frontend-dev: `frontend/public/og-default.png`, `frontend/src/lib/metadata/**`, 위 "참조"의 소스 파일(spec 제외)
- 실행 명령: `pnpm verify`, `pnpm test:e2e` (`nvm use` 후)
- 중간 보고 조건: 규약과 다르게 가야 하거나 의존성이 필요하면 멈춘다
- 하지 말 것: 글별 동적 이미지(`next/og`), 화면 모양 변경, 새 의존성, 백엔드 변경, 로컬 시각 회귀, `.env*` 읽기, 설정 모듈 밖 `process.env`, 개발자 서버·포트(3000·4000)·개발 DB 사용, Docker 사용, `git config` 변경

## 필요 토큰

없음(화면 변경 없음). 이미지 색은 기존 Dark 토큰 값과 같다.

## 동작 규약

| # | 규약 |
|---|---|
| 1 | 이미지: 승인된 시안 파일(1200×630 PNG)을 그대로 `public/og-default.png`에 둔다. `GET /og-default.png`는 200, `image/png` |
| 2 | 루트 기본값: `description` "개발자 Jason의 기술 블로그", `openGraph`(type `website`, siteName `jblog`, title `jblog`, 같은 설명, 기본 이미지), `twitter`(`summary_large_image`). 따로 정하지 않은 페이지(검색·404 등)는 이 값을 쓴다 |
| 3 | 기본 이미지는 절대 주소(`metadataBase` 기준)로 나가고 `og:image:width` 1200, `og:image:height` 630, `og:image:alt` "jblog — 개발자 Jason의 기술 블로그"가 붙는다 |
| 4 | Home: og:title `jblog`, og:url은 사이트 주소 |
| 5 | 글 목록·프로젝트 목록·About: og:title은 `<페이지 제목> \| jblog`(탭 제목과 같다. 카테고리·태그·기술 필터 제목 포함), og:url은 그 페이지의 canonical. 설명은 목록이 사이트 설명, About은 지금의 프로필 소개 |
| 6 | 커버 없는 글: 기본 이미지 + `summary_large_image`(지금은 이미지 없이 `summary`). 커버 있는 글과 프로젝트 상세의 이미지는 지금 그대로이고 기본 이미지가 섞이지 않는다. og:title은 지금처럼 글·프로젝트 제목만 |
| 7 | 글·프로젝트 상세에도 `og:site_name` `jblog` |
| 8 | 한 페이지에 `og:image`·`og:title`·`description`은 각각 하나다 |

## 테스트 대상 인터페이스 (모두 `frontend/src/`)

| 대상 | 시그니처·이름 |
|---|---|
| `lib/metadata/share-metadata.ts` | `export const SITE_NAME = 'jblog'` · `export const SITE_DESCRIPTION` · `export const DEFAULT_SHARE_IMAGE: { url: '/og-default.png'; width: 1200; height: 630; alt: string }` · `export function buildShareMetadata(input: { title?: string; description?: string; path?: string }): Pick<Metadata, 'openGraph' \| 'twitter'>` — `title`이 있으면 `<title> \| jblog`, 없으면 `jblog`. `path`가 없으면 `og:url` 없음 |
| `app/layout.tsx`, 각 페이지의 `metadata`·`generateMetadata`, `buildPostMetadata`, `buildProjectMetadata` | 이름·인자 그대로 |

## 필수 검증

- 성공
  - [x] 규약 1~8: Home·글 목록(필터 포함)·프로젝트 목록·About·검색·404·커버 있는 글·없는 글·프로젝트 상세의 실제 HTML
- 회귀
  - [x] 기존 "커버가 없으면 og:image 없이 summary" 검사를 규약 6으로 갱신, canonical·title·noindex 그대로
  - [x] `pnpm verify`·`pnpm test:e2e`
  - [x] 프론트 Docker 이미지에 `/og-default.png`가 들어가 200으로 나온다 — 오케스트레이터가 깨끗한 클론에서

## 인계 노트

### ① 테스트 선작성 (test-engineer)

**파일**
- 새 `frontend/src/lib/metadata/share-metadata.spec.ts`: 상수·`buildShareMetadata`(규약 2·3, title 템플릿, path 없으면 og:url 없음, 호출마다 새 객체). 동적 import라 구현 전에는 이 파일만 실패한다.
- 새 `frontend/src/app/layout.metadata.spec.ts`: 루트 `metadata`의 description·openGraph·twitter 기본값, metadataBase·title 템플릿 회귀(규약 2). 글꼴·CSS·env는 가짜.
- 새 `frontend/src/features/posts/lib/post-metadata.spec.ts`: 커버 없음 = 기본 이미지 + `summary_large_image`, 커버 있음 = 커버만, `siteName`, 기존 title·description·canonical 회귀(규약 6·7).
- 고침 `frontend/src/features/projects/lib/project-metadata.spec.ts`: `siteName` jblog, 기본 이미지 미혼입 1건 추가.
- 새 `frontend/e2e/share-metadata.spec.ts`(19건): `/og-default.png` 200·`image/png`·PNG 헤더 1200×630, og:image 주소 실제 응답, Home·글 목록(필터 3종)·프로젝트 목록(필터 2종)·About의 og:title=탭 제목·og:url=canonical·설명·기본 이미지(절대 주소·width·height·alt·`summary_large_image`), 검색·404(사이트 안쪽 404 포함)의 루트 상속, 커버 없는 글·커버 있는 글·프로젝트 상세의 이미지·og:title·site_name, 모든 페이지에서 og:image·og:title·og:description·description 각 1개(규약 8).
- 고침 `frontend/e2e/blog-post.spec.ts`: "커버가 없으면 og:image 없이 summary" → 기본 이미지 1개 + `summary_large_image`. canonical·title·noindex 검사는 그대로.

**실패 확인(구현 전)**
- vitest: 4개 파일 25건 중 16 실패·9 통과. 실패 이유는 모두 의도한 것(없는 `share-metadata`·`layout` 기본값 없음, `summary`, `siteName` undefined). 통과 9건은 커버 있는 글·기존 회귀(SEO 값·canonical·썸네일 등).
- Playwright(prod, share-metadata + blog-post 메타): 19건 실패(새 18 + 갱신한 blog-post 1). 이유는 `/og-default.png` 404, og:title·og:url·og:image·og:site_name 태그 없음. 컴파일·환경 실패 없음. 이 외 다른 e2e는 돌리지 않았다.
- prettier·eslint·typecheck 통과. 자체 검사 수정 0/3.

**가정·모호한 점**
- `buildShareMetadata`가 돌려주는 `images`는 객체 하나든 배열이든 같게 본다(배열로 펴서 비교). `og:url`은 `path` 값을 그대로 담는다고 보고(상대 경로, `metadataBase`가 절대화) 단위에서 검사한다.
- Twitter 쪽 `title`·`description`·`images`는 규약에 없어 `card`만 검사한다(커버 있는 글·프로젝트의 `twitter:image`는 지금 그대로 E2E에서 확인).
- 프로젝트 상세는 썸네일이 항상 있어 "썸네일 없음" 경우를 쓰지 않았다.
- Home의 og:url은 루트 끝 `/` 유무를 URL 파싱으로 비교한다.
- 검색의 og:url, 404의 og:url은 규약에 없어 검사하지 않는다.

### ② 구현 (frontend-dev)

**파일**
- 새 `frontend/public/og-default.png`: 승인된 시안 A를 그대로 복사(1200×630, 23,033바이트). 출처는 시안 A를 Chromium으로 렌더링한 PNG(로고 마크 SVG, Plus Jakarta Sans 700, Pretendard 500). 다시 만들거나 압축하지 않았다.
- 새 `frontend/src/lib/metadata/share-metadata.ts`: `SITE_NAME`·`SITE_DESCRIPTION`·`TITLE_TEMPLATE`(`%s | jblog`)·`DEFAULT_SHARE_IMAGE`·`buildShareMetadata`. 호출마다 새 객체를 돌려준다.
- 고침: `app/layout.tsx`(title 템플릿은 `TITLE_TEMPLATE` 상수 사용, description·openGraph·twitter 기본값), Home·글 목록·프로젝트 목록·About(`...buildShareMetadata`), `post-metadata.ts`·`project-metadata.ts`(공유 묶음 위에 type·title·시각·이미지만 덮어쓴다).

**결정**
- `<title>` 템플릿 문자열은 `TITLE_TEMPLATE` 한 곳에만 있고, 레이아웃(탭 제목)과 공유 제목(og:title)이 같이 쓴다.
- 목록의 제목(`listTitleOf` 결과)과 canonical은 한 번만 계산해 `title`·`alternates`·`buildShareMetadata`에 나눠 쓴다. About도 설명을 한 번만 계산한다.
- Twitter 쪽에도 title·description·images를 명시한다(루트 값이 하위 twitter에 통째로 덮이므로). 커버 있는 글·프로젝트는 커버만 쓰고 기본 이미지는 섞이지 않는다.
- 낡은 주석("커버가 없으면 이미지 없이 summary")을 고쳤다. 화면 모양·title·canonical·robots는 바꾸지 않았다.

**검사 결과**: prettier·eslint·tsc 종료 0. `pnpm verify` 종료 0(프론트 단위 252파일 4732건, 백엔드 13스위트 300건, 루트 21스위트 1123건 통과). `pnpm test:e2e` 종료 0, 2065건 통과(새 share-metadata 19건·갱신한 blog-post 포함). 자체 검사 수정 0/3. 시각 회귀는 돌리지 않았다.

**실제 `<head>`** (prod 빌드·픽스처 서버, 임시 스펙으로 추출 뒤 삭제)
- 공통 이미지 태그: `og:image=<origin>/og-default.png`, `og:image:width=1200`, `og:image:height=630`, `og:image:alt=jblog — 개발자 Jason의 기술 블로그`, `og:site_name=jblog`, `twitter:card=summary_large_image`, `twitter:image=<origin>/og-default.png`(+alt·width·height)
- `/`: description·og:description=개발자 Jason의 기술 블로그, og:title=jblog, og:url=<origin>, og:type=website
- `/blog`: og:title=Blog | jblog, og:url=<origin>/blog, og:type=website, 설명은 사이트 설명
- `/about`: og:title=About | jblog, og:url=<origin>/about, og:description=description(프로필 소개 앞 160자), og:type=website
- `/blog/fixture-no-cover`: og:title=커버 없는 글, og:url=<origin>/blog/fixture-no-cover, og:type=article, 설명=글 요약, 이미지는 위 기본 이미지, twitter:card=summary_large_image

### ③ 독립 검증 (test-engineer)

- 대상: `a3b8ca15`. 규약 1~8을 구현과 대조했고 결함은 없다.
- 더한 검사: 제목 `$&`·`$$`·`$'`·`` $` ``가 치환되지 않음(단위), Twitter title·description·image가 og와 같음(기본 이미지 페이지·커버 있는 글·프로젝트), 커버 있는 글·프로젝트에 기본 이미지의 width·height·alt가 섞이지 않음, 관리자 로그인 title `관리자 | jblog`·noindex·nofollow 그대로.
- 변이 3종(글 목록에서 공유 묶음 제거, 커버 없는 글의 기본 이미지 제거, 루트 기본값 제거): 모두 단위·E2E에서 실패로 잡혔고 원복했다.
- `pnpm verify` 종료 코드 0(vitest 252개 파일 통과). `pnpm test:e2e` 2066건 통과·실패 0. 시각 회귀·풀스택·Docker는 돌리지 않았다.
- 자체 검사 수정 누적 0/3.

### 기록 (오케스트레이터)

- 완료: 링크 공유용 기본 이미지(시안 A)와 사이트 설명을 모든 공개 페이지에 적용(프론트 v0.7.14). 글별 이미지는 M5
- 구현 확인 중 고친 것: 공유 제목에 `$&` 같은 글자가 있을 때의 치환 방지, 겹친 `siteName` 제거(`a3b8ca15`)
- Docker 확인(2026-12-27, 대상 `1577e9d2` — 이후 커밋은 문서뿐):
  - 새 클론에서 `docker build -q -f frontend/Dockerfile --iidfile <파일> .` → 종료 0
  - `docker run -d --rm -p 127.0.0.1:3391:3391 --read-only --tmpfs /tmp --user 10001 -e PORT=3391 -e API_INTERNAL_URL=http://127.0.0.1:9 -e NEXT_PUBLIC_SITE_URL=http://localhost:3391 …(비밀값 자리는 더미) <이미지>`
  - `GET /og-default.png` → 200, `image/png`, 23,033바이트, 저장소 파일과 `cmp` 일치. 없는 주소의 404 HTML에 `og:image` `http://localhost:3391/og-default.png`
  - 백엔드 없이 띄워 Navbar·Footer 조회 오류가 로그에 남는 것은 예상한 것이다. 컨테이너·이미지·클론은 지웠다
- 에러 수정 횟수: 자체 검사 0 · CI 0 · Codex 1(Docker 확인 근거 누락)
- 배포 뒤 확인: 카카오톡 미리보기는 공개 주소에서만 볼 수 있다. 전에 공유한 주소는 카카오가 예전 결과를 기억하므로 초기화가 필요할 수 있다
