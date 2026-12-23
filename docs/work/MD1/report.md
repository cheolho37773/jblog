# M-Deploy 1차 (MD1) 결과 보고

- 기간: 2026-12-11 ~ 2026-12-14 (계획 G1 승인 2026-12-11 PR #171, 마지막 구현 작업 MD1-08 Merge 2026-12-13 PR #189)
- 작성일: 2026-12-14 · 이슈 #190 · 브랜치 `docs/MD1-09-wrapup`
- 작성: 오케스트레이터(MD1-09 단일 실행)
- 근거: `docs/work/MD1/plan.md`, `docs/work/MD1/tasks/*.md`, `docs/reviews/MD1-*/**`, `git log --first-parent dev`, `gh issue list --label M-Deploy`, 관리자 소통 파일 `1_infra/docs/comms/jblog.md` [A-1]~[A-7]
- 표기: Codex 회차 = `docs/reviews/<ID>/r*.codex.md` 파일 수. 에러 수정 = 마지막 대응 기록 값(자체 검사 / Codex / CI). 실행 방식·모델은 각 지시서 값
- 상태: **완료** — 2026-12-14 보완(MD1-10, 이슈 #193): 릴리스 PR #192가 `main`에 merge commit `1c0b3b9`로 들어가 완료 기준 1이 채워졌다. 처음 보고(MD1-09)는 "릴리스 PR만 남았다, M-Deploy 행 🔄"였다
- 2026-12-22 보완(MD1-11, 이슈 #212): §6 다음 단계 4~6번이 끝났다. 첫 배포 `v0.1.0`(2026-12-16) 뒤 `v0.1.6`으로 외부 공개했다

## 1. 요약

- 완료 12건(MD1-00 ~ MD1-08, MD1-07b, MD1-09, MD1-10) · 실패 0건 · 보류 0건 — 2026-12-14 보완: MD1-10 추가
- 관리자 요청 [A-1]의 J1~J9를 모두 반영했다(§3 대응표). 배포 태그는 만들지 않았다
- 완료 기준 2(두 이미지 읽기 전용 실행)를 깨끗한 클론에서 확인했다(§4). 실패 0건
- 남은 것: 관리자 P3b·P4(§6) — 2026-12-14 보완: 릴리스 PR·comms `main` 반영 보고 끝남
- 결정이 필요한 것: 없음. 첫 배포 `v0.1.0`은 관리자 P4 공지 뒤 개발자 지시로(§6)

## 2. 작업별 결과

| 작업 | 내용 | 이슈 | PR · Merge SHA | 실행 방식 · 모델 | Codex 회차 | 에러 수정 (자체 / Codex / CI) |
|---|---|---|---|---|---|---|
| MD1-00 | 기획 변경(G2)·계획(G1) | #170 | #171 `87b8b7e` | 단일 실행(오케스트레이터) · Opus | 2 | 0 / 1 / 0 |
| MD1-01 | 작업 규칙 반영: `CLAUDE.md`·설정·DevOps 역할·릴리스 절차 (J9) | #172 | #173 `43016b7` | 단일 실행(오케스트레이터) · Opus | 1 | 0 / 0 / 0 |
| MD1-02 | backend 운영 이미지·헬스 live/ready (J1·J2) | #174 | #175 `ad77342` | 공유 계약 · Sonnet | 1 | 0 / 0 / 1 |
| MD1-03 | frontend 읽기 전용 실행·`/healthz` (J3·J4) | #176 | #177 `7d2e044` | 서브에이전트 조합 · frontend-dev Opus, 나머지 Sonnet | 2 | 1 / 1 / 0 |
| MD1-04 | `/uploads` 라우트·저장소 선택 계약 (J5) | #178 | #179 `1fda553` | 공유 계약 · Sonnet | 2 | 2 / 1 / 0 |
| MD1-05 | S3 저장소 (J5) | #180 | #181 `52a30c4` | 서브에이전트 조합 · backend-dev Opus, 나머지 Sonnet | 1 | 2 / 0 / 0 |
| MD1-06 | 프록시 헤더·관리자 헤더 회귀 시험 (J6·J7) | #182 | #183 `37b052a` | 단일 실행(test-engineer) · Sonnet | 1 | 1 / 0 / 0 |
| MD1-07 | CI PostgreSQL 18 | #184 | #185 `b768c4d` | 단일 실행(+ backend-dev·test-engineer 추가 단계) · Sonnet | 4 | 0 / 1 / 4 ¹ |
| MD1-07b | health 통합 시험 간헐 실패 수정 | #186 | #187 `46f21a5` | 단일 실행(test-engineer) · Sonnet | 2 | 1 / 1 / 0 |
| MD1-08 | CI 배포 연결 (J8) | #188 | #189 `90fbd22` | 서브에이전트 조합 · Sonnet | 3 | 0 / 1 / 0 |
| MD1-09 | 마무리: 읽기 전용 실행 확인·report·릴리스 PR 안내 | #190 | #191 `9a5773b` | 단일 실행(오케스트레이터) · Opus | 1 | 0 / 0 / 0 |
| MD1-10 | 완료 기록: 릴리스 PR #192 반영 (2026-12-14 보완) | #193 | (이 PR) | 단일 실행(오케스트레이터) · Opus | — | 대응 기록 참고 |

¹ 상한 도달: CI 4회 · 처리: 개발자 승인(2026-12-13) 후 health 간헐 실패 잡 재실행 1회로 통과. 원인(첫 DB 연결이 Terminus `pingCheck` 1초를 넘음)은 MD1-07b에서 시험을 고쳐 해소했다.

- 계획 대비 바뀐 것: MD1-07b 추가(2026-12-13 개발자 결정 — 배포 전 간헐 실패 수정, 시험만), MD1-08 실행 방식 단일 → 서브에이전트 조합(릴리스 판정 시험이 test-engineer 범위)
- 새로 연 후속 Issue: 없음

## 3. 관리자 요청 J1~J9 대응

| J | 요청 | 작업 | 결과 |
|---|---|---|---|
| J1 | backend 시작 시 마이그레이션 제거·UID 10001 | MD1-02 | `CMD ["node","dist/main.js"]`, `USER 10001`, `HOME=/tmp`, HEALTHCHECK 없음. migration Job 명령(`node_modules/.bin/prisma migrate deploy`)이 WORKDIR `/app/backend`에서 동작 |
| J2 | `/api/health/live` | MD1-02 | DB를 보지 않는 live, `/api/health`는 ready(DB 포함) |
| J3 | frontend 읽기 전용 실행 | MD1-03 | 사용자 정의 cacheHandler(`/tmp`·메모리), 이미지 루트 쓰기 없음 |
| J4 | frontend `/healthz` | MD1-03 | backend 호출 없음, `no-store` |
| J5 | 업로드를 Garage S3로, `/uploads/*`는 backend 경유 | MD1-04·05 | `MEDIA_STORAGE`(`local`·`s3`), `GET·HEAD /uploads/*` 스트리밍, RW·RO 키 분리, path-style, 저장소 실패 503, 보상 삭제·고아 객체 로그 |
| J6 | `trust proxy 1` 유지(시험만) | MD1-06 | XFF 오른쪽 값이 `req.ip`, 위조한 앞부분 무시 시험 |
| J7 | `/admin` 헤더 회귀 확인 | MD1-06 | `X-Robots-Tag`·`no-store`·비로그인 리다이렉트를 운영 빌드에서 확인 |
| J8 | CI 연결 | MD1-08 | 트리거 `main`·`v*.*.*`, `deploy` 잡(§2-2 그대로), `ownership-check` 릴리스 판정 |
| J9 | 릴리스 흐름 문서화 | MD1-01 | `CLAUDE.md`·협업 §5.7·스킬 `jblog-dev` §6, `infra-apps` 설정 PR 예외(U7) |
| (추가) | CI PostgreSQL 18 | MD1-07·07b | 운영과 같은 `postgres:18.7`, PG18 NOT NULL 제약 이름 정리 마이그레이션 |

## 4. 완료 기준 확인

| # | 기준 | 상태 |
|---|---|---|
| 1 | J1~J9가 `dev`에 Merge되고 릴리스 PR로 `main`에 반영 | **완료** — `dev` 반영 PR #171~#189, `main` 반영 릴리스 PR #192(merge commit `1c0b3b9`, 2026-12-14). PR CI run 49200083645·`main` push CI run 49201718484 모두 8개 통과, `deploy` 건너뜀, `ownership-check` `mode=release` |
| 2 | 두 이미지가 `docker run --read-only --tmpfs /tmp --user 10001`로 뜨고 backend live·ready, frontend `/healthz` 200 | **완료** — 아래 |
| 3 | comms `보고` | **완료** — [jblog-8](로컬 확인·Merge된 PR, `MEDIA_STORAGE=s3` 요청 → [A-8] 수용), [jblog-9](`main` 반영·CI 결과) |

**기준 2 확인 (2026-12-14, MD1-09)** — 깨끗한 클론 `dev` `90fbd22`, 로컬 DB 컨테이너(17.12)의 테스트 DB, 포트 127.0.0.1:18080~18082. 실패 0건

| 대상 | 확인 | 결과 |
|---|---|---|
| 이미지 설정 | User·HEALTHCHECK·시작 명령·WORKDIR | backend `10001`·없음·`node dist/main.js`·`/app/backend`, frontend `10001`·없음·`node frontend/server.js` |
| migration Job 명령 | 읽기 전용·UID 10001로 2회 | 종료 코드 0 두 번(테스트 DB가 이미 최신이라 "No pending migrations". 빈 DB 적용은 CI docker 잡이 PG 18.7에서 매번 확인) |
| backend (`MEDIA_STORAGE=local`) | live · ready · `/uploads` 없는 키 · 관리자 API 비로그인 | 200 · 200(기동 2초) · 404 · 401 |
| frontend | `/healthz` · `/`·`/blog`·`/feed.xml`·`/sitemap.xml` 2회씩 · 캐시 갱신(맞음·틀림) · 재조회 · `/admin` | 200(기동 2초) · 모두 200 · 200·401 · 200 · `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`, 로그인으로 리다이렉트 |
| backend (`MEDIA_STORAGE=s3`, 운영 env 이름, 닿지 않는 더미 S3) | ready · live · `/uploads` | 200(기동 2초) · 200 · 503(`MEDIA_STORAGE_UNAVAILABLE`), 로그에 오류 이름·키만 |
| 세 컨테이너 로그 | `EROFS`·`EACCES`·`read-only file system` | 0건 |

확인하지 못한 것: PostgreSQL 18에서의 이미지 실행(로컬은 17.12 — CI docker 잡이 18.7로 확인), 실제 Garage S3(관리자 P4 운영 시험 T-J5), 태그 push의 CI(관리자 P3b 시험 태그에서 처음 실행). 2026-12-14 보완: `main` 대상 PR·`main` push CI는 릴리스 PR #192에서 확인 — `main` push의 릴리스 판정 범위는 머지 커밋 하나(`9a5773b..1c0b3b9`)였다.

## 5. 릴리스 PR 안내 (개발자, 협업 §5.7 ①)

**열 수 있는 시점**: 관리자가 comms에 `main` 필수 검사 8개(strict 끔) 추가를 알린 뒤(comms [A-7]). 그 전에 열지 않는다.

- 방향·방식: `dev` → `main`, **Create a merge commit**(`main` 규칙이 merge만 허용). `main` → `dev` 역머지는 하지 않는다
- PR 본문: 템플릿의 작업 항목에 "릴리스", 지시서 링크 대신 이 보고서(`docs/work/MD1/report.md`)
- 확인할 CI: `pull_request`(base `main`)의 8개 잡. `ownership-check`는 **릴리스 판정**(요약에 `mode=release`)으로 돌아야 하고, 범위의 merge 아닌 커밋이 모두 `dev`에 있어야 통과한다. `deploy` 잡은 건너뛴다(태그 아님)
- Merge 뒤 `main` push CI도 8개 잡이 돌고 `deploy`는 건너뛴다. 배포 태그는 만들지 않는다(관리자 P3b 시험 태그 `v0.0.x`는 관리자가, 첫 배포 `v0.1.0`은 P4 뒤 개발자 지시로)

**릴리스 범위** (`main` `a04dbf0` → `dev` `90fbd22` 이후 head, 커밋 95개 + 이 PR): `main`은 첫 커밋(기획 문서·저장소 기본 설정)뿐이라 M0~M3·MD1 전체가 처음 들어간다.

**마이그레이션 호환성 (개요 §6-a)**: 운영에 배포된 이전 버전·DB가 없는 첫 릴리스라 "이전 backend ↔ 새 DB", "이전 frontend ↔ 새 backend" 조합이 없다. 첫 배포의 migration Job이 빈 운영 DB에 마이그레이션 6개(`20261121000000_init` ~ `20261213000000_not_null_constraint_names`)를 순서대로 적용한다. 되돌릴 수 없는 변경이 있는 기존 데이터가 없으므로 태그 전 백업 요구(협업 §5.7)는 해당하지 않는다.

## 6. 다음 단계

| 순서 | 할 일 | 누가 |
|---|---|---|
| 1 | ~~`main` 필수 검사 8개(strict 끔) 추가, comms 공지~~ 2026-12-14 완료([A-8]). `apps/jblog/` backend env에 `MEDIA_STORAGE=s3` 추가(§7) — 수용, P4에서 값 파일에 넣음 | 관리자 |
| 2 | ~~릴리스 PR 생성·CI 확인·merge commit Merge (§5)~~ 2026-12-14 완료(PR #192) | 개발자 |
| 3 | ~~comms에 `main` 반영 `보고`([A-1] 6번 나머지)~~ 2026-12-14 완료([jblog-9]) | 오케스트레이터 |
| 4 | ~~P3b: `DEPLOY_BOT_*` 등록·태그 ruleset·`infra-apps` 값 파일·GHCR 공개, 시험 태그 `v0.0.x`로 워크플로 시험~~ 완료(관리자, P4 전) | 관리자 |
| 5 | ~~P4 온보딩 뒤 첫 배포 `v0.1.0`(합성 데이터)·운영 시험~~ 2026-12-16 완료(관리자가 `1c0b3b9`에 태그, comms [A-11]·[A-12]) | 개발자 지시 → 오케스트레이터(배포 가이드 §4) |
| 6 | ~~백업 단계 11 뒤 실데이터 반입 방법 결정·외부 공개 (계획 결정 5)~~ 2026-12-22 완료: 기존 글 반입 없음, 운영 DB 재초기화 뒤 `v0.1.6`(`e24bc4d`)으로 공개(comms [A-28]·[jblog-25], MD1-11) | 개발자·관리자 |

그 밖의 보류는 그대로다: M3-15(간헐 실패·관리자 창 포커스 재요청, 추후 고려), Issue #115(시각 회귀 Footer 픽셀 차이), M4 포트폴리오.

## 7. 돌아보기

- 잘 된 것: 관리자와의 소통을 comms 한 파일로 모아 플랫폼 사실(WORKDIR·포트·env 이름·머지 방식)을 구현 전에 맞췄다. 릴리스 PR에서 `ownership-check`가 실패할 문제(위반 1196건)를 저장소 설정 변경 전에 찾아 MD1-08에 넣었다
- 아쉬운 것: CI PostgreSQL 18 전환(MD1-07)에서 health 시험 간헐 실패로 CI 수정 상한(4회)에 닿았다. 원인이 시험의 첫 연결 시간이라 MD1-07b로 따로 고쳤다
- 이번 확인에서 알게 된 것: backend는 `MEDIA_STORAGE`를 생략하면 `local`이 되어 `UPLOAD_DIR`을 요구하고, `s3`에서도 `PUBLIC_UPLOAD_BASE_URL`을 요구한다(없으면 env 검사에서 부팅 실패 — 로컬 확인 중 실제로 재현). 개요 §6-a 운영 env 목록에는 둘 다 있지만, 관리자 온보딩 계획 docs/06 §4의 `apps/jblog/` backend env 값에는 `PUBLIC_UPLOAD_BASE_URL=/uploads`만 있고 **`MEDIA_STORAGE=s3`가 없다**(같은 줄에 "J5 후 `UPLOAD_DIR` 제거"). 이대로면 첫 배포의 backend가 기동하지 못하므로 comms 보고에서 관리자에게 값 추가를 요청한다(P4 전)
