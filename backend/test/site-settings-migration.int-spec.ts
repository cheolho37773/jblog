import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
} from './support/integration-db';

// M4-T2 규약 1·2: 마이그레이션 1개가 enum·표를 만들고 행은 넣지 않는다(추가만). 이름은 스네이크 케이스다.
// 다른 통합 테스트가 resetDatabase 로 표를 비우므로 "마이그레이션 직후"는 DB 의 현재 행이 아니라
// 마이그레이션 SQL 을 임시 스키마에서 실행해 확인한다(결정적, 테스트 DB 의 데이터는 건드리지 않고 롤백한다).

const MIGRATIONS_DIR = resolve(__dirname, '../prisma/migrations');
const PREVIOUS_MIGRATION = '20261217100000_p4b_contract';
const MIGRATION_NAME = '20261224000000_site_settings';
const PUBLIC_THEME_VALUES = ['LIGHT', 'DARK', 'SYSTEM'];
const SNAKE_CASE = /^[a-z][a-z0-9_]*$/;
const SCRATCH_SCHEMA = 'm4_t2_migration_check';
const ROLLBACK = 'rollback-scratch-schema';

function settingsMigrations(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((name) => /_site_settings$/.test(name));
}

function migrationSql(): string {
  const [name] = settingsMigrations();
  if (!name) throw new Error('마이그레이션 <타임스탬프>_site_settings 가 없다');
  return readFileSync(resolve(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8');
}

/** `--` 주석을 빼고 `;` 로 문장을 나눈다(이 마이그레이션은 단순 DDL 뿐이다). */
function statementsOf(sql: string): string[] {
  const withoutComments = sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  return withoutComments
    .split(';')
    .map((statement) => statement.trim())
    .filter((statement) => statement !== '');
}

describe('사이트 설정 마이그레이션 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
  });
  afterAll(async () => {
    await closeIntegrationDatabase(db);
  });

  it('마이그레이션은 정확히 하나이고 이름이 20261224000000_site_settings 이며 p4b_contract(20261217100000)보다 뒤다', () => {
    const names = settingsMigrations();

    expect(names).toEqual([MIGRATION_NAME]);
    expect(MIGRATION_NAME > PREVIOUS_MIGRATION).toBe(true);
  });

  it('SQL 은 enum public_theme·표 site_settings 를 만들고 기본값 SYSTEM 이며 행을 넣지 않는다', () => {
    const sql = migrationSql();

    expect(sql).toMatch(/CREATE TYPE "public_theme" AS ENUM/);
    for (const value of PUBLIC_THEME_VALUES) expect(sql).toContain(`'${value}'`);
    expect(sql).toMatch(/CREATE TABLE "site_settings"/);
    expect(sql).toMatch(/DEFAULT 'SYSTEM'/);
    expect(sql).not.toMatch(/INSERT\s+INTO/i);
  });

  it('SQL 은 추가만 한다: 기존 표에 ALTER TABLE·DROP 이 없다', () => {
    const sql = statementsOf(migrationSql()).join(';\n');

    expect(sql).not.toMatch(/ALTER\s+TABLE/i);
    expect(sql).not.toMatch(/DROP\s+/i);
  });

  it('SQL 을 새 스키마에서 실행하면 행이 0개다(롤백으로 흔적을 남기지 않는다)', async () => {
    const statements = statementsOf(migrationSql());
    let total = -1;

    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`CREATE SCHEMA ${SCRATCH_SCHEMA}`);
        await tx.$executeRawUnsafe(`SET LOCAL search_path TO ${SCRATCH_SCHEMA}`);
        for (const statement of statements) await tx.$executeRawUnsafe(statement);
        const rows = await tx.$queryRawUnsafe<{ total: number }[]>(
          `SELECT count(*)::int AS total FROM ${SCRATCH_SCHEMA}.site_settings`,
        );
        total = rows[0]?.total ?? -1;
        throw new Error(ROLLBACK);
      }),
    ).rejects.toThrow(ROLLBACK);

    expect(total).toBe(0);
  });

  it('적용된 DB 에 site_settings 표(id·public_theme·updated_at 열)와 public_theme enum(LIGHT·DARK·SYSTEM)이 있다', async () => {
    const columns = await db.prisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'site_settings'
       ORDER BY column_name`;
    const enumValues = await db.prisma.$queryRaw<{ enumlabel: string }[]>`
      SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
       WHERE t.typname = 'public_theme' ORDER BY e.enumsortorder`;

    expect(columns.map((column) => column.column_name)).toEqual([
      'id',
      'public_theme',
      'updated_at',
    ]);
    expect(enumValues.map((row) => row.enumlabel)).toEqual(PUBLIC_THEME_VALUES);
  });

  it('id 가 기본 키이고 표·열·enum·제약 이름이 모두 스네이크 케이스다', async () => {
    const names = await db.prisma.$queryRaw<{ name: string }[]>`
      SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname LIKE 'site\_settings%'
      UNION ALL SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typname = 'public_theme' AND t.typtype = 'e'
      UNION ALL SELECT conname FROM pg_constraint WHERE conrelid = 'public.site_settings'::regclass
      UNION ALL SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'site_settings'`;
    const primaryKey = await db.prisma.$queryRaw<{ column_name: string }[]>`
      SELECT a.attname AS column_name FROM pg_index i
        JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
       WHERE i.indrelid = 'public.site_settings'::regclass AND i.indisprimary`;

    expect(names.length).toBeGreaterThanOrEqual(5);
    for (const { name } of names) expect([name, SNAKE_CASE.test(name)]).toEqual([name, true]);
    expect(primaryKey.map((row) => row.column_name)).toEqual(['id']);
  });
});
