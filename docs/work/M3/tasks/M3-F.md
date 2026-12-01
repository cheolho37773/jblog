# M3-F 테스트 DB를 로컬 DB 컨테이너 하나로 통일 (Issue #112)

- 마일스톤: M3 · 이슈: #112 · 브랜치: `chore/M3-F-local-test-db` (`dev` `cd5636f`에서 생성)
- 실행 방식: 서브에이전트 조합 — devops-engineer(실행 환경·CI·스크립트) → backend-dev(의존성·테스트 지원 헬퍼) → test-engineer(독립 검증)
- 참여 역할: devops-engineer, backend-dev, test-engineer
- 선택 이유: 개발자 지시(2026-12-01) "모든 작업은 로컬 DB 하나만 바라본다". 통합 테스트(Testcontainers)와 풀스택 E2E(`scripts/e2e/fullstack.sh`)가 실행마다 임시 Postgres 컨테이너·Ryuk 이미지·익명 볼륨을 만들어 쌓였다. 개발자 결정: 같은 컨테이너(`jblog-db-1`) 안에 **테스트 전용 DB**를 두고 개발 DB는 건드리지 않는다. 시각 회귀는 로컬에서 돌리지 않고 CI로만 확인한다
- 난도·모델: 보통 → Sonnet
- 기준: `backend/test/setup-integration*.ts`, `backend/test/support/integration-db.ts`, `backend/jest.config.integration.mjs`, `scripts/e2e/fullstack.sh`, `.github/workflows/ci.yml`, `backend/package.json` @ `dev` `cd5636f`
- 참조: 개요 v0.15 §6(`TEST_DATABASE_URL`), 협업 v0.12 §3.3-10·§4.3-a(이번 개정), M3-E 지시서(풀스택 잠금·`JBLOG_SKIP_ENV_FILE`·Codex r1~r4 — 실제 환경 파일 읽기 제한, 실행 간 배타성)
- 쓰기 범위
  - devops-engineer: `backend/test/setup*.ts`, `backend/jest.config.*`, `scripts/**`(`scripts/tests/**` 제외), `.github/**`, `infra/**`(`infra/README.md` 포함), 루트 `package.json`, `.gitignore`
  - backend-dev: `backend/package.json`, `pnpm-lock.yaml`, `backend/test/support/**`
  - test-engineer: `backend/test/**`(`support/**`·`setup*.ts` 제외), `scripts/tests/**`
  - 오케스트레이터: `docs/plan/00_overview.md`(v0.15), `docs/plan/05_collaboration_architecture.md`(v0.12), `.claude/skills/jblog-dev/SKILL.md`, `docs/work/M3/plan.md`
- 실행 명령: `pnpm verify` · `pnpm test:integration` · `pnpm test:e2e:fullstack` · `pnpm test:scripts` (`nvm use` 후). **`pnpm test:visual`은 로컬에서 실행하지 않는다**
- 선행 준비 (개발자): ① `jblog-db-1` 안에 테스트 DB 생성 — `docker exec jblog-db-1 createdb -U <POSTGRES_USER> jblog_test` ② `backend/.env`에 `TEST_DATABASE_URL=postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@localhost:5432/jblog_test?schema=public` ③ `backend/.env.example`에 개요 §6의 `TEST_DATABASE_URL` 줄 추가(에이전트는 `.env.example`을 편집할 수 없다)
- 하지 말 것: Docker 컨테이너·이미지·볼륨 생성(`docker run`, Testcontainers, `docker volume *`), 개발 DB(`DATABASE_URL`이 가리키는 DB) 접속·변경, 실제 값이 든 `.env*` 내용을 읽어 출력·로그·커밋하기(아래 규약 2의 한 키 읽기만 허용), CI 필수 검사 8개 이름 변경, 시각 회귀 스크립트(`scripts/visual/**`) 동작 변경, 비밀 아닌 상수에 `TOKEN_`·`SECRET_`·`KEY_` 이름

