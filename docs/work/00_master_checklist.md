# jblog 전체 작업 체크리스트

> 작업이 하나 끝날 때마다 체크한다. 이 문서는 진행 상황 기록이며, 작업 내용의 기준은 각 기획 문서다.
> 작성일 2026-11-21 · 기준 문서: [개요](../plan/00_overview.md) v0.8, [협업 아키텍처](../plan/05_collaboration_architecture.md) v0.5

## 사용법

- **체크 방법**: `dev`는 직접 push가 막혀 있으므로, **작업 PR 안에서 자기 항목을 체크**한다 (기록 단계, 검수 전 커밋). PR이 Merge되면 체크도 함께 반영되고, Merge되지 않으면 반영되지 않는다. 즉 `dev`의 체크리스트에 체크된 항목 = Merge된 작업이다.
- **표기**: 체크할 때 줄 끝에 이슈 번호와 날짜를 남긴다 (PR 번호는 이슈에 연결됨). 예: `- [x] BE-03 ... — #12 (2026-12-02)`
- **보류·제외**: 하지 않기로 했거나 미룬 항목은 체크하지 않고 줄 끝에 `⏸ 보류: <이유>`를 적는다.
- **작업 분할**: 한 항목을 여러 작업으로 나누면(예: BE-05 → BE-05-1, BE-05-2) 하위 항목을 추가해 각각 체크한다 (협업 §4.0-a).
- **갱신 담당**: 오케스트레이터(또는 docs-writer)가 작업 PR의 기록 단계에서 갱신한다. 진행 현황표(⬜/🔄/✅)는 마일스톤의 첫 작업 PR에서 🔄, 마지막 작업(마일스톤 report) PR에서 ✅로 바꾼다.

## 진행 현황

| 단계 | 상태 | 완료일 |
|---|---|---|
| 기획 | ✅ 완료 | 2026-11-21 |
| P1 협업 체계 준비 | ✅ 완료 | 2026-11-22 (GitHub Codex PR 리뷰 연결은 사용하지 않기로 해 보류) |
| M0 셋업 | ✅ 완료 | 2026-11-22, `docs/work/M0/report.md` |
| M1 디자인 시스템 | ✅ 완료 | 2026-11-24, `docs/work/M1/report.md` · 보류 1건: UI §10 확정(M1-01) → #27 |
| M2 블로그 읽기 | ✅ 완료 | 2026-11-29, `docs/work/M2/report.md` · 보류 표기: BE-04a-2 → M4, #27 이월 |
| M3 관리자 & 작성 | ✅ 완료 | 2026-12-09, `docs/work/M3/report.md`(2026-12-07 작성, 2026-12-09 M3-16~M3-20 보완) · 보류 1건: M3-15(간헐 실패·관리자 창 포커스 재요청, 추후 고려) · 다음: 블로그 1차 배포(M-Deploy 1차, 인프라 결정 대기·G2) |
| M4 포트폴리오 | 🔄 진행 중 | 계획 `docs/work/M4/plan.md` G1 승인 2026-12-23 · 선행 M4-T1~T3(공개 화면 테마) `v0.1.8` 배포(2026-12-25) · M4-00 기획 반영 · M4-01 계약 · M4-02·M4-03 백엔드 · M4-04 그라디언트 · M4-05a·M4-05b Home 섹션 설정·스위치 · M4-05c0 카드 글자 토큰 · M4-05c Home 포트폴리오 섹션 · M4-06a 프로젝트 목록 · M4-06b 프로젝트 상세 · M4-07a About · M4-07b 글 하단 작성자 소개·Footer · M4-08a 관리자 메뉴·기술스택 · M4-08b 관리자 프로필 · M4-09 관리자 경력 · M4-09b 기술스택 분리 · M4-09c 관리자 메뉴 그룹 · FEAT-273 기본 공유 이미지 · M4-10a 본문 편집기 공용화 · M4-10b 관리자 프로젝트 → M4-11 완료 기준 검증 |
| M5 품질 & 릴리스 준비 (MVP 완료) | ⬜ | |
| M6 조회수·좋아요 | ⬜ | |
| M7 AI 자동 작성 | ⬜ | |
| M-Deploy 1차 (블로그) | ✅ 완료 | 2026-12-14, `docs/work/MD1/report.md` · 릴리스 PR #192 → `main` merge commit `1c0b3b9` · 첫 배포 `v0.1.0`(2026-12-16) · **외부 공개 2026-12-22 `v0.1.6`**(`main` `e24bc4d`, MD1-11 #212) |

상태 표기: ⬜ 시작 전 · 🔄 진행 중 · ✅ 완료 · ⏸ 보류

---

## 기획 (완료)

- [x] UI 디자인 기획서 (`docs/ui_design/ui_design_spec.md`) — 2026-11-20
- [x] 개요·백엔드·프론트엔드 기획서 (00~02) — 2026-11-20
- [x] AI 자동 작성 기획서 (03) — 2026-11-20
- [x] 접근 통제·복사 방지 기획서 (04) — 2026-11-20
- [x] 협업 아키텍처 기획서 (05) — 2026-11-21
- [x] 1·2·3·4차 검토 피드백 반영 — 2026-11-21
- [x] 에이전트 팀 가이드 검토 반영 — 2026-11-21
- [x] 배포 보류, 공개 저장소, 민감 정보 관리 규칙 반영 — 2026-11-21

---

## P1. 협업 체계 준비 (M0 첫 작업)

> 저장소가 아직 없으므로 이 단계만 `dev` 직접 커밋을 허용하고, 끝나면 브랜치 보호를 켠다. (협업 §5.1, §12)

