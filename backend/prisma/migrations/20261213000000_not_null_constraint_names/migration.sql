-- PostgreSQL 18 NOT NULL 제약 이름을 현재 테이블·컬럼 이름 기준으로 정리한다 (MD1-07, 백엔드 §3.2 "인덱스·제약 이름도 새 이름 기준").
--
-- 왜: PostgreSQL 18부터 NOT NULL이 pg_constraint의 이름 있는 제약(contype = 'n')으로 저장된다.
-- init 마이그레이션이 옛 이름("Category_id_not_null" 등)으로 만들었고,
-- snake_case_names의 테이블·컬럼 이름 변경은 이 제약 이름을 바꾸지 않아 옛 이름이 남는다.
-- 새 이름 "<테이블>_<컬럼>_not_null"은 PostgreSQL 18이 현재 이름으로 NOT NULL을 만들 때 쓰는 기본 이름과 같다.
--
-- PostgreSQL 17 이하에는 contype = 'n' 행이 없어 루프가 한 번도 돌지 않는다(버전 분기 불필요).
-- Prisma는 NOT NULL 제약 이름을 스키마 차이로 보지 않으므로 schema.prisma는 바꾸지 않는다.
DO $$
DECLARE
  not_null_constraint record;
BEGIN
  FOR not_null_constraint IN
    SELECT
      pg_constraint.conname AS old_name,
      pg_class.relname AS table_name,
      pg_attribute.attname AS column_name
    FROM pg_constraint
    JOIN pg_class ON pg_class.oid = pg_constraint.conrelid
    JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
    JOIN pg_attribute
      ON pg_attribute.attrelid = pg_constraint.conrelid
      AND pg_attribute.attnum = pg_constraint.conkey[1]
    WHERE pg_constraint.contype = 'n'
      AND pg_namespace.nspname = 'public'
      AND pg_class.relname <> '_prisma_migrations'
      AND pg_constraint.conname <> pg_class.relname || '_' || pg_attribute.attname || '_not_null'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.%I RENAME CONSTRAINT %I TO %I',
      not_null_constraint.table_name,
      not_null_constraint.old_name,
      not_null_constraint.table_name || '_' || not_null_constraint.column_name || '_not_null'
    );
  END LOOP;
END
$$;
