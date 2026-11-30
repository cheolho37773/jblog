import type { INestApplication } from '@nestjs/common';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import request from 'supertest';
import { createApiDocument, createApp } from '../src/bootstrap';
import { withAuthEnv } from './fixtures/auth-env';
import { discardLogs } from './fixtures/auth-http';
import { buildUnreachableDatabaseUrl } from './fixtures/database-url';
import { TEST_INTERNAL_KEY } from './fixtures/internal-key';
import { createCategory, createPost } from './fixtures/public-read-data';
import { createRevalidateApp, FakeRevalidateTransport, seedEvent } from './fixtures/revalidate-app';
import { createTestSession, ME_PATH } from './fixtures/auth-session';
import { CSRF_HEADER, CSRF_VALUE } from './fixtures/auth-http';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-E 테스트 전용 지원 API (지시서 docs/work/M3/tasks/M3-E.md 동작 규약 1).
// 시드 슬러그는 지시서의 `fs-` 접두사 규약을 기준으로 한다.

const RESET_PATH = '/api/test-support/reset';
const JOBS_RUN_PATH = '/api/test-support/jobs/run';
const APP_TIMEOUT_MS = 20_000;
const NO_CONTENT = 204;
const OK = 200;
const NOT_FOUND = 404;
const SEED_PREFIX = 'fs-';
const SEED_CATEGORY_COUNT = 2;
const SEED_PUBLISHED_COUNT = 2;
const SEED_POST_COUNT = 3;

interface ListBody {
  items: Array<{ slug: string }>;
  totalItems: number;
}

describe('테스트 전용 지원 API (NODE_ENV=test, 실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  let transport: FakeRevalidateTransport;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    transport = new FakeRevalidateTransport();
    app = await createRevalidateApp(db.databaseUrl, transport);
  }, APP_TIMEOUT_MS);

  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    await resetDatabase(db.prisma);
    transport.reset();
  });

  const reset = () => request(app.getHttpServer()).post(RESET_PATH).set(CSRF_HEADER, CSRF_VALUE);
  const runJobs = () =>
    request(app.getHttpServer()).post(JOBS_RUN_PATH).set(CSRF_HEADER, CSRF_VALUE);

  it('reset 은 204 이고 공개 /api/posts 에는 fs- 시드 발행 글만 보인다(초안 제외)', async () => {
    const response = await reset();
    expect(response.status).toBe(NO_CONTENT);

    const list = await request(app.getHttpServer()).get('/api/posts');
    const body = list.body as ListBody;
    expect(list.status).toBe(OK);
    expect(body.totalItems).toBe(SEED_PUBLISHED_COUNT);
    expect(body.items).toHaveLength(SEED_PUBLISHED_COUNT);
    for (const item of body.items) expect(item.slug.startsWith(SEED_PREFIX)).toBe(true);
    expect(body.items.map((item) => item.slug)).not.toContain('fs-draft');
  });

  it('reset 은 카테고리 2개·글 3개(발행 2·초안 1)를 넣고 글마다 현재 PostSlug 행이 하나다', async () => {
    await reset();

    expect(await db.prisma.category.count()).toBe(SEED_CATEGORY_COUNT);
    expect(await db.prisma.post.count()).toBe(SEED_POST_COUNT);
    expect(await db.prisma.post.count({ where: { status: 'PUBLISHED' } })).toBe(
      SEED_PUBLISHED_COUNT,
    );
    expect(await db.prisma.post.count({ where: { slug: { startsWith: SEED_PREFIX } } })).toBe(
      SEED_POST_COUNT,
    );
    expect(await db.prisma.postSlug.count({ where: { isCurrent: true } })).toBe(SEED_POST_COUNT);
  });

  it('reset 을 두 번 연속 불러도 둘 다 204 이고 시드가 중복되지 않는다', async () => {
    expect((await reset()).status).toBe(NO_CONTENT);
    expect((await reset()).status).toBe(NO_CONTENT);

    expect(await db.prisma.post.count()).toBe(SEED_POST_COUNT);
    expect(await db.prisma.category.count()).toBe(SEED_CATEGORY_COUNT);
  });

  it('reset 은 먼저 있던 글·카테고리를 지우고 시드만 남긴다', async () => {
    const categoryId = await createCategory(db.prisma, {
      name: '남의 것',
      slug: 'other',
      sortOrder: 9,
    });
    await createPost(db.prisma, { slug: 'other-post', title: '남의 글', categoryId });

    await reset();

    const slugs = (await db.prisma.post.findMany()).map((post) => post.slug);
    expect(slugs.sort()).toEqual(['fs-draft', 'fs-published-first', 'fs-published-second']);
    expect(await db.prisma.category.count({ where: { slug: 'other' } })).toBe(0);
  });

  it('reset 은 인증 테이블(세션)을 비워 이전 세션으로 me 가 401 이 된다', async () => {
    const session = await createTestSession(app);
    const before = await request(app.getHttpServer())
      .get(ME_PATH)
      .set('Cookie', `jb_at=${session.access}`);
    expect(before.status).toBe(OK);
    expect(await db.prisma.refreshToken.count()).toBe(1);

    await reset();

    expect(await db.prisma.refreshToken.count()).toBe(0);
    expect(await db.prisma.user.count()).toBe(0);
    const after = await request(app.getHttpServer())
      .get(ME_PATH)
      .set('Cookie', `jb_at=${session.access}`);
    expect(after.status).toBe(401);
  });

  it('reset 은 outbox(RevalidateEvent)와 JobState 도 비운다', async () => {
    await seedEvent(db.prisma);
    await db.prisma.jobState.create({ data: { key: 'scheduled_publish', value: new Date() } });

    await reset();

    expect(await db.prisma.revalidateEvent.count()).toBe(0);
    expect(await db.prisma.jobState.count()).toBe(0);
  });

  it('reset 은 마이그레이션 이력 테이블을 건드리지 않는다', async () => {
    const before = await db.prisma.$queryRaw<Array<{ n: bigint }>>`
      SELECT count(*) AS n FROM _prisma_migrations`;

    await reset();

    const after = await db.prisma.$queryRaw<Array<{ n: bigint }>>`
      SELECT count(*) AS n FROM _prisma_migrations`;
    expect(after[0]?.n).toBe(before[0]?.n);
    expect(Number(after[0]?.n)).toBeGreaterThan(0);
  });

  it('reset 후 jobs/run 은 200 이고 { scheduled, processed } 숫자 두 필드만 돌려준다', async () => {
    await reset();

    const response = await runJobs();

    expect(response.status).toBe(OK);
    expect(Object.keys(response.body as object).sort()).toEqual(['processed', 'scheduled']);
    expect(typeof response.body.scheduled).toBe('number');
    expect(typeof response.body.processed).toBe('number');
  });

  it('처리 대기 이벤트가 하나면 jobs/run 은 가짜 전송으로 보내고 processed 1 을 돌려준다', async () => {
    await reset();
    await seedEvent(db.prisma, { tags: ['posts'] });

    const response = await runJobs();

    expect(response.status).toBe(OK);
    expect(response.body.processed).toBe(1);
    expect(transport.sentTags()).toEqual(['posts']);
    const rows = await db.prisma.revalidateEvent.findMany();
    expect(rows.map((row) => row.status)).toEqual(['DONE']);
  });

  it('jobs/run 을 다시 불러도 이미 처리한 이벤트는 다시 보내지 않는다(processed 0)', async () => {
    await reset();
    await seedEvent(db.prisma);
    await runJobs();

    const second = await runJobs();

    expect(second.body.processed).toBe(0);
    expect(transport.calls).toHaveLength(1);
  });

  it('두 라우트는 OpenAPI 문서에 없다', () => {
    const paths = Object.keys(createApiDocument(app).paths);

    expect(paths.filter((path) => path.includes('test-support'))).toEqual([]);
  });
});

