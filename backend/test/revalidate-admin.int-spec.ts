import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CSRF_HEADER, CSRF_VALUE } from './fixtures/auth-http';
import { createTestSession, withAccess, type IssuedSession } from './fixtures/auth-session';
import { expectErrorShape } from './fixtures/error-body';
import {
  ALL_TAGS,
  createRevalidateApp,
  eventById,
  FakeRevalidateTransport,
  loadServices,
  MS_PER_SECOND,
  seedEvent,
  sleep,
} from './fixtures/revalidate-app';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-04 캐시 갱신 관리 API (지시서 동작 규약 7, OpenAPI /api/admin/revalidate/*). 실제 PostgreSQL.

const OK = 200;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const NO_CONTENT = 204;
const ACCEPTED = 202;
const EVENTS_PATH = '/api/admin/revalidate/events';
const ALL_PATH = '/api/admin/revalidate/all';
const retryPath = (id: string) => `${EVENTS_PATH}/${id}/retry`;
const EVENT_KEYS = [
  'attempts',
  'createdAt',
  'id',
  'lastError',
  'nextAttemptAt',
  'processedAt',
  'reason',
  'status',
  'tags',
];
const LIST_KEYS = ['items', 'page', 'size', 'totalItems', 'totalPages'];
const ISO_8601_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const CLOCK_TOLERANCE_MS = 5 * MS_PER_SECOND;
// 신호로 즉시 처리가 시작돼도 읽기 시점에는 끝나지 않게 한다(규약 7의 신호는 테스트 환경 동작이 불명확하다).
const SLOW_SEND_MS = 400;

interface EventBody {
  id: string;
  tags: string[];
  reason: string;
  status: string;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string;
  createdAt: string;
  processedAt: string | null;
}
interface ListBody {
  items: EventBody[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

describe('캐시 갱신 관리 API (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  let transport: FakeRevalidateTransport;
  let admin: IssuedSession;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    transport = new FakeRevalidateTransport();
    app = await createRevalidateApp(db.databaseUrl, transport);
  });

  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    transport.reset();
    transport.delayMs = SLOW_SEND_MS;
    await resetDatabase(db.prisma);
    admin = await createTestSession(app);
  });

  afterEach(async () => {
    // 신호로 시작된 전송이 있으면 끝나기를 기다려 다음 테스트의 초기화와 겹치지 않게 한다.
    await sleep(SLOW_SEND_MS + 100);
  });

  const get = (path: string) => withAccess(request(app.getHttpServer()).get(path), admin.access);
  const post = (path: string) =>
    withAccess(request(app.getHttpServer()).post(path), admin.access).set(CSRF_HEADER, CSRF_VALUE);

  describe('GET /api/admin/revalidate/events', () => {
    it('id 내림차순으로 RevalidateEventDto 목록을 주고 BigInt id 는 문자열이다', async () => {
      const first = await seedEvent(db.prisma, {
        tags: ['posts'],
        status: 'DONE',
        processedAt: new Date(),
      });
      const second = await seedEvent(db.prisma, {
        tags: ['projects', 'profile'],
        reason: 'revalidate_all',
        status: 'FAILED',
        attempts: 5,
        lastError: 'web 응답 500',
      });

      const response = await get(EVENTS_PATH);

      expect(response.status).toBe(OK);
      const body = response.body as ListBody;
      expect(Object.keys(body).sort()).toEqual(LIST_KEYS);
      expect(body.items.map((item) => item.id)).toEqual([second, first]);
      const failed = body.items[0];
      expect(Object.keys(failed ?? {}).sort()).toEqual(EVENT_KEYS);
      expect(failed).toMatchObject({
        id: second,
        tags: ['projects', 'profile'],
        reason: 'revalidate_all',
        status: 'FAILED',
        attempts: 5,
        lastError: 'web 응답 500',
        processedAt: null,
      });
      expect(failed?.nextAttemptAt).toMatch(ISO_8601_UTC);
      expect(failed?.createdAt).toMatch(ISO_8601_UTC);
      expect(body.items[1]?.processedAt).toMatch(ISO_8601_UTC);
      expect(response.headers['cache-control']).toBe('private, no-store');
    });

    it('status 필터와 totalItems 는 상태별 개수를 준다 (관리 화면 배너는 FAILED 의 totalItems)', async () => {
      await seedEvent(db.prisma, { status: 'FAILED', attempts: 5 });
      await seedEvent(db.prisma, { status: 'FAILED', attempts: 5 });
      await seedEvent(db.prisma, { status: 'PENDING' });
      await seedEvent(db.prisma, { status: 'DONE', processedAt: new Date() });

      const failed = (await get(`${EVENTS_PATH}?status=FAILED`)).body as ListBody;
      const pending = (await get(`${EVENTS_PATH}?status=PENDING`)).body as ListBody;
      const all = (await get(EVENTS_PATH)).body as ListBody;

      expect(failed.totalItems).toBe(2);
      expect(failed.items.every((item) => item.status === 'FAILED')).toBe(true);
      expect(pending.totalItems).toBe(1);
      expect(all.totalItems).toBe(4);
    });

    it('FAILED 가 없으면 items 는 비고 totalItems 는 0이다', async () => {
      await seedEvent(db.prisma, { status: 'PENDING' });

      const body = (await get(`${EVENTS_PATH}?status=FAILED`)).body as ListBody;

      expect(body.items).toEqual([]);
      expect(body.totalItems).toBe(0);
    });

    it('page·size 로 나누고 기본 size 는 20 이다', async () => {
      for (let index = 0; index < 3; index += 1) await seedEvent(db.prisma);

      const secondPage = (await get(`${EVENTS_PATH}?page=2&size=2`)).body as ListBody;
      const defaults = (await get(EVENTS_PATH)).body as ListBody;

      expect(secondPage.items).toHaveLength(1);
      expect(secondPage.page).toBe(2);
      expect(secondPage.size).toBe(2);
      expect(secondPage.totalItems).toBe(3);
      expect(secondPage.totalPages).toBe(2);
      expect(defaults.size).toBe(20);
      expect(defaults.page).toBe(1);
    });

    it('status 가 허용 값이 아니면 400 이다', async () => {
      const response = await get(`${EVENTS_PATH}?status=UNKNOWN`);

      expect(response.status).toBe(BAD_REQUEST);
    });

    it('jb_at 쿠키가 없으면 401 이다', async () => {
      const response = await request(app.getHttpServer()).get(EVENTS_PATH);

      expect(response.status).toBe(UNAUTHORIZED);
    });
  });

  describe('POST /api/admin/revalidate/events/{id}/retry', () => {
    it('FAILED 이벤트를 PENDING·attempts 0·lastError null·nextAttemptAt 지금으로 되돌리고 204 를 준다', async () => {
      const id = await seedEvent(db.prisma, {
        status: 'FAILED',
        attempts: 5,
        lastError: 'web 응답 500',
        nextAttemptAt: new Date(Date.now() + 60 * MS_PER_SECOND),
      });
      const before = Date.now();

      const response = await post(retryPath(id));

      expect(response.status).toBe(NO_CONTENT);
      const row = await eventById(db.prisma, id);
      expect(row.status).toBe('PENDING');
      expect(row.attempts).toBe(0);
      expect(row.lastError).toBeNull();
      expect(Math.abs(row.nextAttemptAt.getTime() - before)).toBeLessThan(CLOCK_TOLERANCE_MS);
    });

    it('다시 PENDING 이 된 이벤트는 다음 처리에서 전송된다', async () => {
      const id = await seedEvent(db.prisma, {
        tags: ['post:retry-me'],
        status: 'FAILED',
        attempts: 5,
      });
      await post(retryPath(id)).expect(NO_CONTENT);
      // 신호로 이미 처리가 시작됐을 수 있으므로 끝나기를 기다린 뒤 남은 것을 처리한다.
      await sleep(SLOW_SEND_MS + 100);
      transport.delayMs = 0;

      await loadServices(app).worker.runOnce(new Date(Date.now() + MS_PER_SECOND));

      expect(transport.sentTags()).toContain('post:retry-me');
      expect((await eventById(db.prisma, id)).status).toBe('DONE');
    });

    it.each(['PENDING', 'DONE'] as const)(
      '%s 이벤트는 404 EVENT_NOT_FOUND 이고 바뀌지 않는다',
      async (status) => {
        const id = await seedEvent(db.prisma, {
          status,
          attempts: 2,
          lastError: '이전 오류',
          processedAt: status === 'DONE' ? new Date() : null,
          nextAttemptAt: new Date(Date.now() + 60 * MS_PER_SECOND),
        });

        const response = await post(retryPath(id));

        expect(response.status).toBe(NOT_FOUND);
        expectErrorShape(response.body, {
          statusCode: NOT_FOUND,
          code: 'EVENT_NOT_FOUND',
          path: retryPath(id),
        });
        const row = await eventById(db.prisma, id);
        expect(row.status).toBe(status);
        expect(row.attempts).toBe(2);
        expect(row.lastError).toBe('이전 오류');
      },
    );

    it('없는 id 는 404 EVENT_NOT_FOUND 다', async () => {
      const response = await post(retryPath('999999'));

      expect(response.status).toBe(NOT_FOUND);
      expectErrorShape(response.body, {
        statusCode: NOT_FOUND,
        code: 'EVENT_NOT_FOUND',
        path: retryPath('999999'),
      });
    });

    it('같은 FAILED 이벤트를 연달아 두 번 재시도하면 두 번째는 404 다', async () => {
      const id = await seedEvent(db.prisma, { status: 'FAILED', attempts: 5 });

      const responses = await Promise.all([post(retryPath(id)), post(retryPath(id))]);

      expect(responses.map((response) => response.status).sort()).toEqual([NO_CONTENT, NOT_FOUND]);
    });

    it('CSRF 헤더가 없으면 403 이고 이벤트는 그대로다', async () => {
      const id = await seedEvent(db.prisma, { status: 'FAILED', attempts: 5 });

      const response = await withAccess(
        request(app.getHttpServer()).post(retryPath(id)),
        admin.access,
      );

      expect(response.status).toBe(FORBIDDEN);
      expect((await eventById(db.prisma, id)).status).toBe('FAILED');
    });
  });

  describe('POST /api/admin/revalidate/all', () => {
    it('전체 태그 이벤트 1건(reason=revalidate_all)을 기록하고 202 를 준다', async () => {
      const response = await post(ALL_PATH);

      expect(response.status).toBe(ACCEPTED);
      const rows = await db.prisma.revalidateEvent.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.reason).toBe('revalidate_all');
      expect([...(rows[0]?.tags ?? [])].sort()).toEqual([...ALL_TAGS].sort());
    });

    it('CSRF 헤더가 없으면 403 이고 이벤트가 생기지 않는다', async () => {
      const response = await withAccess(request(app.getHttpServer()).post(ALL_PATH), admin.access);

      expect(response.status).toBe(FORBIDDEN);
      expect(await db.prisma.revalidateEvent.count()).toBe(0);
    });

    it('jb_at 쿠키가 없으면 401 이고 이벤트가 생기지 않는다', async () => {
      const response = await request(app.getHttpServer())
        .post(ALL_PATH)
        .set(CSRF_HEADER, CSRF_VALUE);

      expect(response.status).toBe(UNAUTHORIZED);
      expect(await db.prisma.revalidateEvent.count()).toBe(0);
    });
  });
});
