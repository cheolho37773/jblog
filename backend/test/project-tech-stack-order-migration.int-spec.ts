import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
} from './support/integration-db';

// M4-01 계약 S1·S2: 프로젝트-기술스택 연결에 sort_order 열을 더하는 마이그레이션 1개(추가만, 이전 backend 와 호환).
// "마이그레이션 직후" 상태는 마이그레이션 SQL 을 임시 스키마에서 실행해 확인한다(테스트 DB 의 데이터는 건드리지 않고 롤백).
// 임시 스키마에는 이 마이그레이션이 바꾸는 표(project_tech_stacks)의 이전 모양을 최소로 만든다(열 이름·타입은 기존 init 과 같다).

const MIGRATIONS_DIR = resolve(__dirname, '../prisma/migrations');
const PREVIOUS_MIGRATION = '20261224000000_site_settings';
const MIGRATION_NAME = '20261225000000_project_tech_stack_order';
const EXPECTED_STATEMENT =
  'ALTER TABLE "project_tech_stacks" ADD COLUMN "sort_order" INTEGER NOT NULL DEFAULT 0';
const SCRATCH_SCHEMA = 'm4_01_migration_check';
const ROLLBACK = 'rollback-scratch-schema';

function orderMigrations(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((name) => /_project_tech_stack_order$/.test(name));
}

