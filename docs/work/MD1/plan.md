# M-Deploy 1차 (MD1) 블로그 배포 준비 — 작업 계획서

> 작성 2026-12-11 · 상태: **G1 승인됨 (2026-12-11, 개발자 — MD1-00 PR #171 Merge, §3 결정은 추천안)** · Issue #170
>
> **기준 문서**
> - [개요](../../plan/00_overview.md) v0.16 D6·D7·D18·§6-a(운영 배포 구성)
> - [백엔드 기획서](../../plan/01_backend_plan.md) v0.5.0 §4.2·§5.5·§8, [프론트엔드 기획서](../../plan/02_frontend_plan.md) v0.7.0 §4·§11
> - [협업 아키텍처](../../plan/05_collaboration_architecture.md) v0.13 C7·C10·C18·§5.7
> - 관리자 문서(읽기 전용): 배포 가이드 `1_infra/agent/DEPLOY-GUIDE.md`, 온보딩 계획 `1_infra/docs/06-onboarding-jblog-space-hub.md` v0.3(이하 docs/06) §4 J1~J9, 요청 `1_infra/docs/comms/jblog.md` [A-1]

## 1. 목표

관리자 요청 [A-1]: jblog가 u-server 플랫폼의 실행 조건(docs/06 §4 J1~J9)을 만족하게 만들고, `main`에 반영한다. 이 마일스톤 안에서 **배포 태그는 만들지 않는다**(관리자 온보딩 P4 뒤).

완료 기준 (comms [A-1] 6번과 같음):
1. J1~J9가 `dev`에 Merge되고, 릴리스 PR로 `main`에 반영된다(개발자가 생성·Merge)
2. 로컬 확인: 두 이미지가 `docker run --read-only --tmpfs /tmp --user 10001`로 뜨고, backend live·ready, frontend `/healthz`가 200
3. comms에 `보고`(Merge된 PR 링크, `main` 반영, 로컬 확인 결과)

**이 마일스톤에서 하지 않는 것**

| 항목 | 넘기는 곳 |
|---|---|
| 클러스터·차트·Ingress·NetworkPolicy·Cloudflare·버킷·DB 생성·백업 | 관리자 (docs/06 P1·P4·P5) |
| 첫 배포 `v0.1.0`과 운영 시험(T-J1~T-J8, 합성 데이터) | 관리자 온보딩 P4 뒤, 개발자 지시로 (협업 §5.7) |
| 실데이터 반입·외부 공개 | 백업 단계 11 뒤(P6). 로컬에서 쓴 글을 옮기는 방법은 그때 정한다 |
| M3-15(간헐 실패), M4 포트폴리오 | 그대로 보류·다음 |

## 2. 작업 목록

작업 1개 = 브랜치 1개 = PR 1개. **구현은 한 번에 1개씩**(협업 §4.4). docs/06 작업 번호(J)를 함께 적는다.

| ID | 작업 | 실행 방식 · 참여 역할 | 난도 · 모델 | 의존 |
|---|---|---|---|---|
| **MD1-00** | **기획 변경(G2)·이 계획(G1)**: 개요 v0.16, 백엔드 v0.5.0, 프론트 v0.7.0, 협업 v0.13, 체크리스트 M-Deploy 섹션 | 단일 실행 · orchestrator | 보통 · Opus | — |
| **MD1-01** | **작업 규칙 반영 (J9)**<br>• `CLAUDE.md`: 릴리스 PR 흐름(U2), `infra-apps` 설정 PR 자동 Merge 예외(U7), 관리자 템플릿 `CLAUDE.service.md`의 금지 규칙·배포 가이드 연결 합치기<br>• `.claude/settings.json`: 템플릿 `claude-settings.json`의 deny 합치기 — jblog 흐름과 부딪치는 항목(아래 결정 4)은 빼고 개발자 확인<br>• `.claude/agents/devops-engineer.md`(배포 준비 역할, 협업 C10), `AGENTS.md` 링크, 스킬 `jblog-dev`에 릴리스·배포 절차(협업 §5.7)<br>• 릴리스 PR Merge 방식은 comms [jblog-2] 답을 받아 적는다(못 받으면 "확정 대기"로 두고 MD1-08 전에 보완) | 단일 실행 · orchestrator | 보통 · Opus | MD1-00 |
| **MD1-02** | **backend 운영 이미지·헬스 (J1·J2)**(공유 계약 `contract/`)<br>• `GET /api/health/live`(DB 확인 없음, `@Public`), `/api/health`는 ready 그대로 — OpenAPI·생성 타입<br>• Dockerfile: CMD에서 `prisma migrate deploy` 제거, `USER 10001`, `HOME=/tmp`, `HEALTHCHECK` 제거, Prisma CLI가 운영 이미지에 남는지 확인<br>• 로컬: 이미지로 `prisma migrate deploy` 단독 실행(migration Job과 같은 명령, 로컬 DB의 테스트 DB) → `--read-only --tmpfs /tmp --user 10001` 기동 → live 200·ready 200 / DB 없이 live 200·ready 503 | 공유 계약 · test-engineer → backend-dev → devops-engineer(Dockerfile) → test-engineer | 보통 · Sonnet | MD1-00 |
| **MD1-03** | **frontend 읽기 전용 실행·`/healthz` (J3·J4)**<br>• `GET /healthz`(backend 호출 없음, `no-store`)<br>• 사용자 정의 `cacheHandler`(ISR·fetch·route 캐시를 `/tmp` 또는 메모리), `images.unoptimized`, 실행 중 이미지 루트 쓰기 0<br>• Dockerfile `USER 10001`·`HOME=/tmp`·`HEALTHCHECK` 제거, 빌드 인자 `NEXT_PUBLIC_SITE_URL`만으로 빌드되는지<br>• 로컬: `--read-only --tmpfs /tmp --user 10001`로 공개 페이지 조회 → 재조회 → 캐시 갱신 webhook → 새 내용, 쓰기 오류 로그 없음 | 서브에이전트 조합 · test-engineer → frontend-dev → devops-engineer(Dockerfile) → test-engineer | 높음 · Opus | MD1-02 |
| **MD1-04** | **`/uploads` 라우트·저장소 선택 계약 (J5 앞부분)**(공유 계약 `contract/`)<br>• `GET·HEAD /uploads/*`(전역 prefix 밖, `@Public`, 스트리밍, 캐시·`nosniff`·PDF `attachment`, 키 형식 밖·없음 404) — 지금의 개발 전용 정적 제공을 대체<br>• `StorageService.get` 추가, `LocalStorageService` 구현, `MEDIA_STORAGE`(`local`·`s3`) 검사, 저장소 오류 `503` 오류 코드<br>• `.env.example`에 `MEDIA_STORAGE` 이름·설명 | 공유 계약 · test-engineer → backend-dev → devops-engineer(`.env.example`) → test-engineer | 보통 · Sonnet | MD1-02 |
| **MD1-05** | **S3 저장소 (J5)**<br>• `S3StorageService`(AWS SDK v3 `@aws-sdk/client-s3`, path-style, 쓰기·삭제 RW 키, 읽기 RO 키), `S3_*` 시작 검사(값 로그 금지)<br>• 업로드 실패 시 DB 기록 없음, DB 기록 실패 시 보상 삭제, 삭제 실패 시 객체 키 구조화 로그(고아 객체), 스트리밍 응답<br>• 테스트는 결정 1 | 서브에이전트 조합 · test-engineer → backend-dev → test-engineer | 높음 · Opus | MD1-04 |
| **MD1-06** | **프록시 헤더·관리자 헤더 회귀 시험 (J6·J7)**<br>• `trust proxy 1`: NGINX처럼 XFF 오른쪽에 실제 IP를 붙인 요청 → `req.ip`가 그 값, 위조한 앞부분 무시(로그인 Throttle 키)<br>• `/admin/**` `X-Robots-Tag`·`no-store`, 비로그인 리다이렉트를 운영 빌드(standalone)에서 확인 — 이미 있는 시험이면 대응표만 | 단일 실행 · test-engineer | 낮음 · Sonnet | MD1-03 |
| **MD1-07** | **CI PostgreSQL 18** (결정 2)<br>• CI 통합·E2E 서비스 컨테이너를 운영과 같은 `postgres:18.7`로. 로컬 DB(17)는 그대로<br>• 필수 검사 8개 이름 유지, 시험용 브랜치로 먼저 확인(협업 §5.4) | 단일 실행 · devops-engineer | 낮음 · Sonnet | MD1-05 |
| **MD1-07b** | **health 통합 시험 간헐 실패 수정** (2026-12-13 개발자 결정 — 배포 전, 시험만)<br>• `health.int-spec.ts` "DB 에 연결되면 200"이 CI에서 503(하루 3회). 추정: 앱 기동 뒤 첫 요청에서 DB 연결을 새로 열며 Terminus `pingCheck` 기본 1초 초과<br>• 503 원인을 시험 출력에 남기고, 검사 전에 DB 연결을 맺어 둔다. 앱 코드 변경 없음 | 단일 실행 · test-engineer | 낮음 · Sonnet | MD1-07 |
| **MD1-08** | **CI 배포 연결 (J8)**<br>• `pull_request` 대상에 `main`, `push`에 `main`·`v*.*.*` 태그(작업 브랜치 push는 유지), `deploy` 잡: docs/06 §2-2대로 `needs` 8개·`uses:` 관리자 워크플로 SHA(comms "배포 워크플로" 값)·`frontend-build-args`·`DEPLOY_BOT_PRIVATE_KEY`<br>• `ownership-check` **릴리스 판정**: 릴리스 PR(`dev` → `main`)·`main`·태그 push에서는 작업별 판정 대신 범위의 merge 아닌 커밋이 모두 `origin/dev`에 있는지 확인(지금은 릴리스 PR에서 위반 1196건으로 실패 — comms [jblog-4]). SHA 검사도 이 이벤트에서 확인<br>• Merge 뒤 comms에 `보고` → 관리자가 `main` 필수 검사 8개 추가(strict 끔)<br>• 시험용 브랜치로 확인. **태그는 push하지 않는다**(태그 경로는 관리자 P3b 시험) | 단일 실행 · devops-engineer | 보통 · Sonnet | MD1-07, MD1-01 |
| **MD1-09** | **마무리**: 깨끗한 클론에서 두 이미지 읽기 전용 실행 확인(완료 기준 2), MD1 report, 체크리스트, **릴리스 PR 안내**(개발자가 `dev` → `main` 생성·Merge), comms `보고` | 단일 실행 · orchestrator (+ docs-writer) | 보통 · Opus | MD1-08 |

진행 순서: MD1-00 → MD1-01 → MD1-02 → MD1-03 → MD1-04 → MD1-05 → MD1-06 → MD1-07 → MD1-07b → MD1-08 → MD1-09. 개발자 검토 대기 PR은 최대 3개(협업 §4.4).

- **계약과 구현을 한 PR로 하는 작업(MD1-02·MD1-04)**: 협업 §5.3-a의 단계 분리(계약 PR Merge 뒤 영역별 구현)는 계약이 바뀌는 도중 여러 영역이 서로 다른 가정으로 구현하는 것을 막는 규칙이다. 두 작업은 다음 조건을 모두 만족하므로 `contract/` 브랜치 하나에서 계약(OpenAPI·`.env.example`)과 backend 구현을 함께 한다(M3-17·M3-19와 같은 방식, Codex MD1-00 r1 1). ① 바뀌는 계약을 쓰는 다른 영역 작업이 없다 — `/health/live`는 플랫폼 probe만, `/uploads/*`는 브라우저가 URL로만 쓰고 프론트엔드 생성 타입을 쓰는 코드가 없다. ② 같은 계약을 기다리는 병렬 작업이 없다(구현은 한 번에 1개). ③ 계약 테스트를 test-engineer가 먼저 쓴다. 이 조건이 깨지면(예: 프론트엔드가 새 타입을 쓰게 되면) 그 작업은 계약 PR과 구현 PR로 나눈다.
- 화면 변경은 없다(기준 이미지 영향 없음). `/healthz`·`/uploads`는 화면이 아니다.
- 로컬 확인의 Docker 이미지·클론은 확인 뒤 바로 지운다. DB는 로컬 DB 컨테이너(`jblog-db-1`)의 테스트 DB만 쓰고 임시 DB 컨테이너는 만들지 않는다. 시각 회귀는 로컬에서 돌리지 않는다.

## 3. 개발자 결정이 필요한 것 (이 PR 검토 때)

| # | 질문 | 추천 | 이유 |
|---|---|---|---|
| 1 | S3 저장소 테스트 방법 | **SDK 모의 객체(`aws-sdk-client-mock`)로 단위·통합 테스트, 실제 Garage는 운영 시험(P4 T-J5)에서** | 로컬에 S3 서버 컨테이너를 새로 띄우지 않는다(로컬 실행 위생). 대안: CI에만 S3 호환 서비스 컨테이너 추가(실제 동작은 더 확실하지만 CI 시간·설정 증가) |
| 2 | PostgreSQL 버전 차이(운영 18 고정, 로컬·CI 17) | **CI만 18로(MD1-07), 로컬은 17 유지** | 운영과 같은 버전으로 마이그레이션·검색을 검사한다. 로컬을 올리려면 데이터 이전이 필요한데 볼륨은 지우지 않는 규칙이라 지금은 하지 않는다 |
| 3 | 릴리스 PR Merge 방식 | **merge commit** — 확정(comms [A-2]·[A-3], `main`은 merge만, 관리자가 개발자 승인 후 적용) | squash면 `main`·`dev`가 릴리스마다 갈라진다 |
| 4 | 관리자 템플릿 deny 중 jblog 흐름과 부딪치는 항목 | **`Edit(./.claude/**)`·`Edit(./CLAUDE.md)`는 넣지 않는다** — 나머지는 합친다. MD1-01에서 하나 더: `Edit(~/.claude/**)`는 메모리 기록(`~/.claude/projects/…/memory`)을 막으므로 `Edit(~/.claude/settings.json)`·`Edit(~/.claude/settings.local.json)`으로 좁힌다(이 PR 검토 때 확인) | `.claude/.current-role`(소유권 훅)과 규칙 파일 수정이 막힌다. 이 두 파일의 변경은 지금처럼 PR 검토(G2)로 통제한다. 대안: 넣고 그때마다 개발자가 직접 수정 |
| 5 | 로컬에서 쓴 글을 운영으로 옮기기 | **지금 정하지 않음** — P6 전에 별도로(관리자 백업·복원 절차와 함께) | 운영 DB·버킷 접근은 관리자 몫이고, 방법(DB 덤프 복원 / 관리자 화면에서 다시 작성)이 관리자 절차에 달려 있다 |