## 동작 규약 (오케스트레이터 확정)

| # | 항목 | 규약 |
|---|---|---|
| 1 | 테스트 DB 주소 | 통합 테스트와 풀스택 E2E는 `TEST_DATABASE_URL` 하나만 쓴다. 셸 환경변수가 있으면 그것(CI), 없으면 `backend/.env`에서 **`TEST_DATABASE_URL` 한 키만** 읽는다(규약 2). 둘 다 없으면 즉시 실패하고 선행 준비 ①②를 안내한다(값은 출력하지 않음). `${…}` 자리는 `infra/.env`와 같은 실제 값으로 바꿔 적는다 |
| 2 | `.env` 한 키 읽기 | M3-E는 테스트 실행이 실제 환경 파일을 통째로 읽지 않게 했다(`JBLOG_SKIP_ENV_FILE`). 이번에는 개발자 결정(개요 v0.15)으로 **해당 키 한 줄만** 파싱한다: 다른 키는 메모리·환경·자식 프로세스로 넘기지 않는다. 백엔드·Prisma 실행은 지금처럼 `JBLOG_SKIP_ENV_FILE=1` + 명시한 `DATABASE_URL`(= 테스트 DB)로 실행한다. 읽는 코드는 한 곳(통합·풀스택이 함께 쓰는 스크립트 또는 모듈)에 둔다 |
| 3 | 안전장치 | 주소의 DB 이름이 `_test`로 끝나지 않거나 호스트가 루프백(`localhost`·`127.0.0.1`·`::1`)이 아니면 **아무것도 바꾸기 전에** 실패한다. 쿼리 매개변수는 `schema=public`만 허용하고 그 밖의 매개변수(`host`·`hostaddr`·`port`·`options`·`sslmode` 등 — 드라이버가 접속 대상을 바꿀 수 있다)는 모두 거부한다(Codex r1 개정). 개발 DB를 실수로 비우지 않기 위해서다. 오류 메시지에 주소·비밀번호를 넣지 않는다(DB 이름·호스트만) |
| 4 | 초기화 | 실행 시작 때 테스트 DB를 깨끗한 상태로 만든다: `public` 스키마를 지우고 다시 만든 뒤 `prisma migrate deploy`. 이전 실행이 중간에 죽어 남긴 데이터·트리거(`withFailingInserts`)도 이것으로 정리된다. 끝난 뒤 데이터는 남겨도 된다(다음 실행이 비운다). 개별 테스트의 `resetDatabase`(TRUNCATE)는 그대로 |
| 5 | 배타 실행 | 통합 테스트와 풀스택 E2E는 같은 DB를 쓰므로 **동시에 하나만** 돈다. M3-E의 잠금(`.fullstack-lock`, `mkdir` 원자 잠금, 자동 회수 없음)을 두 실행이 함께 쓰는 잠금으로 넓힌다(이름은 `.test-db-lock` 등으로 바꿔도 된다, `.gitignore` 반영). 잠금을 얻은 실행만 초기화·정리한다. 남은 잠금은 소유 PID와 함께 안내하고 지우지 않는다 |
| 6 | 통합 테스트 | `@testcontainers/postgresql` 의존성과 globalSetup의 컨테이너 기동을 없앤다. globalSetup: 규약 1·3·5·4 순서, 접속 정보 전달 방식(`node_modules/.cache` 파일, 소유자 전용)은 유지 가능. globalTeardown: 잠금 해제·접속 정보 파일 삭제. `maxWorkers: 1` 유지 |
| 7 | 풀스택 E2E | `fullstack.sh`의 컨테이너 기동(`docker run`·`pg_isready` 대기·`--tmpfs`)과 `JBLOG_FULLSTACK_DATABASE_URL`을 없애고 규약 1~5를 따른다. 백엔드 빌드·프론트 격리 폴더·Playwright 실행은 그대로 |
| 8 | CI | `integration` 잡: Testcontainers 대신 서비스 컨테이너 `postgres:17.12`(DB `jblog_test`) + `TEST_DATABASE_URL` 환경변수. `e2e` 잡: 서비스 DB 이름을 `jblog_test`로, 풀스택 단계는 `TEST_DATABASE_URL`. CI 값은 일회용이며 비밀이 아니다(M3-E와 같음). 필수 검사 8개 이름 유지 |
| 9 | 문서 | `infra/README.md`: 테스트 DB 만들기(선행 준비 ①②), 시각 회귀는 CI로 확인, 남은 잠금 처리. 기존 Testcontainers·일회용 컨테이너 설명 정리. `backend/jest.config.integration.mjs` 등 주석의 Testcontainers 언급 정리 |

