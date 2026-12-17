# P4B-R3 P4b 시험 릴리스 R3: R2 migration에서 `DO` 블록 삭제 (Issue #206)

- 마일스톤: 없음(MD1 뒤, 관리자 P4b 시험) · 이슈: #206 · 브랜치: `chore/P4B-R3-remove-do-block` (`dev` `c7272ed`에서 생성)
- 근거: 관리자 요청 comms [A-15](R3 정의, 관리자 결정 32)·[A-20] 3번(R3 준비 허용). 개발자 승인(G1·G2) 2026-12-17
- 실행 방식: 단일 실행(backend-dev) — migration 파일 한 개에서 블록 삭제. 새 완료 기준 테스트는 없고 기존 검사(빈 DB `migrate deploy` 2회, drift, 통합 시험)로 확인한다
- 참여 역할: backend-dev
- 난도·모델: 낮음 · Sonnet
- 계약 기준: 해당 없음(OpenAPI·API 응답·schema 변경 없음)
- 참조: P4B-R2 지시서(`docs/work/MD1/tasks/P4B-R2.md`) 배경, 배포 가이드 §4 "방식 2 차이"·§5

## Merge 조건 (중요)

**`dev` Merge와 릴리스 PR(`dev` → `main`) Merge는 관리자가 comms에 "R3 merge 허용"을 남긴 뒤에만 한다**([A-20] 3번). 브랜치·검수·CI까지는 지금 준비한다.

## 배경

R2(`v0.1.4`)는 운영 DB의 합성 글 때문에 `DO` 블록에서 일부러 실패하고, SQL 전체가 롤백되어 `p4b_probe` 컬럼이 남는다. R3(`v0.1.5`)는 **같은 migration 파일에서 `DO` 블록만 지워** 같은 이름의 migration이 운영에서 성공하게 한다(관리자 결정 32). 실패 기록 처리(`_prisma_migrations`)는 관리자 몫이고 이 작업 범위가 아니다.

파일 위쪽 주석 3줄은 관리자 지시("그 외 변경 없음")에 따라 **그대로 둔다**. 주석이 R2 시점 설명이라는 점은 이 지시서와 이력으로 남긴다.

## 할 일

1. `backend/prisma/migrations/20261217100000_p4b_contract/migration.sql`에서 `DO $$` 줄부터 `END $$;` 줄까지 6줄만 지운다. 결과:
   ```sql
   -- P4b 시험용(관리자 migration 실패·롤백 시험, comms [A-15]). R1(p4b_probe) 컬럼을 지운다.
   -- 아래 DO 블록은 운영 DB에만 있는 합성 글이 있을 때 일부러 실패시킨다(v0.1.4). 빈 DB에서는 통과한다.
   -- v0.1.5(P4B-R3)에서 이 파일의 DO 블록만 지운다.
   ALTER TABLE "posts" DROP COLUMN "p4b_probe";
   ```
2. 그 밖의 파일(schema, 다른 migration, 앱 코드)은 바꾸지 않는다

## 필수 검증

- `git diff dev -- backend/` 가 위 6줄 삭제뿐
- 성공: 테스트 DB(`node scripts/test-db/test-db.mjs prepare`)에 migration 전체 적용 → `prisma migrate deploy` 다시 실행 시 "No pending migrations to apply."
- drift 없음: 같은 테스트 DB에 `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` → 차이 없음
- 회귀: `pnpm verify`, `pnpm --filter @jblog/backend test:integration`

## 하지 말 것

- 주석·`ALTER` 줄 변경, 파일 이름·위치 변경, 다른 migration·schema·앱 코드 변경
- 임시 DB 컨테이너·이미지·볼륨, Docker 볼륨 삭제, 개발자 본 DB 초기화
- 배포 태그, 클러스터 변경, 관리자 허용 전 Merge 요청

## 인계 노트

- 변경 요약: `backend/prisma/migrations/20261217100000_p4b_contract/migration.sql`에서 `DO $$`~`END $$;` 6줄 삭제. 주석 3줄과 ALTER 줄은 그대로
- 남은 일: 관리자 "R3 merge 허용" comms 확인 뒤 Merge (이 작업에서는 push·Merge 안 함)
- 실행한 검사와 결과
  - `git diff dev -- backend/`: 해당 파일 6줄 삭제뿐 (완료)
  - 테스트 DB `test-db.mjs prepare` 후 `prisma migrate deploy` 재실행: "No pending migrations to apply.", 종료 코드 0 (완료)
  - `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`: "No difference detected.", 종료 코드 0 (완료)
  - `test-db.mjs release`로 잠금 해제 (완료)
  - `pnpm verify`: 종료 코드 0 (완료)
  - `pnpm --filter @jblog/backend test:integration`: 종료 코드 0, 69 suites·1470 tests 통과 (완료)
- 에러 수정 횟수: 자체 검사 0 · CI 0 · Codex 0
