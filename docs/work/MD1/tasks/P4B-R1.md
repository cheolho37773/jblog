# P4B-R1 P4b 시험 릴리스 R1: `posts.p4b_probe` 컬럼 추가 (Issue #200)

- 마일스톤: 없음(MD1 뒤, 관리자 P4b 시험) · 이슈: #200 · 브랜치: `chore/P4B-R1-probe-column` (`dev` `1163536`에서 생성)
- 근거: 관리자 요청 comms [A-15](시험 릴리스 R1~R3)·[A-16](R1에 `@ignore`, [jblog-14] 제안 수용). 개발자 승인(G1·G2) 2026-12-17
- 실행 방식: 단일 실행(backend-dev) — 시험용 컬럼 하나와 migration 하나. 새 완료 기준 테스트는 없고 기존 검사(빈 DB `migrate deploy` 2회, 통합 시험)로 확인한다
- 참여 역할: backend-dev
- 난도·모델: 낮음 · Sonnet
- 계약 기준: 해당 없음(OpenAPI·API 응답 변경 없음)
- 참조: 배포 가이드 §4 "방식 2 차이"(호환성)·§5, 개요 §6-a, `backend/prisma/schema.prisma` `model Post`

## 배경

관리자 P4b는 migration 실패·롤백을 운영에서 시험한다. 시험 릴리스 3개가 필요하고 태그는 관리자가 단다.

| 릴리스 | 변경 | `main` 반영 |
|---|---|---|
| **R1 → `v0.1.3` (이 작업)** | `p4b_probe` 컬럼 추가, schema 필드는 `@ignore` | 준비되는 대로 |
| R2 → `v0.1.4` (P4B-R2) | 컬럼 DROP + 운영 합성 글이 있으면 의도 실패(`DO` 블록), schema 필드 삭제 | 관리자 "R2 merge 허용" 뒤 |
| R3 → `v0.1.5` (P4B-R3) | R2 migration 파일에서 `DO` 블록만 삭제 | 관리자 "R3 merge 허용" 뒤 |

`@ignore`를 붙이는 이유: Prisma Client는 `select` 없이(또는 `include`만) 조회하면 모든 스칼라 필드를 SELECT한다. 필드가 Client에 있으면, R3에서 컬럼이 지워진 뒤 롤아웃이 끝나기 전까지 이전 backend의 글 조회가 실패한다. `@ignore`면 Client에서 빠져 어느 버전도 이 컬럼을 읽지 않는다(comms [jblog-14]·[A-16]).

## 할 일

1. migration `backend/prisma/migrations/20261217000000_p4b_probe/migration.sql`
   ```sql
   -- P4b 시험용 컬럼 (관리자 migration 실패·롤백 시험, comms [A-15]). v0.1.5에서 제거된다.
   ALTER TABLE "posts" ADD COLUMN "p4b_probe" TEXT;
   ```
2. `backend/prisma/schema.prisma` `model Post`에 필드 추가(주석으로 이유와 제거 시점)
   ```prisma
   // P4b 시험용(comms [A-15]·[A-16]), v0.1.5에서 제거. @ignore: Client가 읽지 않게 해 컬럼 삭제 중에도 이전 backend가 동작
   p4bProbe       String?         @map("p4b_probe") @ignore
   ```
3. 앱 코드·테스트·seed는 이 필드를 쓰지 않는다. `prisma generate` 결과(`src/generated/prisma/**`)는 git 추적 대상이 아니다. 생성 후 Post 모델에 `p4bProbe`가 없는지만 확인한다

## 필수 검증

- 성공: 로컬 DB 컨테이너(`jblog-db-1`)의 테스트 DB(`TEST_DATABASE_URL`)에 `migrate deploy` 적용 → 두 번째 실행 "No pending migrations to apply."
- drift 없음: 위 테스트 DB에 대해 `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`(또는 같은 의미의 Prisma 7 명령)가 차이 없음
- `@ignore` 확인: 생성된 Client의 Post 타입·select에 `p4bProbe`가 없음 (`grep -c p4bProbe backend/src/generated/prisma/models/Post.ts` → 0)
- 회귀: `pnpm verify`, backend 통합 시험(`pnpm --filter @jblog/backend test:integration`)
- seed·시험·CI에서 slug `p4-alpha-104751`을 만들지 않는다(R2 의도 실패 조건)

## 하지 말 것

- 다른 모델·migration 변경, 기존 migration 파일 수정, 앱 코드에서 필드 사용
- 임시 DB 컨테이너·이미지·볼륨, Docker 볼륨 삭제, 개발자 DB(`jblog` 본 DB) 초기화
- 배포 태그, 클러스터 변경

## 인계 노트

- 필드는 `model Post`의 `createdAt` 앞에 넣었다. migration SQL·주석은 위 할 일 그대로
- 필수 검증 결과 (2026-12-17, 커밋 전 작업 트리, backend-dev)
  - 테스트 DB: `node scripts/test-db/test-db.mjs prepare`(스키마 재생성 + `migrate deploy`, 7 migrations) 종료 코드 0 → `prisma migrate deploy` 연속 2회 모두 "No pending migrations to apply."
  - drift: 같은 테스트 DB에 `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` → 종료 코드 0, "No difference detected."
  - `@ignore`: `prisma generate` 뒤 `grep -c p4bProbe backend/src/generated/prisma/models/Post.ts` → 0
  - `pnpm verify` 종료 코드 0(`backend/openapi.json` 변경 없음)
  - `pnpm --filter @jblog/backend test:integration` 종료 코드 0(69 suites, 1470 tests)
  - slug `p4-alpha-104751` 생성 없음, 앱 코드·테스트·seed 변경 없음
- 관리자에게 보고할 것: 브랜치·head SHA·Codex·CI 결과(comms [A-15] 2번). `main` 반영은 개발자 Merge 뒤 릴리스 PR(dev → main)로, 그 뒤 관리자가 사전 확인 후 `v0.1.3`을 단다
- 에러 수정 횟수: 자체 검사 0 · CI 0 · Codex 0