**저장소** — https://github.com/cheolho37773/jblog
- [x] `git init`, `.gitignore` (`.env`, `.env.*` 무시, `!.env.example` 예외, node_modules, .next, dist, 업로드 폴더) — 2026-11-21
- [x] 공개 GitHub 저장소 생성, 첫 커밋으로 `main` 생성 — 2026-11-21
- [x] `main`에서 `dev` 생성 → GitHub 기본 브랜치를 `dev`로 변경 — 2026-11-21
- [x] 저장소 설정: squash merge만 허용, Merge 후 브랜치 자동 삭제 — 2026-11-21
- [x] Secret scanning + Push protection 켜기 — 2026-11-21
- [x] 이슈 라벨(`M0`~`M7`, `BE`, `FE`, `TEST`, `DEVOPS`, `DOCS`, `type:*`)과 이슈 템플릿 — 2026-11-21
- [x] PR 템플릿 (`.github/pull_request_template.md`, 협업 §5.5) — 2026-11-21

**에이전트·검수 설정** (협업 §11)
- [x] `.claude/agents/` 개편: architect 삭제, backend-dev·frontend-dev·devops-engineer 수정, qa-engineer → test-engineer, docs-writer 신규 — 2026-11-21
- [x] 에이전트 frontmatter `tools`·`model` 지정 (구현·테스트·DevOps sonnet, docs haiku) — 2026-11-21
- [x] `.claude/skills/` 개편: fullstack-webapp → jblog-dev, component-patterns·api-security-checklist 수정, codex-review 신규 — 2026-11-21
- [x] `.claude/CLAUDE.md` 재작성, `_workspace/` 체계 폐기 — 2026-11-21
- [x] `.claude/settings.json`: 소유권 훅(PreToolUse), 허용 명령, `.env` 읽기 차단 — 2026-11-21
- [x] 소유권 훅 `scripts/hooks/check-ownership.py` + 규칙 `scripts/ownership/roles.json` (테스트 21건 통과) — 2026-11-21
- [x] 루트 `AGENTS.md` (Codex 검수 지침: 관점, 출력 형식, 민감 정보 "높음", 코드 수정 금지) — 2026-11-21
- [x] `scripts/codex-review.sh` (dev merge-base 기준, base·head SHA 기록) — 2026-11-21
- [ ] ~~GitHub Codex PR 리뷰 연결~~ ⏸ 보류: 사용하지 않기로 결정 (협업 C1, 2026-11-21). Codex는 로컬 검수만
- [x] pre-commit 훅: 비밀정보 패턴 검사, `.env` 커밋 차단 (`.githooks/pre-commit`, 테스트 9건 통과) — 2026-11-21 · M0-02에서 Husky `.husky/pre-commit`으로 이전 (`pnpm install`이 설치)

**마무리**
- [x] 브랜치 보호 켜기 (Ruleset): `dev`·`main` PR 필수(squash만), 직접·force push·삭제 금지 — 2026-11-21
- [x] Codex 로컬 검수 실제 1회 실행 확인 (M0 첫 작업에서) — #2 (2026-11-21, M0-01 r1·r2)
- [x] GitHub 계정 2FA 확인 (관리자 로그인 보안의 전제, 접근 통제 §1.2) — 2026-11-21

---

## M0. 셋업

> 이 단계의 작은 작업 하나로 협업 흐름 전체를 처음 시험한다 (협업 §12 P2).
> 작업 계획: [docs/work/M0/plan.md](M0/plan.md) (작업 ID M0-01 ~ M0-09)

