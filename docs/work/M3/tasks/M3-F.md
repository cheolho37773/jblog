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
| 3 | 안전장치 | 주소의 DB 이름이 `_test`로 끝나지 않거나 호스트가 루프백(`localhost`·`127.0.0.1`·`::1`)이 아니면 **아무것도 바꾸기 전에** 실패한다. 개발 DB를 실수로 비우지 않기 위해서다. 오류 메시지에 주소·비밀번호를 넣지 않는다(DB 이름·호스트만) |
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
  - [ ] 로컬: `pnpm test:integration` 전체 통과, 실행 전후 `docker ps -a`·`docker images`·`docker volume ls` 목록이 같다(새 컨테이너·이미지·볼륨 없음)
  - [ ] 로컬: `pnpm test:e2e:fullstack` 통과, 위와 같이 Docker 자원 불변
  - [ ] 개발 DB(`jblog`)의 데이터가 테스트 전후 그대로(행 수 비교 — 값은 출력하지 않음)
  - [ ] 이전 실행이 남긴 데이터·트리거가 있어도 다음 실행이 깨끗하게 시작
  - [ ] CI 8개 잡 통과
- 거부
  - [ ] `TEST_DATABASE_URL` 없음 → 안내와 함께 실패, DB 이름이 `_test`로 안 끝남·루프백 아닌 호스트 → 변경 없이 실패, 메시지에 비밀번호 없음
  - [ ] 잠금이 있으면 두 번째 실행(통합↔풀스택 교차 포함)이 기존 자원을 건드리지 않고 실패
  - [ ] `backend/.env`의 다른 키가 테스트 프로세스 환경에 들어가지 않음
- 회귀
  - [ ] `pnpm verify`, `pnpm test:scripts`, 기존 통합 테스트 731건·풀스택 5건 결과 동일, `@testcontainers/*`가 lockfile에서 제거

## 인계 노트

### ① 실행 환경 (devops-engineer)

### ② 의존성·헬퍼 (backend-dev)

### ③ 독립 검증 (test-engineer)
