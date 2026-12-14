import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CSRF_HEADER, CSRF_VALUE } from './fixtures/auth-http';
import { createTestSession, withAccess, type IssuedSession } from './fixtures/auth-session';
import { seedPublished } from './fixtures/admin-posts-app';
import { deletePath, insertCategory, REASON_CATEGORY_DELETED } from './fixtures/admin-categories';
import {
  BACKOFF_MS,
  BATCH_LIMIT,
  createRevalidateApp,
  eventById,
  FakeRevalidateTransport,
  loadServices,
  MAX_ATTEMPTS,
  seedEvent,
  type RevalidateServices,
} from './fixtures/revalidate-app';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-17 Codex r1 지적 1: 재검증 수신 API(frontend/src/app/internal/revalidate/route.ts)는 한 요청에 태그를
// MAX_TAGS(50)개까지만 받는다. 작업자는 배치의 태그(중복 제거)를 이 한도 이하 묶음으로 나눠 차례로 보내고,
// 모든 묶음이 성공해야 DONE 으로 바꾼다. 한 묶음이라도 실패하면 배치 전체를 기존 실패 처리로 넘기고 남은 묶음은 보내지 않는다.
// 프론트와 백엔드는 코드를 공유하지 않으므로(D25) 수신 한도를 여기 이름 있는 상수로 따로 적는다.

/** 수신 API 의 MAX_TAGS 와 같은 값. 바뀌면 양쪽을 함께 바꾼다. */
const RECEIVER_MAX_TAGS_PER_REQUEST = 50;
const NO_CONTENT = 204;

/** n번째 호출(1부터)에서만 실패하는 가짜 전송. 앞선 묶음은 성공시키고 특정 묶음만 실패시킬 때 쓴다. */
class FailOnCallTransport extends FakeRevalidateTransport {
  failOnCall: number | null = null;

  override async send(tags: string[]): Promise<void> {
    await super.send(tags);
    if (this.calls.length === this.failOnCall) throw new Error('web 응답 500 (묶음 실패)');
  }

  override reset(): void {
    super.reset();
    this.failOnCall = null;
  }
}

const tagsOf = (count: number, prefix = 'post:split'): string[] =>
  Array.from({ length: count }, (_, index) => `${prefix}-${index}`);

const expectedRequestCount = (uniqueTags: number): number =>
  Math.ceil(uniqueTags / RECEIVER_MAX_TAGS_PER_REQUEST);

/** 모든 요청이 1~한도개이고, 보낸 태그가 겹치지 않으며, 합집합이 기대 집합과 같은지. */
function expectChunkedSend(calls: string[][], expected: string[]): void {
  for (const [index, call] of calls.entries()) {
    expect({
      index,
      size: call.length,
      withinLimit: call.length <= RECEIVER_MAX_TAGS_PER_REQUEST,
    }).toEqual({ index, size: call.length, withinLimit: true });
    expect(call.length).toBeGreaterThanOrEqual(1);
  }
  const sent = calls.flat();
  expect(new Set(sent).size).toBe(sent.length);
  expect([...sent].sort()).toEqual([...new Set(expected)].sort());
}

