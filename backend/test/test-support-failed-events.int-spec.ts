import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApiDocument, createApp } from '../src/bootstrap';
import { withAuthEnv } from './fixtures/auth-env';
import { CSRF_HEADER, CSRF_VALUE, discardLogs } from './fixtures/auth-http';
import { createTestSession, withAccess, type IssuedSession } from './fixtures/auth-session';
import { buildUnreachableDatabaseUrl } from './fixtures/database-url';
import { TEST_INTERNAL_KEY } from './fixtures/internal-key';
import {
  createRevalidateApp,
  FakeRevalidateTransport,
  MAX_ATTEMPTS,
} from './fixtures/revalidate-app';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-13a 규약 5: 실패 배너 풀스택 시나리오를 위한 시험 경로 POST /api/test-support/revalidate/failed.
// 본문 { count?: 정수 1~20, 기본 1 } → 201 { ids: string[] }, 만든 이벤트는 FAILED(attempts=최대, lastError 있음, 태그 posts).
// NODE_ENV=test 에서만 있고 OpenAPI 에는 없다. reset 이 이 이벤트도 지운다.

const FAILED_PATH = '/api/test-support/revalidate/failed';
const RESET_PATH = '/api/test-support/reset';
const JOBS_RUN_PATH = '/api/test-support/jobs/run';
const EVENTS_PATH = '/api/admin/revalidate/events';
const APP_TIMEOUT_MS = 20_000;
const CREATED = 201;
const OK = 200;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const MIN_COUNT = 1;
const MAX_COUNT = 20;
const POSTS_TAG = 'posts';