## 테스트 대상 인터페이스

| 진입점 | 동작 |
|---|---|
| `pnpm test:integration` | 규약 1~6. 로컬은 `backend/.env`의 `TEST_DATABASE_URL`, CI는 셸 값 |
| `pnpm test:e2e:fullstack` | 규약 1~5, 7 |
| 주소 확인·한 키 읽기 | devops-engineer가 정한 경로·이름을 ① 인계 노트에 적는다. 셸 스크립트면 `scripts/tests/`(Python unittest)에서, TS 모듈이면 `backend/test/`에서 검증한다 |

## 필수 검증

- 성공
  - [x] 로컬: `pnpm test:integration` 전체 통과, 실행 전후 `docker ps -a`·`docker images`·`docker volume ls` 목록이 같다(새 컨테이너·이미지·볼륨 없음)
  - [x] 로컬: `pnpm test:e2e:fullstack` 통과, 위와 같이 Docker 자원 불변
  - [x] 개발 DB(`jblog`)의 데이터가 테스트 전후 그대로(행 수 비교 — 값은 출력하지 않음)
  - [x] 이전 실행이 남긴 데이터·트리거가 있어도 다음 실행이 깨끗하게 시작
  - [x] CI 8개 잡 통과 — 시험용 브랜치 `chore/M3-F-trial`(협업 §5.4): run 46547370792 @ `2cb78fe`, run 46576550736 @ `d99585b`(통합 731·e2e 825·풀스택 5·백엔드 e2e 521, 8개 잡 성공). 브랜치는 확인 뒤 원격에서 삭제
- 거부
  - [x] `TEST_DATABASE_URL` 없음 → 안내와 함께 실패, DB 이름이 `_test`로 안 끝남·루프백 아닌 호스트 → 변경 없이 실패, 메시지에 비밀번호 없음
  - [x] 잠금이 있으면 두 번째 실행(통합↔풀스택 교차 포함)이 기존 자원을 건드리지 않고 실패
  - [x] `backend/.env`의 다른 키가 테스트 프로세스 환경에 들어가지 않음
- 회귀
  - [x] `pnpm verify`, `pnpm test:scripts`, 기존 통합 테스트 731건·풀스택 5건 결과 동일, `@testcontainers/*`가 lockfile에서 제거

## 인계 노트

### ① 실행 환경 (devops-engineer)

- 파일
  - 신규 `scripts/test-db/test-db.mjs`(공통 처리). 변경: `backend/test/setup-integration.ts`·`setup-integration-teardown.ts`·`setup-integration-database.ts`, `backend/jest.config.integration.mjs`, `scripts/e2e/fullstack.sh`, `frontend/playwright.config.ts`(`JBLOG_FULLSTACK_DATABASE_URL` -> `TEST_DATABASE_URL`), `.github/workflows/ci.yml`, `.gitignore`(`.fullstack-lock/` -> `.test-db-lock/`), `infra/README.md` §7, `scripts/eslint/base-config.mjs`(`process.env` 허용 목록에 `scripts/test-db/test-db.mjs` 추가: 주소를 읽는 단일 지점)
