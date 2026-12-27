import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
} from './support/integration-db';

// M3-G: DB 이름 규칙(백엔드 v0.3.3 §3.2) — 테이블·컬럼·enum·인덱스·제약이 스네이크 케이스이고,
// 이름 변경 마이그레이션이 데이터를 보존하며, 마이그레이션과 schema.prisma 가 어긋나지 않는다. 로컬 테스트 DB(TEST_DATABASE_URL).

const BACKEND_DIR = resolve(__dirname, '..');
const MIGRATIONS_DIR = resolve(BACKEND_DIR, 'prisma/migrations');
const INIT_MIGRATION = '20261121000000_init';
const PRISMA_CLI = require.resolve('prisma/build/index.js');
const SNAKE_CASE = /^[a-z][a-z0-9_]*$/;
const OLD_DATA_SCHEMA = 'm3g_old_names';
const TRANSACTION_TIMEOUT_MS = 60_000;
const DIFF_EXIT_NOT_EMPTY = 2;
const execFileAsync = promisify(execFile);

// 지시서의 테이블 대응표 (모델 → 테이블)
const TABLES: Record<string, string> = {
  User: 'users',
  LoginAudit: 'login_audits',
  RefreshToken: 'refresh_tokens',
  Category: 'categories',
  Tag: 'tags',
  Post: 'posts',
  PostTag: 'post_tags',
  PostLike: 'post_likes',
  PostViewLog: 'post_view_logs',
  PostViewDaily: 'post_daily_views',
  PostDraft: 'post_drafts',
  PostSlug: 'post_slugs',
  RevalidateEvent: 'revalidate_events',
  JobState: 'job_states',
  TechStack: 'tech_stacks',
  Project: 'projects',
  ProjectTechStack: 'project_tech_stacks',
  Experience: 'experiences',
  Profile: 'profiles',
  Media: 'media',
  MediaUsage: 'media_usages',
  SiteMenu: 'site_menus',
  SiteSetting: 'site_settings',
};
// Prisma 가 소유한 이력 테이블: 이름(과 그 인덱스·제약 `_prisma_migrations_pkey`)을 바꿀 수 없어 이름 규칙 검사에서 뺀다.
const PRISMA_TABLE = '_prisma_migrations';

// enum 타입 이름은 바뀌고 값은 그대로다.
const ENUMS: Record<string, string[]> = {
  post_status: ['DRAFT', 'PUBLISHED'],
  revalidate_event_status: ['PENDING', 'DONE', 'FAILED'],
  media_kind: ['IMAGE', 'DOCUMENT'],
  site_menu_key: ['HOME', 'BLOG', 'PROJECTS', 'ABOUT', 'CONTACT'],
  public_theme: ['LIGHT', 'DARK', 'SYSTEM'],
  tech_stack_scope: ['ABOUT', 'PROJECT'],
};

// 규칙 4: 새 테이블 기준의 이름 (직접 지정한 인덱스 포함)
const EXPECTED_NAMES = [
  'posts_pkey',
  'posts_slug_key',
  'posts_category_id_fkey',
  'posts_title_trgm',
  'posts_content_trgm',
  'post_slugs_current_unique',
  'post_tags_pkey',
  'users_github_id_key',
  // M4-09b: 기술스택 유일 제약은 목록(scope)마다다. 단독 name·slug 인덱스는 없어진다.
  'tech_stacks_scope_name_key',
  'tech_stacks_scope_slug_key',
];

interface NameRow {
  name: string;
}

