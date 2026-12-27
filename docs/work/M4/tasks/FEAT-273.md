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
  - [ ] 규약 1~8: Home·글 목록(필터 포함)·프로젝트 목록·About·검색·404·커버 있는 글·없는 글·프로젝트 상세의 실제 HTML
- 회귀
  - [ ] 기존 "커버가 없으면 og:image 없이 summary" 검사를 규약 6으로 갱신, canonical·title·noindex 그대로
  - [ ] `pnpm verify`·`pnpm test:e2e`
  - [ ] 프론트 Docker 이미지에 `/og-default.png`가 들어가 200으로 나온다 — 오케스트레이터가 깨끗한 클론에서

## 인계 노트
