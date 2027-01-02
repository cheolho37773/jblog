# jblog 개발 기획 – 개요 & 공통 결정사항

> 버전 v0.18 · 작성일 2026-11-20 · 개정 2027-01-02: §6 `VISITOR_HASH_SALT`의 필수 조건, D18 켜는 순서(M6-00 G1, 개발자 결정) · 개정 2026-12-31: §7·§8 조회수·좋아요 기능 스위치는 M6에서 기능과 함께 만든다(M4-12 G2, 개발자 결정) · 개정 2026-12-11: 배포 결정 — D6·D7·D18, §2·§3·§6·§6-a·§7·§8 (M-Deploy 1차 MD1-00 G2, 개발자 결정·인프라 온보딩 계획 docs/06 v0.3) · 개정 2026-11-21 ([1차](./feedback/2026-11-20_plan_review.md)·[2차](./feedback/2026-11-20_plan_review_02.md) 기획 검토 피드백 반영)
> 관련 문서: [UI 디자인 기획서](../ui_design/ui_design_spec.md) · [백엔드 기획서](./01_backend_plan.md) · [프론트엔드 기획서](./02_frontend_plan.md) · [AI 자동 작성](./03_ai_authoring_mcp_plan.md) · [접근 통제 & 복사 방지](./04_access_control_and_content_protection.md) · [협업 아키텍처](./05_collaboration_architecture.md)

---

## 1. 서비스 개요

