#!/usr/bin/env bash
# 풀스택 E2E용 프론트 빌드 위치를 만들고 지운다 (M3-E, Codex r2).
#   scripts/e2e/isolated-frontend.sh prepare   .env* 없는 복사본 .fullstack-frontend/ 를 만든다
#   scripts/e2e/isolated-frontend.sh clean     그 복사본을 지운다
#
# 왜 복사본인가: `next build`·Next 서버는 실행 폴더의 .env*를 스스로 읽고 끄는 공식 스위치가 없다.
#   개발자의 frontend/.env*를 옮기거나 고치지 않고 읽히지도 않게 하려고, 파일 이름이 .env*인 것을 빼고 복사한 폴더에서 빌드한다.
#   (tar의 --exclude는 이름으로 거르며 파일을 열지 않는다.)
# pnpm은 쓰지 않는다: 워크스페이스 밖 폴더에서 pnpm이 실행되면 설치를 시도해 링크된 node_modules를 건드린다.
# 왜 frontend/와 같은 깊이(저장소 루트 바로 아래)인가: next.config.ts의 추적 루트(`..`)·tsconfig의 ../tsconfig.base.json·
#   루트 node_modules 해석이 그대로 맞는다. frontend/node_modules(pnpm 심볼릭 링크)는 링크로 연결한다.
# 이 폴더는 git이 무시하며(.gitignore) 실행 스크립트가 끝나면 지운다.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TARGET="$REPO_ROOT/.fullstack-frontend"

case "${1:-}" in
  prepare)
    rm -rf "$TARGET"
    mkdir "$TARGET"
    # 환경 파일·의존성·이전 빌드 산출물·테스트 보고서는 가져오지 않는다.
    tar -C "$REPO_ROOT/frontend" -cf - \
      --exclude='.env' --exclude='.env.*' --exclude=node_modules --exclude='.next*' \
      --exclude=playwright-report --exclude=test-results . | tar -C "$TARGET" -xf -
    ln -s "$REPO_ROOT/frontend/node_modules" "$TARGET/node_modules"
    ;;
  clean)
    rm -rf "$TARGET"
    ;;
  *)
    echo "사용법: isolated-frontend.sh prepare|clean" >&2
    exit 2
    ;;
esac
