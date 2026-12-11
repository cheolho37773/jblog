# jblog backend 이미지 (백엔드 §8, 개요 §6-a). 운영 플랫폼(u-server k3s)의 실행 조건을 지킨다:
#   비root 숫자 UID 10001, HOME=/tmp, 읽기 전용 루트 파일시스템(쓰기는 /tmp·마운트 볼륨만), HEALTHCHECK 없음.
#   상태 확인은 플랫폼 probe가 한다(/api/health/live, /api/health).
#
# 빌드(저장소 루트에서): docker build -f backend/Dockerfile -t jblog-backend .
# 실행: 환경값(NODE_ENV, API_PORT, DATABASE_URL 등)은 실행 시 주입한다. 이미지에는 넣지 않는다 (개요 §6-b).
#   docker run --read-only --tmpfs /tmp --user 10001 --env-file <파일> -p 4000:4000 jblog-backend
# 시작 명령은 서버만 띄운다. 마이그레이션은 시작 명령에 없다: 플랫폼 migration Job이 이 이미지의
# WORKDIR(/app/backend)에서 node_modules/.bin/prisma migrate deploy를 실행한다(백엔드 §8, 개요 §6-a).

# 저장소 Node 버전(.nvmrc 24)과 맞춘 정확한 태그. 움직이는 태그는 쓰지 않는다 (개요 §2.1).
ARG NODE_IMAGE=node:24.22.3-alpine

# ---- 공통: corepack이 package.json의 packageManager 버전(pnpm)을 준비한다 ----
FROM ${NODE_IMAGE} AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

# 설치에 필요한 매니페스트. frozen-lockfile은 잠금 파일의 모든 워크스페이스 매니페스트를 대조하므로
# frontend/package.json도 넣는다. postinstall(prisma generate)이 읽는 파일도 설치 전에 둔다.
FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY frontend/package.json frontend/
COPY backend/package.json backend/prisma.config.ts backend/
COPY backend/prisma backend/prisma
COPY backend/src/config/env.source.ts backend/src/config/

# ---- 빌드: 전체 의존성으로 prisma generate + nest build ----
FROM manifests AS build
RUN --mount=type=cache,id=jblog-pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter @jblog/backend
COPY tsconfig.base.json ./
COPY backend/ backend/
RUN pnpm --filter @jblog/backend build

# ---- 운영 의존성만: prisma CLI(migrate deploy)와 schema-engine(@prisma/engines postinstall) 포함 ----
FROM manifests AS prod-deps
RUN --mount=type=cache,id=jblog-pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter @jblog/backend

# ---- 실행 ----
FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
# pnpm의 backend/node_modules는 루트 node_modules/.pnpm을 가리키는 상대 링크라 두 폴더의 위치 관계를 유지한다.
COPY --from=prod-deps /repo/node_modules node_modules
COPY --from=prod-deps /repo/backend/node_modules backend/node_modules
COPY --from=build /repo/backend/dist backend/dist
# migrate deploy가 읽는 파일: prisma.config.ts → src/config/env.source.ts, prisma/(스키마·마이그레이션)
COPY backend/package.json backend/prisma.config.ts backend/
COPY backend/prisma backend/prisma
COPY backend/src/config/env.source.ts backend/src/config/

# 운영 기본 업로드 폴더(로컬 디스크 저장소용). 경로 값은 ENV로 넣지 않고 실행 시 UPLOAD_DIR로 주입한다.
# 볼륨을 /data/uploads에 마운트하면 최초 생성 시 이 소유권(10001)을 이어받는다.
# 위에서 COPY한 앱 파일은 root 소유·모두 읽기 가능이라 UID 10001이 읽을 수 있다(쓸 수는 없다 — 읽기 전용 운영 조건과 맞다).
RUN mkdir -p /data/uploads && chown -R 10001:10001 /data

WORKDIR /app/backend
# 플랫폼은 숫자 UID로 실행을 검사한다(이름 'node'가 아닌 숫자). 읽기 전용 루트에서 npm·corepack 등이
# 홈 폴더에 쓰려 할 때를 위해 HOME을 쓰기 가능한 /tmp로 둔다(실행 시 --tmpfs /tmp).
USER 10001
ENV HOME=/tmp

# API_PORT의 로컬 기본값(개요 §6). 실제 포트는 실행 시 주입한 API_PORT를 따른다.
EXPOSE 4000

# exec 형식: node가 PID 1이 되어 종료 신호(SIGTERM)를 직접 받는다. 마이그레이션은 하지 않는다.
CMD ["node", "dist/main.js"]