describe('캐시 갱신 작업자: 수신 한도 이하 묶음으로 나눠 전송 (M3-17 Codex r1 #1, 실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  let transport: FailOnCallTransport;
  let services: RevalidateServices;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    transport = new FailOnCallTransport();
    app = await createRevalidateApp(db.databaseUrl, transport);
    services = loadServices(app);
  });

  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    transport.reset();
    await resetDatabase(db.prisma);
  });

  describe('한 이벤트의 태그 수 경계', () => {
    const LIMIT = RECEIVER_MAX_TAGS_PER_REQUEST;

    it.each([
      ['한도 - 1', LIMIT - 1],
      ['한도', LIMIT],
      ['한도 + 1', LIMIT + 1],
      ['한도 x 2 + 1', LIMIT * 2 + 1],
    ])(
      '태그 %s(%i개)는 요청마다 한도 이하로 나눠 모두 보내고 DONE 이 된다',
      async (_label, count) => {
        const tags = tagsOf(count);
        const id = await seedEvent(db.prisma, { tags });
        const now = new Date();

        const result = await services.worker.runOnce(now);

        expect(result.processed).toBe(1);
        expect(transport.calls).toHaveLength(expectedRequestCount(count));
        expectChunkedSend(transport.calls, tags);
        const row = await eventById(db.prisma, id);
        expect(row.status).toBe('DONE');
        expect(row.processedAt?.getTime()).toBe(now.getTime());
      },
    );
  });

  describe('여러 이벤트의 태그 합산', () => {
    it('배치의 태그 합(중복 제거)이 한도를 넘으면 나눠 보내고 배치의 모든 이벤트가 DONE 이 된다', async () => {
      // 이벤트마다 공통 'posts' + 고유 태그 3개 → 고유 태그 1 + 3 x BATCH_LIMIT 개(한도 초과).
      const perEvent = 3;
      const ids: string[] = [];
      const expected = ['posts'];
      for (let event = 0; event < BATCH_LIMIT; event += 1) {
        const own = tagsOf(perEvent, `post:e${event}`);
        expected.push(...own);
        ids.push(await seedEvent(db.prisma, { tags: ['posts', ...own] }));
      }
      expect(expected.length).toBeGreaterThan(RECEIVER_MAX_TAGS_PER_REQUEST);

      const result = await services.worker.runOnce();

      expect(result.processed).toBe(BATCH_LIMIT);
      expect(transport.calls).toHaveLength(expectedRequestCount(expected.length));
      expectChunkedSend(transport.calls, expected);
      for (const id of ids) expect((await eventById(db.prisma, id)).status).toBe('DONE');
    });

    it('이벤트별 태그 수의 단순 합은 한도를 넘어도 중복을 빼면 한도 이하이면 한 번에 보낸다', async () => {
      // 두 이벤트가 같은 태그 한도개를 가진다 → 단순 합은 한도 x 2, 고유 태그는 한도개.
      const shared = tagsOf(RECEIVER_MAX_TAGS_PER_REQUEST);
      const ids = [
        await seedEvent(db.prisma, { tags: shared }),
        await seedEvent(db.prisma, { tags: [...shared].reverse() }),
      ];

      await services.worker.runOnce();

      expect(transport.calls).toHaveLength(1);
      expectChunkedSend(transport.calls, shared);
      for (const id of ids) expect((await eventById(db.prisma, id)).status).toBe('DONE');
    });
  });

  describe('묶음 하나가 실패하면 배치 전체가 실패 처리된다', () => {
    // 3묶음이 필요한 태그 수. 두 번째 묶음이 실패하면 세 번째는 보내지 않아야 한다.
    const THREE_CHUNKS = RECEIVER_MAX_TAGS_PER_REQUEST * 2 + 1;

    it('두 번째 묶음이 실패하면 DONE 이 아니고 attempts+1·백오프 재시도로 PENDING, 남은 묶음은 보내지 않는다', async () => {
      const tags = tagsOf(THREE_CHUNKS);
      const id = await seedEvent(db.prisma, { tags });
      const other = await seedEvent(db.prisma, { tags: ['posts'] });
      transport.failOnCall = 2;
      const now = new Date();

      await services.worker.runOnce(now);

      expect(transport.calls).toHaveLength(2);
      for (const call of transport.calls) {
        expect(call.length).toBeLessThanOrEqual(RECEIVER_MAX_TAGS_PER_REQUEST);
      }
      for (const eventId of [id, other]) {
        const row = await eventById(db.prisma, eventId);
        expect(row.status).toBe('PENDING');
        expect(row.attempts).toBe(1);
        expect(row.processedAt).toBeNull();
        expect(row.lastError).not.toBeNull();
        expect(row.nextAttemptAt.getTime()).toBe(now.getTime() + BACKOFF_MS[0]!);
      }
    });

    it('묶음 실패 뒤 전송이 살아나면 다음 시도에서 모든 묶음을 다시 보내고 DONE 이 된다', async () => {
      const tags = tagsOf(THREE_CHUNKS);
      const id = await seedEvent(db.prisma, { tags });
      transport.failOnCall = 2;
      const now = new Date();
      await services.worker.runOnce(now);
      transport.reset();

      const retryAt = new Date(now.getTime() + BACKOFF_MS[0]!);
      const result = await services.worker.runOnce(retryAt);

      expect(result.processed).toBe(1);
      expect(transport.calls).toHaveLength(expectedRequestCount(THREE_CHUNKS));
      expectChunkedSend(transport.calls, tags);
      const row = await eventById(db.prisma, id);
      expect(row.status).toBe('DONE');
      expect(row.processedAt?.getTime()).toBe(retryAt.getTime());
    });

    it('마지막 시도에서 두 번째 묶음이 실패하면 FAILED 가 된다', async () => {
      const id = await seedEvent(db.prisma, {
        tags: tagsOf(THREE_CHUNKS),
        attempts: MAX_ATTEMPTS - 1,
      });
      transport.failOnCall = 2;

      await services.worker.runOnce();

      const row = await eventById(db.prisma, id);
      expect(row.status).toBe('FAILED');
      expect(row.attempts).toBe(MAX_ATTEMPTS);
      expect(row.processedAt).toBeNull();
      expect(transport.calls).toHaveLength(2);
    });
  });

  describe('카테고리 DELETE_POSTS 통합 흐름 (규약 13)', () => {
    let admin: IssuedSession;

    beforeEach(async () => {
      admin = await createTestSession(app);
    });

    // 태그 = 'posts' 1개 + 지운 PUBLISHED 글의 post:<slug>. 한도 - 1 개 글이면 태그가 정확히 한도다.
    // Codex r2: 태그가 한도를 넘으면 outbox 가 같은 reason 의 이벤트 여러 건(건마다 한도 이하)으로 나눠 저장한다.
    it.each([
      ['한도 - 1', RECEIVER_MAX_TAGS_PER_REQUEST - 1, 1],
      ['한도', RECEIVER_MAX_TAGS_PER_REQUEST, 2],
    ])(
      'PUBLISHED 글 %s(%i개)를 지우면 같은 reason 이벤트 %i건(합집합 동일)이 생기고 처리 뒤 모두 DONE, 요청마다 태그가 한도 이하다',
      async (_label, postCount, expectedEvents) => {
        const category = await insertCategory(db.prisma, { name: '대량', slug: 'bulk' });
        const slugs: string[] = [];
        for (let index = 0; index < postCount; index += 1) {
          const slug = `bulk-post-${index}`;
          slugs.push(slug);
          await seedPublished(db.prisma, { slug, categoryId: category.id });
        }

        const response = await withAccess(
          request(app.getHttpServer()).delete(
            deletePath(category.id, { postAction: 'DELETE_POSTS', expectedPostCount: postCount }),
          ),
          admin.access,
        ).set(CSRF_HEADER, CSRF_VALUE);
        expect(response.status).toBe(NO_CONTENT);

        const events = await db.prisma.revalidateEvent.findMany({ orderBy: { id: 'asc' } });
        expect(events).toHaveLength(expectedEvents);
        const expectedTags = ['posts', ...slugs.map((slug) => `post:${slug}`)];
        for (const event of events) {
          expect(event.reason).toBe(REASON_CATEGORY_DELETED);
          expect(event.tags.length).toBeLessThanOrEqual(RECEIVER_MAX_TAGS_PER_REQUEST);
        }
        const union = new Set(events.flatMap((event) => event.tags));
        expect([...union].sort()).toEqual([...expectedTags].sort());

        const result = await services.worker.runOnce();

        expect(result.processed).toBe(expectedEvents);
        expect(transport.calls).toHaveLength(expectedRequestCount(expectedTags.length));
        expectChunkedSend(transport.calls, expectedTags);
        for (const event of events) {
          const row = await eventById(db.prisma, event.id.toString());
          expect(row.status).toBe('DONE');
          expect(row.attempts).toBe(0);
        }
      },
    );
  });
});
