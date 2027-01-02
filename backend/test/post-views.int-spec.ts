import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../src/generated/prisma/client';
import { PostViewsService } from '../src/modules/reactions/post-views.service';
import { ViewLogCleanup } from '../src/modules/reactions/view-log-cleanup.job';
import {
  daysFromNow,
  type PostSeed,
  seedPost,
  seedPublished as seedPublishedPost,
} from './fixtures/admin-posts-app';
import {
  CSRF_HEADER,
  CSRF_VALUE,
  createLogCollector,
  nextClientIp,
  waitForLog,
} from './fixtures/auth-http';
import { createTestSession, withAccess } from './fixtures/auth-session';
import { expectErrorShape } from './fixtures/error-body';
import { createOldSlug } from './fixtures/public-read-data';
import {
  BROWSER_USER_AGENT,
  createReactionsApp,
  recordView,
  viewsPath,
  viewStateOf,
} from './fixtures/reactions-app';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M6-01: 조회 기록 API (백엔드 §5.2). 실제 PostgreSQL. 결과는 응답과 DB로 확인한다.

const NO_CONTENT = 204;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const TOO_MANY_REQUESTS = 429;
const VIEW_LIMIT_PER_MINUTE = 30;
const PRIVATE_NO_STORE = 'private, no-store';
// 한국 시간 2027-01-03 낮과, 자정을 사이에 둔 두 시각.
const NOON = new Date('2027-01-03T03:00:00Z');
const BEFORE_MIDNIGHT = new Date('2027-01-03T14:59:59Z');
const AFTER_MIDNIGHT = new Date('2027-01-03T15:00:00Z');
// 위의 고정 시각들보다 먼저 공개된 글이어야 한다.
const PUBLISHED_AT = new Date('2026-12-01T00:00:00Z');
const EMPTY_STATE = { viewCount: 0, logs: 0, daily: {} };

const seedPublished = (prisma: PrismaClient, seed: PostSeed = {}) =>
  seedPublishedPost(prisma, { publishedAt: PUBLISHED_AT, ...seed });

