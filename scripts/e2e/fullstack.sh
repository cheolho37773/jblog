#!/usr/bin/env bash
# 풀스택 E2E(Playwright 프로젝트 fullstack)를 실행한다 (M3-E, pnpm test:e2e:fullstack).
#
# DB 주소(JBLOG_FULLSTACK_DATABASE_URL)가 이미 있으면(CI의 서비스 컨테이너) 그대로 쓴다.
# 없으면 일회용 PostgreSQL 컨테이너를 띄우고, 끝나면(성공·실패·중단 모두) 그 컨테이너만 지운다.
# 볼륨을 만들지 않는다: 데이터 디렉터리를 tmpfs로 덮어 익명 볼륨도 생기지 않게 한다.
# 개발자 DB(5432)·개발 서버 포트와 겹치지 않는 전용 포트·이름을 쓴다.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONTAINER_NAME="jblog-fullstack-e2e-db"
IMAGE="postgres:17.12"
HOST_PORT=55432
DB_USER="jblog_e2e"
DB_NAME="jblog_e2e"
READY_TIMEOUT_SECONDS=60

fail() {
  echo "오류: $*" >&2
  exit 1
}

# 같은 작업 폴더의 실행 하나만 허용하는 배타 잠금(Codex r3). 컨테이너 이름·포트·.fullstack-frontend/가 모두 공용이라
# 두 번째 실행이 첫 실행의 자원을 지우지 않게, 잠금을 얻은 실행만 자원을 만들고 정리한다. git이 무시하는 경로다.
# mkdir은 원자적이라 동시에 시작해도 한 쪽만 성공한다. 소유 PID를 적어 두어, 강제 종료로 남은 잠금은 PID가 죽었을 때 회수한다.
LOCK_DIR="$REPO_ROOT/.fullstack-lock"
LOCK_PID_FILE="$LOCK_DIR/pid"

acquire_lock() {
  if ! mkdir "$LOCK_DIR" 2>/dev/null; then
    reclaim_stale_lock
    mkdir "$LOCK_DIR" 2>/dev/null || fail "다른 풀스택 E2E 실행이 진행 중이다 ($LOCK_DIR). 끝난 뒤 다시 실행한다"
  fi
  echo "$$" >"$LOCK_PID_FILE"
}

# 잠금 소유 PID가 이미 없을 때만 지운다. PID 파일이 아직 없으면(방금 만든 잠금) 진행 중으로 본다.
reclaim_stale_lock() {
  local owner
  owner="$(cat "$LOCK_PID_FILE" 2>/dev/null || true)"
  [ -n "$owner" ] || return 0
  kill -0 "$owner" 2>/dev/null && return 0
  rm -rf "$LOCK_DIR"
}

# 이 스크립트가 만든 컨테이너의 ID. 생성에 성공하기 전에는 비어 있어 정리할 것이 없다.
container_id=""

# 만든 컨테이너를 ID로만 지운다. 같은 이름의 다른 실행·다른 체크아웃의 컨테이너는 건드리지 않는다.
cleanup() {
  if [ -n "$container_id" ]; then
    docker rm -f "$container_id" >/dev/null 2>&1 || true
  fi
  "$REPO_ROOT/scripts/e2e/isolated-frontend.sh" clean || true
  rm -rf "$LOCK_DIR"
}
# 잠금을 얻은 뒤에만 trap을 등록한다: 거부된 실행은 기존 폴더·컨테이너·잠금을 건드리지 않는다.
acquire_lock
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

start_database() {
  command -v docker >/dev/null || fail "Docker가 필요하다 (또는 JBLOG_FULLSTACK_DATABASE_URL을 직접 지정한다)"
  # 같은 이름이 있으면 다른 실행이 쓰는 DB일 수 있으므로 지우지 않고 멈춘다.
  if [ -n "$(docker ps -a --filter "name=^/${CONTAINER_NAME}\$" --quiet)" ]; then
    fail "컨테이너 '$CONTAINER_NAME'이(가) 이미 있다. 다른 실행이 쓰는 중이 아니면 'docker rm -f $CONTAINER_NAME'으로 직접 지우고 다시 실행한다"
  fi

  # 일회용 비밀번호: 컨테이너와 이 실행에서만 쓰며 저장하지 않는다.
  local db_pass
  db_pass="$(openssl rand -hex 16)"
  container_id="$(docker run -d --rm --name "$CONTAINER_NAME" \
    --tmpfs /var/lib/postgresql/data \
    -e "POSTGRES_USER=$DB_USER" -e "POSTGRES_PASSWORD=$db_pass" -e "POSTGRES_DB=$DB_NAME" \
    -p "127.0.0.1:$HOST_PORT:5432" "$IMAGE")"
  export JBLOG_FULLSTACK_DATABASE_URL="postgresql://$DB_USER:$db_pass@127.0.0.1:$HOST_PORT/$DB_NAME"
}

# 초기화 중 임시 서버가 먼저 응답하므로, 호스트 포트로 실제 접속되는지까지 확인한다.
wait_until_ready() {
  local waited=0
  until docker exec "$container_id" pg_isready -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; do
    waited=$((waited + 1))
    [ "$waited" -lt "$READY_TIMEOUT_SECONDS" ] || fail "PostgreSQL이 ${READY_TIMEOUT_SECONDS}초 안에 준비되지 않았다"
    sleep 1
  done
  # 초기화 스크립트가 끝나 서버가 한 번 재시작된 뒤에도 응답하는지 한 번 더 본다.
  sleep 2
  docker exec "$container_id" pg_isready -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" >/dev/null \
    || fail "PostgreSQL 재시작 뒤 응답하지 않는다"
}

cd "$REPO_ROOT"

if [ -z "${JBLOG_FULLSTACK_DATABASE_URL:-}" ]; then
  start_database
  wait_until_ready
fi

# 백엔드는 빌드된 dist를 실행한다(Playwright webServer). 마이그레이션은 이 DB에만 적용한다.
# Prisma 설정은 backend/.env도 읽되 셸 값이 우선하므로, DATABASE_URL을 빌드·마이그레이션 모두에 명시해 개발 DB 값이 쓰이지 않게 한다.
# 서버 실행 시 나머지 필수 변수는 frontend/playwright.config.ts가 전부 명시한다.
# JBLOG_SKIP_ENV_FILE=1: 백엔드·Prisma 설정이 backend/.env를 열지 않고 셸 값만 쓴다.
export JBLOG_SKIP_ENV_FILE=1
export DATABASE_URL="$JBLOG_FULLSTACK_DATABASE_URL"
pnpm --filter @jblog/backend build
(cd backend && pnpm exec prisma migrate deploy)

cd frontend
JBLOG_FULLSTACK=1 pnpm exec playwright test --project=fullstack --pass-with-no-tests "$@"