function migrationSql(): string {
  const [name] = orderMigrations();
  if (!name) throw new Error('마이그레이션 <타임스탬프>_project_tech_stack_order 가 없다');
  return readFileSync(resolve(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8');
}

/** `--` 주석 줄을 빼고 `;` 로 문장을 나눈다(이 마이그레이션은 단순 DDL 한 문장이다). */
function statementsOf(sql: string): string[] {
  return sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((statement) => statement.trim())
    .filter((statement) => statement !== '');
}

describe('프로젝트 기술스택 순서 마이그레이션 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
  });
  afterAll(async () => {
    await closeIntegrationDatabase(db);
  });

  it('마이그레이션은 정확히 하나이고 이름이 20261225000000_project_tech_stack_order 이며 site_settings(20261224000000)보다 뒤다', () => {
    expect(orderMigrations()).toEqual([MIGRATION_NAME]);
    expect(MIGRATION_NAME > PREVIOUS_MIGRATION).toBe(true);
    const all = readdirSync(MIGRATIONS_DIR)
      .filter((name) => /^\d{14}_/.test(name))
      .sort();
    // 뒤에 다른 마이그레이션(M4-05a 20261226000000 등)이 더 생겨도 직전 마이그레이션 바로 다음 자리는 그대로다.
    expect(all[all.indexOf(MIGRATION_NAME) - 1]).toBe(PREVIOUS_MIGRATION);
  });

  it('SQL 은 ALTER TABLE "project_tech_stacks" ADD COLUMN "sort_order" INTEGER NOT NULL DEFAULT 0 한 문장뿐이다', () => {
    const statements = statementsOf(migrationSql());

    expect(statements).toEqual([EXPECTED_STATEMENT]);
  });

  it('SQL 은 추가만 한다: DROP·INSERT·UPDATE·DELETE·다른 표·public. 접두가 없고 문장 안에 ; 가 없다', () => {
    const sql = statementsOf(migrationSql()).join('\n');

    expect(sql).not.toMatch(/\bDROP\b/i);
    expect(sql).not.toMatch(/\bINSERT\b/i);
    expect(sql).not.toMatch(/\bUPDATE\b/i);
    expect(sql).not.toMatch(/\bDELETE\b/i);
    expect(sql).not.toMatch(/\bCREATE\b/i);
    expect(sql).not.toMatch(/public\./i);
    expect(sql.match(/ALTER\s+TABLE/gi)).toHaveLength(1);
  });

  it('임시 스키마에서 이전 모양의 표에 이미 행이 있을 때 적용하면 기존 행의 sort_order 는 모두 0 이다(롤백)', async () => {
    let values: number[] = [];
    let total = -1;

    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`CREATE SCHEMA ${SCRATCH_SCHEMA}`);
        await tx.$executeRawUnsafe(`SET LOCAL search_path TO ${SCRATCH_SCHEMA}`);
        await tx.$executeRawUnsafe(
          'CREATE TABLE "project_tech_stacks" ("project_id" INTEGER NOT NULL, "tech_stack_id" INTEGER NOT NULL, PRIMARY KEY ("project_id", "tech_stack_id"))',
        );
        await tx.$executeRawUnsafe(
          'INSERT INTO "project_tech_stacks" ("project_id", "tech_stack_id") VALUES (1, 1), (1, 2), (2, 1)',
        );
        for (const statement of statementsOf(migrationSql())) await tx.$executeRawUnsafe(statement);
        const rows = await tx.$queryRawUnsafe<{ sort_order: number }[]>(
          `SELECT sort_order FROM ${SCRATCH_SCHEMA}.project_tech_stacks ORDER BY project_id, tech_stack_id`,
        );
        values = rows.map((row) => row.sort_order);
        total = rows.length;
        throw new Error(ROLLBACK);
      }),
    ).rejects.toThrow(ROLLBACK);

    expect(total).toBe(3);
    expect(values).toEqual([0, 0, 0]);
  });

  it('롤백 뒤 임시 스키마가 남지 않는다', async () => {
    const rows = await db.prisma.$queryRaw<{ schema_name: string }[]>`
      SELECT schema_name FROM information_schema.schemata WHERE schema_name = ${SCRATCH_SCHEMA}`;

    expect(rows).toEqual([]);
  });

  it('적용된 DB 의 project_tech_stacks.sort_order 는 integer, NOT NULL, 기본값 0 이다', async () => {
    const columns = await db.prisma.$queryRaw<
      { data_type: string; is_nullable: string; column_default: string | null }[]
    >`
      SELECT data_type, is_nullable, column_default FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'project_tech_stacks' AND column_name = 'sort_order'`;

    expect(columns).toEqual([{ data_type: 'integer', is_nullable: 'NO', column_default: '0' }]);
  });

  it('적용된 DB 의 project_tech_stacks 열은 기존 둘과 sort_order 뿐이고 기본 키는 그대로다', async () => {
    const columns = await db.prisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'project_tech_stacks' ORDER BY column_name`;
    const primaryKey = await db.prisma.$queryRaw<{ column_name: string }[]>`
      SELECT a.attname AS column_name FROM pg_index i
        JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
       WHERE i.indrelid = 'public.project_tech_stacks'::regclass AND i.indisprimary
       ORDER BY a.attname`;

    expect(columns.map((c) => c.column_name)).toEqual([
      'project_id',
      'sort_order',
      'tech_stack_id',
    ]);
    expect(primaryKey.map((c) => c.column_name)).toEqual(['project_id', 'tech_stack_id']);
  });

  it('열을 지정하지 않고 넣은 새 연결 행의 sort_order 는 기본값 0 이다(이전 backend 호환, 롤백)', async () => {
    let order = -1;

    await expect(
      db.prisma.$transaction(async (tx) => {
        const project = await tx.project.create({
          data: {
            slug: 'migration-check',
            title: 't',
            summary: 's',
            thumbnailUrl: '/uploads/a.png',
          },
        });
        const stack = await tx.techStack.create({
          data: { name: 'Migration Check', slug: 'migration-check', iconKey: 'check' },
        });
        await tx.$executeRaw`INSERT INTO project_tech_stacks (project_id, tech_stack_id) VALUES (${project.id}, ${stack.id})`;
        const rows = await tx.$queryRaw<{ sort_order: number }[]>`
          SELECT sort_order FROM project_tech_stacks WHERE project_id = ${project.id}`;
        order = rows[0]?.sort_order ?? -1;
        throw new Error(ROLLBACK);
      }),
    ).rejects.toThrow(ROLLBACK);

    expect(order).toBe(0);
  });
});
