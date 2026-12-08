import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
} from './support/integration-db';

// M3-19 규약 1·2: 마이그레이션 1개가 표·enum 을 만들고 4행을 활성으로 넣는다. 이름은 스네이크 케이스다.
// 다른 통합 테스트가 resetDatabase 로 표를 비우므로 "직후 4행"은 DB 의 현재 행이 아니라
// 마이그레이션 SQL 을 임시 스키마에서 실행해 확인한다(결정적, 테스트 DB 의 데이터는 건드리지 않고 롤백한다).

const MIGRATIONS_DIR = resolve(__dirname, '../prisma/migrations');
const CATEGORY_IS_ACTIVE_MIGRATION = '20261208000000_category_is_active';
const SITE_MENU_KEYS = ['BLOG', 'PROJECTS', 'ABOUT', 'CONTACT'];
// M3-19b 규약 1·2: 두 번째 마이그레이션이 HOME 을 맨 앞에 더한다(행은 넣지 않는다).
const SITE_MENU_KEYS_WITH_HOME = ['HOME', ...SITE_MENU_KEYS];
const HOME_MIGRATION_SUFFIX = /_site_menu_home$/;
const SCRATCH_SCHEMA_HOME = 'm3_19b_migration_check';
const SNAKE_CASE = /^[a-z][a-z0-9_]*$/;
const SCRATCH_SCHEMA = 'm3_19_migration_check';
const ROLLBACK = 'rollback-scratch-schema';

function siteMenuMigrations(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((name) => /_site_menus$/.test(name));
}

function homeMigrations(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((name) => HOME_MIGRATION_SUFFIX.test(name));
}