- 판단
  - 공통 처리는 Node 모듈(.mjs) 한 개 + CLI. 통합(Jest globalSetup, TS)과 풀스택(bash)이 같은 CLI를 호출해 읽는 코드가 한 곳이다. Jest는 `execFileSync`로 호출해 TS에서 `process.env`를 쓰지 않는다
  - 초기화는 Prisma CLI(`db execute --stdin`으로 `DROP SCHEMA public CASCADE; CREATE SCHEMA public;` 후 `migrate deploy`)로 한다. 새 의존성(pg 등) 없음. Prisma 자식 프로세스 환경은 `DATABASE_URL`·`JBLOG_SKIP_ENV_FILE=1`·Prisma 비활성 플래그뿐이다
  - 안전장치에 스키마 검사 추가: `?schema=`가 있으면 `public`만 허용(초기화 대상이 `public` 고정이므로)
  - 잠금은 `.test-db-lock/`(`mkdir` 원자 잠금, 자동 회수 없음, `pid` 파일). 소유자는 통합=Jest 프로세스, 풀스택=`fullstack.sh`의 PID. 해제는 소유 PID가 같을 때만. 잠금을 얻은 뒤 초기화가 실패하면 CLI가 잠금을 도로 놓는다. `fullstack.sh`는 잠금을 얻은 뒤에만 프론트 격리 폴더를 정리한다
  - CI: 통합은 서비스 DB `jblog_test`(5432), 풀스택은 서비스 DB 이름만 `jblog_test`(55432). URL은 `이름:값@` 커밋을 피해 사용자·비밀번호를 환경변수로 나눠 조립한다. 잡 이름 8개 불변
  - `pnpm-workspace.yaml`의 `ssh2`·`cpu-features` 주석·설정은 testcontainers 전이 의존성용이다. 의존성 제거 후 정리 대상(②에서 lockfile 반영 뒤 devops가 처리하거나 개발자 판단)
- 공통 처리의 경로·이름 (테스트 대상 인터페이스): `scripts/test-db/test-db.mjs`
  - CLI: `prepare --owner-pid <PID>`(주소 확인 -> 안전장치 -> 잠금 -> 초기화, 실패 시 잠금 해제), `url`(확인된 주소 한 줄 출력), `release --owner-pid <PID>`
  - export(Node에서 직접 검증 가능, `import`): `resolveTestDatabaseUrl({env, envFilePath})`(셸 값 우선, 없으면 파일의 한 키), `assertSafeTestDatabase(url)`, `resolveSafeTestDatabaseUrl`, `acquireLock(pid)`, `releaseLock(pid)`, `resetTestDatabase(url)`, `prepareTestDatabase(pid, options)`, `LOCK_DIR`, `TestDbError`. 실패는 `TestDbError`(메시지에 주소·비밀번호 없음). 단위 검증은 `node --test`(예: `scripts/test-db/*.test.mjs`) 또는 CLI 호출로 한다
  - 통합 쪽: `backend/test/setup-integration.ts`(default = globalSetup, `releaseIntegrationDatabaseLock`), `setup-integration-teardown.ts`. 접속 정보 파일 방식(`node_modules/.cache/jblog-integration/database.json`)은 그대로