// ---------- 운영·개발에는 없다 ----------

type NodeEnvironment = 'development' | 'production';

describe.each(['production', 'development'] as const)(
  'TestSupportModule 은 NODE_ENV=%s 에 없다 (규약 1)',
  (nodeEnv: NodeEnvironment) => {
    let app: INestApplication;

    beforeAll(async () => {
      const env = withAuthEnv({
        NODE_ENV: nodeEnv,
        API_PORT: '4000',
        DATABASE_URL: buildUnreachableDatabaseUrl(),
        INTERNAL_API_KEY: TEST_INTERNAL_KEY,
      });
      app = await createApp(env, { logStream: discardLogs() });
      await app.init();
    }, APP_TIMEOUT_MS);

    afterAll(async () => {
      await app?.close();
    });

    it.each([RESET_PATH, JOBS_RUN_PATH])('POST %s 는 404 이다', async (path) => {
      const response = await request(app.getHttpServer())
        .post(path)
        .set(CSRF_HEADER, CSRF_VALUE)
        .send({});

      expect(response.status).toBe(NOT_FOUND);
    });
  },
);

describe('TestSupportModule 조건부 import (운영 빌드에 포함하지 않음)', () => {
  const SOURCE_ROOT = join(__dirname, '..', 'src');
  const SPEC_FILE = /\.(spec|unit\.test)\.ts$/;
  const STATIC_IMPORT = /^\s*(import|export)\s[^;]*?from\s+['"][^'"]*\/test-support\.module['"]/m;

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === 'generated' ? [] : sourceFiles(path);
      return entry.name.endsWith('.ts') && !SPEC_FILE.test(entry.name) ? [path] : [];
    });
  }

  it('test-support.module 을 어떤 소스도 정적으로 import 하지 않는다', () => {
    const importers = sourceFiles(SOURCE_ROOT).filter((file) =>
      STATIC_IMPORT.test(readFileSync(file, 'utf8')),
    );

    expect(importers.map((file) => relative(SOURCE_ROOT, file))).toEqual([]);
  });
});
