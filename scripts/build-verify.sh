#!/usr/bin/env bash
# 두 프로젝트가 빌드되는지 더미 환경값으로 확인한다 (pnpm build:verify — pnpm verify와 CI build 잡이 쓴다).
#
# 개발자의 .env 파일을 읽지 않는다(M5-06c #103). 그래서 개발자 PC와 CI의 결과가 같다.
#   - backend: JBLOG_SKIP_ENV_FILE=1이면 Prisma 설정이 backend/.env를 열지 않는다.
#   - frontend: .env*를 뺀 복사본에서 빌드하고, 끝나면 지운다. 산출물을 쓰려면 pnpm build를 쓴다.
# turbo를 거치지 않는다: turbo는 .env 내용을 모르는 채 이전 결과를 다시 쓰고, 환경변수도 걸러 낸다.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ISOLATED_FRONTEND="$REPO_ROOT/scripts/e2e/isolated-frontend.sh"
cd "$REPO_ROOT"

JBLOG_SKIP_ENV_FILE=1 pnpm --filter @jblog/backend build

trap '"$ISOLATED_FRONTEND" clean verify' EXIT
# 환경 검증을 통과시키는 명백한 더미 주소다. 4999는 아무도 쓰지 않는 닫힌 포트다.
# JBLOG_DEV_PAGES는 비워서, 셸에 남은 값 때문에 개발용 페이지가 섞인 빌드를 검사하지 않게 한다.
API_INTERNAL_URL=http://localhost:4999 NEXT_PUBLIC_SITE_URL=http://localhost:3100 JBLOG_DEV_PAGES='' \
  "$ISOLATED_FRONTEND" build verify
