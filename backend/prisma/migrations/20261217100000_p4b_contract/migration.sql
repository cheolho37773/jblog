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
