import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
} from './support/integration-db';

// M4-09b 계약 "마이그레이션" 표·동작 규약 1·9: 기술스택을 About용·프로젝트용 두 목록으로 나눈다.
//  ① enum·열 추가(기존 행은 ABOUT) ② 유일 제약 교체 ③ 기존 행마다 PROJECT 복사본 추가
//  ④ project_tech_stacks 를 복사본으로 옮김(프로젝트 안 순서 유지). 빈 표에서도 성공한다.
// "마이그레이션 직전" 상태는 임시 스키마에 이전 모양의 표를 만들고 마이그레이션 SQL 을 실행해 확인한다
// (테스트 DB 의 데이터는 건드리지 않고 마지막에 롤백한다). site-settings-migration.int-spec.ts 와 같은 방식이다.

const MIGRATIONS_DIR = resolve(__dirname, '../prisma/migrations');
const MIGRATION_NAME = '20261227000000_tech_stack_scope';
const PREVIOUS_MIGRATION = '20261226000000_site_setting_home_sections';
const SCRATCH_SCHEMA = 'm4_09b_migration_check';
const ROLLBACK = 'rollback-scratch-schema';
const SNAKE_CASE = /^[a-z][a-z0-9_]*$/;

function scopeMigrations(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((name) => /_tech_stack_scope$/.test(name));
}

