# P4B-R2 P4b 시험 릴리스 R2: `p4b_probe` 컬럼 DROP + 의도 실패 `DO` 블록 (Issue #203)

- 마일스톤: 없음(MD1 뒤, 관리자 P4b 시험) · 이슈: #203 · 브랜치: `chore/P4B-R2-contract` (`dev` `913a9a3`에서 생성)
- 근거: 관리자 요청 comms [A-15](R2 SQL)·[A-16]·[A-17](R2 준비 허용). 개발자 승인(G1·G2) 2026-12-17
- 실행 방식: 단일 실행(backend-dev) — migration 하나와 schema 필드 삭제. 새 완료 기준 테스트는 없고 기존 검사(빈 DB `migrate deploy` 2회, 통합 시험)로 확인한다
- 참여 역할: backend-dev
- 난도·모델: 낮음 · Sonnet
- 계약 기준: 해당 없음(OpenAPI·API 응답 변경 없음)
- 참조: P4B-R1 지시서(`docs/work/MD1/tasks/P4B-R1.md`) 배경 표, 배포 가이드 §4 "방식 2 차이"·§5

## Merge 조건 (중요)

**`dev` Merge와 릴리스 PR(`dev` → `main`) Merge는 관리자가 comms에 "R2 merge 허용"을 남긴 뒤에만 한다**([A-15]·[A-17]). 허용은 관리자 B2(revert 시험) 통과 뒤에 나온다. 브랜치·검수·CI까지는 지금 준비한다.

## 배경

R2(`v0.1.4`)는 운영에서 **일부러 실패하는 migration**이다. 운영 DB에만 있는 합성 글(slug `p4-alpha-104751`)이 있으면 `DO` 블록이 예외를 던져 migration이 실패하고, SQL 전체가 롤백되어 컬럼이 남는다(관리자 로컬 시험으로 확인, [A-16] 2번). CI·로컬의 빈 DB에서는 그 글이 없으므로 통과해야 한다.

R3(`v0.1.5`, P4B-R3)는 **이 migration 파일에서 `DO` 블록만 지운다**(관리자 결정 32). 그래서 파일 이름·위치는 R3까지 그대로 유지된다.

R1에서 필드를 `@ignore`로 두었으므로 v0.1.3 backend는 이 컬럼을 읽지 않는다. 컬럼이 지워져도 이전 backend의 조회는 깨지지 않는다.

## 할 일

1. migration `backend/prisma/migrations/20261217100000_p4b_contract/migration.sql` — [A-15] SQL 그대로, 위에 주석
   ```sql
   -- P4b 시험용(관리자 migration 실패·롤백 시험, comms [A-15]). R1(p4b_probe) 컬럼을 지운다.
   -- 아래 DO 블록은 운영 DB에만 있는 합성 글이 있을 때 일부러 실패시킨다(v0.1.4). 빈 DB에서는 통과한다.
   -- v0.1.5(P4B-R3)에서 이 파일의 DO 블록만 지운다.
   ALTER TABLE "posts" DROP COLUMN "p4b_probe";
   DO $$
   BEGIN
     IF EXISTS (SELECT 1 FROM "posts" WHERE "slug" = 'p4-alpha-104751') THEN
       RAISE EXCEPTION 'P4b T-M9 intended failure';
     END IF;
   END $$;
   ```
2. `backend/prisma/schema.prisma` `model Post`에서 R1의 주석 줄과 `p4bProbe` 필드를 지운다. 다른 줄은 바꾸지 않는다

## 필수 검증

- 성공: 테스트 DB(`node scripts/test-db/test-db.mjs prepare`)에 migration 전체 적용 → `prisma migrate deploy` 다시 실행 시 "No pending migrations to apply."
- drift 없음: 같은 테스트 DB에 `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` → 차이 없음
- `git diff dev -- backend/prisma/schema.prisma`가 R1에서 넣은 2줄 삭제뿐(= `1163536`의 schema와 같음)
- 회귀: `pnpm verify`, `pnpm --filter @jblog/backend test:integration`
- slug `p4-alpha-104751`을 어디에도 만들지 않는다(실패 분기를 로컬에서 재현하지 않는다. 관리자가 로컬·운영에서 확인함)

## 하지 말 것

- R1 migration(`20261217000000_p4b_probe`) 등 기존 migration 수정, 다른 모델 변경, 앱 코드 변경
- 임시 DB 컨테이너·이미지·볼륨, Docker 볼륨 삭제, 개발자 본 DB 초기화
- 배포 태그, 클러스터 변경, 관리자 허용 전 Merge 요청

## 인계 노트

- 필수 검증 결과 (2026-12-17, 커밋 전 작업 트리, backend-dev)
  - schema: `git diff dev -- backend/prisma/schema.prisma`는 R1 2줄 삭제뿐, `git diff 1163536 -- backend/prisma/schema.prisma`는 차이 없음
  - 테스트 DB: `node scripts/test-db/test-db.mjs prepare`(스키마 재생성 + 8개 migration 적용, `DO` 블록 통과) 종료 코드 0 → `prisma migrate deploy` 연속 2회 "No pending migrations to apply.", `migrate status` "Database schema is up to date!"
  - drift: `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` → 종료 코드 0, "No difference detected."
  - `pnpm verify` 종료 코드 0
  - `pnpm --filter @jblog/backend test:integration` 종료 코드 0(69 suites, 1470 tests). 첫 실행은 앞 단계 `prepare`의 테스트 DB 잠금이 해제되지 않아(소유 프로세스는 이미 종료) 시작하지 못했다. 잠금을 `release`로 해제한 뒤 다시 실행해 통과했다. 코드 수정은 없었다
  - slug `p4-alpha-104751` 생성 없음, 실패 분기는 로컬에서 재현하지 않음
- 에러 수정 횟수: 자체 검사 1(환경: 테스트 DB 잠금 해제) · CI 0 · Codex 0
- 개발자 로컬 DB에 이 migration을 적용하면, R3가 같은 파일을 고친 뒤 `migrate dev`가 "적용 후 수정됨"을 알린다. 그때는 로컬 DB 초기화로 처리한다(운영 영향 없음, [A-15] 1번)