**검수 도구**
- [x] M0-01 `codex-review.sh` 보완: `--plan` 회차 날짜 무관 증가, Codex 실행 시간 제한, 실제 Codex 실행 파일 사용 (Issue #2) — #2 (2026-11-21)

**모노레포·도구** (DevOps)
- [x] pnpm workspace + Turborepo, `frontend/`·`backend/`·`infra/` 구조 (공용 코드 패키지 없음, 개요 D25) — #6 (2026-11-21) · `frontend/`·`backend/`·`infra/` 디렉터리는 M0-03~05에서 생성
- [x] ESLint(flat) + Prettier + 가독성 규칙(complexity 10, max-depth 3, max-params 3, no-explicit-any 등) + 설정 모듈 밖 `process.env` 금지 규칙 — #6 (2026-11-21)
- [x] Husky + lint-staged + commitlint (Conventional Commits) — #6 (2026-11-21)
- [x] 로컬 Docker Compose (PostgreSQL 17), `infra/.env.example`, `infra/README.md` — #9 (2026-11-21)
- [x] 테스트 프레임워크 공통 설정: Jest(api), Vitest(web), Playwright, `pnpm test:*` 명령 — Jest #11, Vitest·Playwright #13 (2026-11-21)
- [x] GitHub Actions CI (**작업 브랜치 push 이벤트 + `dev` 대상 pull_request 이벤트** 모두 실행): lint · typecheck · test(Testcontainers) · build · Docker 빌드 검증 · `ownership-check`(`scripts/ownership/roles.json` 사용) · 잠금 파일 검사, SHA 3종 출력, `permissions` 최소화 — #21 (2026-11-21, E2E·통합 테스트·API 계약 검사 포함)
- [x] `dev` Ruleset에 CI 잡과 `ownership-check`를 **필수 상태 검사**로 추가 (CI가 생긴 뒤) — 2026-11-22, 8개 잡(GitHub Actions 앱 한정), 최신 `dev` 기준 필수
- [x] Husky 도입 시 pre-commit이 `scripts/hooks/check-secrets.sh`를 호출하도록 이전 — #6 (2026-11-21)

**백엔드 기반**
- [x] BE-01 Nest 프로젝트, config(스키마 검증)/logging(pino redact)/helmet/ValidationPipe/Swagger(운영 비활성)/에러 필터 — #11 (2026-11-21)
- [x] BE-02 Prisma 스키마, 마이그레이션, `pg_trgm`·부분 unique 인덱스 수동 SQL, seed(더미 데이터) — #17 (2026-11-21)
- [x] `backend/.env.example` — #11, `DATABASE_URL` #17 (2026-11-21)

**프론트엔드 기반**
- [x] FE-01 Next.js 앱, Tailwind v4, 폰트, next-themes, `lib/env.ts`, api-types 연동 — #13, api-types 연동 #19 (2026-11-21)
- [x] `frontend/.env.example` — #13 (2026-11-21)
- [x] M0-07 API 타입 파이프라인 (Swagger → `backend/openapi.json` → `frontend/src/generated/api-types.ts`) — #19 (2026-11-21)
- [x] Next.js 버전 고정 + `revalidateTag` 시그니처·즉시 만료 옵션 확인 (개요 Q5) — #13 (2026-11-21, Next 16.4.6)

**협업 흐름 시험** (협업 §12 P2)
- [x] 이슈 → `dev`에서 브랜치 → 자체 검사 → Codex 최종 검수 @ SHA → push → CI → head SHA 보고 → 개발자 PR 생성·Merge → 이슈 자동 종료 — M0-01~08 (CI 단계는 #21부터)
- [x] push 이벤트로 CI가 실행되는지 — #21 (2026-11-21)
- [x] PR 본문의 `Closes #n`으로 Merge 시 이슈가 닫히는지 — #2 (2026-11-21, PR #5)
- [x] 검수 후 코드 커밋(CI 실패 수정 포함) 시 재검수 후 push되는지 — M0-04·05·07·08 (Codex 지적 수정 후 r2·r3 재검수)
- [x] 범위 밖 파일 변경 시 CI `ownership-check`가 실패하는지 — #21 (2026-11-21, 시험 브랜치로 R9·R3·R6·R7·R5 실패 확인 — R5는 run 44916305479)
- [x] CI 요약에 head·base·검사 SHA가 나오는지 — #21 (run 44916562916)

**M0 완료 확인**
- [x] 빈 앱 두 개가 CI 통과 — #21 (2026-11-21)
- [x] P3-a: 시험 결과로 실행 절차(스킬·`CLAUDE.md`) 보정 — #23 (2026-11-22)
- [x] P3-b: 시험 결과로 협업 문서 보정 — 2026-11-22, report §8 제안 13건 개발자 승인 → 협업 v0.9·개요 v0.11 반영 (브랜치 `docs/collab-m0-feedback`)
- [x] `docs/work/M0/report.md` 작성, 개발자 보고 — #23 (2026-11-22)

---

## M1. 디자인 시스템

- [ ] UI 기획서 §10 미확정 9개 항목 확정 (Figma 재확인, 개요 Q4) ⏸ 보류: Figma 접근 불가 → #27
- [x] FE-02 디자인 토큰(`globals.css`, Light/Dark), 타이포 유틸, 그라디언트, Atom 컴포넌트(Badge·Button·Avatar·Input·ThemeToggle), `/dev/components` 페이지 — 토큰 #29·#35·#41, Atom·`/dev/components` #34 (2026-11-22)
- [x] FE-03 Navbar(모바일 메뉴·검색·테마 토글), Footer, Container/Section, PageInfo — #40, 토큰 #41 (2026-11-22)
- [x] 디자인 검수: 원본 컴포넌트 Figma 대비 ±2px, Light/Dark (UI §11) — 로컬 참고 스크린샷 대체 비교·규칙 준수·axe·시각 회귀 기준 이미지 #45 (2026-11-22). Figma 원본 정밀 비교와 Dark 메뉴 글자색은 보류 → #27

**M1 완료 확인**
- [x] `/dev/components`에서 모든 공통 컴포넌트를 Light/Dark·4개 브레이크포인트로 확인 — #45 (2026-11-24). 근거: 시각 회귀 기준 이미지 5폭(1920·1440·1024·768·375) × Light/Dark, 4개 브레이크포인트 포함
- [x] `docs/work/M1/report.md`, 개발자 보고 — #47 (2026-11-24)
- [x] M1 결과로 협업 문서 보정 — report §9 제안 12건 개발자 승인(2026-11-24) → 협업 v0.10·UI 기획서 v0.6·스킬 `jblog-dev`·`codex-review` — #49 (2026-11-24)

---

## M2. 블로그 읽기

**백엔드**
- [x] BE-03 Posts/Categories/Tags 공개 조회 + 검색(`pg_trgm`) — 계약 #53, 구현 #59 (2026-11-25)
- [ ] BE-04a / SEC-05 내부 API `/internal/posts/:slug`·`/internal/projects/:slug`(메타+원문 단일 응답, 스냅샷 조회) + `InternalKeyGuard`, 응답 유형별 `Cache-Control` ⏸ 일부 보류: BE-04a-2 → M4
  - [x] BE-04a-1 `/internal/posts/:slug` + `InternalKeyGuard`(상수 시간 비교) + 읽기 전용 REPEATABLE READ 스냅샷 + `private, no-store` + 키 로그 마스킹 — 계약 #53, 구현 #64 (2026-11-25)
  - [x] BE-04a-2 `/internal/projects/:slug` — M4-01 계약·M4-03 구현 (M2 계획 G1 결정 4로 M4에서, 2026-12-25)

**프론트엔드**
- [x] FE-04 `frontend/src/lib/markdown` 파이프라인 + `.prose-jblog` + 한글 본문 폰트(Noto Serif KR) — 토큰 #55, 구현 #66 (2026-11-26)
- [x] FE-05 Blog 목록/상세/검색, 태그 필터, PostCard 3종, LoadMore, TOC, slug 301 처리, SEO(메타/OG/JSON-LD) — 카드 #69, 목록 #71, 상세 #73, 검색·Home #74 (OG 이미지 생성은 M5, JSON-LD 작성자는 M4 프로필 API 뒤)
- [x] FE-05a / SEC-06 복사 방지(CopyGuard, 입력 요소·연락처 예외, 코드 복사 버튼, 인쇄 차단, 링크 복사) — #76 (iOS·Android 길게 누르기 복사 메뉴 미노출은 개발자 수동 확인, 연락처 실제 값은 M4 프로필 API 뒤)
- [x] Home의 블로그 섹션 (Featured 조건부, Latest Post) — #74 (2026-11-28)

**M2 완료 확인**
- [x] 시드 데이터로 공개 블로그 동작 (목록·상세·태그·검색) — 실제 스택 확인, #82 (2026-11-29)
- [x] 공개 API에 `contentMd` 없음, `/internal/*` 키 없으면 401 — 실제 스택 확인, #82 (2026-11-29)
- [x] M3 착수 조건 확인: 작업본 필드·버전 규칙, outbox, 완료 기준, slug 정책 (개요 §8) — 4개 확정. unpublish 때 작업본 합침·폐기 필수 선택을 M2-12에서 확정(백엔드 v0.3 §4.4·§5.1, 프론트 v0.6 §7.3, G2 개발자 결정), #82 (2026-11-29)
- [x] `docs/work/M2/report.md`, 개발자 보고 — #82 (2026-11-29)

---

## M3. 관리자 & 작성

**인증·접근 통제**
- [x] SEC-01 GitHub OAuth + 허용 목록, state 검증, User 모델 — #94 (2026-11-29)
- [x] SEC-02 글로벌 `AuthGuard` + 인증 방식 데코레이터 + 부팅 시 검사, 경로별 CSRF — #94 (2026-11-29)
- [x] BE-04 refresh 원자적 회전·10초 유예, logout, me, tokenVersion 즉시 차단 — #96 (2026-11-30)
- [x] SEC-03 LoginAudit, 활성 세션 목록/폐기, 모든 기기 로그아웃 — #96 (2026-11-30)
- [x] SEC-04 / FE-06 middleware JWT 검증, 로그인 페이지, AdminShell, API 클라이언트(탭 간 refresh 조정), 보안 설정 화면(M3-10, #123, 2026-12-02 — Next 16 `proxy.ts`, 관리자 기준 이미지·axe는 M3-13)

**글 작성**
- [x] BE-05 Admin Posts CRUD/발행 (M3 계획 §2 분할)
  - [x] BE-05-1 초안 글 CRUD·발행·예약·비공개·삭제, 저장 공통 처리(M3-05)
  - [x] BE-05-2 작업본 생성·저장·수정사항 발행·폐기·강제 발행·충돌 처리, unpublish 작업본 선택(M3-06, #109, 2026-12-01)
  - [x] BE-05-3 즉시 반영 동작(Featured·slug·예약 시각), slug 영구 예약·복귀 금지·301(M3-07, #117, 2026-12-01)
- [x] BE-06 미디어 업로드(이미지·PDF), MediaUsage 참조 추적·삭제 보호(M3-08, #119, 2026-12-01 — 프로젝트·경력·프로필 사용처는 M4 저장 API에서 연결)
- [x] BE-07 캐시 갱신 outbox + 작업자, 이벤트별 태그, 예약 발행 1분 cron, 실패 배너 API — #99 (2026-11-30, 이벤트별 태그 기록은 글 API M3-05~07에서 사용)
- [x] FE-07 글 관리 + MarkdownEditor + 이미지 업로드 + 초안/작업본 자동저장 + 수정사항 발행 + 충돌 다이얼로그 + 미리보기
  - [x] FE-07a 글 목록·MarkdownEditor·초안/작업본 자동저장·수정사항 발행·미리보기(M3-11, #127, 2026-12-03 — 관리자 카테고리 조회 구현, JSON 본문 한도 1MB(G2) 포함)
  - [x] FE-07b Markdown 확장 문법: 이미지 폭·정렬·갤러리, 도구 모음 [이미지 배치]·[갤러리](M3-11b, #129, 2026-12-03 — 자동 요약·읽기 시간에서 표시 제외 포함)
  - [x] FE-07c 이미지 업로드: 붙여넣기·드롭, 이미지 선택 창(내 컴퓨터에서 자동 업로드·업로드한 이미지 선택), 커버(M3-12a, #132, 2026-12-04)
  - [x] FE-07d1 저장 충돌 확인창 5종·비교 보기(M3-12b1, #138, 2026-12-05 — 2026-12-05 개발자 결정으로 M3-12b를 셋으로 나눔)
  - [x] FE-07d2 즉시 반영 필드(Featured·주소·예약)·비공개 확인창(M3-12b2, #140, 2026-12-05)
  - [x] FE-07d3 캐시 갱신 실패 배너(M3-12b3, #144, 2026-12-06)
- [x] FE-05b 블로그 상단 Overlay 카드는 Featured 글이 있을 때만(최신 글 대체 제거)(M3-12d, #141, 2026-12-06 — 2026-12-06 개발자 결정)
- [x] FE-10m 관리자 미디어 화면(이미지/문서 탭, URL 복사, 사용처 수, 미사용 필터, 사용 중 삭제 거부 안내)(M3-12c, #136, 2026-12-05 — 2026-12-03 개발자 결정으로 M4 FE-10에서 당김, 미사용 필터 API는 M3-12c0 #134)
- [x] FE-08 `/internal/revalidate`, 캐시 갱신 실패 배너, sitemap, RSS (M3 계획 §2 분할)
  - [x] FE-08-1 `/internal/revalidate`(비밀값 상수 시간 비교·즉시 만료), RSS `/feed.xml`, `sitemap.xml`(`posts`·`projects` 태그)(M3-09, #121, 2026-12-02 — 사이트맵 프로젝트 항목은 M4)
  - [x] FE-08-2 캐시 갱신 실패 배너(M3-12b3, #144, 2026-12-06 — FE-07d3과 같은 작업)

**M3 완료 확인** (개요 §7)
- [x] 발행 글을 편집해도 수정사항 발행 전에는 공개 페이지가 바뀌지 않음(M3-13a 대응표, #146, 2026-12-07)
- [x] 상태 변경 시 캐시 이벤트가 같은 트랜잭션에 기록되고 재시작해도 처리됨(M3-13a 대응표 — 통합 테스트)
- [x] 이벤트 처리 후 새 요청은 목록/상세/RSS/사이트맵 모두 최신(M3-13a 풀스택 `completion-criteria.spec.ts`)
- [x] 동시 실행 필수 시나리오 통과 (백엔드 §5.8)(M3-13a 대응표 — M3 범위 7개, 미디어 공개 여부는 M7)
- [x] M4 착수 조건 확인: 프로젝트·기술스택·사이트맵 캐시 태그 — #152 (2026-12-07)
- [x] `docs/work/M3/report.md`, 개발자 보고 — #152 (2026-12-07), M3-16~M3-20 보완 #168 (2026-12-09)
- [x] M3-13b 관리자 화면 디자인 검수(B 규칙·axe·기준 이미지 — CI 수동 실행 작업으로 기준 이미지 생성)(#150, 2026-12-07 — 관리자 5화면 기준 이미지 50장, 가로 넘침·배지·768 탭·axe 2종·코드 블록 미리보기 결함 수정)
- [ ] M3-15 보류한 정리: 간헐 실패 #100·#130·#115·미디어 E2E 병렬, 관리자 창 전환 재요청(2026-12-07 개발자 결정으로 보류 → 같은 날 다시 보류, 추후 고려)

**카테고리·메뉴** (2026-12-07 개발자 결정 G2, M4 FE-10에서 당김)
- [x] M3-16 기획 변경: 카테고리 관리·활성(비활성이면 글까지 숨김, 삭제 때 글 처리 3가지), 공개 메인메뉴 활성(메뉴에서만 숨김) — 백엔드 v0.4.0, 프론트 v0.6.6 — #154 (2026-12-07)
- [x] BE-03b-1 카테고리 계약·백엔드: 관리자 생성·수정·순서·활성·삭제(`postAction`), 공개 글 판정, 캐시 이벤트, 삭제 동시 시나리오(M3-17) — #156 (2026-12-08)
- [x] FE-10c-1 관리자 카테고리 화면, 에디터 "(비활성)" 표시, 공개 칩·Footer·글 숨김(M3-18) — #158 (2026-12-08)
- [x] BE-03b-2 공개 메인메뉴 계약·백엔드: `SiteMenu`, `/site-menus`, 관리자 토글, `site-menus` 이벤트(M3-19) — #161 (2026-12-08)
- [x] BE-03b-3 공개 메인메뉴 Home도 켜고 끄기: `SiteMenuKey` `HOME`, 응답 5개, 기획 백엔드 v0.4.1·프론트 v0.6.7(M3-19b, G2) — #165 (2026-12-08)
- [x] FE-10c-2 메뉴 설정 화면(Home 포함 5개 스위치), Navbar·모바일 메뉴·Footer Quick Link 반영(M3-20) — #164 (2026-12-09)

---

## M4. 포트폴리오

> 계획: `docs/work/M4/plan.md` (G1 승인 2026-12-23)

**M4 전 선행 — 공개 화면 테마 (2026-12-23 G2, 단독 릴리스 `v0.1.8`)**
- [x] M4-T1 기획 변경: 공개 화면 테마를 관리자가 정함(라이트·다크·기기 설정, 공개 전환 버튼 제거) — 백엔드 v0.5.1, 프론트 v0.7.1, UI v0.6.6 — #216 (2026-12-23)
- [x] FIX-218 글 본문 Enter 한 번 줄바꿈(`remark-breaks`, 프론트 v0.7.2 §5.3) — #218 (2026-12-23)
- [x] FIX-266 휴대폰에서 본문 표가 화면 옆으로 넘침(표 상자 안 가로 스크롤, 칸 안 단어 단위 줄바꿈), 프론트 v0.7.12 §5.3·UI v0.6.16 §7.3 — #266 (2026-12-27)
- [x] FIX-222 버튼 손가락 커서, 수동 임시저장 결과 토스트(프론트 v0.7.3 §5.1-b·§7.3) — #222 (2026-12-23)
- [x] M4-T2 사이트 설정 계약·백엔드(`site_settings`, `/site-settings`, 관리자 API, `site-settings` 이벤트) — #224 (2026-12-24)
- [x] M4-T3 공개 테마 적용·관리자 "메뉴 설정" 화면 테마 선택 — #226 (2026-12-24)
- [x] FIX-228 사이트 설정 동시 저장 테스트 간헐 실패(처리 순서 가정 제거, 실제 변경 기록으로 정확히 검증) — #228 (2026-12-24)

**M4 본 작업**
- [x] M4-00 기획 변경: 포트폴리오 데이터가 없을 때 섹션 생략(Featured 없으면 Hero "프로젝트 보기" → `/projects`), 프로젝트 이전 slug 예약 없음(404), 관리자 정렬 위·아래 버튼, 그라디언트 Light 전용 stop — 백엔드 v0.5.2, 프론트 v0.7.4, UI v0.6.7 — #231 (2026-12-25)
- [x] BE-08 Profile/TechStack/Experience/Project 공개 + 관리자 API (썸네일 공개 시 필수)
  - [x] M4-01 포트폴리오 API 계약(공개 5·내부 1·관리자 18, 오류 코드 11, 핸들러 501)·`project_tech_stacks.sort_order`(프로젝트마다 고른 기술 순서, G2, 백엔드 v0.5.3) — #236 (2026-12-25)
  - [x] M4-02 BE-08a 프로필·기술스택·경력 백엔드(공개 조회 3종, 관리자 CRUD·순서·프로필 저장, 캐시 이벤트, 미디어 사용처, 로컬 시드) — #238 (2026-12-25)
  - [x] M4-03 BE-08b 프로젝트 백엔드(공개 목록·상세, 내부 한 응답, 관리자 CRUD·공개·순서·slug·기술 연결, 캐시 이벤트, 미디어 사용처, 로컬 시드), 동시 편집은 나중 저장이 이긴다(G2, 백엔드 v0.5.4) — #241 (2026-12-25)
- [x] M4-04 그라디언트 글자 Light 대비 3:1(글자 전용 `--gradient-text-*`, Dark·원본 값 그대로), stop·구간 대비 테스트, UI v0.6.9 — #31 (2026-12-25)
- [x] M4-05a Home 포트폴리오 섹션 표시 설정 계약·백엔드(`site_settings` 열 3개, 섹션별·처음은 꺼짐, 보낸 필드만 수정, 개발자 요청 G2), 백엔드 v0.5.5·프론트 v0.7.6·UI v0.6.10 — #244 (2026-12-25)
- [x] M4-05b 관리자 메뉴 설정 화면의 Home 포트폴리오 섹션 스위치 3개(필드 하나씩 저장, 겹친 응답이 다른 값을 되돌리지 않음, 공용 `Switch`) — #246 (2026-12-25)
- [x] M4-05c0 프로젝트 카드 타이포 토큰 3종(라벨·프로젝트명·작은 배지, 화면 변화 없음), UI v0.6.11 — #248 (2026-12-25)
- [x] M4-05c Home 포트폴리오 섹션(ProfileHero·TechLogoRow·대표 프로젝트 카드, 켠 섹션만 조회, 데이터 없으면 생략), 프론트 v0.7.7·UI v0.6.12 — #250 (2026-12-26)
- [x] M4-06a 프로젝트 목록 `/projects`(3열, 카드에 보이는 기술만 필터 칩, 없는 기술 404, 빈 상태, `/projects` prefetch 복원), 프론트 v0.7.8 — #252 (2026-12-26)
- [x] M4-06b 프로젝트 상세 `/projects/[slug]`(정보 패널·본문·목차, 없는·비공개·이전 slug 404), 사이트맵 프로젝트 URL, 카드 prefetch 복원, 프론트 v0.7.9·UI v0.6.13 — #254 (2026-12-26)
- [x] M4-07a About 페이지 `/about`(작성자 소개·기술 로고·경력·연락처, 프로필 없으면 404, 이메일·소셜만 복사 가능, `/about` prefetch 복원 #43), 프론트 v0.7.10·UI v0.6.14 — #256 (2026-12-26)
- [x] M4-07b 글 하단 작성자 소개·Footer 프로필 연결(소개 `intro`, Contact Me 카드 이메일 + GitHub, 프로필 없음·조회 실패는 그 부분만 생략, 복사 버튼 터치 영역 44), 프론트 v0.7.11·UI v0.6.15 — #258 (2026-12-26)
- [x] M4-08a 관리자 메뉴 4개 추가(프로젝트·경력·프로필은 준비 중)·기술스택 화면(추가·편집·삭제·순서·Home 노출, simple-icons 로고 검색·미리보기, 로고 없는 기술도 저장) — #260 (2026-12-26)
- [x] M4-08b 관리자 프로필 화면(헤드라인 강조 안내, 아바타 선택, 이력서 PDF 올리기·외부 주소, 소셜 링크 추가·삭제, 이탈 경고) — #263 (2026-12-26)
- [x] M4-09 관리자 경력 화면(목록·순서, 회사·직함·로고·기간·현재 진행 중·설명, 삭제) — #265 (2026-12-27)
- [x] M4-09b 기술스택을 About용·프로젝트용 두 목록으로 분리(계약·백엔드, 기존 기술 복사·프로젝트 연결 유지, 필터 칩은 프로젝트 목록) — 개발자 요청 G2, 백엔드 v0.5.6 — #269 (2026-12-27)
- [x] M4-09c 관리자 메뉴 그룹화(블로그·프로젝트·About·공통·설정, 접고 펼치기)·기술스택 화면 2개(About·프로젝트) — 개발자 요청 G2, 프론트 v0.7.13 — #271 (2026-12-27)
- [x] FEAT-273 링크 공유용 기본 이미지·설명(시안 A, "개발자 Jason의 기술 블로그") — 계획 밖 추가(개발자 요청, G2, M5에서 당김), 프론트 v0.7.14 §9 — #273 (2026-12-27)
- [x] M4-10a Markdown 본문 편집기를 공용 위치로 이동(글 에디터 화면·동작 그대로, M4-10을 둘로 나눔) — #275 (2026-12-27)
- [x] M4-10b 관리자 프로젝트 화면(목록·순서·삭제, 추가·편집·공개, 기술스택 선택, 본문 템플릿) — #277 (2026-12-27)
- [x] FE-09 ProfileHero(프로젝트 보기/기술 글 읽기 + 이력서·연락하기 링크), TechLogoRow, ProjectCard(요약·역할·기술), Experience, Contact, AuthorInfoBox → Home/Projects/About
- [x] FEAT-233 로고 마크("코드 커서")·브라우저 탭 아이콘 — 계획 밖 추가(개발자 요청, G2), UI v0.6.8 §5.1, 프론트 v0.7.5 §9 — #233 (2026-12-25)
- [x] FE-10 포트폴리오 관리자 폼 (프로필+이력서 PDF, 프로젝트+본문 템플릿, 경력, 기술스택, 미디어 사용처 — 미디어 화면 자체는 M3-12c(FE-10m), 카테고리는 M3-18(FE-10c)에서 만들고 M4는 프로젝트·경력·프로필 사용처 연결)

**M4 완료 확인**
- [ ] UI 기획서의 전체 페이지 완성 (Home·Blog·Projects·About·Search·404)
- [ ] M5 착수 조건 확인: 조회수·좋아요 UI·테스트가 기능 스위치로 분리됨
- [ ] `docs/work/M4/report.md`, 개발자 보고

---

## M5. 품질 & 릴리스 준비 (MVP 완료)

- [ ] FE-12 시각 회귀(컴포넌트 ±2px / 재구성 페이지 규칙) + 디자인 차이 수정, axe, Lighthouse(모바일 Performance ≥ 90)
- [ ] BE-10 E2E 테스트, 운영용 Dockerfile·CI 빌드 검증, 헬스체크
- [ ] E2E (M5 범위, `FEATURE_REACTIONS=false`)
- [ ] SEC-07 접근 통제·복사 방지 테스트 + 운영 체크리스트(GitHub 2FA, Swagger 비활성, OAuth App 분리)
- [ ] 민감 정보 점검: 하드코딩 없음, `.env.example` 최신, 공개 저장소 이력에 비밀정보 없음

**M5 완료 확인**
- [ ] MVP 기능 전체 동작 (로컬 기준, 배포 제외)
- [ ] 후속 처리 Issue 정리
- [ ] `docs/work/M5/report.md`, 개발자 보고

---

## M6. 조회수·좋아요

- [ ] BE-09 Reactions(views·likes, 방문자 쿠키, 로그 정리), `PostViewDaily` 집계, Admin Stats, `FEATURE_REACTIONS` 스위치
- [ ] FE-11 기능 스위치, ViewTracker, LikeButton, 대시보드 통계(조회수 정의 표시)
- [ ] E2E (M6 범위, `FEATURE_REACTIONS=true`)

**M6 완료 확인**
- [ ] `FEATURE_REACTIONS=true`로 켜고 정상 동작
- [ ] `docs/work/M6/report.md`, 개발자 보고

---

## M7. AI 자동 작성 (MCP)

**선행** (M7 착수 조건)
- [ ] AI-00 비공개 미디어: `Media.isPublic` 파생값·재계산(예약 도달 포함), 인증 서브요청 200/401 + 404 변환, 인증 결과 무캐시, 비공개 이미지 `unoptimized`, 긴급 교체, 기존 미디어 마이그레이션

**MCP 서버** (BE-11)
- [ ] AI-01 스키마 변경 (source, aiEditable, aiDisclosure, Project.version, McpToken + User 관계, ProfileProposal, AiActivityLog, SiteSetting)
- [ ] AI-02 MCP 토큰 발급/검증(발급자 허용 목록 재확인), scope, Throttle
- [ ] AI-03 `McpModule` Streamable HTTP(stateless) `/mcp`
- [ ] AI-04 Tools (글·이미지(base64만)·프로젝트·경력·프로필 제안·컨텍스트) + 활동 로그
- [ ] AI-05 Prompts 4종 + 작성 가이드 기본값
- [ ] AI-06 시크릿 스캐너

**관리자 화면** (FE-13)
- [ ] AI-07 MCP 설정 (토큰, 연결 스니펫, 작성 가이드, 활동 로그)
- [ ] AI-08 AI 초안함, 프로필 diff 승인, 기술스택 제안 승인, 발행 체크리스트
- [ ] AI-09 AI 배지/필터, 대시보드 카드, 공개 페이지 AI 표기(`Post.aiDisclosure`)

**검증**
- [ ] AI-10 단위·프로토콜·보안 테스트 + Claude Code·Codex 실사용 검증(시나리오 S1~S5) + 연결 가이드 갱신

**M7 완료 확인**
- [ ] Claude Code·Codex로 초안 작성 → AI 초안함 검토 → 발행까지 동작
- [ ] `docs/work/M7/report.md`, 개발자 보고

---

## M-Deploy 1차. 블로그 배포 준비 (MD1)

> 계획: `docs/work/MD1/plan.md`. 배포 인프라 확정(개요 D6, 2026-12-11). 플랫폼 쪽(클러스터·프록시·HTTPS·백업)은 관리자 담당(개요 §6-a).

- [x] 배포 인프라 결정 (개요 Q0) — u-server k3s, 방식 2 (2026-12-11)
- [x] 도메인 결정 (개요 Q1) — `jblog.jsnspace.com` (등록·공개는 관리자, 백업 단계 11 뒤)
- [x] MD1-00 기획 변경(G2)·계획(G1) — #170, 2026-12-11
- [x] MD1-01 작업 규칙 반영: `CLAUDE.md`·설정·DevOps 역할·릴리스 절차 (J9) — #172, 2026-12-11
- [x] MD1-02 backend 운영 이미지·헬스 live/ready (J1·J2, BE-12) — #174, 2026-12-11
- [x] MD1-03 frontend 읽기 전용 실행·`/healthz` (J3·J4, FE-14) — #176, 2026-12-11
- [x] MD1-04 `/uploads` 라우트·저장소 선택 계약 (J5) — #178, 2026-12-12
- [x] MD1-05 S3 저장소 (J5, BE-12) — #180, 2026-12-13
- [x] MD1-06 프록시 헤더·관리자 헤더 회귀 시험 (J6·J7) — #182, 2026-12-13
- [x] MD1-07 CI PostgreSQL 18 — #184, 2026-12-13
- [x] MD1-07b health 통합 시험 간헐 실패 수정 — #186, 2026-12-13
- [x] MD1-08 CI 배포 연결 (J8) — #188, 2026-12-13
- [x] MD1-09 마무리: 읽기 전용 실행 확인, report(`docs/work/MD1/report.md`), 릴리스 PR 안내, comms 보고 — #190, 2026-12-14

**MD1 뒤 (관리자 진행에 따라, 개발자 지시로)**
- [x] 릴리스 PR(`dev` → `main`, merge commit, 개발자) — PR #192, merge commit `1c0b3b9`, 2026-12-14 (MD1-10 #193 기록, comms `main` 반영 보고)
- [x] 관리자 온보딩(P4) 뒤 첫 배포 `v0.1.0`(합성 데이터), 운영 시험 확인 — 관리자가 `1c0b3b9`에 태그·배포, 운영 시험 1·2부 완료(comms [A-11]·[A-12], 2026-12-16)
- [x] CHORE-198 에이전트 연결: 플랫폼 값 표·변경 제한 문구·settings 자기 편집 deny·Codex 보호 파일 검수 (comms [A-13]) — #198 (2026-12-16)
- [x] P4B-R1 P4b 시험 릴리스 R1: `posts.p4b_probe` 컬럼 추가(`@ignore`, `v0.1.3` 예정, comms [A-15]·[A-16]) — #200 (2026-12-17)
- [x] P4B-R2 P4b 시험 릴리스 R2: 컬럼 DROP + 의도 실패 `DO` 블록(`v0.1.4` 예정, 관리자 "R2 merge 허용" 뒤 Merge) — #203 (2026-12-17)
- [x] P4B-R3 P4b 시험 릴리스 R3: R2 migration에서 `DO` 블록 삭제(`v0.1.5` 예정, 관리자 "R3 merge 허용" 뒤 Merge) — #206 (2026-12-17)
- [x] FEAT-209 공개 전 `/robots.txt` 추가(전체 허용·`/admin` 제외·sitemap 주소, `v0.1.6` 예정, comms [A-28]·[jblog-24]) — #209 (2026-12-22)
- [x] 백업 단계 11 뒤 실데이터 반입 방법 결정·반입, 외부 공개 — 기존 글 반입 없음(공개 뒤 새로 작성, 관리자 P6 D1), 운영 DB 재초기화 뒤 `v0.1.6`으로 공개(comms [A-28]·[jblog-25]) — #212 (2026-12-22)

**문서**
- [x] DOCS-195 저장소 메인 README 개편(소개·Home 캡처·기능·스택·하네스·에이전트·스킬·기록) — #195 (2026-12-15)

---

## 작업 1건 진행 체크 (복사해서 지시서 하단에 사용)

> 개별 작업을 진행할 때 단계를 놓치지 않기 위한 체크. 협업 §4.2 흐름 기준이며, [조건부] 단계는 실행 방식에 따라 생략할 수 있다.

```markdown
- [ ] 지시서 작성 (실행 방식·난도·계약 기준·필수 검증 포함) + GitHub 이슈 생성
- [ ] `dev`에서 브랜치 + worktree 생성 (`gh issue develop`)
- [ ] [조건부] Test Agent 테스트 선작성 → 의도대로 실패 확인
- [ ] 구현
- [ ] 자체 검사: lint · typecheck · test · 변경 파일 범위 (에러 수정 3회 이내)
- [ ] 민감 정보 하드코딩 없음, 새 환경변수는 `.env.example` 반영
- [ ] [조건부] Docs 기록 (검수 전에 커밋)
- [ ] 이 체크리스트(`00_master_checklist.md`)에서 해당 항목 체크 (기록 단계에 포함)
- [ ] Codex 최종 검수 @ head SHA → push 허용 조건(협업 §6.4-a) 충족, 대응 기록 작성 (push 전)
- [ ] 브랜치 push → CI 통과 (실패 시 수정 → 재검수 → 재push)
- [ ] 필수 검증 항목 전부 "완료" (실패·보류 따로 보고)
- [ ] 개발자에게 브랜치·head SHA·연결 이슈 번호 보고
- [ ] (개발자) PR 생성 → PR CI 확인 → 최신 커밋 = 보고 SHA 확인 → Squash and merge
- [ ] 이슈 자동 종료 확인 → worktree·로컬 브랜치 정리
```
