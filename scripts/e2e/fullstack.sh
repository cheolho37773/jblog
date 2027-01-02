#!/usr/bin/env bash
# 풀스택 E2E(Playwright 프로젝트 fullstack)를 실행한다 (M3-E, M3-F, pnpm test:e2e:fullstack).
#
# DB는 컨테이너를 새로 만들지 않고 로컬 DB 컨테이너(jblog-db-1) 안의 테스트 전용 DB를 쓴다.
# 주소 확인(셸의 TEST_DATABASE_URL, 없으면 backend/.env의 그 한 줄)·안전장치·공용 잠금·초기화는
# 통합 테스트와 함께 쓰는 scripts/test-db/test-db.mjs가 맡는다. 개발 DB(jblog)에는 접속하지 않는다.
# 개발 서버 포트(3000·4000)와 겹치지 않는 전용 포트(4200·3300·3400)를 쓴다.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TEST_DB_CLI="$REPO_ROOT/scripts/test-db/test-db.mjs"

# 잠금(통합 테스트와 공용)을 얻은 실행만 만든 자원을 정리한다. 거부된 실행이 남의 폴더·잠금을 지우지 않게 한다.
lock_acquired=0

cleanup() {
  if [ "$lock_acquired" = "1" ]; then
    "$REPO_ROOT/scripts/e2e/isolated-frontend.sh" clean fullstack || true
    node "$TEST_DB_CLI" release --owner-pid "$$" || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

cd "$REPO_ROOT"

# 주소 확인 -> 안전장치 -> 잠금 -> 초기화(public 스키마 재생성 + migrate deploy). 실패하면 사유를 출력하고 멈춘다.
node "$TEST_DB_CLI" prepare --owner-pid "$$"
lock_acquired=1

# 확인을 통과한 주소만 받는다(출력하지 않는다). Playwright 설정이 백엔드의 DATABASE_URL로 넘긴다.
TEST_DATABASE_URL="$(node "$TEST_DB_CLI" url)"
export TEST_DATABASE_URL

# 백엔드는 빌드된 dist를 실행한다(Playwright webServer). 서버 실행 시 나머지 필수 변수는 frontend/playwright.config.ts가 전부 명시한다.
# JBLOG_SKIP_ENV_FILE=1: 백엔드 빌드·설정이 backend/.env를 열지 않고 셸 값만 쓴다. DATABASE_URL은 테스트 DB로 명시한다.
export JBLOG_SKIP_ENV_FILE=1
export DATABASE_URL="$TEST_DATABASE_URL"
pnpm --filter @jblog/backend build

cd frontend
JBLOG_FULLSTACK=1 pnpm exec playwright test --project=fullstack --pass-with-no-tests "$@"