describe('조회 기록 API (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  let views: PostViewsService;
  let cleanup: ViewLogCleanup;
  const logs = createLogCollector();

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    app = await createReactionsApp(db.databaseUrl, { logStream: logs.stream });
    views = app.get(PostViewsService);
    cleanup = app.get(ViewLogCleanup);
  });
  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });
  beforeEach(async () => {
    await resetDatabase(db.prisma);
  });

  const visitor = (ip = nextClientIp()) => ({ ip, userAgent: BROWSER_USER_AGENT });

  describe('하루 1회 (규약 7)', () => {
    it('처음 보면 204 이고 누적값·기록·날짜별 집계가 1씩 는다', async () => {
      const post = await seedPublished(db.prisma);

      const response = await recordView(app, post.slug, visitor());

      expect(response.status).toBe(NO_CONTENT);
      expect(response.headers['cache-control']).toBe(PRIVATE_NO_STORE);
      expect(response.headers['set-cookie']).toBeUndefined();
      const state = await viewStateOf(db.prisma, post.id);
      expect({ viewCount: state.viewCount, logs: state.logs }).toEqual({ viewCount: 1, logs: 1 });
      expect(Object.values(state.daily)).toEqual([1]);
    });

    it('같은 방문자가 다시 봐도 1회다', async () => {
      const post = await seedPublished(db.prisma);
      const same = visitor();

      await recordView(app, post.slug, same);
      const again = await recordView(app, post.slug, same);

      expect(again.status).toBe(NO_CONTENT);
      expect((await viewStateOf(db.prisma, post.id)).viewCount).toBe(1);
    });

    it('IP 나 User-Agent 가 다르면 따로 센다', async () => {
      const post = await seedPublished(db.prisma);
      const first = visitor();

      await views.record(post.slug, first, NOON);
      await views.record(post.slug, { ...first, userAgent: 'Other Browser' }, NOON);
      await views.record(post.slug, visitor(), NOON);

      expect(await viewStateOf(db.prisma, post.id)).toEqual({
        viewCount: 3,
        logs: 3,
        daily: { '2027-01-03': 3 },
      });
    });

    it('같은 방문자라도 글마다 따로 센다', async () => {
      const first = await seedPublished(db.prisma);
      const second = await seedPublished(db.prisma);
      const same = visitor();

      await views.record(first.slug, same, NOON);
      await views.record(second.slug, same, NOON);

      expect((await viewStateOf(db.prisma, first.id)).viewCount).toBe(1);
      expect((await viewStateOf(db.prisma, second.id)).viewCount).toBe(1);
    });

    it('한국 시간 0시가 지나면 다시 1회를 센다', async () => {
      const post = await seedPublished(db.prisma);
      const same = visitor();

      await views.record(post.slug, same, NOON);
      await views.record(post.slug, same, BEFORE_MIDNIGHT);
      await views.record(post.slug, same, AFTER_MIDNIGHT);

      expect(await viewStateOf(db.prisma, post.id)).toEqual({
        viewCount: 2,
        logs: 2,
        daily: { '2027-01-03': 1, '2027-01-04': 1 },
      });
    });
  });

  describe('글에 주는 영향 (규약 8)', () => {
    it('updatedAt·version 을 바꾸지 않고 캐시 갱신 이벤트를 만들지 않는다', async () => {
      const post = await seedPublished(db.prisma);

      await recordView(app, post.slug, visitor());

      const after = await db.prisma.post.findUniqueOrThrow({ where: { id: post.id } });
      expect(after.viewCount).toBe(1);
      expect(after.updatedAt).toEqual(post.updatedAt);
      expect(after.version).toBe(post.version);
      expect(await db.prisma.revalidateEvent.count()).toBe(0);
    });
  });

  describe('공개되지 않은 글은 404 (규약 5)', () => {
    async function expectPostNotFound(slug: string): Promise<void> {
      const response = await recordView(app, slug, visitor());

      expect(response.status).toBe(NOT_FOUND);
      expectErrorShape(response.body, {
        statusCode: NOT_FOUND,
        code: 'POST_NOT_FOUND',
        path: viewsPath(slug),
      });
      expect(response.headers['cache-control']).toBe(PRIVATE_NO_STORE);
      expect(await db.prisma.postViewLog.count()).toBe(0);
      expect(await db.prisma.postViewDaily.count()).toBe(0);
    }

    it('없는 글', () => expectPostNotFound('no-such-post'));

    it('초안', async () => {
      const post = await seedPost(db.prisma, { status: 'DRAFT' });
      await expectPostNotFound(post.slug);
    });

    it('예약 글', async () => {
      const post = await seedPublished(db.prisma, { publishedAt: daysFromNow(1) });
      await expectPostNotFound(post.slug);
    });

    it('비활성 카테고리의 글', async () => {
      const category = await db.prisma.category.create({
        data: { name: '숨김', slug: 'hidden', isActive: false },
      });
      const post = await seedPublished(db.prisma, { categoryId: category.id });
      await expectPostNotFound(post.slug);
    });

    it('이전 slug', async () => {
      const post = await seedPublished(db.prisma);
      await createOldSlug(db.prisma, 'old-slug', post.id);
      await expectPostNotFound('old-slug');
    });
  });

  describe('세지 않는 방문 (규약 6)', () => {
    it('봇은 204 이지만 기록하지 않는다', async () => {
      const post = await seedPublished(db.prisma);

      const response = await recordView(app, post.slug, {
        ip: nextClientIp(),
        userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)',
      });

      expect(response.status).toBe(NO_CONTENT);
      expect(await viewStateOf(db.prisma, post.id)).toEqual(EMPTY_STATE);
    });

    it('로그인한 관리자는 204 이지만 기록하지 않는다', async () => {
      const post = await seedPublished(db.prisma);
      const admin = await createTestSession(app);

      const response = await withAccess(recordView(app, post.slug, visitor()), admin.access);

      expect(response.status).toBe(NO_CONTENT);
      expect(await viewStateOf(db.prisma, post.id)).toEqual(EMPTY_STATE);
    });

    it('유효하지 않은 로그인 쿠키는 일반 방문자로 센다', async () => {
      const post = await seedPublished(db.prisma);

      const response = await withAccess(recordView(app, post.slug, visitor()), 'not-a-token');

      expect(response.status).toBe(NO_CONTENT);
      expect((await viewStateOf(db.prisma, post.id)).viewCount).toBe(1);
    });
  });

  describe('거부 (규약 4)', () => {
    it('CSRF 헤더가 없으면 403 이고 기록하지 않는다', async () => {
      const post = await seedPublished(db.prisma);

      const response = await request(app.getHttpServer()).post(viewsPath(post.slug));

      expect(response.status).toBe(FORBIDDEN);
      expectErrorShape(response.body, {
        statusCode: FORBIDDEN,
        code: 'CSRF_REQUIRED',
        path: viewsPath(post.slug),
      });
      expect(await viewStateOf(db.prisma, post.id)).toEqual(EMPTY_STATE);
    });

    it('같은 IP 의 31번째 요청은 429 이고, 다른 IP 는 영향이 없다', async () => {
      const post = await seedPublished(db.prisma);
      const ip = nextClientIp('203.0.113');

      for (let count = 0; count < VIEW_LIMIT_PER_MINUTE; count += 1) {
        expect((await recordView(app, post.slug, visitor(ip))).status).toBe(NO_CONTENT);
      }
      const limited = await recordView(app, post.slug, visitor(ip));

      expect(limited.status).toBe(TOO_MANY_REQUESTS);
      expectErrorShape(limited.body, {
        statusCode: TOO_MANY_REQUESTS,
        code: 'TOO_MANY_REQUESTS',
        path: viewsPath(post.slug),
      });
      expect((await recordView(app, post.slug, visitor())).status).toBe(NO_CONTENT);
    });
  });

  describe('동시 요청 (규약 7)', () => {
    const CONCURRENT = 10;

    it('같은 방문자가 동시에 보내도 1회다', async () => {
      const post = await seedPublished(db.prisma);
      const same = visitor();

      await Promise.all(
        Array.from({ length: CONCURRENT }, () => views.record(post.slug, same, NOON)),
      );

      expect(await viewStateOf(db.prisma, post.id)).toEqual({
        viewCount: 1,
        logs: 1,
        daily: { '2027-01-03': 1 },
      });
    });

    it('서로 다른 방문자가 동시에 봐도 빠짐없이 센다', async () => {
      const post = await seedPublished(db.prisma);
      const visitors = Array.from({ length: CONCURRENT }, () => visitor());

      await Promise.all(visitors.map((each) => views.record(post.slug, each, NOON)));

      expect(await viewStateOf(db.prisma, post.id)).toEqual({
        viewCount: CONCURRENT,
        logs: CONCURRENT,
        daily: { '2027-01-03': CONCURRENT },
      });
    });

    it('글 삭제와 겹치면 204 나 404 이고 500 은 없다', async () => {
      const post = await seedPublished(db.prisma);

      const [, ...responses] = await Promise.all([
        db.prisma.post.delete({ where: { id: post.id } }),
        ...Array.from({ length: CONCURRENT }, () => recordView(app, post.slug, visitor())),
      ]);

      for (const response of responses) expect([NO_CONTENT, NOT_FOUND]).toContain(response.status);
      expect(await db.prisma.postViewLog.count()).toBe(0);
      expect(await db.prisma.postViewDaily.count()).toBe(0);
    });
  });

  describe('지난 기록 정리 (규약 11)', () => {
    it('한국 시간 어제보다 오래된 기록만 지우고 누적값과 집계는 그대로다', async () => {
      const post = await seedPublished(db.prisma);
      const same = visitor();
      const days = ['2027-01-01', '2027-01-02', '2027-01-03'];
      for (const day of days) {
        await views.record(post.slug, same, new Date(`${day}T03:00:00Z`));
      }

      const result = await cleanup.runOnce(NOON);

      expect(result).toEqual({ deleted: 1 });
      const left = await db.prisma.postViewLog.findMany({ orderBy: { viewedOn: 'asc' } });
      expect(left.map((row) => row.viewedOn.toISOString().slice(0, 10))).toEqual(days.slice(1));
      expect(await viewStateOf(db.prisma, post.id)).toEqual({
        viewCount: 3,
        logs: 2,
        daily: { '2027-01-01': 1, '2027-01-02': 1, '2027-01-03': 1 },
      });
    });
  });

  describe('IP 원문을 남기지 않는다 (규약 9)', () => {
    const IP_HEADERS = ['X-Forwarded-For', 'X-Real-IP', 'CF-Connecting-IP', 'Forwarded'];

    it('DB 와 접근 로그에 IP 가 없다', async () => {
      const post = await seedPublished(db.prisma);
      const ip = '192.0.2.77';
      const marker = 'view-log-privacy-marker';
      const call = recordView(app, post.slug, visitor(ip)).set('X-Request-Id', marker);
      for (const header of IP_HEADERS) call.set(header, ip);

      expect((await call).status).toBe(NO_CONTENT);

      const output = await waitForLog(logs.output, marker);
      expect(output).toContain(marker);
      expect(output).not.toContain(ip);
      expect(JSON.stringify(await db.prisma.postViewLog.findMany())).not.toContain(ip);
    });
  });
});