- 검사 결과
  - `pnpm verify` 통과(exit 0), `pnpm test:scripts` 12/12 통과
  - `backend/.env`에 `TEST_DATABASE_URL`이 없는 상태에서 `pnpm test:integration`·`pnpm test:e2e:fullstack` 모두 안내 메시지(선행 준비 1·2)와 함께 실패했다. 잠금 폴더·Docker 자원 변화 없음. 안내가 의도대로 나옴
  - 안전장치(가짜 주소, 실제 접속 없음): DB 이름이 `_test`가 아님 / 원격 호스트 / `?schema=other` / URL 아님 -> 모두 변경 없이 실패, 출력에 비밀번호 없음(`grep -c`로 0 확인), 잠금 폴더 생기지 않음
  - 잠금: 다른 PID가 소유한 잠금이 있으면 `prepare`가 실패하고 잠금을 지우지 않으며, `release`는 PID가 다르면 아무것도 지우지 않음
  - 한 키 읽기: 임시 파일(다른 키 포함)에서 `TEST_DATABASE_URL`만 읽음. 따옴표 제거 확인
  - Docker 자원(컨테이너·이미지·볼륨 수): 전 5·4·5, 후 5·4·5 동일
  - 미실행: DB가 필요한 `pnpm test:integration`·`pnpm test:e2e:fullstack` 전체 통과, 초기화(스키마 재생성) 실제 동작, 개발 DB 행 수 비교 -- `TEST_DATABASE_URL` 준비 뒤 test-engineer가 확인한다
- backend-dev에게 넘길 일
  - `backend/package.json`에서 `@testcontainers/postgresql` 제거 + `pnpm-lock.yaml` 갱신(`@testcontainers/*` 없음 확인). 이 단계에서 `@testcontainers/postgresql` import는 `backend/` 전체에서 없다
  - `backend/test/support/integration-db.ts`: 동작 수정은 필요 없다(`readIntegrationDatabaseUrl()`이 그대로 동작, `prepareIntegrationDatabase`의 `migrate deploy`는 이미 적용된 상태라 건너뜀). 머리 주석의 "컨테이너는 globalSetup이 띄운다"를 "globalSetup이 초기화한 로컬 테스트 DB"로 고치고, `setup-integration-database.ts`에서 `INTEGRATION_POSTGRES_IMAGE`를 제거했으니(사용처 없음) 참조가 없는지 확인
- 후속 정리: testcontainers 제거 뒤 `pnpm-workspace.yaml`의 `ssh2`·`cpu-features` 빌드 거부 설정과 주석을 삭제했다(lockfile에 없음). `protobufjs`는 `@grpc/proto-loader`가 계속 쓰므로 거부 설정을 남기고 주석 출처만 고쳤다. `pnpm install --frozen-lockfile`·`pnpm verify` 통과, lockfile 변경 없음

### ② 의존성·헬퍼 (backend-dev)

- 변경: `backend/package.json`(`@testcontainers/postgresql` 제거), `pnpm-lock.yaml`(`pnpm install`로 갱신), `backend/test/support/integration-db.ts`(머리 주석만 수정, 동작 변경 없음)
- 확인: `grep -c testcontainers pnpm-lock.yaml` = 0. `backend/`의 `.ts`·`.mjs`·`.json`에서 `testcontainers`·`INTEGRATION_POSTGRES_IMAGE` 참조 없음(`node_modules`·`generated` 제외)
- 검사: `pnpm verify` 통과(종료 0), 백엔드 단위 140개 통과, `test:e2e` 519개 통과. `pnpm test:integration`은 `TEST_DATABASE_URL`이 없어 안내와 함께 실패(예상된 동작, 선행 준비 ①② 전)
- 남은 일: `pnpm-workspace.yaml`의 `ssh2`·`cpu-features` 정리는 devops 범위

### ③ 독립 검증 (test-engineer)