describe('DB 이름 규칙 (실제 PostgreSQL, 로컬 테스트 DB)', () => {
  let db: IntegrationDatabase;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
  });
  afterAll(async () => {
    if (db) await closeIntegrationDatabase(db);
  });

  const names = async (query: string): Promise<string[]> =>
    ((await db.prisma.$queryRawUnsafe(query)) as NameRow[]).map((row) => row.name);

  describe('마이그레이션을 모두 적용한 public 스키마의 이름', () => {
    it('테이블은 대응표의 23개와 _prisma_migrations 뿐이다', async () => {
      const tables = await names(
        `SELECT table_name AS name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`,
      );

      expect(tables).toEqual([...Object.values(TABLES), PRISMA_TABLE].sort());
      expect(Object.keys(TABLES)).toHaveLength(23);
    });

    it('모든 컬럼 이름이 소문자 스네이크 케이스다', async () => {
      const columns = await names(
        `SELECT table_name || '.' || column_name AS name FROM information_schema.columns
         WHERE table_schema = 'public' ORDER BY 1`,
      );

      expect(columns.length).toBeGreaterThan(100);
      expect(columns.filter((column) => !SNAKE_CASE.test(column.split('.')[1] ?? ''))).toEqual([]);
    });

    it('컬럼 이름 대표 값: camelCase 가 스네이크 케이스로 바뀐다', async () => {
      const columns = await names(
        `SELECT table_name || '.' || column_name AS name FROM information_schema.columns
         WHERE table_schema = 'public'`,
      );

      expect(columns).toEqual(
        expect.arrayContaining([
          'posts.published_at',
          'posts.content_md',
          'posts.is_featured',
          'posts.reading_minutes',
          'posts.category_id',
          'post_tags.post_id',
          'post_drafts.base_version',
          'users.github_id',
          'revalidate_events.next_attempt_at',
          'post_slugs.is_current',
          'project_tech_stacks.sort_order',
          'tech_stacks.scope',
        ]),
      );
      expect(columns).not.toContain('posts.publishedAt');
    });

    it('enum 타입 이름은 스네이크 케이스 단수이고 값은 그대로다', async () => {
      const types = await names(
        `SELECT t.typname AS name FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = 'public' AND t.typtype = 'e' ORDER BY 1`,
      );
      expect(types).toEqual(Object.keys(ENUMS).sort());

      for (const [type, values] of Object.entries(ENUMS)) {
        const labels = await names(
          `SELECT e.enumlabel AS name FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
           JOIN pg_namespace n ON n.oid = t.typnamespace
           WHERE n.nspname = 'public' AND t.typname = '${type}' ORDER BY e.enumsortorder`,
        );
        expect(labels).toEqual(values);
      }
    });

    it('인덱스 이름이 모두 스네이크 케이스다', async () => {
      const indexes = await names(
        `SELECT indexname AS name FROM pg_indexes
         WHERE schemaname = 'public' AND tablename <> '${PRISMA_TABLE}' ORDER BY 1`,
      );

      expect(indexes.length).toBeGreaterThan(20);
      expect(indexes.filter((index) => !SNAKE_CASE.test(index))).toEqual([]);
    });

    it('제약(PK·FK·UNIQUE·CHECK) 이름이 모두 스네이크 케이스다', async () => {
      const constraints = await names(
        `SELECT c.conname AS name FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
         WHERE n.nspname = 'public' AND c.conrelid <> '${PRISMA_TABLE}'::regclass ORDER BY 1`,
      );

      expect(constraints.length).toBeGreaterThan(20);
      expect(constraints.filter((constraint) => !SNAKE_CASE.test(constraint))).toEqual([]);
    });

    it('규칙 4의 대표 인덱스·제약 이름(새 테이블 기준)이 있다', async () => {
      const all = [
        ...(await names(`SELECT indexname AS name FROM pg_indexes WHERE schemaname = 'public'`)),
        ...(await names(
          `SELECT c.conname AS name FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
           WHERE n.nspname = 'public'`,
        )),
      ];

      expect(all).toEqual(expect.arrayContaining(EXPECTED_NAMES));
      expect(all).not.toContain('tech_stacks_name_key');
      expect(all).not.toContain('tech_stacks_slug_key');
      expect(all).not.toContain('post_title_trgm');
      expect(all).not.toContain('post_slug_current_unique');
    });

    // 해석: 규칙 1~4 는 시퀀스를 말하지 않지만 "이름이 모두 스네이크 케이스"라는 목적에 따라 확인한다.
    // 테이블만 바꾸면 시퀀스는 "Post_id_seq" 처럼 남는다(구현이 ALTER SEQUENCE … RENAME 을 해야 한다).
    it('시퀀스 이름도 스네이크 케이스다 (해석: 규칙의 목적)', async () => {
      const sequences = await names(
        `SELECT sequence_name AS name FROM information_schema.sequences
         WHERE sequence_schema = 'public' ORDER BY 1`,
      );

      expect(sequences).toContain('posts_id_seq');
      expect(sequences.filter((sequence) => !SNAKE_CASE.test(sequence))).toEqual([]);
    });
  });

  describe('이름 변경 마이그레이션은 데이터를 보존한다', () => {
    class Rollback extends Error {
      constructor(readonly result: Record<string, unknown>) {
        super('rollback');
      }
    }

    /** 달러 인용 여는/닫는 표지(`$$`, `$tag$`). `$1` 같은 매개변수는 숫자로 시작하므로 표지가 아니다. */
    const DOLLAR_TAG = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/;

    /**
     * SQL 텍스트를 문장 단위로 나눈다(주석 줄 제거 후 `;`).
     * `DO $$ … $$` 같은 달러 인용 블록 안의 `;`는 문장 끝이 아니다. 블록을 자르면 서버가
     * 42601(unterminated dollar-quoted string)로 거부하므로, 블록 안에서는 나누지 않는다.
     */
    function splitStatements(sql: string): string[] {
      const withoutComments = sql
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n');

      const statements: string[] = [];
      let current = '';
      let openTag: string | null = null; // 지금 안에 있는 달러 인용의 표지. 밖이면 null
      let index = 0;
      while (index < withoutComments.length) {
        const rest = withoutComments.slice(index);
        const tag = DOLLAR_TAG.exec(rest)?.[0];
        if (tag !== undefined && (openTag === null || tag === openTag)) {
          openTag = openTag === null ? tag : null; // 같은 표지를 만나면 닫힌다
          current += tag;
          index += tag.length;
          continue;
        }
        const char = withoutComments[index];
        if (char === ';' && openTag === null) {
          statements.push(current);
          current = '';
        } else {
          current += char;
        }
        index += 1;
      }
      statements.push(current);

      return statements
        .map((statement) => statement.trim())
        .filter((statement) => statement !== '');
    }

    const statementsOf = (file: string): string[] => splitStatements(readFileSync(file, 'utf8'));

    it('SQL 분할은 달러 인용 블록 안의 세미콜론에서 나누지 않고 주석 줄은 제거한다', () => {
      const sql = [
        '-- 주석 줄; 세미콜론이 있어도 무시',
        'DO $$ BEGIN',
        '  PERFORM 1;',
        '  PERFORM 2;',
        'END $$;',
        'SELECT 1;',
      ].join('\n');

      expect(splitStatements(sql)).toEqual([
        'DO $$ BEGIN\n  PERFORM 1;\n  PERFORM 2;\nEND $$',
        'SELECT 1',
      ]);
    });

    it('SQL 분할은 이름 붙은 달러 인용($tag$) 안의 $$ 와 세미콜론도 나누지 않는다', () => {
      const sql = 'DO $body$ BEGIN PERFORM $$a;b$$; END $body$; SELECT 2;';

      expect(splitStatements(sql)).toEqual([
        'DO $body$ BEGIN PERFORM $$a;b$$; END $body$',
        'SELECT 2',
      ]);
    });

    const newMigrations = (): string[] =>
      readdirSync(MIGRATIONS_DIR)
        .filter((entry) => /^\d+_/.test(entry) && entry !== INIT_MIGRATION)
        .sort();

    it('init 만 적용한 별도 스키마에 데이터를 넣고 새 마이그레이션을 적용해도 행과 값이 남는다', async () => {
      const migrations = newMigrations();
      expect(migrations).not.toEqual([]); // 이름 변경 마이그레이션이 있어야 한다

      // 모든 작업을 한 트랜잭션에서 하고 끝에 되돌린다: 별도 스키마(search_path)라 public 과 섞이지 않고 흔적이 남지 않는다.
      const outcome = await db.prisma
        .$transaction(
          async (tx) => {
            await tx.$executeRawUnsafe(`CREATE SCHEMA ${OLD_DATA_SCHEMA}`);
            await tx.$executeRawUnsafe(`SET LOCAL search_path TO ${OLD_DATA_SCHEMA}, public`);
            for (const statement of statementsOf(
              resolve(MIGRATIONS_DIR, INIT_MIGRATION, 'migration.sql'),
            )) {
              await tx.$executeRawUnsafe(statement);
            }
            await tx.$executeRawUnsafe(`
              INSERT INTO "Category" ("name", "slug") VALUES ('백엔드', 'backend');
            `);
            await tx.$executeRawUnsafe(`
              INSERT INTO "Post" ("slug", "title", "contentMd", "status", "publishedAt", "isFeatured",
                "readingMinutes", "categoryId", "version", "updatedAt")
              VALUES ('hello', '첫 글', '본문입니다', 'PUBLISHED', '2026-01-02T03:04:05.000Z', true, 7, 1, 4, now());
            `);
            await tx.$executeRawUnsafe(
              `INSERT INTO "Tag" ("name", "slug") VALUES ('nest', 'nest')`,
            );
            await tx.$executeRawUnsafe(`INSERT INTO "PostTag" ("postId", "tagId") VALUES (1, 1)`);
            await tx.$executeRawUnsafe(
              `INSERT INTO "PostSlug" ("slug", "postId", "isCurrent") VALUES ('hello', 1, true), ('old-hello', 1, false)`,
            );
            await tx.$executeRawUnsafe(`
              INSERT INTO "PostDraft" ("id", "postId", "title", "contentMd", "tags", "baseVersion", "updatedAt")
              VALUES ('3f2b8c1e-5a7d-4e29-9b1c-0d4e6f8a2b3c', 1, '작업본', '작업본 본문', ARRAY['a','b'], 4, now());
            `);
            await tx.$executeRawUnsafe(`
              INSERT INTO "RevalidateEvent" ("tags", "reason", "status", "attempts")
              VALUES (ARRAY['posts'], 'post_published', 'FAILED', 5);
            `);
            await tx.$executeRawUnsafe(
              `INSERT INTO "User" ("id", "githubId", "githubLogin") VALUES ('3f2b8c1e-5a7d-4e29-9b1c-0d4e6f8a2b3d', 10000001, 'admin')`,
            );

            for (const migration of migrations) {
              for (const statement of statementsOf(
                resolve(MIGRATIONS_DIR, migration, 'migration.sql'),
              )) {
                await tx.$executeRawUnsafe(statement);
              }
            }

            const post = await tx.$queryRawUnsafe(
              `SELECT slug, title, content_md, status::text AS status, published_at, is_featured,
                      reading_minutes, category_id, version FROM posts`,
            );
            const counts = await tx.$queryRawUnsafe(`
              SELECT (SELECT count(*) FROM categories)::int AS categories, (SELECT count(*) FROM post_tags)::int AS post_tags,
                     (SELECT count(*) FROM post_slugs)::int AS post_slugs, (SELECT count(*) FROM post_drafts)::int AS post_drafts,
                     (SELECT count(*) FROM revalidate_events)::int AS revalidate_events, (SELECT count(*) FROM users)::int AS users,
                     (SELECT count(*) FROM tags)::int AS tags`);
            const draft = await tx.$queryRawUnsafe(
              `SELECT post_id, tags, base_version FROM post_drafts`,
            );
            const event = await tx.$queryRawUnsafe(
              `SELECT status::text AS status, attempts, tags FROM revalidate_events`,
            );
            const user = await tx.$queryRawUnsafe(
              `SELECT github_id::text AS github_id, github_login FROM users`,
            );
            // 시퀀스가 이어진다: id 를 주지 않고 넣으면 2번이 된다
            const next = await tx.$queryRawUnsafe(`
              INSERT INTO posts (slug, title, content_md, updated_at) VALUES ('second', '둘째', '', now()) RETURNING id`);
            throw new Rollback({ post, counts, draft, event, user, next });
          },
          { timeout: TRANSACTION_TIMEOUT_MS },
        )
        .catch((error: unknown) => {
          if (error instanceof Rollback) return error.result;
          throw error;
        });

      expect(outcome.counts).toEqual([
        {
          categories: 1,
          post_tags: 1,
          post_slugs: 2,
          post_drafts: 1,
          revalidate_events: 1,
          users: 1,
          tags: 1,
        },
      ]);
      const [post] = outcome.post as Array<Record<string, unknown>>;
      expect(post).toMatchObject({
        slug: 'hello',
        title: '첫 글',
        content_md: '본문입니다',
        status: 'PUBLISHED',
        is_featured: true,
        reading_minutes: 7,
        category_id: 1,
        version: 4,
      });
      expect((post?.published_at as Date).toISOString()).toBe('2026-01-02T03:04:05.000Z');
      expect(outcome.draft).toEqual([{ post_id: 1, tags: ['a', 'b'], base_version: 4 }]);
      expect(outcome.event).toEqual([{ status: 'FAILED', attempts: 5, tags: ['posts'] }]);
      expect(outcome.user).toEqual([{ github_id: '10000001', github_login: 'admin' }]);
      expect(outcome.next).toEqual([{ id: 2 }]);
      const leftover = await names(
        `SELECT nspname AS name FROM pg_namespace WHERE nspname = '${OLD_DATA_SCHEMA}'`,
      );
      expect(leftover).toEqual([]);
    });
  });

  describe('마이그레이션과 schema.prisma 일치', () => {
    it('migrate diff(적용된 DB → schema.prisma)가 비어 있다 (종료 코드 0)', async () => {
      // 자식에는 필요한 환경만 준다(.env 를 열지 않도록 JBLOG_SKIP_ENV_FILE=1).
      const result = await execFileAsync(
        process.execPath,
        [
          PRISMA_CLI,
          'migrate',
          'diff',
          '--from-config-datasource',
          '--to-schema',
          'prisma/schema.prisma',
          '--exit-code',
        ],
        {
          cwd: BACKEND_DIR,
          env: {
            DATABASE_URL: db.databaseUrl,
            JBLOG_SKIP_ENV_FILE: '1',
            CHECKPOINT_DISABLE: '1',
            PRISMA_HIDE_UPDATE_MESSAGE: '1',
          },
        },
      ).then(
        () => ({ code: 0, output: '' }),
        (error: { code?: number; stdout?: string }) => ({
          code: error.code ?? -1,
          output: error.stdout ?? '',
        }),
      );

      expect(result.code).not.toBe(DIFF_EXIT_NOT_EMPTY);
      expect(result).toEqual({ code: 0, output: '' });
    });
  });
});