describe('조회 기록 API: 스위치가 꺼졌을 때 (규약 3)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    app = await createReactionsApp(db.databaseUrl, {
      env: { FEATURE_REACTIONS: 'false', VISITOR_HASH_SALT: undefined },
    });
    await resetDatabase(db.prisma);
  });
  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  it.each([
    ['CSRF 헤더가 있어도', { [CSRF_HEADER]: CSRF_VALUE }],
    ['CSRF 헤더가 없어도', {}],
  ])('%s 없는 경로와 같은 404 이고 기록하지 않는다', async (_name, headers) => {
    const post = await seedPublished(db.prisma);
    const server = app.getHttpServer();

    const response = await request(server).post(viewsPath(post.slug)).set(headers);
    const unknown = await request(server).post(`/api/posts/${post.slug}/no-such`).set(headers);

    expect(response.status).toBe(NOT_FOUND);
    expectErrorShape(response.body, {
      statusCode: NOT_FOUND,
      code: unknown.body.code,
      path: viewsPath(post.slug),
    });
    expect(response.body.message).toBe(unknown.body.message.replace('no-such', 'views'));
    expect(response.headers['cache-control']).toBe(unknown.headers['cache-control']);
    expect(await viewStateOf(db.prisma, post.id)).toEqual(EMPTY_STATE);
  });
});