- 로컬 실행(`backend/.env`의 `TEST_DATABASE_URL` 사용, 값은 열지 않음)
  - `pnpm test:integration`: 34 suites·731건 통과(종료 0). `pnpm test:e2e:fullstack`: 5건 통과(종료 0)
  - Docker 자원(`ps -a`·`images`·`volume ls` 수): 모든 실행 전후 5·4·5로 동일. 잠금 폴더는 매번 남지 않음
  - 개발 DB `jblog`: 실행 전후 22개 테이블의 `count(*)` 목록 동일(읽기 전용 조회, 사용자 `jblog`)
  - 이전 실행 잔여물: 테스트 DB 에 임의 테이블·함수·`Tag`/`Post` 위 강제 실패 트리거를 만들어 둔 뒤 통합 → 풀스택 → 통합을 이어 실행 — 매번 정리되고 통과
  - 거부(실제 명령, 가짜 주소는 셸 `TEST_DATABASE_URL`): DB 이름이 `_test` 로 끝나지 않음·원격 호스트 → 통합·풀스택 모두 종료 1, 비밀번호 출력 0건, 잠금 폴더 없음, 테스트 DB 의 표식 테이블 유지(변경 없음). 잠금(`.test-db-lock`, 소유 PID 1234)을 만들어 두고 통합·풀스택 모두 실행 → 둘 다 종료 1, 안내에 소유 PID 표시, 잠금·PID 파일 그대로(직접 만든 잠금은 확인 뒤 내가 지움)
  - 주소 없음 거부는 단위 테스트로 확인(실제 `.env`에 주소가 있어 실행 불가)
- 추가 테스트 `scripts/tests/test_test_db.py`(19건, Python unittest, 실제 DB 없음 — 스크립트를 임시 폴더에 복사하고 가짜 prisma 를 둠): 셸 값 우선·한 키만 읽기·따옴표/`export`·비슷한 이름 키 무시·주소 없음 안내, 안전장치 7종(이름·원격·사설 IP·스키마·프로토콜·URL 아님)과 루프백 3표기, `prepare` 성공 시 `DROP SCHEMA`→`migrate deploy`·잠금 소유, Prisma 자식 환경에 4개 키만 전달(다른 키·셸 값 불포함), Prisma 실패 시 잠금 해제·비밀번호 가림, 잠금(기존 잠금 보존·소유 PID 일치할 때만 해제·재획득)
- 검사: `pnpm test:scripts` 128건 통과(종료 0), `pnpm verify` 종료 0, lockfile 의 `testcontainers` 0건
- 미확인: CI 8개 잡(push 뒤 확인). 구현 결함 없음
- 참고: 작업 트리에 `backend/.env.example` 변경이 있다(개발자 선행 준비 ③, 이번 커밋에 넣지 않음)

#### Codex r1 재현 (test-engineer)

1. [높음] 통합 테스트 지원 코드의 Prisma 자식 환경: `backend/test/integration-db-env.e2e-spec.ts`(2건, DB 불필요). `child_process.execFile` 을 가로채고 `readIntegrationDatabaseUrl` 을 더미로 바꿔 `prepareIntegrationDatabase()`가 넘기는 `env` 를 기록한다. 기대: `JBLOG_SKIP_ENV_FILE='1'`, 키는 `DATABASE_URL`·`CHECKPOINT_DISABLE`·`PRISMA_HIDE_UPDATE_MESSAGE`·`JBLOG_SKIP_ENV_FILE` 4개뿐. 시그니처 변경 요청 없음(`prismaCliEnv` 에 `JBLOG_SKIP_ENV_FILE: '1'` 한 줄 추가면 통과). 현재 구현: 2건 모두 실패(`JBLOG_SKIP_ENV_FILE` 이 `undefined`, 의도한 이유). 백엔드 `pnpm test:e2e` 에 포함되므로 구현 전까지 이 2건이 실패한다
2. [높음] 쿼리 `host` 우회: `scripts/tests/test_test_db.py` 에 4건 추가(`SafetyGuardTest`). `host`·`hostaddr`·`port`·`options`·`sslmode`·`application_name`·`schema=public` 과 섞인 `host`·알 수 없는 매개변수 10종은 `prepare` 가 변경 전에 종료 1(잠금·Prisma 호출 없음, 비밀번호 출력 없음), `host` 가 있으면 `url` 도 거부. `schema=public` 만 있거나 쿼리가 없으면 허용(회귀 가드). 현재 구현: 11건 실패(종료 0 — 안전장치 통과, 의도한 이유), 나머지 12건 통과