function homeMigrationSql(): string {
  const [name] = homeMigrations();
  if (!name) throw new Error('마이그레이션 <타임스탬프>_site_menu_home 이 없다');
  return readFileSync(resolve(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8');
}

function migrationSql(): string {
  const [name] = siteMenuMigrations();
  if (!name) throw new Error('마이그레이션 <타임스탬프>_site_menus 가 없다');
  return readFileSync(resolve(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8');
}

/** `--` 주석을 빼고 `;` 로 문장을 나눈다(이 마이그레이션은 단순 DDL·INSERT 뿐이다). */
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

describe('공개 메뉴 마이그레이션 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
  });
  afterAll(async () => {
    await closeIntegrationDatabase(db);
  });

  it('마이그레이션은 정확히 하나이고 category_is_active(20261208000000)보다 뒤다', () => {
    const names = siteMenuMigrations();

    expect(names).toHaveLength(1);
    expect(names[0]?.split('_')[0] ?? '').toMatch(/^\d{14}$/);
    expect((names[0] ?? '') > CATEGORY_IS_ACTIVE_MIGRATION).toBe(true);
  });

  it('SQL 은 표 site_menus·enum site_menu_key 를 만들고 4개 key 를 true 로 넣는다', () => {
    const sql = migrationSql();

    expect(sql).toMatch(/CREATE TYPE "site_menu_key" AS ENUM/);
    expect(sql).toMatch(/CREATE TABLE "site_menus"/);
    expect(sql).toMatch(/"is_active" BOOLEAN NOT NULL DEFAULT true/);
    expect(sql).toMatch(/INSERT INTO "site_menus"/);
    for (const key of SITE_MENU_KEYS) expect(sql).toContain(`'${key}'`);
    expect(sql).not.toMatch(/'HOME'/);
  });

  it('SQL 을 새 스키마에서 실행하면 4행이 모두 is_active=true 다(롤백으로 흔적을 남기지 않는다)', async () => {
    const statements = statementsOf(migrationSql());
    let rows: { key: string; is_active: boolean }[] = [];

    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`CREATE SCHEMA ${SCRATCH_SCHEMA}`);
        await tx.$executeRawUnsafe(`SET LOCAL search_path TO ${SCRATCH_SCHEMA}`);
        for (const statement of statements) await tx.$executeRawUnsafe(statement);
        rows = await tx.$queryRawUnsafe<{ key: string; is_active: boolean }[]>(
          `SELECT "key"::text AS key, is_active FROM ${SCRATCH_SCHEMA}.site_menus ORDER BY "key"::text`,
        );
        throw new Error(ROLLBACK);
      }),
    ).rejects.toThrow(ROLLBACK);

    expect(rows).toEqual([...SITE_MENU_KEYS].sort().map((key) => ({ key, is_active: true })));
  });

  it('적용된 DB 에 site_menus 표(key·is_active 열)와 site_menu_key enum(HOME 포함 5개 값, HOME 이 맨 앞)이 있다', async () => {
    const columns = await db.prisma.$queryRaw<{ column_name: string; data_type: string }[]>`
      SELECT column_name, data_type FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'site_menus'
       ORDER BY column_name`;
    const enumValues = await db.prisma.$queryRaw<{ enumlabel: string }[]>`
      SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
       WHERE t.typname = 'site_menu_key' ORDER BY e.enumsortorder`;

    expect(columns.map((column) => column.column_name)).toEqual(['is_active', 'key']);
    expect(columns.find((column) => column.column_name === 'is_active')?.data_type).toBe('boolean');
    expect(enumValues.map((row) => row.enumlabel)).toEqual(SITE_MENU_KEYS_WITH_HOME);
  });

  describe('HOME 마이그레이션 (M3-19b 규약 1·2)', () => {
    it('마이그레이션은 정확히 하나이고 site_menus(20261209000000)보다 뒤다', () => {
      const names = homeMigrations();

      expect(names).toHaveLength(1);
      expect(names[0]?.split('_')[0] ?? '').toMatch(/^\d{14}$/);
      expect((names[0] ?? '') > (siteMenuMigrations()[0] ?? '')).toBe(true);
    });

    it('SQL 은 enum 에 HOME 을 BLOG 앞에 더하고 HOME 행을 넣지 않는다', () => {
      const sql = statementsOf(homeMigrationSql()).join(';\n');

      expect(sql).toMatch(/ALTER TYPE "site_menu_key" ADD VALUE 'HOME' BEFORE 'BLOG'/);
      expect(sql).not.toMatch(/INSERT INTO/i);
    });

    // PostgreSQL 12+ 는 트랜잭션 안의 ADD VALUE 를 허용한다(새 값을 같은 트랜잭션에서 쓰는 것만 막는다).
    // 그래서 기존 방식대로 임시 스키마 + 롤백으로 두 마이그레이션을 차례로 실행한다. 값 읽기는 ::text 캐스트만 쓴다.
    it('두 SQL 을 차례로 실행하면 enum 순서가 HOME 이 맨 앞이고 기존 4행은 활성 그대로이며 HOME 행은 없다', async () => {
      const statements = [...statementsOf(migrationSql()), ...statementsOf(homeMigrationSql())];
      let labels: string[] = [];
      let rows: { key: string; is_active: boolean }[] = [];

      await expect(
        db.prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`CREATE SCHEMA ${SCRATCH_SCHEMA_HOME}`);
          await tx.$executeRawUnsafe(`SET LOCAL search_path TO ${SCRATCH_SCHEMA_HOME}`);
          for (const statement of statements) await tx.$executeRawUnsafe(statement);
          const enumRows = await tx.$queryRawUnsafe<{ enumlabel: string }[]>(
            `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
              JOIN pg_namespace n ON n.oid = t.typnamespace
             WHERE t.typname = 'site_menu_key' AND n.nspname = '${SCRATCH_SCHEMA_HOME}'
             ORDER BY e.enumsortorder`,
          );
          labels = enumRows.map((row) => row.enumlabel);
          rows = await tx.$queryRawUnsafe<{ key: string; is_active: boolean }[]>(
            `SELECT "key"::text AS key, is_active FROM ${SCRATCH_SCHEMA_HOME}.site_menus ORDER BY "key"::text`,
          );
          throw new Error(ROLLBACK);
        }),
      ).rejects.toThrow(ROLLBACK);

      expect(labels).toEqual(SITE_MENU_KEYS_WITH_HOME);
      expect(rows).toEqual([...SITE_MENU_KEYS].sort().map((key) => ({ key, is_active: true })));
    });
  });

  it('key 가 기본 키이고 표·열·enum·제약 이름이 모두 스네이크 케이스다', async () => {
    const names = await db.prisma.$queryRaw<{ name: string }[]>`
      SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname LIKE 'site\_menu%'
      UNION ALL SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typname LIKE 'site\_menu%' AND t.typtype = 'e'
      UNION ALL SELECT conname FROM pg_constraint WHERE conrelid = 'public.site_menus'::regclass
      UNION ALL SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'site_menus'`;
    const primaryKey = await db.prisma.$queryRaw<{ column_name: string }[]>`
      SELECT a.attname AS column_name FROM pg_index i
        JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
       WHERE i.indrelid = 'public.site_menus'::regclass AND i.indisprimary`;

    expect(names.length).toBeGreaterThanOrEqual(5);
    for (const { name } of names) expect([name, SNAKE_CASE.test(name)]).toEqual([name, true]);
    expect(primaryKey.map((row) => row.column_name)).toEqual(['key']);
  });
});