describe('실패 이벤트 시험 경로 (NODE_ENV=test, 실제 PostgreSQL)', () => {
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

  const createFailed = (body?: object) => {
    const call = request(app.getHttpServer()).post(FAILED_PATH).set(CSRF_HEADER, CSRF_VALUE);
    return body === undefined ? call : call.send(body);
  };
  const reset = () => request(app.getHttpServer()).post(RESET_PATH).set(CSRF_HEADER, CSRF_VALUE);
  const runJobs = () =>
    request(app.getHttpServer()).post(JOBS_RUN_PATH).set(CSRF_HEADER, CSRF_VALUE);
  const eventCount = () => db.prisma.revalidateEvent.count();

  describe('개수', () => {
    it('count 3 이면 201 과 문자열 id 3개를 주고, DB 에 같은 id 의 FAILED 행이 3개 생긴다', async () => {
      const response = await createFailed({ count: 3 });

      expect(response.status).toBe(CREATED);
      const ids = (response.body as { ids: string[] }).ids;
      expect(ids).toHaveLength(3);
      expect(new Set(ids).size).toBe(3);
      for (const id of ids) expect(typeof id).toBe('string');
      const rows = await db.prisma.revalidateEvent.findMany({ orderBy: { id: 'asc' } });
      expect(rows.map((row) => row.id.toString())).toEqual(ids);
      expect(rows.every((row) => row.status === 'FAILED')).toBe(true);
    });

    it('본문이 없거나 count 가 없으면 1건을 만든다', async () => {
      const withoutBody = await createFailed();
      expect(withoutBody.status).toBe(CREATED);
      expect((withoutBody.body as { ids: string[] }).ids).toHaveLength(1);

      const emptyObject = await createFailed({});
      expect(emptyObject.status).toBe(CREATED);
      expect((emptyObject.body as { ids: string[] }).ids).toHaveLength(1);
      expect(await eventCount()).toBe(2);
    });

    it.each([MIN_COUNT, MAX_COUNT])('경계 count %i 는 그 개수만큼 만든다', async (count) => {
      const response = await createFailed({ count });

      expect(response.status).toBe(CREATED);
      expect((response.body as { ids: string[] }).ids).toHaveLength(count);
      expect(await eventCount()).toBe(count);
    });

    it('같은 요청을 다시 보내면 이어서 더 만든다(이전 이벤트를 지우지 않는다)', async () => {
      await createFailed({ count: 2 });
      await createFailed({ count: 3 });

      expect(await eventCount()).toBe(5);
    });
  });

  describe('범위 밖은 400 이고 이벤트를 만들지 않는다', () => {
    it.each([
      ['0', { count: 0 }],
      ['음수', { count: -1 }],
      [`최대(${MAX_COUNT}) 초과`, { count: MAX_COUNT + 1 }],
      ['소수', { count: 1.5 }],
      ['문자열', { count: '3' }],
      ['null', { count: null }],
      ['모르는 필드', { count: 1, extra: true }],
    ])('count %s', async (_label, body) => {
      const response = await createFailed(body);

      expect(response.status).toBe(BAD_REQUEST);
      expect(await eventCount()).toBe(0);
    });
  });

  describe('만든 이벤트의 모양', () => {
    it('FAILED·attempts 는 최대(5)·lastError 는 비어 있지 않은 짧은 문구·태그는 posts 하나다', async () => {
      await createFailed({ count: 2 });

      const rows = await db.prisma.revalidateEvent.findMany();
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.status).toBe('FAILED');
        expect(row.attempts).toBe(MAX_ATTEMPTS);
        expect(row.tags).toEqual([POSTS_TAG]);
        expect(typeof row.lastError).toBe('string');
        expect(row.lastError!.length).toBeGreaterThan(0);
        expect(row.lastError!.length).toBeLessThanOrEqual(500);
        expect(row.processedAt).toBeNull();
      }
    });

    it('jobs/run 은 FAILED 이벤트를 건드리지 않는다(processed 0, 전송 없음)', async () => {
      await createFailed({ count: 2 });

      const response = await runJobs();

      expect(response.status).toBe(OK);
      expect(response.body.processed).toBe(0);
      expect(transport.calls).toHaveLength(0);
      expect(await db.prisma.revalidateEvent.count({ where: { status: 'FAILED' } })).toBe(2);
    });
  });

  describe('관리 API 와 이어진다 (배너 시나리오의 바탕)', () => {
    let admin: IssuedSession;

    beforeEach(async () => {
      admin = await createTestSession(app);
    });

    it('GET events?status=FAILED 의 totalItems 가 만든 개수이고 id 가 응답 ids 와 같다', async () => {
      const created = await createFailed({ count: 2 });
      const ids = (created.body as { ids: string[] }).ids;

      const list = await withAccess(
        request(app.getHttpServer()).get(`${EVENTS_PATH}?status=FAILED`),
        admin.access,
      );

      expect(list.status).toBe(OK);
      expect(list.body.totalItems).toBe(2);
      expect((list.body.items as Array<{ id: string }>).map((item) => item.id).sort()).toEqual(
        [...ids].sort(),
      );
    });

    it('retry 하면 PENDING 이 되고 다음 처리에서 전송되어 DONE 이 된다', async () => {
      const created = await createFailed({ count: 1 });
      const [id] = (created.body as { ids: string[] }).ids;

      const retried = await withAccess(
        request(app.getHttpServer()).post(`${EVENTS_PATH}/${id}/retry`),
        admin.access,
      ).set(CSRF_HEADER, CSRF_VALUE);
      expect(retried.status).toBe(NO_CONTENT);
      expect((await db.prisma.revalidateEvent.findFirstOrThrow()).status).toBe('PENDING');

      await runJobs();

      expect((await db.prisma.revalidateEvent.findFirstOrThrow()).status).toBe('DONE');
      expect(transport.sentTags()).toEqual([POSTS_TAG]);
    });
  });

  describe('정리와 문서', () => {
    it('reset 은 이 경로로 만든 FAILED 이벤트도 지운다', async () => {
      await createFailed({ count: 4 });
      expect(await eventCount()).toBe(4);

      const response = await reset();

      expect(response.status).toBe(NO_CONTENT);
      expect(await eventCount()).toBe(0);
    });

    it('OpenAPI 문서에 없다', () => {
      const paths = Object.keys(createApiDocument(app).paths);

      expect(paths.filter((path) => path.includes('test-support'))).toEqual([]);
    });
  });
});

// ---------- 운영·개발에는 없다 ----------

describe.each(['production', 'development'] as const)(
  '실패 이벤트 시험 경로는 NODE_ENV=%s 에 없다 (모듈 미로드)',
  (nodeEnv) => {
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

    it('POST /api/test-support/revalidate/failed 는 404 이다', async () => {
      const response = await request(app.getHttpServer())
        .post(FAILED_PATH)
        .set(CSRF_HEADER, CSRF_VALUE)
        .send({ count: 2 });

      expect(response.status).toBe(NOT_FOUND);
    });
  },
);