| 항목 | 내용 |
|---|---|
| 서비스 | 개인 포트폴리오 겸 기술 블로그 |
| 사용자 | **방문자**(비로그인, 읽기·좋아요) / **관리자**(본인 1인, 콘텐츠 작성·관리) |
| 주요 방문자 | **채용 담당자**: 역할·성과·연락처·이력서를 빠르게 확인 / **동료 개발자**: 문제 해결 과정과 코드를 읽음. Home과 프로젝트 상세의 우선순위는 이 두 경로를 기준으로 정한다 ([UI §7.1](../ui_design/ui_design_spec.md#71-home-)) |
| 핵심 기능 (MVP = M0~M5, 릴리스 준비 완료 · 배포는 보류) | 블로그 글 목록/상세/카테고리/태그/검색, 포트폴리오(프로필·기술스택·프로젝트·경력), 관리자 페이지(Markdown 에디터, 이미지 업로드), Light/Dark 테마 |
| MVP 직후 (M6) | 조회수·좋아요 — 운영 중 기능 스위치 `FEATURE_REACTIONS`로 켠다 |
| 이후 (M7) | AI 자동 작성 (MCP 서버) |
| MVP 제외 (후속) | 댓글, 뉴스레터 구독, Contact 폼, 다국어 |

### 확정된 의사결정

| # | 항목 | 결정 | 결정자 |
|---|---|---|---|
| D1 | 백엔드 | **NestJS (TypeScript) + Prisma**, 별도 API 서버 | 사용자 |
| D2 | 프론트엔드 | **Next.js (App Router)** | 사용자 요청에 따라 추천 |
| D3 | DB | **PostgreSQL** (로컬 Docker) | 사용자 |
| D4 | 콘텐츠 작성 | **관리자 페이지 + Markdown 에디터 → DB 저장** | 사용자 |
| D5 | 부가기능 | **조회수 / 좋아요** — 처음엔 MVP로 정했으나 D17·D18에 따라 **MVP 직후(M6)** 에 기능 스위치로 켠다 | 사용자 (2차 피드백 후 조정 승인) |
| D6 | 배포 | **개발자 개인 인프라 `u-server`(k3s + ArgoCD, 관리자가 운영하는 별도 저장소 `infra`·`infra-apps`)에 올린다.** 외부 주소 `https://jblog.jsnspace.com`(Cloudflare → 터널 → NGINX Ingress). 배포 방식은 **한 저장소형(방식 2)**: `main` 커밋의 `vX.Y.Z` 태그 하나로 backend·frontend 이미지를 함께 만들고, 관리자 워크플로(deploy-bot)가 `infra-apps`에 반영하면 ArgoCD가 migration Job → backend → frontend 순서로 배포한다. 플랫폼 규칙은 관리자 문서(배포 가이드, 온보딩 계획 docs/06)가 기준이고, jblog 쪽 구성은 §6-a. 이력: 단일 VPS + Docker Compose(v0.1) → 보류(2026-11-21) → 이 결정 | 사용자 (2026-12-11 확정, 온보딩 계획 U1~U7) |
| D7 | 이미지 저장 | **운영은 플랫폼의 S3 호환 저장소(Garage, 버킷 `jblog-media`)**, 로컬 개발·테스트는 로컬 디스크. `StorageService` 구현체를 `MEDIA_STORAGE`(`local`·`s3`)로 고른다. 공개 URL `/uploads/…`는 그대로 두고 **backend가 저장소에서 읽어 응답**한다(직접 공개 URL 없음, [백엔드 §5.5](./01_backend_plan.md#55-미디어-업로드-이미지--이력서-pdf)) | 사용자 (2026-12-11, D6에 따라 확정) |
| D8 | 저장소 구조 | pnpm workspace 모노레포 + Turborepo | 추천 |
| D9 | AI 자동 작성 | **jblog MCP 서버** 제공 → Claude Code / Claude Desktop / Codex가 접속해 **초안까지만** 작성. M7에 개발. 상세: [03_ai_authoring_mcp_plan.md](./03_ai_authoring_mcp_plan.md) | 사용자 |
| D10 | 작성 서비스 접근 | **본인 1명**, **GitHub OAuth + 허용 목록**(GitHub 숫자 ID), 네트워크 차단 없이 앱 인증만. 상세: [04 Part 1](./04_access_control_and_content_protection.md) | 사용자 |
| D11 | 읽기 페이지 복사 방지 | **본문 선택·복사·우클릭·드래그·인쇄 차단, 코드블록은 복사 버튼으로만 허용**. 원문 Markdown은 외부 API에 노출하지 않음. 상세: [04 Part 2](./04_access_control_and_content_protection.md) | 사용자 |
| D12 | 복사 방지 예외 | 이메일·소셜 링크 등 **연락처는 선택·복사 허용**. 인쇄는 차단 유지하고 이력서 PDF 다운로드로 대체 | 추천 (사용자 위임) |
| D13 | 메타 텍스트 대비 | Light `--color-text-muted`를 `#97989F` → **`#696A75`** (WCAG AA). Dark는 원본 유지 | 추천 (사용자 위임) |
| D14 | Hero CTA | 버튼 모양은 원본 유지, 문구를 **"프로젝트 보기" / "기술 글 읽기"** 로 변경. 이력서·연락하기는 아래 보조 텍스트 링크로 | 추천 (사용자 위임) |
| D15 | 공개본/작업본 분리 | 발행 글 편집은 작업본(`PostDraft`)에 저장, **"수정사항 발행"** 을 눌러야 공개. 모든 저장은 `version` 기반 충돌 검사 | 피드백 반영 |
| D16 | 캐시 정책 | 응답 유형별 `Cache-Control` 분리, 원문은 `/internal/*` 별도 엔드포인트, 공개 페이지는 태그 무효화 중심, 예약 발행은 1분 주기 작업 | 피드백 반영 |
| D17 | 마일스톤 순서 | 품질·릴리스 준비(M5)를 통계(M6)보다 먼저 | 피드백 반영 |
| D18 | MVP 정의 | **MVP = M0~M5 (릴리스 준비 완료)**. 다만 **블로그 기능만으로 1차 배포(M-Deploy 1차)를 M4보다 먼저 한다**(2026-12-09 개발자 결정, 글을 먼저 올리기 위해). 아직 없는 메뉴(Projects·About·Contact)는 메인메뉴 설정(M3-20)으로 숨긴다. 실데이터 반입·외부 공개는 관리자 백업(단계 11) 뒤. 조회수·좋아요는 `FEATURE_REACTIONS=false` 상태로 개발 완료 → M6에서 켬(운영에는 끈 채로 `v0.4.0`을 배포해 확인한 뒤 설정만 바꿔 켠다, 2027-01-02 개발자 결정). 스위치가 꺼져 있으면 관련 API 404, UI·대시보드 위젯 미노출 | 추천 (사용자 승인) |
| D19 | 캐시 갱신 신뢰성 | 콘텐츠 변경과 같은 트랜잭션에 캐시 갱신 이벤트 저장(outbox), 작업자가 처리·재시도 | 2차 피드백 반영 |
| D20 | slug 정책 | 한 번 쓴 slug는 영구 예약(재사용 금지), **같은 글의 이전 slug 복귀도 금지**(301 순환 방지, 2026-11-21 사용자 확정), 이전 주소는 현재 slug로 직접 301, 비공개·삭제 글 404 | 추천 (사용자 승인) |
| D21 | 공개 철회 정의 | 미디어 공개 철회 = 앞으로의 원본 접근 차단. 이미 퍼진 사본은 회수 보장하지 않고, 유출 시 긴급 교체 절차로 대응 | 추천 (사용자 승인) |
| D22 | 개발 협업 체계 | Claude Code 오케스트레이터 + 서브에이전트 5종(Backend·Frontend·Test·DevOps·Docs) 구현, **Codex 독립 검수**(로컬 CLI만, push 전 최종 검수), 개발자 승인 관문 G1~G4. 상세: [05](./05_collaboration_architecture.md) | 사용자 |
| D23 | 저장소 공개 범위 | **공개(Public) GitHub 저장소**. 무료 요금제로 브랜치 보호 사용, 코드가 포트폴리오 역할. 비밀정보는 저장소에 두지 않음 ([05 §5.1-a](./05_collaboration_architecture.md#51-a-공개-저장소-운영-규칙)) | 사용자 |
| D24 | 에이전트 실행 방식 | 작업마다 단일 실행 / 서브에이전트 조합 중 선택(팀 방식 보류), 난도 기준 모델 배정, 테스트 환경 책임 분리 ([05 §4.0, §4.3-a](./05_collaboration_architecture.md#40-실행-방식-선택)) | 사용자 |
| D25 | 저장소 구조 (FE·BE 분리) | 루트에 `frontend/`(Next.js)·`backend/`(NestJS)를 두고 **공용 코드 패키지(shared·packages)를 두지 않는다**. 서로의 코드를 import하지 않고(ESLint로 차단), 계약은 `backend/openapi.json` 하나다. Markdown 파이프라인은 프론트엔드 안, API 타입은 프론트엔드가 계약 파일에서 생성. 도구 설정(ESLint·tsconfig·Prettier)만 루트에서 함께 쓴다 (§4, 2026-11-21) | 사용자 |
| D26 | 프론트엔드 코드 구조 | `frontend/src`는 **기능별 구조**: `app/`(라우팅·조립) → `features/<기능>/`(화면·훅·fetch·스키마) → `components/`·`lib/`(공용). 기능끼리 import하지 않고 하위 계층이 상위 계층을 import하지 않는다(ESLint로 차단). 백엔드는 도메인별 Nest 모듈 구조 유지 ([프론트엔드 §3](./02_frontend_plan.md#3-디렉터리-구조), 2026-11-21) | 사용자 |

---

## 2. 기술 스택

### 2.1 스택 요약

| 영역 | 선택 | 선택 이유 |
|---|---|---|
| 언어 | **TypeScript** (FE/BE 공통) | 한 언어로 타입과 DTO를 공유한다 |
| 런타임 | **Node.js 24 LTS** | 현재 Active LTS |
| 패키지 매니저 | **pnpm** (workspace) | 모노레포 표준. 빠르고 디스크를 적게 쓴다 |
| 모노레포 빌드 | **Turborepo** | 태스크 캐시, 병렬 빌드 |
| Frontend | **Next.js (App Router) + React** | SSR/ISR로 블로그 SEO에 유리하다. 사실상 업계 표준 |
| 스타일 | **Tailwind CSS v4** + CSS 변수 토큰 | UI 기획서 토큰을 `@theme`로 바로 매핑한다 |
| 테마 | **next-themes** | `data-theme` 전환과 FOUC 방지가 내장되어 있다 |
| 관리자 UI | **shadcn/ui** (Radix 기반) | 폼, 테이블, 다이얼로그를 빠르게 구성한다 |
| 서버 상태 (관리자) | **TanStack Query** | 캐시와 mutation 관리 |
| 폼 | **React Hook Form + Zod** | 사실상 표준 조합 |
| Markdown 렌더링 | **unified (remark/rehype) + Shiki** | GFM, 코드 하이라이트(Light/Dark 듀얼 테마), 헤딩 앵커/TOC |
| Markdown 에디터 | **CodeMirror 6** (`@uiw/react-codemirror`) + 실시간 프리뷰 | 프리뷰에 공개 페이지와 같은 렌더러를 써서 결과가 일치한다 |
| Backend | **NestJS** | 모듈/DI 구조. Node 진영 엔터프라이즈 표준 |
| ORM | **Prisma** | 스키마 기반 타입 생성, 마이그레이션 |
| 검증 | **class-validator / class-transformer** | NestJS 기본 ValidationPipe 생태계 |
| API 문서/계약 | **@nestjs/swagger → OpenAPI** → FE에서 **openapi-typescript**로 타입 생성 | FE/BE 계약을 자동 동기화한다 |
| 인증 | **GitHub OAuth (passport-github2) + 허용 목록**, 세션은 **JWT (httpOnly 쿠키) + Refresh 토큰 회전** | 비밀번호를 저장하지 않고 GitHub 2FA를 활용한다. 관리자 1인 |
| 이미지 처리 | **sharp** | 업로드 시 WebP 변환 및 리사이즈 |
| 로깅 | **nestjs-pino** (pino) | JSON 구조화 로그 |
| Rate limit | **@nestjs/throttler** | 좋아요/조회수/로그인 남용 방지 |
| 보안 헤더 | **helmet** | |
| DB | **PostgreSQL** + 확장 `pg_trgm` — 운영 18(플랫폼 고정), 로컬 17 | 한글 부분일치 검색. CI 통합·E2E는 운영과 같은 18로 검사한다 (M-Deploy 1차) |
| BE 테스트 | **Jest + Supertest + Testcontainers(PostgreSQL)** | NestJS 기본. 실 DB로 통합 테스트 |
| FE 테스트 | **Vitest + Testing Library**, E2E/시각 회귀 **Playwright** | 디자인 검수(UI 기획서 §11)에도 Playwright를 쓴다 |
| 코드 품질 | **ESLint (flat config) + Prettier**, **Husky + lint-staged**, **commitlint**(Conventional Commits) | |
| 컨테이너 | **Docker** (로컬 DB는 Docker Compose) | 운영은 플랫폼(k3s)이 이미지를 실행한다. 이미지는 UID 10001·읽기 전용 루트 파일시스템에서 동작해야 한다 (§6-a) |
| 리버스 프록시 | **플랫폼 제공** (D6): Cloudflare(HTTPS·WAF·rate limit) → 터널 → NGINX Ingress(`/api`·`/uploads` → backend, 나머지 → frontend) | jblog 저장소에는 프록시 설정을 두지 않는다. 요구사항 충족 방식은 §6-a |
| CI / CD | **GitHub Actions** (lint · typecheck · test · build) + 태그 push 때 관리자 재사용 워크플로 `deploy-mono.yml`(커밋 SHA 고정) 호출 | 이미지는 GHCR, 배포 반영은 deploy-bot → ArgoCD (D6) |
| 운영 보조 | DB·미디어 백업과 모니터링은 **플랫폼(관리자) 담당**: 백업 단계 11(실데이터 반입 전 필수), 로그 검색(Loki, 14일), 외부 감시(UptimeRobot, 공개 때) | jblog는 헬스 엔드포인트(live·ready)를 제공한다 |
| 분석 (선택) | **Umami**(셀프호스팅, 같은 Postgres 사용 가능) | 쿠키 없는 방문 통계. MVP 이후 |

> 버전 고정: 프로젝트 초기화 시점의 최신 안정 버전을 `package.json`/`Dockerfile`에 정확히 명시한다 (`^` 범위 대신 lockfile로 고정).

### 2.2 검토했으나 채택하지 않은 대안

| 대안 | 채택하지 않은 이유 |
|---|---|
| Redis (조회수 버퍼, 캐시) | 개인 블로그 트래픽에서는 Postgres만으로 충분하다. 운영 컴포넌트 수를 줄이는 쪽을 택했다. 트래픽이 늘면 도입한다 |
| Elasticsearch / Meilisearch | 글 수백 개 규모에서는 `pg_trgm`으로 충분하다 |
| MinIO (S3 호환 저장소) | 단일 서버에서는 로컬 볼륨이 가장 단순하다고 봤다. 운영 플랫폼이 Garage(S3 호환)를 제공하므로 운영은 S3로 바꿨다(D7, 2026-12-11). 직접 MinIO를 운영하지는 않는다 |
| Headless CMS (Strapi 등) | 관리자 1인 + 자체 백엔드가 있으므로 불필요하다. 직접 구현하는 것 자체가 포트폴리오 가치도 있다 |
| GraphQL | 엔드포인트 수가 적고 캐시 전략이 단순해 REST가 적합하다 |

---

## 3. 시스템 아키텍처

운영(D6, 2026-12-11):

```
                                          ┌──────────── u-server k3s · namespace svc-jblog ─────────────┐
  Browser ─HTTPS─▶ Cloudflare ─터널─▶ NGINX │  /api/* · /uploads/* ─▶ backend (NestJS :8080)           │
 (방문자/관리자)   (WAF: /internal 403,     │  그 밖의 경로        ─▶ frontend (Next.js SSR :8080)      │
                  /api rate limit)         │  frontend ──(SSR fetch, API_INTERNAL_URL)──▶ backend      │
                                          │  backend ──(revalidate webhook)──▶ frontend               │
                                          │  backend ──▶ jblog-postgres (PostgreSQL 18)               │
                                          │  backend ──▶ Garage S3 (버킷 jblog-media, 클러스터 내부)   │
                                          │  backend ──▶ 인터넷 TCP 443만 (GitHub OAuth)              │
                                          │  migration Job(배포마다 먼저, owner 계정) ─▶ DB           │
                                          └──────────────────────────────────────────────────────────┘
```

- **동일 오리진**: 브라우저는 `https://jblog.jsnspace.com/api/*`로 API를 호출한다. Ingress가 경로로 나누므로 **CORS가 필요 없고** 인증 쿠키를 `SameSite=Lax`로 쓸 수 있다.
- **SSR fetch**: Next.js 서버는 클러스터 내부 주소(`API_INTERNAL_URL=http://jblog-backend:8080`)로 API를 직접 호출한다. 두 방향 통신은 NetworkPolicy로 허용된 것만 된다.
- **캐시 무효화**: 공개 상태가 바뀌는 이벤트(발행, 수정사항 발행, 예약 시각 도달, 비공개 전환, 삭제, slug 변경)마다 API가 내부망으로 web의 `/internal/revalidate`(시크릿 헤더)를 호출해 태그 캐시를 지운다. 초안·작업본 저장은 호출하지 않는다. 실패하면 재시도하고 관리자 화면에 표시한다 ([백엔드 §5.7](./01_backend_plan.md#57-캐시-정책--무효화)). frontend는 **복제 1개**로 운영한다(태그 캐시가 파드 안에 있어서, §6-a).
- **내부 경로**: `/internal/*`는 web↔api 내부 통신 전용이다 (원문 Markdown 조회, revalidate webhook). 외부 요청은 Cloudflare 규칙이 403으로 막고, backend의 `/internal/*`는 Ingress 경로(`/api`·`/uploads`)에 없어 외부에서 닿지 않는다 (§6-a).
- **이미지**: API가 S3 저장소(운영) 또는 로컬 디스크(개발)에 저장하고, `/uploads/*` 요청은 **backend가 저장소에서 읽어 응답**한다 (UUID 파일명 + 장기 캐시 헤더). M7 전 비공개 미디어도 이 경로에서 backend가 판정한다 ([03 §4.3](./03_ai_authoring_mcp_plan.md#43-비공개-미디어-m7-선행-과제)).
- **로컬 개발**: §6 local 행. 운영 구조 중 경로 나눔만 Next.js `rewrites`로 재현한다.
- 처음 설계(v0.1~v0.15)의 "VPS + Docker Compose + Nginx" 그림은 D6 변경 이력으로만 남는다. 각 기획 문서의 "Nginx" 표기는 §6-a 요구사항의 예시였고, 운영의 실제 구현은 §6-a 표를 따른다.

---

## 4. 저장소 구조 (모노레포)

```
jblog/
├── frontend/                # Next.js (공개 사이트 + /admin), 패키지 @jblog/frontend
│   ├── src/                 # app/, features/, components/, lib/ (기능별 구조 D26, 상세: 프론트엔드 §3)
│   │   ├── lib/markdown/    # remark/rehype 파이프라인 (공개 페이지 + 에디터 프리뷰)
│   │   └── generated/       # backend/openapi.json → openapi-typescript 생성 타입 (수동 수정 금지)
│   ├── e2e/                 # Playwright
│   └── public/
├── backend/                 # NestJS, 패키지 @jblog/backend
│   ├── src/ · test/ · prisma/   # 상세: 백엔드 §2
│   └── openapi.json         # Swagger에서 생성. FE·BE 사이의 유일한 계약
├── infra/
│   ├── docker-compose.yml           # 로컬 개발 (db만 또는 전체)
│   ├── docker-compose.prod.yml      # 운영
│   ├── nginx/default.conf
│   └── scripts/backup.sh
├── docs/
│   ├── ui_design/
│   └── plan/
├── .github/workflows/        # ci.yml (deploy.yml은 D6 결정 후)
├── eslint.config.mjs · tsconfig.base.json · .prettierrc.json · commitlint.config.mjs   # 도구 설정 (코드 공유 아님)
├── turbo.json
├── pnpm-workspace.yaml       # frontend, backend
└── .env.example
```

**분리 원칙 (D25)**: `frontend`와 `backend`는 각자 `package.json`·의존성·Dockerfile을 갖는 독립 프로젝트다. 서로의 코드를 import하지 않고(ESLint `no-restricted-imports`로 오류 처리), 둘을 잇는 것은 HTTP API와 그 계약 파일 `backend/openapi.json`뿐이다. 공용 코드 패키지는 만들지 않는다.

---

## 5. 콘텐츠 작성 방식 (추천안 상세)

### 5.1 원칙

- **원본은 Markdown 텍스트**로 DB(`posts.content_md`)에 저장한다. HTML은 저장하지 않는다. 렌더링 시점에 변환하고 ISR로 캐시한다.
  - 렌더러를 개선하면(예: 코드블록 스타일 변경) 모든 글에 즉시 반영된다.
  - 저장 포맷이 표준 Markdown이라 나중에 다른 플랫폼으로 옮기기 쉽다.
- **블로그 글과 포트폴리오를 다르게 다룬다.**
  - 블로그 글, 프로젝트 상세 본문: **자유 형식 Markdown**
  - 프로필, 기술스택, 경력, 프로젝트 메타(기간/역할/링크): **구조화된 폼 입력**. 디자인의 카드/타임라인 레이아웃을 데이터로 정확히 채우기 위해서다.

### 5.2 글 작성 흐름

```
/admin/posts/new
 ┌ 제목 / slug(자동생성·수정 가능) / 카테고리 / 태그 / 요약 / 커버 이미지 ┐
 ├──────────────── 에디터 (CodeMirror) ────────┬──── 실시간 프리뷰 ───────┤
 │ ## 제목                                     │ (공개 페이지와 같은 렌더러 │
 │ ```ts                                       │  + 같은 CSS → 실제 화면과  │
 │ const a = 1                                 │  동일하게 보임)            │
 │ ```                                         │                            │
 │ [이미지 붙여넣기/드래그 → 자동 업로드 → ![](url) 삽입]                    │
 └──────────────────────────────────────────────────────────────────────────┘
 [임시저장(자동 30초)]  [미리보기(새 탭)]  [발행 / 예약 발행]
```

| 상태 | 설명 |
|---|---|
| `DRAFT` | 작성 중. 공개 목록에 노출되지 않는다. 관리자만 `/admin/preview/[id]`로 볼 수 있다 |
| `PUBLISHED` | 공개. `published_at` 기준으로 정렬한다 |
| 예약 (별도 상태 아님) | `PUBLISHED` + 미래 `published_at`. 공개 API는 `published_at <= now()`로 거르고, 1분 주기 작업이 예약 시각이 된 글의 캐시를 지워 **시각 + 약 1분 안에** 노출한다 |
| 발행 + 편집 중 | 발행된 글을 고치면 공개본은 그대로 두고 **작업본(`PostDraft`)** 에 저장한다 (자동저장 포함). **[수정사항 발행]** 을 눌러야 공개 페이지에 반영된다 ([백엔드 §5.1](./01_backend_plan.md#51-글-상태--저장--발행)) |

**에디터 편의 기능 (MVP)**: 이미지 붙여넣기/드래그 업로드, 자동 임시저장(로컬스토리지 + 30초 서버 저장), 단축키(Cmd+S 저장, Cmd+B/I), 읽는 시간 자동 계산, slug 자동 생성(한글 제목은 직접 입력 유도).

**지원 Markdown 문법**: GFM(표, 체크리스트, 취소선), 코드블록 + 언어 + 파일명(` ```ts title="a.ts" `), 인용문(디자인 Quote 스타일), 이미지 캡션(`![alt](url "caption")`), 헤딩 자동 앵커(TOC 생성), 콜아웃(`> [!NOTE]`, GitHub 문법).

### 5.3 백업 / 이식성

- DB 일일 백업(`pg_dump`)과 업로드 폴더 백업(rsync)
- 관리자 **"Markdown 내보내기"** 기능(P1): 전체 글을 front-matter가 붙은 `.md` 파일 zip으로 다운로드한다. Git 기반 방식으로 옮겨갈 출구를 확보하는 기능이다.

---

## 6. 환경 구성

| 환경 | 구성 |
|---|---|
| **local** | `docker compose up db` 로 PostgreSQL만 띄우고, `pnpm dev`로 web(3000)과 api(4000)를 호스트에서 실행한다. web의 `/api/*`는 Next.js `rewrites`로 4000에 프록시해 운영의 동일 오리진 구조를 재현한다 |
| **prod** | u-server k3s (D6). 환경변수는 플랫폼이 넣는다: 공통 `PORT`, backend `DATABASE_URL`·`PG*`·`S3_*`(이름은 §6-a), 그 밖의 값은 관리자 저장소 `infra-apps`의 `apps/jblog/` 값 파일(`env`)과 봉인된 비밀값(SealedSecret, backend·frontend 따로). 운영 값 목록은 §6-a |

공통 환경변수 (`.env.example`):

```
# db
POSTGRES_USER=jblog
POSTGRES_PASSWORD=change-me
POSTGRES_DB=jblog
DATABASE_URL=postgresql://jblog:change-me@localhost:5432/jblog?schema=public

# api
API_PORT=4000
FEATURE_REACTIONS=false          # 조회수·좋아요 (M6에서 true). web에도 같은 값 전달
JWT_ACCESS_SECRET=
JWT_REFRESH_SECRET=
GITHUB_CLIENT_ID=                # GitHub OAuth App (운영/로컬 분리 등록)
GITHUB_CLIENT_SECRET=
GITHUB_CALLBACK_URL=http://localhost:3000/api/auth/github/callback
ADMIN_GITHUB_ID=                 # 허용할 GitHub 숫자 ID (login 아님)
INTERNAL_API_KEY=                # web→api 내부 요청 전용 (contentMd 조회)
MEDIA_STORAGE=local             # 미디어 저장소: local(개발·테스트, UPLOAD_DIR) | s3(운영, 플랫폼이 넣는 S3_* 사용) (D7)
UPLOAD_DIR=/data/uploads         # MEDIA_STORAGE=local일 때만
PUBLIC_UPLOAD_BASE_URL=/uploads
WEB_REVALIDATE_URL=http://web:3000/internal/revalidate   # 로컬: http://localhost:3000/internal/revalidate
REVALIDATE_SECRET=
VISITOR_HASH_SALT=               # 조회수 중복판정용. FEATURE_REACTIONS=true일 때만 필수. 값은 그대로 두고 해시에 날짜를 넣어 매일 달라지게 한다
# JBLOG_SKIP_ENV_FILE=1         # 테스트 실행 전용(풀스택 E2E). backend/.env 파일을 읽지 않고 셸 값만 쓴다. 운영·개발에는 넣지 않는다 (M3-E)
TEST_DATABASE_URL=postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@localhost:5432/jblog_test?schema=public   # 실제 값으로 바꿔 쓴다. 테스트 전용(통합·풀스택 E2E). 로컬 DB 컨테이너 안의 별도 DB, 이름은 _test로 끝나야 한다. 테스트가 매번 비운다 (M3-F)

# web
API_INTERNAL_URL=http://localhost:4000   # SSR용 (prod: http://api:4000)
NEXT_PUBLIC_SITE_URL=http://localhost:3000
REVALIDATE_SECRET=
JWT_ACCESS_SECRET=               # middleware에서 jb_at 검증 (api와 동일 값)
INTERNAL_API_KEY=

# web 빌드 전용 (런타임 설정 아님, 비밀값 아님)
# JBLOG_DEV_PAGES=1              # 개발·검수 빌드에서만 /dev/* 페이지 포함. 운영 빌드에서는 넣지 않음 (M1-03)
# JBLOG_DEV_ALLOWED_ORIGINS=     # 개발 서버(pnpm dev)만. 같은 네트워크의 휴대폰 등에서 접속할 호스트(쉼표 구분, 예: 192.168.0.10). 비우면 localhost만 (#77)
```

### 6-a. 운영 배포 구성 (M-Deploy 1차)

> 제목 변경: "배포 보류 범위"(v0.4~v0.15) → 이 절 (D6 확정, 2026-12-11). 앵커가 바뀌었으니 다른 문서의 링크는 이 절을 가리킨다.

플랫폼 규칙은 관리자 문서가 기준이다: 배포 가이드(`1_infra/agent/DEPLOY-GUIDE.md`), 온보딩 계획(`1_infra/docs/06-onboarding-jblog-space-hub.md`, 이하 docs/06), 관리자와의 요청·답변(`1_infra/docs/comms/jblog.md`). jblog 저장소는 관리자 저장소를 수정하지 않는다.

**역할 나눔**

| jblog (이 저장소) | 플랫폼 관리자 |
|---|---|
| 앱 코드·Dockerfile·마이그레이션, CI와 배포 워크플로 호출부, 릴리스 PR·태그 | 클러스터·차트·Ingress·NetworkPolicy, Cloudflare(HTTPS·WAF·route), DB·버킷 생성, 백업, 메모리 한도, 재사용 워크플로 |
| `infra-apps/apps/jblog/`의 env·replicas·size·비밀값 PR (배포 가이드 §6, 자동 머지) | 관리자 고정값(probe 경로, migration 명령, SSR, backendPaths, quota) |

**앱이 지켜야 하는 실행 조건** (차트가 강제)

| 항목 | jblog 구현 |
|---|---|
| 포트 8080 | backend는 `API_PORT=8080`(env), frontend는 플랫폼이 넣는 `PORT=8080` |
| 실행 사용자 UID 10001, 루트 파일시스템 읽기 전용, 쓰기는 `/tmp`만(512Mi, 파드 교체 시 사라짐) | 두 Dockerfile `USER 10001`·`HOME=/tmp`. Next.js 캐시(ISR·fetch·route)는 사용자 정의 `cacheHandler`로 `/tmp` 또는 메모리. 영구 데이터는 DB·S3에만 |
| 헬스 체크 | backend: live `GET /api/health/live`(DB 확인 없음) · ready `GET /api/health`(DB ping). frontend: `GET /healthz`(backend 호출 없음). Dockerfile `HEALTHCHECK`는 두지 않는다(플랫폼 probe가 대신) |
| 마이그레이션 | 앱 시작 때 실행하지 않는다. 배포마다 migration Job이 이미지 안의 `prisma migrate deploy`를 owner 계정으로 먼저 실행하고, backend는 app 계정으로 뜬다 |
| 종료 | SIGTERM에 연결 정리 후 30초 안에 종료 |
| 로그 | stdout JSON(pino). 비밀번호·토큰 금지 (로그는 AI 제공자도 읽는다) |
| 이미지 안 비밀값 금지 | 빌드 인자는 `NEXT_PUBLIC_SITE_URL`(비밀 아님)만. `.dockerignore`에 `.env*` |

**배포·호환 규칙** (docs/06 §2-1·§2-3)

- 태그 하나로 두 컴포넌트가 함께 배포되지만 **원자적이지 않다.** migration 동안 이전 backend가, backend 교체 동안 이전 frontend가 돈다. 그래서 **이전 backend ↔ 새 DB**, **이전 frontend ↔ 새 backend**가 동작해야 한다. 컬럼 삭제·이름 변경, API 삭제 같은 깨지는 변경은 두 번의 릴리스로 나눈다(expand → migrate → contract).
- 다운 마이그레이션은 쓰지 않는다. 되돌림은 앞으로 가는 새 마이그레이션이다. migration이 SQL 실행 중 실패하면 새 태그만으로 해결되지 않는다(관리자의 `migrate resolve` 절차). 그래서 마이그레이션은 트랜잭션 안에서 실행되게 쓰고, 되돌릴 수 없는 변경은 태그 전에 개발자 승인 + 관리자 백업을 받는다.
- frontend 복제는 1개(태그 캐시가 파드마다 따로라서). 이미지 롤백은 DB를 되돌리지 않는다.
- 릴리스 흐름: `dev` → `main` **릴리스 PR**(개발자가 생성·머지, `main` 대상 CI 필수 통과) → `main` 커밋에 `vX.Y.Z` 태그(개발자가 지시할 때만, 배포 가이드 §4). 상세는 협업 §5.

**처음 설계한 프록시 요구사항의 충족 방식**

| 요구사항 | 출처 | 운영 구현 |
|---|---|---|
| 브라우저 기준 web과 api의 **동일 오리진** (`/api/*` → api, 나머지 → web) | §3 | Ingress `backendPaths: [/api, /uploads]`, 나머지 frontend |
| `/internal/*` 경로의 **외부 차단** | §3, 백엔드 §4.5 | Cloudflare 보안 규칙(`/internal`로 시작하면 403). backend의 `/internal/*`는 Ingress 경로 밖이라 외부에서 닿지 않고(frontend로 가서 404), frontend `/internal/revalidate`는 비밀값 검사 + 다른 namespace는 NetworkPolicy로 거부. 공개 전에 시험한다(docs/06 T-J6·T-J9) |
| 외부 요청의 `X-Internal-Key` 헤더 제거 | 04 §2.2-④ | **제거하지 않는다(수용).** 내부 키로 인증하는 라우트는 `/internal/*`뿐이고(`@InternalOnly`, 부팅 검사), 이 경로는 외부에서 닿지 않는다. 외부가 `/api/*`에 이 헤더를 붙여도 쓰이지 않는다 |
| `X-Forwarded-For` 전달 (조회수 중복 판정, Throttle) | 백엔드 §5.2 | NGINX가 실제 IP를 오른쪽 끝에 붙인다 → `trust proxy 1` 유지(docs/06 J6 실측). `X-Forwarded-Proto`는 항상 `http`라 https 판단에 쓰지 않는다(쿠키 `Secure`는 항상 켬) |
| 업로드 파일 서빙 + 비공개 미디어 인증 서브요청(M7) | 백엔드 §5.5, 03 §4.3 | backend가 `/uploads/*`를 S3에서 읽어 응답. M7 비공개 미디어도 backend가 같은 경로에서 판정한다(Nginx `auth_request` 불필요) |
| `/admin/**` 응답 `X-Robots-Tag`, `Cache-Control: no-store` | 04 §1.4 | 앱이 이미 넣는다(frontend `proxy.ts`·`admin/layout.tsx`). 운영에서 회귀 확인 |
| HTTPS (Secure 쿠키 전제) | 04 §1.3 | Cloudflare가 종단. 클러스터 안은 http |
| DB·업로드 파일 백업 | 백엔드 §8 | 관리자 백업 단계 11. **완료 전에는 실데이터를 넣지 않고 합성 데이터로만 검증**한다 |
| 업로드 크기 | 백엔드 §5.5 | 앱 한도 10MB < 플랫폼 95MB |
| `/api` 요청 빈도 | — | Cloudflare가 IP당 10초 100회 초과 시 10초 차단(모든 서비스 공유). 프론트가 `/api`를 과도하게 호출하지 않는다 |

**운영 값** (값 자체는 `infra-apps`에, 비밀값은 봉인해서. 여기에는 이름만)

| 대상 | env (일반) | 비밀값 |
|---|---|---|
| backend | `NODE_ENV=production`, `API_PORT=8080`, `MEDIA_STORAGE=s3`, `GITHUB_CALLBACK_URL`(`https://jblog.jsnspace.com/api/auth/github/callback`), `ADMIN_GITHUB_ID`, `PUBLIC_UPLOAD_BASE_URL=/uploads`, `WEB_REVALIDATE_URL`(`http://jblog-frontend:8080/internal/revalidate`) | `INTERNAL_API_KEY`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `REVALIDATE_SECRET` |
| frontend | `API_INTERNAL_URL`(`http://jblog-backend:8080`), `NEXT_PUBLIC_SITE_URL`(`https://jblog.jsnspace.com`, 빌드 인자로도) | `INTERNAL_API_KEY`, `JWT_ACCESS_SECRET`, `REVALIDATE_SECRET` |
| 플랫폼이 넣음 (설정 금지) | `PORT`, `DATABASE_URL`, `PG*`, `S3_ENDPOINT`·`S3_REGION`·`S3_BUCKET`·`S3_MAX_UPLOAD_MIB`·`S3_RW_ACCESS_KEY_ID`·`S3_RW_SECRET_ACCESS_KEY`·`S3_RO_ACCESS_KEY_ID`·`S3_RO_SECRET_ACCESS_KEY` | — |

- `env`·비밀값 키 규칙: `^[A-Z][A-Z0-9_]*$`. `DB_`·`S3_`·`PG`로 시작하는 키, `DATABASE_URL`, `NODE_OPTIONS`는 jblog가 정의할 수 없다(플랫폼 예약).
- 운영 GitHub OAuth App은 로컬과 따로 등록한다(개발자). 비밀값은 개발자의 `.env`에서 봉인한다(배포 가이드 §6).

### 6-b. 민감 정보 관리 규칙 (필수)

**민감 정보는 코드에 하드코딩하지 않고, 반드시 `.env` 파일(환경변수)로만 주입한다.** 모든 에이전트와 개발자에게 적용되며, 위반은 Codex 검수에서 "높음"으로 다룬다.

**민감 정보의 범위**

| 구분 | 예 |
|---|---|
| 비밀값 | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `GITHUB_CLIENT_SECRET`, `REVALIDATE_SECRET`, `INTERNAL_API_KEY`, `VISITOR_HASH_SALT`, DB 비밀번호, MCP 토큰, 외부 서비스 API 키 |
| 접속 정보 | `DATABASE_URL`(계정·비밀번호 포함), 내부 서비스 주소 중 환경마다 다른 값 |
| 개인 식별 설정 | `ADMIN_GITHUB_ID`, `GITHUB_CLIENT_ID` |

**파일 구성**

| 파일 | 내용 | git |
|---|---|---|
| `backend/.env` | API 서버의 실제 값 | **커밋 금지** (`.gitignore`) |
| `frontend/.env.local` | 웹 서버의 실제 값 | **커밋 금지** |
| `infra/.env` | 로컬 Docker Compose(PostgreSQL) 값 | **커밋 금지** |
| `backend/.env.example`, `frontend/.env.example`, `infra/.env.example` | 변수 이름과 설명만. **값은 비우거나 `change-me` 같은 자리표시자** | 커밋 |
| GitHub Actions Secrets | CI에 필요한 값 | 저장소 밖 |

**코드 작성 규칙**
1. 비밀값·접속 정보는 코드, 테스트, 시드, 문서 예시, Dockerfile, CI 워크플로 파일 어디에도 실제 값으로 쓰지 않는다. 코드는 **설정 모듈을 통해서만** 읽는다 (백엔드: `@nestjs/config` + 스키마 검증, 프론트엔드: `frontend/src/lib/env.ts` 한 곳).
2. 앱 시작 시 필수 환경변수를 **스키마로 검증**하고, 없거나 형식이 틀리면 즉시 실패시킨다. 비밀값에 기본값(fallback)을 두지 않는다 (`process.env.JWT_SECRET ?? 'dev-secret'` 금지).
3. 프론트엔드에서 `NEXT_PUBLIC_`으로 시작하는 변수는 **브라우저 번들에 포함**되므로 비밀값을 절대 넣지 않는다. 비밀값은 서버 컴포넌트·Route Handler·middleware에서만 읽는다.
4. 로그·에러 응답·Codex 검수 입력·작업 지시서·PR 본문에 비밀값을 출력하지 않는다 (pino redact 대상에 포함, 05 §9 지시서 규칙).
5. 테스트는 실제 비밀값을 쓰지 않는다. 테스트용 값은 테스트 설정에서 무작위로 생성하거나 명백한 더미 값을 쓰고, DB는 Testcontainers가 만든 접속 정보를 쓴다.
6. 새 환경변수를 추가하면 같은 PR에서 해당 `.env.example`과 이 문서의 변수 목록을 갱신한다 (DevOps 담당, 05 §5.3).

**검사 장치**
| 장치 | 내용 |
|---|---|
| `.gitignore` | `.env`, `.env.*` 무시, `!.env.example`만 예외 |
| pre-commit 훅 | 비밀정보 패턴 검사 (03 §4.2 시크릿 스캐너 규칙 재사용), `.env` 파일 커밋 차단. 자리표시자라도 `스킴://이름:값@` 형태의 접속 URL은 거부되므로 문서·예시는 문장이나 `{사용자}` 형태로 쓴다 |
| GitHub Secret scanning + Push protection | 공개 저장소 무료 기능 (05 §5.1-a) |
| ESLint | `process.env` 직접 접근을 설정 모듈 밖에서 금지 (`no-restricted-properties`) |
| Codex 검수 | 하드코딩된 비밀값·접속 정보, `NEXT_PUBLIC_` 비밀값, 비밀값 기본값을 "높음"으로 지적 (`AGENTS.md`) |

---

## 7. 마일스톤

| 단계 | 범위 | 산출물 |
|---|---|---|
| **M0 셋업** (2~3일) | 모노레포, Docker(db), Prisma 스키마/마이그레이션, ESLint/Prettier/Husky, CI(lint·test·build) | 빈 앱 두 개가 CI 통과 |
| **M1 디자인 시스템** | UI 기획서 §10 미확정 항목 확정 → Tailwind 토큰, 폰트, 테마, 공통 컴포넌트(Navbar/Footer/Card/Badge/Button) | Storybook 대신 `/dev/components` 페이지 |
| **M2 블로그 읽기** | API: posts/categories/tags 공개 조회 + 검색, 원문 내부 API(`/internal/*`), 응답별 캐시 헤더. Web: Home(블로그 섹션), /blog(+태그 필터), /blog/[slug], /search, 복사 방지 | 시드 데이터로 공개 블로그 동작 |
| **M3 관리자 & 작성** | 인증, /admin 레이아웃, 글 CRUD, **초안/작업본 분리 + 수정사항 발행 + 충돌 검사**, 에디터 + 프리뷰, 미디어(이미지·PDF, 사용처 추적), **캐시 갱신 outbox + 예약 발행 cron**, slug 영구 예약·301 | 실제로 글을 써서 발행·수정 가능. **완료 기준**: ① 발행 글을 편집해도 수정사항 발행 전에는 공개 페이지가 바뀌지 않음 ② 발행·비공개·삭제·slug 변경 시 캐시 갱신 이벤트가 같은 트랜잭션에 기록되고, 서버를 재시작해도 처리됨 ③ 이벤트 처리 완료 **이후의 새 요청**은 목록/상세/RSS/사이트맵 모두 최신 상태 (이미 열린 화면은 새로고침 시 반영, [백엔드 §5.7-⑤](./01_backend_plan.md#57-캐시-정책--무효화)) |
| **M4 포트폴리오** | 프로필/기술스택/경력/프로젝트 API + 관리자 폼 + Home/Projects/About 페이지 | 디자인 기획서의 전체 페이지 완성 |
| **M5 품질 & 릴리스 준비** | SEO(sitemap/RSS/OG), 디자인 검수(컴포넌트 ±2px / 재구성 페이지 규칙 검사), E2E(조회수·좋아요 제외), 운영용 Docker 이미지 빌드 검증. 조회수·좋아요는 화면에 없다(스위치 `FEATURE_REACTIONS`는 M6에서 기능과 함께 만든다). **배포는 별도 마일스톤(M-Deploy). 블로그 1차 배포(M-Deploy 1차)는 M4 전에 한다(D18)** | **릴리스 준비 완료 (MVP 완료)** |
| **M-Deploy 1차 (블로그)** | 플랫폼 실행 조건에 맞춘 앱 작업(마이그레이션 분리·UID 10001·헬스 live/ready·읽기 전용 Next.js 캐시·S3 미디어), CI 배포 워크플로 연결, 릴리스 흐름. 이어서 관리자 온보딩(합성 데이터) → 백업 단계 11 → 실데이터·공개 (§6-a, [계획](../work/MD1/plan.md)) | 블로그가 `https://jblog.jsnspace.com`에서 동작 |
| **M6 조회수·좋아요** | 집계 API(`PostViewDaily`), 중복 방지, UI, 대시보드 통계, M6 E2E | `FEATURE_REACTIONS=true`로 켬 |
| **M7 AI 자동 작성** | **선행: 비공개 미디어** → MCP 서버(토큰, Tools, Prompts), AI 초안함, 프로필 제안 승인, 시크릿 스캐너 ([상세](./03_ai_authoring_mcp_plan.md)) | Claude Code/Codex로 초안 작성 가능 |

---

## 8. 남은 확인 사항 (구현 전 결정 필요)

| # | 항목 | 기본안 (응답 없으면 이대로 진행) |
|---|---|---|
| ~~Q0~~ | ~~배포 인프라 (D6)~~ | **확정 (2026-12-11)**: u-server k3s, 방식 2 (D6, §6-a) |
| ~~Q1~~ | ~~도메인~~ | **확정 (2026-12-11)**: `jblog.jsnspace.com` (관리자가 Cloudflare에 등록, 공개는 백업 단계 11 뒤) |
| ~~Q2~~ | ~~관리자 로그인 방식~~ | **확정 (D10)**: GitHub OAuth + 허용 목록 |
| Q3 | 블로그 카테고리 초기 목록 | 관리자에서 자유롭게 생성 (시드: Backend, Frontend, DevOps, Retrospect) |
| Q4 | UI 기획서 §10 미확정 9개 항목 | Figma MCP 한도가 리셋된 뒤 확인 (M1 시작 시) |
| Q5 | Next.js 버전과 `revalidateTag` 시그니처 | **해결 (M0-05, 2026-11-21)**: Next.js 16.4.6, `revalidateTag(tag, { expire: 0 })`이 즉시 만료. 기획 예시와 일치 ([프론트엔드 §4](./02_frontend_plan.md#4-라우팅--렌더링-전략)) |

### 구현 착수 조건

| 시점 | 확정되어 있어야 할 것 | 문서 위치 |
|---|---|---|
| M0~M1 | 없음 (바로 시작 가능) | |
| M3 전 | 작업본 필드·버전 규칙, outbox 캐시 갱신, 완료 기준, slug 영구 예약 | [백엔드 §5.1, §5.7](./01_backend_plan.md#5-핵심-로직) |
| M4 전 | 프로젝트·기술스택·사이트맵 캐시 태그 의존성 | [백엔드 §5.7-②③](./01_backend_plan.md#57-캐시-정책--무효화) |
| M5 전 | 조회수·좋아요의 기능·UI·테스트를 M5 범위에서 빼고 M6로 나눔(기능 스위치도 M6에서 만든다, 2026-12-31) | [프론트엔드 §7.2, §10](./02_frontend_plan.md#10-테스트-전략) |
| M7 전 | 비공개 미디어 인증·캐시·이미지 최적화·공개 철회 범위 | [03 §4.3](./03_ai_authoring_mcp_plan.md#43-비공개-미디어-m7-선행-과제) |

---

## 9. 변경 이력

| 버전 | 날짜 | 내용 |
|---|---|---|
| v0.1 | 2026-11-20 | 최초 작성 (개요, 백엔드, 프론트엔드), AI 자동 작성(03), 접근 통제·복사 방지(04) 추가 |
| v0.2 | 2026-11-20 | [기획 검토 피드백](./feedback/2026-11-20_plan_review.md) 반영: 공개본/작업본 분리(3.1), `/internal/*` 경로 분리(3.2), 응답별 캐시 정책·원문 별도 엔드포인트(3.3), 예약 발행 cron·`SCHEDULED` 정리(3.4), 이벤트별 무효화·재시도·slug 301(3.5), 미디어 사용처 추적·M7 전 비공개 미디어(3.6), tokenVersion 즉시 차단(3.7), `PostViewDaily`·조회수 정의(3.8), 방문자 경로·프로젝트 카드 보강·Featured 조건부(4.1~4.3), 연락처 복사 예외(4.4), 문서 불일치 5건(5장), 메타 텍스트 대비(5장), MCP 원격 URL 제거·토큰 발급자·`aiEditable`(6장), M5↔M6 순서 교체(7장) |
| v0.3 | 2026-11-21 | [2차 검토 피드백](./feedback/2026-11-20_plan_review_02.md) 반영: 비공개 미디어 인증 결과 무캐시·200/401+404 변환(3.1), 비공개 이미지 `unoptimized`·공개 철회 범위·유출 대응 절차(3.2), 이벤트 기반 기본/시간 기반 보조·즉시 만료·완료 기준 4구분(3.3), 캐시 갱신 outbox(`RevalidateEvent`)·`JobState`(3.4), 작업본 필드별 반영 규칙·버전 규칙·예약 시각 유지(3.5), slug 영구 예약(`PostSlug`)·상세 단일 내부 응답(3.6), 태그·기술스택·사이트맵 캐시 의존성(3.7), 연락처 예외 이벤트 일관 적용(4.1), placeholder 대비(4.2), MVP = M5 운영 오픈·조회수/좋아요는 M6 기능 스위치(4.3), MVP 스키마에서 M7 관계 제거(4.4), 프로젝트 열 수·개요 표 정리(4.5) |
| v0.4 | 2026-11-21 | 배포 보류(D6 변경, §6-a 배포 보류 범위·인프라 무관 요구사항, M5를 "품질 & 릴리스 준비"로, CD 보류), 협업 아키텍처 문서(05) 추가(D22) |
| v0.5 | 2026-11-21 | [3차 검토 피드백](./feedback/2026-11-21_plan_review_03.md) 반영: 공개 저장소(D23), 첫 작업본 생성 공개본 버전 검사(백엔드 §5.1), 예약 글·본문 교체 시 미디어 공개 여부 재계산(03 §4.3), 경로별 인증·CSRF 표(백엔드 §5.6), 입력 요소 복사 예외(04 §2.2), UI 검수 기록 경로, BE-10 배포 작업 분리(BE-12, M-Deploy), AI 프로젝트 썸네일 공개 시 필수, 협업 절차 보완(05 v0.3) |
| v0.6 | 2026-11-21 | [에이전트 팀 가이드 검토](./feedback/2026-11-21_agent_team_guide_review.md) 반영: 에이전트 실행 방식·모델 배정·테스트 환경 책임(D24, 05 v0.4) |
| v0.7 | 2026-11-21 | [4차 검토 피드백](./feedback/2026-11-21_plan_review_04.md) 반영: 작업본 고유 ID·강제 발행 확인 버전(백엔드 §5.1), refresh 원자적 회전·10초 동시 갱신 유예·탭 간 Web Locks(백엔드 §5.6, 프론트엔드 §7.1), 동시 실행 보장·필수 시나리오(백엔드 §5.8), 상세 조회 스냅샷, slug 복귀 금지(D20), outbox 재시도 횟수 정의, HTTP 캐시 지연 설명, 글별 AI 표기 필드(03), 협업 절차 보완(05 v0.5) |
| v0.8 | 2026-11-21 | 민감 정보 관리 규칙 추가(§6-b): 하드코딩 금지·`.env`로만 주입, 파일 구성, 코드 규칙, 검사 장치. 05·01·02에 참조 반영 |
| v0.9 | 2026-11-21 | 저장소 구조를 `frontend/`·`backend/` 분리 구조로 변경하고 공용 코드 패키지 제거(D25, §4). API 타입은 `backend/openapi.json`에서 프론트엔드 안으로 생성, Markdown 파이프라인은 프론트엔드 내부 모듈. 01·02·04·05 경로 반영 |
| v0.10 | 2026-11-21 | 프론트엔드를 기능별 구조(`features/`)로 전환하고 계층 import 규칙 추가(D26, 프론트엔드 §3). 백엔드 구조는 그대로 |
| v0.11 | 2026-11-22 | §6-b 검사 장치에 접속 URL 예시 표기 규칙 추가 (M0 report §8 제안 10) |
| v0.12 | 2026-11-22 | §6 환경변수 목록에 web 빌드 전용 `JBLOG_DEV_PAGES` 추가 (M1-03, `/dev/components` 운영 404 — M1 G1 승인) |
| v0.13 | 2026-11-28 | §6 환경변수 목록에 web 개발 서버 전용 `JBLOG_DEV_ALLOWED_ORIGINS` 추가 (#77, 휴대폰 접속 확인용 — 개발자 요청) |
| v0.14 | 2026-11-30 | §6 api 환경변수에 테스트 실행 전용 `JBLOG_SKIP_ENV_FILE` 추가 (M3-E Codex r2 — 풀스택 E2E가 `.env` 파일을 읽지 않게, 개발자 결정) |
| v0.15 | 2026-12-01 | §6 api 환경변수에 테스트 전용 `TEST_DATABASE_URL` 추가. 통합 테스트·풀스택 E2E가 임시 컨테이너 대신 로컬 DB 컨테이너 안의 테스트 전용 DB를 쓴다 (M3-F, 개발자 지시 — 임시 DB 컨테이너·이미지·볼륨 금지) |
| v0.16 | 2026-12-11 | 배포 결정(M-Deploy 1차 MD1-00, G2): D6 u-server k3s·방식 2, D7 운영 미디어 S3(Garage)·`/uploads` backend 응답·`MEDIA_STORAGE`, D18 블로그 1차 배포를 M4 전에, §2 스택(프록시·CI/CD·운영 보조·DB 18), §3 운영 구성도, §6 prod·`MEDIA_STORAGE`, §6-a를 "운영 배포 구성"으로 재작성(실행 조건·호환 규칙·프록시 요구사항 충족 방식·운영 값 이름), §7 M-Deploy 1차 행, §8 Q0·Q1 확정 |
| v0.17 | 2026-12-31 | §7·§8: 조회수·좋아요 기능 스위치 `FEATURE_REACTIONS`를 M5 전이 아니라 M6에서 기능과 함께 만든다. M5는 조회수·좋아요가 화면에 없는 것만 시험한다 (M4-12, G2 개발자 결정) |
| v0.18 | 2027-01-02 | D18: 조회수·좋아요는 끈 채로 `v0.4.0`을 배포해 확인한 뒤 켠다. §6: `VISITOR_HASH_SALT`는 스위치를 켰을 때만 필수 (M6-00, G1 개발자 결정) |
