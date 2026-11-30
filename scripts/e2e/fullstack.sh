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

started_container=0

# 이 스크립트가 띄운 컨테이너만 이름으로 지운다. 이미 없어도 실패하지 않는다.
cleanup() {
  if [ "$started_container" -eq 1 ]; then
    docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

start_database() {
  command -v docker >/dev/null || fail "Docker가 필요하다 (또는 JBLOG_FULLSTACK_DATABASE_URL을 직접 지정한다)"
  # 같은 이름이 남아 있으면(이전 실행이 강제 종료됨) 우리 전용 이름이므로 지우고 다시 만든다.
  docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true

  # 일회용 비밀번호: 컨테이너와 이 실행에서만 쓰며 저장하지 않는다.
  local db_pass
  db_pass="$(openssl rand -hex 16)"
  started_container=1
  docker run -d --rm --name "$CONTAINER_NAME" \
    --tmpfs /var/lib/postgresql/data \
    -e "POSTGRES_USER=$DB_USER" -e "POSTGRES_PASSWORD=$db_pass" -e "POSTGRES_DB=$DB_NAME" \
    -p "127.0.0.1:$HOST_PORT:5432" "$IMAGE" >/dev/null
  export JBLOG_FULLSTACK_DATABASE_URL="postgresql://$DB_USER:$db_pass@127.0.0.1:$HOST_PORT/$DB_NAME"
}

# 초기화 중 임시 서버가 먼저 응답하므로, 호스트 포트로 실제 접속되는지까지 확인한다.
wait_until_ready() {
  local waited=0
  until docker exec "$CONTAINER_NAME" pg_isready -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; do
    waited=$((waited + 1))
    [ "$waited" -lt "$READY_TIMEOUT_SECONDS" ] || fail "PostgreSQL이 ${READY_TIMEOUT_SECONDS}초 안에 준비되지 않았다"
    sleep 1
  done
  # 초기화 스크립트가 끝나 서버가 한 번 재시작된 뒤에도 응답하는지 한 번 더 본다.
  sleep 2
  docker exec "$CONTAINER_NAME" pg_isready -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" >/dev/null \
    || fail "PostgreSQL 재시작 뒤 응답하지 않는다"
}

cd "$REPO_ROOT"

if [ -z "${JBLOG_FULLSTACK_DATABASE_URL:-}" ]; then
  start_database
  wait_until_ready
fi

# 백엔드는 빌드된 dist를 실행한다(Playwright webServer). 마이그레이션은 이 DB에만 적용한다.
pnpm --filter @jblog/backend build
(cd backend && DATABASE_URL="$JBLOG_FULLSTACK_DATABASE_URL" pnpm exec prisma migrate deploy)

cd frontend
JBLOG_FULLSTACK=1 pnpm exec playwright test --project=fullstack --pass-with-no-tests "$@"
