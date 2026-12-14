import { expectErrorShape } from './fixtures/error-body';
import { sleep } from './fixtures/revalidate-app';
import {
  type AdminDetail,
  createHarness,
  createViaApi,
  daysFromNow,
  eventsOf,
  type Harness,
  NOT_EXISTING_ID,
  postPath,
  seedDraftOf,
  seedPost,
  seedPublished,
  seedScheduled,
  sortedTags,
} from './fixtures/admin-posts-app';

// M3-07 규약 1·4·5: POST …/schedule 예약 시각 변경, 예약 발행 이벤트(#110). 실제 PostgreSQL.

const OK = 200;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const CONFLICT = 409;

describe('예약 시각 변경·예약 발행 이벤트 (실제 PostgreSQL)', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.reset();
  });

  const schedulePath = (id: number) => `${postPath(id)}/schedule`;
  const reschedule = (id: number, payload: Record<string, unknown>) =>
    h.post(schedulePath(id), payload);
  const stored = (id: number) => h.prisma.post.findUniqueOrThrow({ where: { id } });

  describe('예약 시각 변경 성공', () => {
    it('예약 글의 시각을 바꾸면 version+1, status 불변, 이벤트 posts·post:<slug>(schedule_changed)', async () => {
      const seeded = await seedScheduled(h.prisma, { slug: 'timed' });
      const next = daysFromNow(5);

      const response = await reschedule(seeded.id, {
        expectedVersion: 1,
        publishedAt: next.toISOString(),
      });

      expect(response.status).toBe(OK);
      const { post } = response.body as AdminDetail;
      expect(post).toMatchObject({ state: 'SCHEDULED', version: 2 });
      expect(new Date(post.publishedAt as string).getTime()).toBe(next.getTime());
      const row = await stored(seeded.id);
      expect(row.status).toBe('PUBLISHED');
      expect(row.publishedAt?.getTime()).toBe(next.getTime());
      expect(await eventsOf(h.prisma)).toEqual([
        {
          tags: sortedTags('posts', 'post:timed'),
          reason: 'schedule_changed',
          status: 'PENDING',
        },
      ]);
    });

    it('변경 뒤에도 공개 API 에는 보이지 않는다', async () => {
      const seeded = await seedScheduled(h.prisma, { slug: 'hidden' });

      await reschedule(seeded.id, {
        expectedVersion: 1,
        publishedAt: daysFromNow(9).toISOString(),
      });

      expect((await h.anonymous().get('/api/posts/hidden')).status).toBe(NOT_FOUND);
      expect((await h.internal('hidden')).status).toBe(NOT_FOUND);
    });

    it('작업본은 그대로 두고 이후 수정사항 발행은 409 DRAFT_BASE_OUTDATED 다', async () => {
      const seeded = await seedScheduled(h.prisma);
      const draft = await seedDraftOf(h.prisma, seeded.id, { baseVersion: 1 });

      const response = await reschedule(seeded.id, {
        expectedVersion: 1,
        publishedAt: daysFromNow(7).toISOString(),
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).draft).toMatchObject({ draftId: draft.id });
      const published = await h.post(`${postPath(seeded.id)}/draft/publish`, {
        draftId: draft.id,
        expectedVersion: 1,
      });
      expect(published.status).toBe(CONFLICT);
      expect(published.body.code).toBe('DRAFT_BASE_OUTDATED');
    });

    it('같은 시각을 보내면 version 검사만 하고 변경·이벤트가 없다', async () => {
      const when = daysFromNow(3);
      const seeded = await seedScheduled(h.prisma, { publishedAt: when });

      const response = await reschedule(seeded.id, {
        expectedVersion: 1,
        publishedAt: when.toISOString(),
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post.version).toBe(1);
      expect(await stored(seeded.id)).toMatchObject({ version: 1 });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });
  });

  describe('거부', () => {
    it('DRAFT 글은 409 POST_NOT_SCHEDULED 이고 latest 를 준다', async () => {
      const seeded = await seedPost(h.prisma);

      const response = await reschedule(seeded.id, {
        expectedVersion: 1,
        publishedAt: daysFromNow(2).toISOString(),
      });

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'POST_NOT_SCHEDULED',
        extraKeys: ['latest'],
        path: schedulePath(seeded.id),
      });
      expect((response.body.latest as AdminDetail).post).toMatchObject({ state: 'DRAFT' });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('이미 공개된 글은 409 POST_NOT_SCHEDULED 다', async () => {
      const seeded = await seedPublished(h.prisma);

      const response = await reschedule(seeded.id, {
        expectedVersion: 1,
        publishedAt: daysFromNow(2).toISOString(),
      });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('POST_NOT_SCHEDULED');
      expect((response.body.latest as AdminDetail).post).toMatchObject({ state: 'PUBLISHED' });
      expect(await stored(seeded.id)).toMatchObject({ version: 1 });
    });

    it('잠금을 기다리는 사이 예약 시각이 지나 공개된 글은 409 POST_NOT_SCHEDULED 다', async () => {
      const lockMs = 1_800;
      const scheduleInMs = 1_000;
      const seeded = await seedScheduled(h.prisma, {
        slug: 'turns-public',
        publishedAt: new Date(Date.now() + scheduleInMs),
      });
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let locked: () => void = () => undefined;
      const lockAcquired = new Promise<void>((resolve) => {
        locked = resolve;
      });
      const holder = h.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM posts WHERE id = ${seeded.id} FOR UPDATE`;
          locked();
          await released;
        },
        { timeout: lockMs * 5 },
      );
      await lockAcquired;

      const pending = reschedule(seeded.id, {
        expectedVersion: 1,
        publishedAt: daysFromNow(4).toISOString(),
      }).then((response) => response);
      await sleep(lockMs);
      release();
      await holder;
      const response = await pending;

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('POST_NOT_SCHEDULED');
      expect(await stored(seeded.id)).toMatchObject({ version: 1 });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('expectedVersion 이 다르면 409 VERSION_CONFLICT 와 latest 를 준다', async () => {
      const seeded = await seedScheduled(h.prisma, { version: 3 });

      const response = await reschedule(seeded.id, {
        expectedVersion: 1,
        publishedAt: daysFromNow(6).toISOString(),
      });

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'VERSION_CONFLICT',
        extraKeys: ['latest'],
        path: schedulePath(seeded.id),
      });
      expect((response.body.latest as AdminDetail).post.version).toBe(3);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('없는 글은 404 POST_NOT_FOUND 다', async () => {
      const response = await reschedule(NOT_EXISTING_ID, {
        expectedVersion: 1,
        publishedAt: daysFromNow(2).toISOString(),
      });

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('POST_NOT_FOUND');
    });

    it.each([
      ['과거', () => daysFromNow(-1).toISOString()],
      ['지금', () => new Date().toISOString()],
    ])('새 시각이 %s 이면 400 VALIDATION_FAILED 이고 그대로다', async (_name, makeValue) => {
      const seeded = await seedScheduled(h.prisma);

      const response = await reschedule(seeded.id, {
        expectedVersion: 1,
        publishedAt: makeValue(),
      });

      expect(response.status).toBe(BAD_REQUEST);
      expectErrorShape(response.body, {
        statusCode: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        path: schedulePath(seeded.id),
      });
      expect(await stored(seeded.id)).toMatchObject({ version: 1 });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it.each([
      ['publishedAt 누락', { expectedVersion: 1 }],
      ['expectedVersion 누락', { publishedAt: '2999-01-01T00:00:00.000Z' }],
      ['날짜 아님', { expectedVersion: 1, publishedAt: 'tomorrow' }],
    ])('요청 형식 오류(%s)는 400 VALIDATION_FAILED 다', async (_name, payload) => {
      const seeded = await seedScheduled(h.prisma);

      const response = await reschedule(seeded.id, payload);

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('형식 오류는 없는 글 판정보다 먼저(400)다', async () => {
      const response = await reschedule(NOT_EXISTING_ID, { expectedVersion: 1 });

      expect(response.status).toBe(BAD_REQUEST);
    });
  });

  describe('예약 발행 이벤트 (#110, 규약 5)', () => {
    it('예약 발행은 즉시 발행과 같이 이벤트 1건(post_published, posts·post:<slug>)을 남긴다', async () => {
      const created = await createViaApi(h, { title: 'Reserve Me' });

      const response = await h.post(`${postPath(created.post.id)}/publish`, {
        expectedVersion: 1,
        publishedAt: daysFromNow(3).toISOString(),
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post.state).toBe('SCHEDULED');
      expect(await eventsOf(h.prisma)).toEqual([
        {
          tags: sortedTags('posts', 'post:reserve-me'),
          reason: 'post_published',
          status: 'PENDING',
        },
      ]);
    });

    it('잠금을 기다리다 예약 시각 뒤에 커밋돼도 이벤트가 1건 남는다 (경계)', async () => {
      const lockMs = 1_800;
      const scheduleInMs = 1_000;
      const requestDelayMs = 200;
      const seeded = await seedPost(h.prisma, { slug: 'edge-publish' });
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let locked: () => void = () => undefined;
      const lockAcquired = new Promise<void>((resolve) => {
        locked = resolve;
      });
      const holder = h.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM posts WHERE id = ${seeded.id} FOR UPDATE`;
          locked();
          await released;
        },
        { timeout: lockMs * 5 },
      );
      await lockAcquired;

      const publishAt = new Date(Date.now() + scheduleInMs);
      const pending = h
        .post(`${postPath(seeded.id)}/publish`, {
          expectedVersion: 1,
          publishedAt: publishAt.toISOString(),
        })
        .then((response) => response);
      await sleep(requestDelayMs);
      await sleep(lockMs - requestDelayMs);
      expect(Date.now()).toBeGreaterThan(publishAt.getTime());
      release();
      await holder;
      const response = await pending;

      expect(response.status).toBe(OK);
      expect(await eventsOf(h.prisma)).toEqual([
        {
          tags: sortedTags('posts', 'post:edge-publish'),
          reason: 'post_published',
          status: 'PENDING',
        },
      ]);
    });
  });
});
