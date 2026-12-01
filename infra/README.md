# infra: 로컬 데이터베이스

로컬 개발용 PostgreSQL 17을 Docker Compose로 띄운다. 앱(web·api)은 호스트에서 실행한다 (개요 §6).
Compose 프로젝트 이름은 `jblog`, 서비스 이름은 `db`, 데이터는 이름 있는 볼륨 `pgdata`에 저장된다.

## 1. 준비물

- Docker (Compose v2 이상)
- Node 24와 pnpm (`nvm use`, `corepack pnpm install`). 아래의 `pnpm db:*` 명령에 필요하다.

## 2. `.env` 만들기

```bash
cp infra/.env.example infra/.env
```

`infra/.env`의 `POSTGRES_PASSWORD`를 `change-me`에서 본인이 정한 값으로 바꾼다. 이 파일은 커밋하지 않는다.
`backend/.env`의 `DATABASE_URL`(사용자·비밀번호·DB 이름)은 이 값과 같아야 한다.

## 3. 기동과 상태 확인

```bash
pnpm db:up     # 백그라운드로 띄우고 healthy가 될 때까지 기다린다
docker compose -f infra/docker-compose.yml --env-file infra/.env ps
```

`STATUS`가 `healthy`면 준비된 것이다. 포트는 `127.0.0.1:5432`에만 열린다(같은 네트워크의 다른 기기에서는 접속할 수 없다).

## 4. 앱 없이 접속

```bash
pnpm db:psql   # 컨테이너 안의 psql로 접속한다 (비밀번호 입력 불필요)
```

호스트에 `psql`이 있으면 직접 접속할 수도 있다. 비밀번호는 명령에 쓰지 말고 입력 프롬프트나 `PGPASSWORD` 환경변수로 넘긴다.

```bash
psql -h 127.0.0.1 -p 5432 -U <POSTGRES_USER> -d <POSTGRES_DB>
```

## 5. 중지와 초기화

```bash
pnpm db:down   # 컨테이너만 지운다. 데이터(pgdata 볼륨)는 남는다
```

경고: 아래 명령은 `pgdata` 볼륨까지 지워 **모든 데이터가 삭제된다**. 처음부터 다시 시작할 때만 쓴다.

```bash
docker compose -f infra/docker-compose.yml --env-file infra/.env down -v
```

## 6. 문제 해결

- `POSTGRES_PASSWORD 가 필요합니다` 같은 오류: `infra/.env`가 없거나 해당 변수가 비어 있다. 2단계를 다시 한다.
- 5432 포트 충돌(`port is already allocated`): 호스트에서 다른 PostgreSQL이 5432를 쓰고 있다. 그 서버를 멈추거나 다른 컨테이너를 정리한다. (포트 변경은 지원하지 않는다.)
- `unhealthy`이거나 기동이 끝나지 않을 때: 로그를 확인한다.

  ```bash
  docker compose -f infra/docker-compose.yml --env-file infra/.env logs db
  ```

- `.env`의 사용자·비밀번호·DB를 바꿨는데 반영되지 않을 때: 이 값은 볼륨을 처음 만들 때만 적용된다. 데이터를 버려도 되면 5단계의 `down -v` 후 다시 기동한다.

## 7. 테스트 DB (통합 테스트·풀스택 E2E, M3-F)

통합 테스트(`pnpm test:integration`)와 풀스택 E2E(`pnpm test:e2e:fullstack`)는 컨테이너·이미지·볼륨을 새로 만들지 않는다. 위에서 띄운 로컬 DB 컨테이너(`jblog-db-1`, 127.0.0.1:5432) 안의 **테스트 전용 DB(`jblog_test`)** 를 쓰며, 개발 DB(`jblog`)에는 접속하지 않는다.

테스트 DB는 한 번만 만든다. `<...>`는 `infra/.env`와 같은 실제 값이다.

1. 테스트 DB 만들기: `docker exec jblog-db-1 createdb -U <POSTGRES_USER> jblog_test`
2. `backend/.env`에 한 줄 추가: `TEST_DATABASE_URL=postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@localhost:5432/jblog_test?schema=public` (예시는 `backend/.env.example`)

- 테스트는 셸의 `TEST_DATABASE_URL`(CI)을 먼저 쓰고, 없으면 `backend/.env`에서 **이 키의 한 줄만** 읽는다. 다른 키는 테스트 프로세스로 넘기지 않고 주소·비밀번호는 출력하지 않는다. 둘 다 없으면 위 1·2를 안내하며 실패한다.
- 안전장치: DB 이름이 `_test`로 끝나지 않거나 호스트가 루프백(`localhost`·`127.0.0.1`·`::1`)이 아니면 아무것도 바꾸기 전에 실패한다.
- 시작할 때마다 테스트 DB의 `public` 스키마를 지우고 다시 만든 뒤 `prisma migrate deploy`를 적용한다. 끝난 뒤 데이터는 남아도 된다(다음 실행이 비운다). 이 DB는 테스트가 통째로 비우므로 개발 DB를 가리키면 안 된다.
- 공통 처리는 `scripts/test-db/test-db.mjs` 한 곳에 있고 통합 테스트(`backend/test/setup-integration.ts`)와 `scripts/e2e/fullstack.sh`가 함께 쓴다.
- 풀스택 E2E는 백엔드(`NODE_ENV=test`, 4200)·프론트(3300)·프록시(3400)로 `frontend/e2e/fullstack/` 테스트를 실행한다. 개발 서버(3000·4000)는 쓰지 않는다.

같은 DB를 쓰므로 통합 테스트와 풀스택 E2E는 **동시에 하나만** 실행된다(저장소 루트의 `.test-db-lock/`). 잠금이 있다는 오류가 나는데 안내된 PID가 실행 중이 아니면 이전 실행이 강제 종료된 것이니, `rm -rf .test-db-lock` 후 다시 실행한다(자동으로 지우지 않는다).

시각 회귀(`pnpm test:visual`)는 로컬에서 실행하지 않는다. 기준 이미지와 같은 고정 컨테이너를 쓰는 CI의 `e2e` 검사로 확인한다.