function migrationSql(): string {
  const [name] = scopeMigrations();
  if (!name) throw new Error('마이그레이션 <타임스탬프>_tech_stack_scope 가 없다');
  return readFileSync(resolve(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8');
}

/** `--` 주석 줄을 빼고, `$$` 안의 `;` 는 나누지 않으며 `;` 로 문장을 나눈다. */
function statementsOf(sql: string): string[] {
  const text = sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  const statements: string[] = [];
  let current = '';
  let inDollarQuote = false;
  for (let index = 0; index < text.length; index += 1) {
    if (text.startsWith('$$', index)) {
      inDollarQuote = !inDollarQuote;
      current += '$$';
      index += 1;
    } else if (text[index] === ';' && !inDollarQuote) {
      statements.push(current.trim());
      current = '';
    } else {
      current += text[index];
    }
  }
  statements.push(current.trim());
  return statements.filter((statement) => statement !== '');
}

// 이 마이그레이션이 건드리는 표의 "이전 모양". 이름·타입은 기존 마이그레이션이 만든 것과 같다
// (유일 제약은 Prisma 가 만든 유일 인덱스 tech_stacks_name_key·tech_stacks_slug_key).
const BEFORE_SHAPE = [
  `CREATE TABLE "tech_stacks" (
     "id" SERIAL NOT NULL, "name" TEXT NOT NULL, "slug" TEXT NOT NULL, "icon_key" TEXT NOT NULL,
     "category" TEXT, "show_on_home" BOOLEAN NOT NULL DEFAULT true, "sort_order" INTEGER NOT NULL DEFAULT 0,
     CONSTRAINT "tech_stacks_pkey" PRIMARY KEY ("id"))`,
  `CREATE UNIQUE INDEX "tech_stacks_name_key" ON "tech_stacks"("name")`,
  `CREATE UNIQUE INDEX "tech_stacks_slug_key" ON "tech_stacks"("slug")`,
  `CREATE TABLE "projects" ("id" SERIAL NOT NULL, "slug" TEXT NOT NULL, "title" TEXT NOT NULL,
     CONSTRAINT "projects_pkey" PRIMARY KEY ("id"))`,
  `CREATE TABLE "project_tech_stacks" (
     "project_id" INTEGER NOT NULL, "tech_stack_id" INTEGER NOT NULL, "sort_order" INTEGER NOT NULL DEFAULT 0,
     CONSTRAINT "project_tech_stacks_pkey" PRIMARY KEY ("project_id", "tech_stack_id"),
     CONSTRAINT "project_tech_stacks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE,
     CONSTRAINT "project_tech_stacks_tech_stack_id_fkey" FOREIGN KEY ("tech_stack_id") REFERENCES "tech_stacks"("id") ON DELETE CASCADE)`,
];

interface StackRow {
  id: number;
  name: string;
  slug: string;
  icon_key: string;
  category: string | null;
  show_on_home: boolean;
  sort_order: number;
  scope: string;
}
interface LinkRow {
  project: string;
  stack_name: string;
  stack_scope: string;
  sort_order: number;
}

describe('기술스택 scope 마이그레이션 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
  });
  afterAll(async () => {
    await closeIntegrationDatabase(db);
  });

  /**
   * 임시 스키마에서 "이전 모양 + seed 실행 → 마이그레이션 SQL → inspect" 를 하고 항상 롤백한다.
   * 임시 스키마 안이므로 테스트 DB 의 실제 표·enum 은 건드리지 않는다.
   */
  async function inScratch<T>(
    seed: string[],
    inspect: (
      query: <R>(sql: string) => Promise<R[]>,
      run: (sql: string) => Promise<void>,
    ) => Promise<T>,
  ): Promise<T> {
    let result: T | undefined;
    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`CREATE SCHEMA ${SCRATCH_SCHEMA}`);
        await tx.$executeRawUnsafe(`SET LOCAL search_path TO ${SCRATCH_SCHEMA}`);
        for (const statement of BEFORE_SHAPE) await tx.$executeRawUnsafe(statement);
        for (const statement of seed) await tx.$executeRawUnsafe(statement);
        for (const statement of statementsOf(migrationSql())) await tx.$executeRawUnsafe(statement);
        result = await inspect(
          (sql) => tx.$queryRawUnsafe(sql),
          async (sql) => {
            await tx.$executeRawUnsafe(sql);
          },
        );
        throw new Error(ROLLBACK);
      }),
    ).rejects.toThrow(ROLLBACK);
    return result as T;
  }

  const STACKS_SQL = `SELECT id, name, slug, icon_key, category, show_on_home, sort_order, scope::text AS scope
                        FROM ${SCRATCH_SCHEMA}.tech_stacks ORDER BY scope, sort_order, id`;
  const LINKS_SQL = `SELECT p.slug AS project, t.name AS stack_name, t.scope::text AS stack_scope, l.sort_order
                       FROM ${SCRATCH_SCHEMA}.project_tech_stacks l
                       JOIN ${SCRATCH_SCHEMA}.projects p ON p.id = l.project_id
                       JOIN ${SCRATCH_SCHEMA}.tech_stacks t ON t.id = l.tech_stack_id
                      ORDER BY p.slug, l.sort_order, t.name`;

  // 기존 기술 4개(마지막은 category 없음·Home 숨김)와 프로젝트 3개. 연결 순서는 기술 순서와 다르게 둔다.
  const SEED = [
    `INSERT INTO tech_stacks (id, name, slug, icon_key, category, show_on_home, sort_order) VALUES
       (10, 'TypeScript', 'typescript', 'typescript', 'Language', true, 2),
       (11, 'PostgreSQL', 'postgresql', 'postgresql', 'DB', true, 0),
       (12, 'Docker', 'docker', 'docker', 'Infra', true, 1),
       (13, 'Figma', 'figma', 'figma', NULL, false, 3)`,
    `SELECT setval(pg_get_serial_sequence('tech_stacks', 'id'), 13)`,
    `INSERT INTO projects (id, slug, title) VALUES (1, 'alpha', 'Alpha'), (2, 'beta', 'Beta'), (3, 'empty', 'Empty')`,
    `INSERT INTO project_tech_stacks (project_id, tech_stack_id, sort_order) VALUES
       (1, 12, 0), (1, 10, 1), (1, 11, 2),
       (2, 10, 0), (2, 13, 1)`,
  ];

  it('마이그레이션은 정확히 하나이고 이름이 20261227000000_tech_stack_scope 이며 직전 마이그레이션 바로 다음이다', () => {
    expect(scopeMigrations()).toEqual([MIGRATION_NAME]);
    const all = readdirSync(MIGRATIONS_DIR)
      .filter((name) => /^\d{14}_/.test(name))
      .sort();
    expect(all[all.indexOf(MIGRATION_NAME) - 1]).toBe(PREVIOUS_MIGRATION);
  });

  it('SQL 은 표·행을 지우지 않는다(DROP TABLE·DELETE·TRUNCATE 없음, public. 접두 없음)', () => {
    const sql = statementsOf(migrationSql()).join(';\n');

    expect(sql).not.toMatch(/DROP\s+TABLE/i);
    expect(sql).not.toMatch(/\bDELETE\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).not.toMatch(/public\./i);
  });

  describe('기존 행·프로젝트 연결이 있는 상태에서 실행', () => {
    let stacks: StackRow[];
    let links: LinkRow[];
    let linkCount: number;
    let projectRows: unknown[];

    beforeAll(async () => {
      ({ stacks, links, linkCount, projectRows } = await inScratch(SEED, async (query) => ({
        stacks: await query<StackRow>(STACKS_SQL),
        links: await query<LinkRow>(LINKS_SQL),
        linkCount: (
          await query<{ total: number }>(
            `SELECT count(*)::int AS total FROM ${SCRATCH_SCHEMA}.project_tech_stacks`,
          )
        )[0]!.total,
        projectRows: await query(`SELECT * FROM ${SCRATCH_SCHEMA}.projects ORDER BY id`),
      })));
    });

    it('원래 행 4개는 그대로 ABOUT 이고 id·이름·slug·아이콘·분류·Home 표시·순서가 같다', () => {
      const about = stacks.filter((row) => row.scope === 'ABOUT').sort((a, b) => a.id - b.id);

      expect(about).toEqual([
        {
          id: 10,
          name: 'TypeScript',
          slug: 'typescript',
          icon_key: 'typescript',
          category: 'Language',
          show_on_home: true,
          sort_order: 2,
          scope: 'ABOUT',
        },
        {
          id: 11,
          name: 'PostgreSQL',
          slug: 'postgresql',
          icon_key: 'postgresql',
          category: 'DB',
          show_on_home: true,
          sort_order: 0,
          scope: 'ABOUT',
        },
        {
          id: 12,
          name: 'Docker',
          slug: 'docker',
          icon_key: 'docker',
          category: 'Infra',
          show_on_home: true,
          sort_order: 1,
          scope: 'ABOUT',
        },
        {
          id: 13,
          name: 'Figma',
          slug: 'figma',
          icon_key: 'figma',
          category: null,
          show_on_home: false,
          sort_order: 3,
          scope: 'ABOUT',
        },
      ]);
    });

    it('기존 행마다 PROJECT 복사본이 하나씩 생기고 이름·slug·아이콘·분류·순서는 같으며 show_on_home 은 false 다', () => {
      const project = stacks.filter((row) => row.scope === 'PROJECT');

      expect(stacks).toHaveLength(8);
      expect(project.map((row) => ({ ...row, id: undefined }))).toEqual([
        {
          name: 'PostgreSQL',
          slug: 'postgresql',
          icon_key: 'postgresql',
          category: 'DB',
          show_on_home: false,
          sort_order: 0,
          scope: 'PROJECT',
        },
        {
          name: 'Docker',
          slug: 'docker',
          icon_key: 'docker',
          category: 'Infra',
          show_on_home: false,
          sort_order: 1,
          scope: 'PROJECT',
        },
        {
          name: 'TypeScript',
          slug: 'typescript',
          icon_key: 'typescript',
          category: 'Language',
          show_on_home: false,
          sort_order: 2,
          scope: 'PROJECT',
        },
        {
          name: 'Figma',
          slug: 'figma',
          icon_key: 'figma',
          category: null,
          show_on_home: false,
          sort_order: 3,
          scope: 'PROJECT',
        },
      ]);
      const copyIds = project.map((row) => row.id);
      expect(copyIds.filter((id) => [10, 11, 12, 13].includes(id))).toEqual([]);
      expect(new Set(copyIds).size).toBe(4);
    });

    it('프로젝트 연결은 모두 PROJECT 복사본을 가리키고 연결 수와 프로젝트 안 순서가 그대로다', () => {
      expect(linkCount).toBe(5);
      expect(links).toEqual([
        { project: 'alpha', stack_name: 'Docker', stack_scope: 'PROJECT', sort_order: 0 },
        { project: 'alpha', stack_name: 'TypeScript', stack_scope: 'PROJECT', sort_order: 1 },
        { project: 'alpha', stack_name: 'PostgreSQL', stack_scope: 'PROJECT', sort_order: 2 },
        { project: 'beta', stack_name: 'TypeScript', stack_scope: 'PROJECT', sort_order: 0 },
        { project: 'beta', stack_name: 'Figma', stack_scope: 'PROJECT', sort_order: 1 },
      ]);
    });

    it('같은 기술을 쓰는 프로젝트들은 같은 복사본을 쓴다(복사본이 기술마다 하나뿐이다)', async () => {
      const shared = await inScratch(SEED, async (query) =>
        query<{ total: number }>(
          `SELECT count(DISTINCT l.tech_stack_id)::int AS total
             FROM ${SCRATCH_SCHEMA}.project_tech_stacks l
             JOIN ${SCRATCH_SCHEMA}.tech_stacks t ON t.id = l.tech_stack_id WHERE t.name = 'TypeScript'`,
        ),
      );

      expect(shared[0]?.total).toBe(1);
    });

    it('프로젝트 표는 바뀌지 않는다(행 수·내용 그대로, 연결 없는 프로젝트도 남는다)', () => {
      expect(projectRows).toEqual([
        { id: 1, slug: 'alpha', title: 'Alpha' },
        { id: 2, slug: 'beta', title: 'Beta' },
        { id: 3, slug: 'empty', title: 'Empty' },
      ]);
    });
  });

  it('마이그레이션 뒤에도 공개 응답이 전과 같다: About 목록(순서·Home 필터)과 프로젝트 카드의 기술 순서', async () => {
    const aboutQuery = (extra: string) =>
      `SELECT name, slug, icon_key, category FROM tech_stacks ${extra} ORDER BY sort_order, id`;
    const cardQuery = (scoped: string) =>
      `SELECT p.slug AS project, t.slug AS stack FROM project_tech_stacks l
         JOIN projects p ON p.id = l.project_id JOIN tech_stacks t ON t.id = l.tech_stack_id
        ${scoped} ORDER BY p.slug, l.sort_order`;
    let before: unknown[][] = [];
    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`CREATE SCHEMA ${SCRATCH_SCHEMA}`);
        await tx.$executeRawUnsafe(`SET LOCAL search_path TO ${SCRATCH_SCHEMA}`);
        for (const statement of [...BEFORE_SHAPE, ...SEED]) await tx.$executeRawUnsafe(statement);
        before = [
          await tx.$queryRawUnsafe(aboutQuery('')),
          await tx.$queryRawUnsafe(aboutQuery('WHERE show_on_home')),
          await tx.$queryRawUnsafe(cardQuery('')),
        ];
        for (const statement of statementsOf(migrationSql())) await tx.$executeRawUnsafe(statement);
        const after = [
          await tx.$queryRawUnsafe(aboutQuery(`WHERE scope = 'ABOUT'`)),
          await tx.$queryRawUnsafe(aboutQuery(`WHERE scope = 'ABOUT' AND show_on_home`)),
          await tx.$queryRawUnsafe(cardQuery(`WHERE t.scope = 'PROJECT'`)),
        ];
        expect(after).toEqual(before);
        throw new Error(ROLLBACK);
      }),
    ).rejects.toThrow(ROLLBACK);
    expect(before[0]).toHaveLength(4);
  });

  it('sort_order 가 같은 기술이 여럿이고 저장 순서가 id 순과 달라도 PROJECT 목록 순서(sort_order, id)가 원본과 같다', async () => {
    // id 30 을 UPDATE 해 물리적 저장 위치를 뒤로 보낸다(PostgreSQL 은 갱신한 행을 새 위치에 쓴다).
    const seed = [
      `INSERT INTO tech_stacks (id, name, slug, icon_key, sort_order) VALUES
         (30, 'Alpha', 'alpha', 'a', 0), (31, 'Bravo', 'bravo', 'b', 0), (32, 'Charlie', 'charlie', 'c', 0),
         (33, 'Delta', 'delta', 'd', 1), (34, 'Echo', 'echo', 'e', 0)`,
      `UPDATE tech_stacks SET icon_key = 'a2' WHERE id = 30`,
      `UPDATE tech_stacks SET icon_key = 'd2' WHERE id = 33`,
      `SELECT setval(pg_get_serial_sequence('tech_stacks', 'id'), 34)`,
    ];

    const stacks = await inScratch(seed, async (query) => query<StackRow>(STACKS_SQL));

    const namesOf = (scope: string) =>
      stacks
        .filter((row) => row.scope === scope)
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
        .map((row) => row.name);
    expect(namesOf('ABOUT')).toEqual(['Alpha', 'Bravo', 'Charlie', 'Echo', 'Delta']);
    expect(namesOf('PROJECT')).toEqual(namesOf('ABOUT'));
  });

  it('빈 표에서 실행해도 성공하고 행이 0개다', async () => {
    const result = await inScratch([], async (query) => ({
      stacks: await query<{ total: number }>(
        `SELECT count(*)::int AS total FROM ${SCRATCH_SCHEMA}.tech_stacks`,
      ),
      links: await query<{ total: number }>(
        `SELECT count(*)::int AS total FROM ${SCRATCH_SCHEMA}.project_tech_stacks`,
      ),
    }));

    expect(result.stacks[0]?.total).toBe(0);
    expect(result.links[0]?.total).toBe(0);
  });

  it('기술은 있고 프로젝트 연결이 없을 때도 성공하고 복사본만 생긴다', async () => {
    const seed = [SEED[0]!, SEED[1]!];

    const stacks = await inScratch(seed, async (query) => query<StackRow>(STACKS_SQL));

    expect(stacks.map((row) => row.scope).sort()).toEqual([
      'ABOUT',
      'ABOUT',
      'ABOUT',
      'ABOUT',
      'PROJECT',
      'PROJECT',
      'PROJECT',
      'PROJECT',
    ]);
  });

  describe('유일 제약 교체와 열', () => {
    it('name·slug 단독 유일 인덱스는 없어지고 (scope, name)·(scope, slug) 유일 인덱스가 Prisma 기본 이름으로 생긴다', async () => {
      const indexes = await inScratch(SEED, async (query) =>
        query<{ indexname: string; indexdef: string }>(
          `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = '${SCRATCH_SCHEMA}' AND tablename = 'tech_stacks' ORDER BY indexname`,
        ),
      );

      expect(indexes.map((row) => row.indexname)).toEqual([
        'tech_stacks_pkey',
        'tech_stacks_scope_name_key',
        'tech_stacks_scope_slug_key',
      ]);
      const definitionOf = (name: string) =>
        indexes.find((row) => row.indexname === name)?.indexdef.replace(/"/g, '');
      expect(definitionOf('tech_stacks_scope_name_key')).toMatch(
        /CREATE UNIQUE INDEX tech_stacks_scope_name_key ON .*tech_stacks.*\(scope, name\)/,
      );
      expect(definitionOf('tech_stacks_scope_slug_key')).toMatch(
        /CREATE UNIQUE INDEX tech_stacks_scope_slug_key ON .*tech_stacks.*\(scope, slug\)/,
      );
    });

    it('같은 목록의 같은 이름·slug 는 거부하고 다른 목록의 같은 이름·slug 는 허용한다', async () => {
      await inScratch(SEED, async (_query, run) => {
        // 다른 목록 같은 이름·slug: 이미 복사본이 같은 이름으로 있으므로 마이그레이션 직후의 상태가 곧 허용의 증거다.
        await run(
          `INSERT INTO tech_stacks (name, slug, icon_key, scope) VALUES ('Rust', 'rust', 'rust', 'ABOUT'), ('Rust', 'rust', 'rust', 'PROJECT')`,
        );
        for (const [scope, name, slug] of [
          ['ABOUT', 'Rust', 'rust-other'],
          ['PROJECT', 'Rust', 'rust-other'],
          ['ABOUT', 'Rust Other', 'rust'],
          ['PROJECT', 'Rust Other', 'rust'],
        ]) {
          // 유일 위반이 나야 정상이다. 위반이 없으면 EXCEPTION 'not-rejected' 로 실패한다.
          await run(
            `DO $$ BEGIN
               INSERT INTO tech_stacks (name, slug, icon_key, scope) VALUES ('${name}', '${slug}', 'x', '${scope}');
               RAISE EXCEPTION 'not-rejected %', '${scope}/${name}/${slug}';
             EXCEPTION WHEN unique_violation THEN NULL;
             END $$`,
          );
        }
      });
    });

    it('scope 는 enum tech_stack_scope(ABOUT, PROJECT) 이고 NOT NULL 이며 새 행의 기본값은 ABOUT 이다(이전 backend 호환)', async () => {
      const result = await inScratch(SEED, async (query, run) => {
        await run(
          `INSERT INTO tech_stacks (name, slug, icon_key) VALUES ('Default', 'default', 'x')`,
        );
        return {
          labels: await query<{ enumlabel: string }>(
            `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
               JOIN pg_namespace n ON n.oid = t.typnamespace
              WHERE t.typname = 'tech_stack_scope' AND n.nspname = '${SCRATCH_SCHEMA}' ORDER BY e.enumsortorder`,
          ),
          column: await query<{
            is_nullable: string;
            column_default: string | null;
            udt_name: string;
          }>(
            `SELECT is_nullable, column_default, udt_name FROM information_schema.columns
              WHERE table_schema = '${SCRATCH_SCHEMA}' AND table_name = 'tech_stacks' AND column_name = 'scope'`,
          ),
          inserted: await query<{ scope: string }>(
            `SELECT scope::text AS scope FROM ${SCRATCH_SCHEMA}.tech_stacks WHERE slug = 'default'`,
          ),
        };
      });

      expect(result.labels.map((row) => row.enumlabel)).toEqual(['ABOUT', 'PROJECT']);
      expect(result.column).toEqual([
        {
          is_nullable: 'NO',
          column_default: "'ABOUT'::tech_stack_scope",
          udt_name: 'tech_stack_scope',
        },
      ]);
      expect(result.inserted).toEqual([{ scope: 'ABOUT' }]);
    });

    it('복사본이 만들어진 뒤 새 기술의 id 는 시퀀스를 이어 받는다(기존 id 와 겹치지 않는다)', async () => {
      const ids = await inScratch(SEED, async (query, run) => {
        await run(`INSERT INTO tech_stacks (name, slug, icon_key) VALUES ('Next', 'next', 'x')`);
        return query<{ id: number }>(`SELECT id FROM ${SCRATCH_SCHEMA}.tech_stacks ORDER BY id`);
      });

      expect(new Set(ids.map((row) => row.id)).size).toBe(ids.length);
    });
  });

  describe('schema.prisma 계약', () => {
    const schema = readFileSync(resolve(__dirname, '../prisma/schema.prisma'), 'utf8')
      .split('\n')
      .map((line) => line.replace(/\/\/.*$/, ''))
      .join('\n');
    const modelBody = (name: string) =>
      new RegExp(`model ${name} \\{([\\s\\S]*?)\\n\\}`).exec(schema)?.[1] ?? '';

    it('enum TechStackScope { ABOUT PROJECT } 가 tech_stack_scope 로 매핑된다', () => {
      const body = /enum TechStackScope \{([\s\S]*?)\}/.exec(schema)?.[1] ?? '';

      expect(body.match(/\b(ABOUT|PROJECT)\b/g)).toEqual(['ABOUT', 'PROJECT']);
      expect(body).toMatch(/@@map\("tech_stack_scope"\)/);
    });

    it('TechStack.scope 는 기본값 ABOUT 이고 name·slug 는 단독 유일이 아니라 scope 와 묶여 유일하다', () => {
      const body = modelBody('TechStack');

      expect(body).toMatch(/\bscope\s+TechStackScope\s+@default\(ABOUT\)/);
      expect(body).toMatch(/@@unique\(\[scope, name\]\)/);
      expect(body).toMatch(/@@unique\(\[scope, slug\]\)/);
      expect(body).not.toMatch(/\bname\s+String\s+@unique/);
      expect(body).not.toMatch(/\bslug\s+String\s+@unique/);
    });
  });

  describe('적용된 DB(public)', () => {
    it('tech_stacks 에 scope 열(NOT NULL, 기본값 ABOUT, enum tech_stack_scope)과 두 유일 인덱스가 있고 단독 유일 인덱스는 없다', async () => {
      const column = await db.prisma.$queryRaw<
        { is_nullable: string; column_default: string | null; udt_name: string }[]
      >`SELECT is_nullable, column_default, udt_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'tech_stacks' AND column_name = 'scope'`;
      const indexes = await db.prisma.$queryRaw<{ indexname: string }[]>`
        SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'tech_stacks'
         ORDER BY indexname`;
      const labels = await db.prisma.$queryRaw<{ enumlabel: string }[]>`
        SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
         WHERE t.typname = 'tech_stack_scope' ORDER BY e.enumsortorder`;

      expect(column).toEqual([
        {
          is_nullable: 'NO',
          column_default: "'ABOUT'::tech_stack_scope",
          udt_name: 'tech_stack_scope',
        },
      ]);
      expect(indexes.map((row) => row.indexname)).toEqual([
        'tech_stacks_pkey',
        'tech_stacks_scope_name_key',
        'tech_stacks_scope_slug_key',
      ]);
      expect(labels.map((row) => row.enumlabel)).toEqual(['ABOUT', 'PROJECT']);
    });

    it('tech_stacks 열 목록은 기존 일곱 개와 scope 뿐이고 이름이 모두 스네이크 케이스다', async () => {
      const columns = await db.prisma.$queryRaw<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'tech_stacks' ORDER BY column_name`;

      expect(columns.map((row) => row.column_name)).toEqual([
        'category',
        'icon_key',
        'id',
        'name',
        'scope',
        'show_on_home',
        'slug',
        'sort_order',
      ]);
      for (const { column_name } of columns) expect(column_name).toMatch(SNAKE_CASE);
    });
  });
});
