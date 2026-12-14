# M3 관리자 & 작성 — 작업 계획서

> 작성 2026-11-29 · 상태: **G1 승인됨 (2026-11-29, 개발자)** · Codex 기획 검수 r1 반영·r2 통과 · Issue #86
>
> **기준 문서**
> - [전체 체크리스트 M3](../00_master_checklist.md#m3-관리자--작성)
> - [개요](../../plan/00_overview.md) §6(환경변수)·§6-b·§7(M3 행)·§8
> - [백엔드 기획서](../../plan/01_backend_plan.md) v0.3 §3.2·§4.3·§4.4·§5.1·§5.5·§5.6·§5.7·§5.8·§7·§9
> - [프론트엔드 기획서](../../plan/02_frontend_plan.md) v0.6 §4·§7.1~§7.3·§10
> - [접근 통제 기획서](../../plan/04_access_control_and_content_protection.md) Part 1
> - [UI 디자인 기획서](../../ui_design/ui_design_spec.md) v0.6.3 §3·§9·§11
> - [협업 아키텍처](../../plan/05_collaboration_architecture.md) v0.10
> - [M2 report](../M2/report.md) (§8 후속, §9 보정 제안, §10 M3 착수 조건 — 4개 확정)

## 1. 목표

관리자 1명이 실제로 글을 써서 발행·수정할 수 있게 한다. 개요 §7 M3 완료 기준:

1. 발행 글을 편집해도 **수정사항 발행 전에는** 공개 페이지가 바뀌지 않는다
2. 발행·비공개·삭제·slug 변경 시 캐시 갱신 이벤트가 **같은 트랜잭션**에 기록되고, 서버를 재시작해도 처리된다
3. 이벤트 처리 완료 **이후의 새 요청**은 목록·상세·RSS·사이트맵 모두 최신이다
4. 백엔드 §5.8 동시 실행 필수 시나리오를 통과한다(M3 범위: 버전 저장, 작업본 생성, 수정사항 발행, refresh 회전, **상세 응답 일관성**, slug 예약, outbox 처리. 미디어 공개 여부는 M7)

**M3에서 하지 않는 것:**

| 항목 | 넘기는 곳 |
|---|---|
| 카테고리·태그 관리 화면, 미디어 라이브러리 화면, 프로필·프로젝트·경력·기술스택 관리 | M4 (FE-10, BE-08). M3 에디터는 공개 `/categories`로 카테고리를 고르고, 태그는 이름 입력(저장 시 upsert) |
| 대시보드 통계, 조회수·좋아요 | M5·M6 |
| 비공개 미디어(`Media.isPublic`) | M7 전(AI-00) |
| Markdown 내보내기(P1) | 이후 |
| 배포(Nginx `/api`·`/uploads` 전달) | M-Deploy |
| 사이트맵의 프로젝트 항목과 프로젝트 변경 후 사이트맵 갱신 검증 | M4 (M3-09는 `projects` 태그만 미리 붙인다) |

## 2. 작업 목록

작업 1개 = 브랜치 1개 = PR 1개다. **구현은 한 번에 1개씩** 한다(협업 §4.4).

| ID | 작업 | 실행 방식 · 참여 역할 | 난도 · 모델 | 의존 |
|---|---|---|---|---|
| **M3-01** | **API 계약**(공유 계약, `contract/`)<br>• 인증 `/auth/*`(github·callback·refresh·logout·me), `/admin/security`·세션 폐기<br>• 관리자 글 §4.4 전부(초안 CRUD·발행·비공개(`mergeDraft`)·삭제, 작업본 PUT·발행·폐기, featured·slug·schedule), 오류 코드(`VERSION_CONFLICT`·`DRAFT_EXISTS`·`POST_CHANGED`·`DRAFT_REPLACED`·`DRAFT_BASE_OUTDATED`·`DRAFT_NOT_FOUND`·`SLUG_RESERVED`·`POST_PUBLISHED_USE_DRAFT`·`REFRESH_IN_PROGRESS`·`MEDIA_IN_USE`)<br>• 미디어 `POST/GET/DELETE /admin/media`, 캐시 `/admin/revalidate/*`<br>• 컨트롤러 시그니처만, 구현은 501. `openapi.json`·생성 타입 갱신<br>• `.env.example`에 이름만: `JWT_ACCESS_SECRET`·`JWT_REFRESH_SECRET`·`GITHUB_CLIENT_ID`·`GITHUB_CLIENT_SECRET`·`GITHUB_CALLBACK_URL`·`ADMIN_GITHUB_ID`·`UPLOAD_DIR`·`PUBLIC_UPLOAD_BASE_URL`·`WEB_REVALIDATE_URL`·`REVALIDATE_SECRET`(개요 §6) | 계약 책임자 단계별 · backend-dev → devops-engineer(`.env.example`) → test-engineer(계약 테스트) | 보통 · Sonnet | M2 |
| **M3-02** | **SEC-01·02 인증 기반**<br>• GitHub OAuth(state 쿠키, `read:user`), `ADMIN_GITHUB_ID` 허용 목록, User upsert, `LoginAudit`(성공·거부), Throttle 10회/분/IP<br>• 글로벌 `AuthGuard`(기본 관리자 JWT) + 인증 방식 데코레이터(`@Public`·`@OAuthFlow`·`@RefreshAuth`·`@InternalOnly`), **부팅 시 라우트 메타데이터 검사**, CSRF `X-Requested-With: jblog`<br>• access JWT(`jb_at`, 15분, `tv`)·발급, `TestAuthModule`(`NODE_ENV=test`만)<br>• 기존 `InternalKeyGuard`·공개 라우트를 새 데코레이터로 옮긴다 | 서브에이전트 조합 · test-engineer(§5.6 경로별 표 각 행: 올바른 자격 → 통과, 다른 방식 → 401, CSRF 누락 → 403, 데코레이터 중복 → 부팅 실패) → backend-dev → test-engineer | 높음 · Opus | M3-01 |
| **M3-03** | **BE-04·SEC-03 세션**<br>• refresh(`jb_rt`, 해시 저장) **원자적 회전**·10초 유예(`409 REFRESH_IN_PROGRESS`)·재사용 감지 시 전체 폐기 + `tokenVersion+1`<br>• logout(`?all=true`), me, 매 요청 `tv` 확인(즉시 차단)<br>• `/admin/security`: 최근 로그인, 활성 세션 목록·폐기 | 서브에이전트 조합 · test-engineer(§5.8 refresh 동시 시나리오 3종, tokenVersion 즉시 차단) → backend-dev → test-engineer | 높음 · Opus | M3-02 |
| **M3-04** | **BE-07 outbox**<br>• `RevalidateEvent` 기록 서비스(호출자 트랜잭션 안에서), 작업자(5초 주기 + 신호, `FOR UPDATE SKIP LOCKED`, 백오프 5s·30s·2m·10m, 5회 후 `FAILED`), `DONE` 7일 정리<br>• 예약 발행 1분 cron(`JobState`)<br>• `/admin/revalidate/events?status=FAILED`·재시도·`/all`<br>• `WEB_REVALIDATE_URL`·`REVALIDATE_SECRET` | 서브에이전트 조합 · test-engineer(작업자 2개 동시 중복 없음, 재시작 후 PENDING 처리, 백오프·FAILED, 예약 경계) → backend-dev → test-engineer | 보통 · Sonnet | M3-02 |
| **M3-05a** | **관리자 글 API 계약 보완**(M3-05 착수 중 추가, 2026-11-30)<br>• `/admin/posts/{id}` 변경 요청 10개 `404 POST_NOT_FOUND`, 상태 불일치 409(`POST_ALREADY_PUBLISHED`·`POST_NOT_PUBLISHED`)<br>• 백엔드 v0.3.2 §5.1 slug 자동 생성·초안 slug 반납(G2) | 서브에이전트 조합 · test-engineer → backend-dev → test-engineer | 낮음 · Sonnet | M3-E |
| **M3-05** | **BE-05-1 초안 글·발행**<br>• `POST/GET/PATCH(DRAFT만, expectedVersion)/DELETE /admin/posts`, 목록(`status`·`q`·편집 중 표시)<br>• `publish`(즉시·예약), `unpublish`(작업본 없을 때), 삭제 → outbox 이벤트(§5.7-③)<br>• 저장 공통 처리: readingMinutes, excerpt(#60 — Markdown 파서로 코드 펜스 처리), 태그 upsert, Featured 1개 유지<br>• slug 생성·`SLUG_RESERVED`(`-2`·`-3` 제안) | 서브에이전트 조합 · test-engineer → backend-dev → test-engineer | 보통 · Sonnet | M3-04 |
| **M3-06** | **BE-05-2 작업본**<br>• `PUT .../draft`(최초 생성 `expectedPostVersion`·재저장 `draftId`+`expectedVersion`), `draft/publish`(강제 포함), `DELETE .../draft`<br>• 발행 글 `PATCH` → `POST_PUBLISHED_USE_DRAFT`<br>• unpublish의 작업본 처리(`mergeDraft` 필수 선택, 백엔드 v0.3 §5.1)<br>• §5.8 동시 시나리오: 버전 저장, 작업본 생성, 수정사항 발행, **상세 조회 중 수정사항 발행 → `/internal/posts/:slug` 응답의 메타·원문·version이 한 시점으로 일치**(실제 Postgres 통합 테스트) | 서브에이전트 조합 · test-engineer → backend-dev → test-engineer | 높음 · Opus | M3-05 |
| **M3-07** | **BE-05-3 즉시 반영**<br>• `featured`·`slug`(영구 예약, 이전 slug 복귀 금지, 301은 현재 slug로 직접)·`schedule`(예약 글만), 모두 `expectedVersion`·`Post.version+1`·outbox 태그(§5.7-③)<br>• 같은 slug 동시 변경 → 1개 `SLUG_RESERVED` | 서브에이전트 조합 · test-engineer → backend-dev → test-engineer | 보통 · Sonnet | M3-06 |
| **M3-08** | **BE-06 미디어**<br>• `POST /admin/media`(이미지 ≤10MB, MIME+매직바이트, sharp EXIF 제거·긴 변 2000·WebP q82, GIF 원본 / PDF), `StorageService`·`LocalStorageService`<br>• `GET`(사용처 수), `DELETE`(사용 중 `409 MEDIA_IN_USE`)<br>• 글·작업본 저장 때 `/uploads/...` 파싱 → `MediaUsage` 갱신(M3-05·06 저장 경로에 연결)<br>• 백엔드 Docker 이미지에서 sharp 동작 확인 | 서브에이전트 조합 · test-engineer → backend-dev → test-engineer | 보통 · Sonnet | M3-06 |
| **M3-E** | **풀스택 E2E 실행 환경**(§6 결정 3)<br>• Playwright 새 프로젝트 `fullstack`: Postgres + 백엔드(`NODE_ENV=test`, `TestAuthModule`) + 프론트 standalone, 시드·초기화 스크립트<br>• CI `e2e` 잡에 서비스 컨테이너 연결(필수 검사 8개 이름 유지)<br>• 기존 픽스처 E2E·시각 회귀는 그대로 | 서브에이전트 조합 · devops-engineer → test-engineer | 보통 · Sonnet | M3-02 |
| **M3-F** | **테스트 DB 통일**(M3-06 뒤 추가, 2026-12-01 개발자 지시)<br>• 통합 테스트 Testcontainers·풀스택 E2E 일회용 컨테이너 제거 → 로컬 DB 컨테이너 안의 테스트 전용 DB(`TEST_DATABASE_URL`, `*_test`)<br>• CI는 서비스 컨테이너, 필수 검사 8개 이름 유지<br>• 시각 회귀는 로컬 실행 안 함(CI로 확인), 협업 v0.12·개요 v0.15 | 서브에이전트 조합 · devops-engineer → backend-dev → test-engineer | 보통 · Sonnet | M3-06 |
| **M3-G** | **DB 이름 규칙**(M3-F 뒤 추가, 2026-12-01 개발자 결정 G2)<br>• 테이블 복수형·컬럼·enum 스네이크 케이스(`@@map`·`@map`), 이름만 바꾸는 마이그레이션(데이터 보존)<br>• 원시 SQL 갱신, API·OpenAPI 불변, 백엔드 v0.3.3 §3.2 | 공유 계약 · test-engineer → backend-dev → test-engineer | 보통 · Sonnet | M3-F |
| **M3-09** | **FE-08 캐시 갱신 수신·RSS·사이트맵**<br>• `/internal/revalidate`(POST, `x-revalidate-secret` 상수 시간 비교, `revalidateTag(tag, { expire: 0 })`), 외부 노출 금지 규칙<br>• RSS `/feed.xml`(프론트 §3·§4·§9, `posts` 태그)·`sitemap.xml`(**`posts`·`projects` 태그 둘 다**, 백엔드 §5.7-②. 프로젝트 항목은 M4에서 채우고, 프로젝트 변경 후 사이트맵 갱신 검증은 M4 작업에 연결) | 서브에이전트 조합 · test-engineer → frontend-dev → test-engineer | 보통 · Sonnet | M3-04 |
| **M3-10** | **SEC-04 / FE-06 관리자 인증 화면**<br>• `middleware.ts`(`/admin/**`, `jb_at` 검증, `/admin/login` 제외), 로그인 페이지(조용한 refresh → GitHub 버튼, `not_allowed` 안내)<br>• `AdminShell`, API 클라이언트(`credentials`, `X-Requested-With`, 401 → refresh 1회, 같은 탭 Promise 공유, Web Locks + BroadcastChannel, `409 REFRESH_IN_PROGRESS` 1초 대기)<br>• 보안 설정 화면(로그인 기록·세션 폐기·모든 기기 로그아웃), `noindex`·`no-store` | 서브에이전트 조합 · test-engineer → frontend-dev → test-engineer | 높음 · Opus | M3-03, M3-E |
| **M3-11a** | **초안 저장 API 계약 보완: 비울 수 있는 필드의 null 허용**(M3-10 뒤 추가, 2026-12-02 개발자 결정 G2)<br>• 초안 `PATCH`에서 `coverImageUrl`·`categoryId`·`excerpt`·`seoTitle`·`seoDescription`의 `null` = 비우기, 생성·작업본 저장은 `null` = 없음<br>• OpenAPI `nullable`·생성 타입, 백엔드 v0.3.6 §5.1 | 공유 계약 · test-engineer → backend-dev → test-engineer | 낮음 · Sonnet | M3-10 |
| **M3-11** | **FE-07a 글 목록·에디터·자동저장**<br>• 글 목록(상태 탭 전체/발행/초안/예약/편집 중, 검색, 행 액션)<br>• `MarkdownEditor`(CodeMirror 6, Edit·Split·Preview, 툴바), PublishPanel<br>• 자동저장 규칙(초안 `PATCH` / 발행·예약 글 작업본 `PUT`, 30초·변경 시, `localStorage` 2초 debounce, `beforeunload`), 상태 바, 발행·수정사항 발행·작업본 폐기<br>• 미리보기(§6 결정 2), `/admin/preview/[id]` | 서브에이전트 조합 · test-engineer → frontend-dev → test-engineer | 높음 · Opus | M3-10, M3-07 |
| **M3-11b** | **Markdown 확장 문법: 이미지 크기·정렬, 갤러리**(FE-07b, 2026-12-02 개발자 결정 G2, 2026-12-03 M3-11 뒤로 분리)<br>• `![설명](주소){width=50% align=center}`(허용 목록만, float 없음, 좁은 화면 100%), `:::gallery` … `:::`(2~3장, 좁은 화면 세로)<br>• 프론트 §5.3·§7.3(도구 모음 버튼)·UI 기획(이미지 폭·갤러리 간격)·백엔드 §5.1(자동 요약·읽기 시간에서 표시 제거, 미디어 사용처 추출 유지) 개정 | 서브에이전트 조합 · test-engineer → backend-dev·frontend-dev → test-engineer | 보통 · Sonnet | M3-11 |
| **M3-12a** | **FE-07c 이미지 업로드·선택 창**(2026-12-03 개발자 결정 G2로 M3-12를 나눔)<br>• 이미지 선택 창: [내 컴퓨터에서](고르거나 끌어 놓으면 바로 `POST /admin/media` 업로드 후 선택) / [업로드한 이미지](`GET /admin/media?kind=image` 최신순 썸네일·페이지, 눌러서 선택)<br>• 커버: [이미지 선택] → 미리보기·[제거] / 본문: 도구 모음 이미지 버튼 → 커서 위치에 `![원본 파일 이름](URL)`<br>• 본문 붙여넣기·드롭 업로드(placeholder → URL 치환), 업로드 실패·10MB 초과 안내<br>• 프론트 §7.3 | 서브에이전트 조합 · test-engineer → frontend-dev → test-engineer | 보통 · Sonnet | M3-11b, M3-08 |
| **M3-12c0** | **미디어 목록 API 계약 보완: 미사용(`unused`) 필터**(M3-12a 뒤 추가, 2026-12-05 개발자 결정 G2)<br>• `GET /admin/media?unused=true` → 사용처 0건만, `kind`·페이지와 함께<br>• OpenAPI·생성 타입, 백엔드 v0.3.9 §4 | 공유 계약 · test-engineer → backend-dev → test-engineer | 낮음 · Sonnet | M3-12a |
| **M3-12c** | **FE-10m 관리자 미디어 화면**(2026-12-03 개발자 결정, M4 FE-10에서 당김)<br>• 이미지/문서 탭, 썸네일·파일 이름·크기·사용처 수, URL 복사, "미사용" 필터, 삭제(사용 중이면 `409 MEDIA_IN_USE` 사용처 목록 안내), AdminShell 메뉴 "미디어"<br>• M3-12a 썸네일 목록 재사용. "미사용" 필터는 M3-12c0의 `unused=true`를 쓴다(2026-12-05 G2)<br>• 프론트 §7.2 | 서브에이전트 조합 · test-engineer → frontend-dev → test-engineer | 보통 · Sonnet | M3-12c0 |
| **M3-12b1** | **FE-07d1 에디터 저장 충돌 확인창**(M3-12b를 셋으로 나눔, 2026-12-05 개발자 결정 G1)<br>• `VERSION_CONFLICT`·`DRAFT_REPLACED`·`DRAFT_EXISTS`·`POST_CHANGED` 확인창(내 버전/서버 버전 비교, 서버 버전 불러오기·내 버전 적용), `DRAFT_BASE_OUTDATED` 강제 발행 확인창<br>• 비교는 `diff`(jsdiff) 줄 단위(2026-12-05 G2), 프론트 v0.6.4 §7.3 | 서브에이전트 조합 · test-engineer → frontend-dev → test-engineer | 보통 · Sonnet | M3-12c |
| **M3-12b2** | **FE-07d2 즉시 반영 필드·비공개 확인창**<br>• Featured 토글, 주소 변경 다이얼로그, 예약 변경(모두 즉시 반영)<br>• 비공개 확인창(작업본 합침·폐기 선택, 프론트 v0.6 §7.3) — 오류는 M3-12b1 충돌 처리 재사용 | 서브에이전트 조합 · test-engineer → frontend-dev → test-engineer | 보통 · Sonnet | M3-12b1 |
| **M3-12d** | **블로그 상단 카드는 Featured 글이 있을 때만**(M3-12b2 뒤 추가, 2026-12-06 개발자 결정 G2)<br>• `/blog` Overlay 카드에서 최신 글 대체 제거, 프론트 v0.6.5 §6.2 | 서브에이전트 조합 · test-engineer → frontend-dev | 낮음 · Sonnet | M3-12b2 |
| **M3-12b3** | **FE-07d3 캐시 갱신 실패 배너**<br>• 모든 관리자 화면 상단 "캐시 갱신 실패 N건 – [재시도]"(`GET /admin/revalidate/events?status=FAILED`·`POST .../retry`) | 서브에이전트 조합 · test-engineer → frontend-dev → test-engineer | 낮음 · Sonnet | M3-12b2 |
| **M3-13a** | **M3 완료 기준 검증**(M3-13을 둘로 나눔, 2026-12-07 개발자 결정 G1)<br>• 완료 기준 ①~③ 대응표 + 빠진 풀스택 E2E, 프론트 §10 "편집/캐시"(M3 범위)<br>• 백엔드 §5.8 동시 시나리오 대응표(M3 범위)·보강<br>• test-support에 FAILED 이벤트 시험 경로(NODE_ENV=test 전용) → 실패 배너 실제 백엔드 시나리오 | 서브에이전트 조합 · test-engineer → backend-dev(시험 경로) → test-engineer | 보통 · Sonnet | M3-12b3 |
| **M3-13b0** | **CI 수동 실행 작업: 시각 회귀 기준 이미지 생성**(2026-12-07 개발자 결정 — `workflow_dispatch`는 기본 브랜치에 있어야 실행돼 M3-13b 앞에 둠)<br>• `.github/workflows/visual-baseline.yml`, 고정 컨테이너에서 없는(또는 전체) 기준 이미지 생성 → 아티팩트 | 단일 실행 · devops-engineer | 낮음 · Sonnet | M3-13a |
| **M3-13b** | **관리자 화면 디자인 검수**<br>• B 규칙 준수(색·글꼴·간격 토큰)·axe·기준 이미지(로그인·글 목록·에디터, 5폭 × Light/Dark)<br>• 기준 이미지는 CI 수동 실행 작업(`workflow_dispatch`, 고정 컨테이너)으로 만들어 아티팩트로 받아 커밋 — 로컬 시각 회귀 금지 유지(2026-12-07 개발자 결정) | 서브에이전트 조합 · test-engineer → frontend-dev(차이 수정) → test-engineer | 보통 · Sonnet | M3-13b0 |
| **M3-14** | M3 report, 체크리스트 진행 현황, M4 착수 조건 확인 | 단일 실행 · docs-writer (+ 오케스트레이터) | 낮음 · Sonnet | M3-13 |
| **M3-15** | **보류한 정리 작업**(2026-12-07 개발자 결정 — M3-14 직후, M4 전. **같은 날 다시 보류, 추후 고려** — M3-16~M3-20을 먼저 한다)<br>• 간헐 실패: #100 LoadMoreGrid 포커스, #130 test-support reset 500, #115 시각 회귀 Footer 픽셀 차이, 미디어 E2E 병렬 반복 실패(목록 공유)<br>• 관리자 창 포커스 재요청 줄이기(`refetchOnWindowFocus`·`staleTime`), 멈춤이 개발 모드 한정인지 확인 | 작업별 결정 | 보통 · Sonnet | M3-14 |
| **M3-16** | **기획 변경: 카테고리 관리·활성, 공개 메인메뉴 활성**(2026-12-07 개발자 결정 G2, M4에서 당김)<br>• 백엔드 v0.4.0 §3·§4·§5.1-a~c·§5.7·§5.8, 프론트 v0.6.6 §4·§5.2·§6.2·§7.2·§7.3·§12<br>• 이 계획서·체크리스트에 M3-16~M3-20 추가 | 단일 실행 · 오케스트레이터 | 보통 · Opus | M3-14 |
| **M3-17** | **카테고리 계약·백엔드**(공유 계약, `contract/`)<br>• `Category.isActive` 마이그레이션, 관리자 API 생성·수정·순서·삭제(`postAction` `UNSET`·`MOVE`·`DELETE_POSTS`), 오류 코드<br>• 공개 글 판정(§5.1-a)을 공개·내부 API·검색·RSS·사이트맵 조회에 적용, 캐시 이벤트(§5.7-③), 카테고리 삭제 동시 시나리오(§5.8)<br>• OpenAPI·생성 타입 | 공유 계약 · test-engineer → backend-dev → test-engineer | 높음 · Opus | M3-16 |
| **M3-18** | **관리자 카테고리 화면·공개 반영**<br>• `/admin/categories`(표·순서·활성 확인·생성·편집·삭제 3가지 선택), AdminShell 메뉴, 에디터 "(비활성)" 표시·안내<br>• 공개: 비활성 카테고리 칩·Footer·글 숨김 풀스택 E2E, axe, 기준 이미지(CI 수동 실행 작업) | 서브에이전트 조합 · test-engineer → frontend-dev → test-engineer | 보통 · Sonnet | M3-17 |
| **M3-19** | **공개 메뉴 계약·백엔드**(공유 계약, `contract/`)<br>• `SiteMenu`(4행 활성) 마이그레이션, `GET /site-menus`, `GET/PATCH /admin/site-menus`, `site-menus` 캐시 이벤트<br>• OpenAPI·생성 타입 | 공유 계약 · test-engineer → backend-dev → test-engineer | 낮음 · Sonnet | M3-18 |
| **M3-19b** | **Home 메뉴 키 계약·백엔드**(2026-12-08 개발자 결정 G2, 공유 계약 `contract/`)<br>• 기획 백엔드 v0.4.1·프론트 v0.6.7, `SiteMenuKey`에 `HOME`(마이그레이션), 응답 5개<br>• OpenAPI·생성 타입 | 공유 계약 · orchestrator(기획) → test-engineer → backend-dev → test-engineer | 낮음 · Sonnet | M3-19 |
| **M3-20** | **메뉴 설정 화면·공개 메뉴 반영**<br>• `/admin/settings/menus`(5개 스위치, Home 포함 — M3-19b), AdminShell 메뉴<br>• `(site)` 레이아웃 `site-menus` fetch(실패 시 모든 메뉴), Navbar·모바일 메뉴·Footer Quick Link 반영, 끈 메뉴 페이지는 그대로 열림<br>• axe, 기준 이미지(CI 수동 실행 작업) | 서브에이전트 조합 · test-engineer → frontend-dev → test-engineer | 보통 · Sonnet | M3-19b |

- 화면 작업(M3-10~M3-13) 지시서에는 "필요 토큰"(기존 토큰 대조)과 "테스트 대상 인터페이스"를 **반드시** 적는다(협업 §5.3·§4.3). 관리자 화면에 없는 토큰이 필요하면 토큰 계약 PR을 먼저 연다
- 백엔드 서비스 로직은 Controller가 아닌 Service에 둔다(백엔드 §9 M7 대비 메모)
- 체크리스트 BE-05 하위 항목 대응: BE-05-1 → M3-05(초안 CRUD·발행 포함), BE-05-2 → M3-06, BE-05-3 → M3-07

## 3. 진행 순서

```
M3-01 (계약) → M3-02 (인증 기반) → M3-03 (세션) → M3-04 (outbox) → M3-E (풀스택 E2E 환경)
→ M3-05a (계약 보완) → M3-05 (초안·발행) → M3-06 (작업본) → M3-F (테스트 DB 통일) → M3-G (DB 이름 규칙) → M3-07 (즉시 반영) → M3-08 (미디어)
→ M3-09 (revalidate·RSS·사이트맵) → M3-10 (관리자 인증 화면) → M3-11a (초안 null 비우기) → M3-11 (에디터) → M3-11b (확장 문법) → M3-12a (이미지·선택 창) → M3-12c0 (미사용 필터 계약) → M3-12c (미디어 화면) → M3-12b1 (충돌 확인창) → M3-12b2 (즉시 반영·비공개 확인창) → M3-12d (블로그 상단 카드 Featured만) → M3-12b3 (캐시 실패 배너)
→ M3-13a (완료 기준 검증) → M3-13b0 (기준 이미지 생성 작업) → M3-13b (관리자 디자인 검수) → M3-14 (report)
→ M3-16 (기획 변경) → M3-17 (카테고리 계약·백엔드) → M3-18 (카테고리 화면) → M3-19 (메뉴 계약·백엔드) → M3-19b (Home 메뉴 키, 2026-12-08 G2) → M3-20 (메뉴 화면) — 2026-12-07 개발자 결정, M4 전
(M3-15 보류한 정리는 2026-12-07 개발자 결정으로 다시 보류, 추후 고려)
```

- 앞 작업이 Merge를 기다리는 동안 다음 작업의 지시서와 이슈를 준비한다. 검토 대기 PR은 최대 3개(협업 §4.4)
- 진행 현황표는 첫 작업 PR(M3-01)에서 🔄로, report PR에서 ✅로 바꾼다
- 착수 전: M2 report §9 보정 제안 처리(§6 결정 6)

## 4. 완료 기준 (필수 검증 요약)

상세는 작업마다 지시서에 성공·거부·회귀로 적는다.

| ID | 성공 | 거부·회귀 |
|---|---|---|
| M3-01 | 인증·관리자·미디어·캐시 API와 오류 코드가 OpenAPI에 있고 생성 타입이 최신 | 기존 공개·내부 계약 불변, 비밀값은 `.env.example`에 이름만 |
| M3-02 | 허용 ID만 로그인, LoginAudit 기록, 경로별 인증 방식 표 각 행 통과 | 다른 방식 자격 401, CSRF 누락 403, 데코레이터 중복 시 부팅 실패, `TestAuthModule`이 운영 빌드에 없음 |
| M3-03 | 회전·유예·로그아웃·세션 폐기 동작 | 동시 refresh 회전 1회, 10초 후 재사용 → 전체 폐기, `tokenVersion` 변경 즉시 access 무효 |
| M3-04 | 이벤트 같은 트랜잭션 기록, 작업자 처리·재시도·FAILED, 예약 cron | 작업자 2개 동시 중복 처리 없음, 재시작 후 PENDING 처리 |
| M3-05 | 초안 CRUD·발행·예약·비공개·삭제, 저장 공통 처리, 이벤트 | 발행 글 PATCH 거부, slug 중복 `SLUG_RESERVED`, 초안 저장은 이벤트 없음 |
| M3-06 | 작업본 생성·재저장·발행·강제 발행·폐기, unpublish 작업본 선택 | §5.8 버전·작업본·발행·**상세 응답 일관성** 동시 시나리오, 수정사항 발행 전 공개본 불변 |
| M3-07 | Featured·slug·예약 변경 즉시 반영·이벤트 | 이전 slug 복귀 거부, 301 체인 없음, slug 동시 변경 1개만 성공 |
| M3-08 | 이미지 WebP 변환·PDF 저장·사용처 추적 | MIME 위장 거부, 10MB 초과 거부, 사용 중 삭제 409, Docker에서 sharp 동작 |
| M3-E | 풀스택 Playwright 프로젝트가 로컬·CI에서 돈다 | 기존 E2E·시각 회귀 불변, CI 필수 검사 8개 이름 유지 |
| M3-09 | 비밀 맞으면 태그 무효화, `/feed.xml`·`sitemap.xml` 최신 | 비밀 없음·불일치 401, 외부에서 `/internal/*` 접근 불가, 사이트맵 fetch에 `posts`·`projects` 태그 |
| M3-10 | 로그인·세션 유지·로그아웃·보안 화면 | 미인증 `/admin/**` → 로그인, 탭 2개 동시 401에도 회전 1회, `noindex`·`no-store` |
| M3-11 | 초안 작성·발행, 발행 글 작업본 자동저장·수정사항 발행, 미리보기 | 수정사항 발행 전 공개 페이지 불변, 이탈 경고 |
| M3-11b | 이미지 크기·정렬·갤러리 렌더, 도구 모음 버튼 | 허용 목록 밖 값 무시, 닫히지 않은 블록은 일반 문단, 자동 요약·RSS에 표시 문법 없음 |
| M3-12a | 선택 창에서 로컬 파일 업로드·업로드한 이미지 선택, 커버 지정·제거, 본문 삽입, 붙여넣기·드롭 업로드 | 10MB 초과·이미지 아닌 파일 거부 안내, 업로드 실패 시 placeholder 정리 |
| M3-12c0 | `unused=true` → 사용처 0건만(`totalItems` 포함), `kind`·페이지와 조합, OpenAPI·생성 타입 갱신 | `true`·`false` 밖의 값 400 `VALIDATION_FAILED`, 생략·`false`는 기존 결과 그대로 |
| M3-12c | 미디어 목록(이미지/문서), URL 복사, 사용처 수, 미사용 필터, 미사용 파일 삭제 | 사용 중 삭제 409 → 사용처 안내·목록 불변 |
| M3-12b1 | 충돌 확인창 5종(비교 보기 포함), 서버 버전 불러오기·내 버전 적용·강제 발행 | 충돌 시 자동 재시도로 덮어쓰지 않음, 서버 버전을 불러와도 내 편집은 로컬 백업에 남음 |
| M3-12b2 | Featured·주소·예약 즉시 반영, 비공개 확인창(합침·폐기) | 즉시 반영 409·`SLUG_RESERVED` 안내, 작업본이 있으면 선택 없이 비공개 불가 |
| M3-12d | Featured 글이 있으면 상단 카드 | Featured 글이 없으면 상단 카드 없음(최신 글로 대신하지 않음), 목록은 그대로 |
| M3-12b3 | 실패 배너·재시도 | 실패 0건이면 배너 없음, 재시도 실패 안내 |
| M3-13a | 완료 기준 ①~③·§5.8 대응표, 빠진 시나리오 보강, 실패 배너 실제 시나리오 | 대응표에 빈 칸 없음(M3 범위 밖은 사유와 함께 표시) |
| M3-13b | B 위반 0, axe 0, 관리자 기준 이미지 | 시각 회귀가 시험용 변경 검출 |
| M3-14 | 체크리스트 M3 상태 확정, report | 완료·실패·보류를 섞지 않음 |
| M3-15 | 간헐 실패 4종 해소, 관리자 창 전환 재요청 감소 | 반복 실행에서 실패 없음 |
| M3-16 | 기획 문서에 결정 반영(공개 글 판정, 삭제 때 글 처리 3가지, 메뉴는 숨김만) | 기존 결정과 충돌 없음, 머리말 개정 기록 |
| M3-17 | 카테고리 생성·수정·순서·활성·삭제 3가지, 비활성 카테고리 글이 공개·내부 API·검색·RSS·사이트맵에서 빠짐, 캐시 이벤트 | 글 있는 카테고리를 `postAction` 없이 삭제 → 409, 순서 집합 불일치 409, 삭제·저장 동시에 500·끊긴 참조 없음, 관리자 API는 모든 글 |
| M3-18 | 관리자 카테고리 화면 전 동작, 에디터 "(비활성)" 안내, 공개 칩·Footer·글 숨김 | 글까지 삭제는 이름 입력 전 실행 불가, 기본 선택 없음, axe 0·가로 넘침 없음 |
| M3-19 | 메뉴 4개 조회·토글, `site-menus` 이벤트 | 없는 key 404, 불리언 아님 400, Home 행 없음 |
| M3-19b | 메뉴 5개(HOME 포함) 조회·토글, 기존 4행 그대로 | 없는 key 404, 소문자 `home` 404, 불리언 아님 400 |
| M3-20 | 끈 메뉴가 Navbar·모바일·Footer Quick Link에서 빠짐, 페이지는 열림 | 메뉴 조회 실패 시 모든 메뉴 표시(오류 페이지 아님), axe 0 |

## 5. 시드·테스트 데이터

| 항목 | 내용 |
|---|---|
| 관리자 계정 | **시드하지 않는다.** 로컬은 개발자 GitHub 로그인(§6 결정 1), 테스트는 `TestAuthModule`(`NODE_ENV=test`) |
| 풀스택 E2E | 테스트마다 DB를 초기화하고 최소 시드(카테고리·글 몇 개)를 넣는다. 기존 M2 시드와 픽스처 데이터는 그대로 둔다 |
| 업로드 파일 | 테스트는 임시 `UPLOAD_DIR`을 쓰고 끝나면 지운다. 테스트 이미지는 코드로 생성한다(외부 이미지 금지) |

## 6. 개발자 확인이 필요한 사항 (G1)

### 결정 1. GitHub OAuth App 준비 (개발자 작업)

실제 GitHub 로그인은 개발자가 등록한 OAuth App이 있어야 한다.

- **(추천) 로컬용 OAuth App을 개발자가 등록하고 값을 `backend/.env`에 넣는다**
  - Homepage `http://localhost:3000`, Callback `http://localhost:3000/api/auth/github/callback`(개요 §6)
  - `GITHUB_CLIENT_ID`·`GITHUB_CLIENT_SECRET`·`ADMIN_GITHUB_ID`(본인 숫자 ID), `JWT_*`·`REVALIDATE_SECRET`은 임의의 긴 값
  - 오케스트레이터·에이전트는 값을 읽지 않는다. 자동 테스트는 모두 `TestAuthModule`로 하고, 실제 로그인은 M3-10 뒤 **개발자 수동 확인** 항목으로 둔다
  - 필요한 시점: M3-10 수동 확인 전까지(그 전 작업은 없어도 진행 가능)
- 운영용 OAuth App은 M-Deploy에서 따로 등록한다

### 결정 2. 에디터 미리보기 렌더링 방식

프론트 §7.3은 Split 모드에서 `MarkdownRenderer`로 미리보기를 보여 준다. M2 파이프라인은 shiki를 써서 서버에서만 렌더한다(M2 계획 §7 위험).

- **(추천) 서버 렌더 미리보기**: 관리자 전용 Route Handler(또는 Server Action)가 M2 파이프라인으로 HTML을 만들어 돌려주고, 에디터는 입력 후 debounce(예: 500ms)로 요청한다. 공개 페이지와 **같은 파이프라인·같은 sanitize**라 결과가 같고, shiki를 브라우저 번들에 넣지 않는다
- 클라이언트 렌더: 즉시 반영되지만 shiki·unified를 관리자 번들에 넣어야 하고(수 MB), 서버 파이프라인과 결과가 어긋날 위험이 있다

### 결정 3. M3 완료 기준 검증 방식

완료 기준 ①③("발행 전 공개 불변", "처리 후 새 요청은 최신")은 관리자 동작 → outbox → `/internal/revalidate` → 공개 페이지까지 실제로 이어져야 확인된다.

- **(추천) 풀스택 E2E 프로젝트 추가(M3-E)**: Postgres + 백엔드(`TestAuthModule`) + 프론트를 Playwright에서 함께 띄워 프론트 §10 "편집/캐시" 시나리오를 자동 검증한다. CI `e2e` 잡에 Postgres 서비스 컨테이너를 붙인다(잡 이름 유지). 기존 픽스처 E2E·시각 회귀는 그대로 둔다
- 백엔드 통합 테스트 + 수동 스모크만: 준비가 적지만, 캐시 무효화가 화면까지 닿는지는 사람이 매번 확인해야 한다

### 결정 4. 관리자 화면 디자인 기준

참고 스크린샷·Figma에 관리자 화면이 없다(UI §11 B 대상 "관리자 화면").

- **(추천) B 규칙 준수 + axe + 기준 이미지**: 기존 토큰·컴포넌트로 구성하고, M3-13에서 규칙 준수(색·폰트·간격이 토큰인지)와 axe를 검사한 뒤 로그인·글 목록·에디터 기준 이미지를 확정한다. 화면 배치는 프론트 §7.2·§7.3 구조를 따른다
- 별도 디자인 시안을 먼저 만든다: 일정이 늘어난다

### 결정 5. 범위 경계 확인

- 카테고리·태그 관리 화면, 미디어 라이브러리 화면은 기획대로 **M4(FE-10)**에 둔다. M3 에디터는 공개 `/categories`로 고르고, 태그는 이름 입력이다. 미디어는 에디터 업로드·삭제 보호 API까지만 M3다
- 대시보드는 M5 범위라 M3 관리자 첫 화면은 글 목록으로 한다

### 결정 6. M2 보정 제안 처리

M2 report §9 보정 제안 10건(지시서 필수 줄 검사, 깨끗한 클론·다른 포트 절차, 서브에이전트 재개, 캡처 전 대기, 픽스처 대조, 비밀정보 검사 오탐, 머리말 개정 기록, 인계 노트 Codex 줄, 상한 도달 처리 형식, 착수 조건 사전 확인)과 이번 세션의 운영 규칙(검증 산출물 정리·Docker 볼륨 금지, 시각 회귀 실패 산출물 보존).

- **(추천) M3-01 전에 협업 문서·스킬 보정 PR 1개(`docs/collab-m2-feedback`)로 반영**한다. M1 때와 같은 방식(기획 검수 `--plan` 후 push)
- M3 진행 중 필요할 때마다 반영

### 결정 7. 작업 분할과 모델

작업 15개(M3-E 포함). **Opus 5개**: M3-02(인증 가드), M3-03(refresh 회전), M3-06(작업본·동시성), M3-10(탭 간 refresh 조정), M3-11(에디터·자동저장). 나머지는 Sonnet.

### G1 결정 (2026-11-29, 개발자)

1. **GitHub OAuth App**: 개발자가 로컬용 OAuth App을 등록해 `backend/.env`에 넣는다. 자동 테스트는 `TestAuthModule`, 실제 로그인은 M3-10 뒤 개발자 수동 확인 (결정 1 추천안)
2. **미리보기**: 서버 렌더(공개 페이지와 같은 파이프라인, debounce 요청) (결정 2 추천안)
3. **완료 기준 검증**: 풀스택 E2E 프로젝트 추가(M3-E, CI `e2e` 잡에 Postgres 서비스) (결정 3 추천안)
4. **관리자 디자인**: B 규칙 준수 + axe + 기준 이미지 (결정 4 추천안)
5. **범위**: 카테고리·태그·미디어 관리 화면은 M4(FE-10). 관리자 첫 화면은 글 목록 (결정 5)
6. **M2 보정 제안**: M3-01 전에 협업 문서·스킬 보정 PR 1개(`docs/collab-m2-feedback`)로 반영 (결정 6 추천안)
7. **모델**: 작업 15개, Opus 5개(M3-02·03·06·10·11), 나머지 Sonnet (결정 7)

## 7. 위험과 대응

| 위험 | 대응 |
|---|---|
| 인증 가드 전환으로 기존 공개·내부 라우트가 막힘 | M3-02에서 기존 라우트를 새 데코레이터로 옮기고 경로별 표 테스트로 전부 확인. 공개 E2E 회귀 |
| 비밀값·토큰이 로그·번들에 섞임 | pino redact에 `jb_at`·`jb_rt`·`x-revalidate-secret` 추가, `JWT_ACCESS_SECRET`은 서버 전용(`NEXT_PUBLIC_` 금지), refresh는 해시만 저장 |
| 동시성 버그(덮어쓰기, 중복 회전) | §5.8 시나리오를 통합 테스트(실제 Postgres)로 선작성, M3-06·M3-03은 Opus |
| sharp가 Alpine 이미지에서 실패 | M3-08에서 백엔드 Docker 빌드 후 업로드 시험을 필수 검증에 넣는다 |
| 풀스택 E2E로 CI 시간 증가·불안정 | 풀스택 프로젝트는 완료 기준 시나리오만 두고, 화면 세부는 픽스처 E2E가 맡는다. 시간은 M3-E에서 측정해 보고 |
| 로컬 개발 서버·포트 충돌 | 검증은 깨끗한 클론·E2E 전용 포트로 하고, 개발자 서버(3000·4000·4100)는 건드리지 않는다 |
