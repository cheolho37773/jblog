import { expectErrorShape } from './fixtures/error-body';
import {
  type AdminDetail,
  createHarness,
  eventsOf,
  type Harness,
  NOT_EXISTING_ID,
  postPath,
  seedDraftOf,
  seedPost,
  seedPublished,
  seedScheduled,
} from './fixtures/admin-posts-app';

// M3-07 규약 1·2: PATCH …/featured 즉시 반영. 실제 PostgreSQL.

const OK = 200;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const CONFLICT = 409;

describe('Featured 즉시 반영 (실제 PostgreSQL)', () => {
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

  const featuredPath = (id: number) => `${postPath(id)}/featured`;
  const setFeatured = (id: number, payload: Record<string, unknown>) =>
    h.patch(featuredPath(id), payload);
  const stored = (id: number) => h.prisma.post.findUniqueOrThrow({ where: { id } });
  const featuredEvent = { tags: ['posts'], reason: 'featured_changed', status: 'PENDING' };

  describe('성공', () => {
    it('발행 글의 Featured 를 켜면 version+1 과 이벤트 posts(featured_changed)를 남긴다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'star' });

      const response = await setFeatured(seeded.id, { expectedVersion: 1, isFeatured: true });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post).toMatchObject({
        isFeatured: true,
        version: 2,
        state: 'PUBLISHED',
      });
      expect(await stored(seeded.id)).toMatchObject({ isFeatured: true, version: 2 });
      expect(await eventsOf(h.prisma)).toEqual([featuredEvent]);
    });

    it('예약 글도 Featured 를 켤 수 있다', async () => {
      const seeded = await seedScheduled(h.prisma);

      const response = await setFeatured(seeded.id, { expectedVersion: 1, isFeatured: true });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post).toMatchObject({
        isFeatured: true,
        version: 2,
        state: 'SCHEDULED',
      });
      expect(await eventsOf(h.prisma)).toEqual([featuredEvent]);
    });

    it('Featured 를 끄면 version+1 과 이벤트를 남긴다', async () => {
      const seeded = await seedPublished(h.prisma, { isFeatured: true });

      const response = await setFeatured(seeded.id, { expectedVersion: 1, isFeatured: false });

      expect(response.status).toBe(OK);
      expect(await stored(seeded.id)).toMatchObject({ isFeatured: false, version: 2 });
      expect(await eventsOf(h.prisma)).toEqual([featuredEvent]);
    });

    it('켜면 다른 공개 글의 Featured 를 해제하고 그 글 version+1 을 올린다', async () => {
      const previous = await seedPublished(h.prisma, { isFeatured: true });
      const seeded = await seedPublished(h.prisma);

      const response = await setFeatured(seeded.id, { expectedVersion: 1, isFeatured: true });

      expect(response.status).toBe(OK);
      expect(await stored(previous.id)).toMatchObject({ isFeatured: false, version: 2 });
      expect(await stored(seeded.id)).toMatchObject({ isFeatured: true, version: 2 });
      expect(await h.prisma.post.count({ where: { isFeatured: true } })).toBe(1);
      const events = await eventsOf(h.prisma);
      expect(events.length).toBeGreaterThanOrEqual(1);
      expect(events.every((event) => event.reason === 'featured_changed')).toBe(true);
    });

    it('켜면 DRAFT 글의 Featured 는 version·이벤트 없이 해제한다', async () => {
      const previous = await seedPost(h.prisma, { isFeatured: true });
      const seeded = await seedPublished(h.prisma);

      await setFeatured(seeded.id, { expectedVersion: 1, isFeatured: true });

      expect(await stored(previous.id)).toMatchObject({ isFeatured: false, version: 1 });
      expect(await eventsOf(h.prisma)).toEqual([featuredEvent]);
    });

    it.each([true, false])(
      '이미 isFeatured=%s 인 글에 같은 값을 보내면 변경도 이벤트도 없다',
      async (value) => {
        const seeded = await seedPublished(h.prisma, { isFeatured: value });

        const response = await setFeatured(seeded.id, { expectedVersion: 1, isFeatured: value });

        expect(response.status).toBe(OK);
        expect((response.body as AdminDetail).post).toMatchObject({
          isFeatured: value,
          version: 1,
        });
        expect(await stored(seeded.id)).toMatchObject({ isFeatured: value, version: 1 });
        expect(await eventsOf(h.prisma)).toEqual([]);
      },
    );

    it('같은 값이어도 expectedVersion 이 다르면 409 VERSION_CONFLICT 다', async () => {
      const seeded = await seedPublished(h.prisma, { isFeatured: true });

      const response = await setFeatured(seeded.id, { expectedVersion: 9, isFeatured: true });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('VERSION_CONFLICT');
    });

    it('작업본은 건드리지 않고, 이후 그 작업본의 수정사항 발행은 409 DRAFT_BASE_OUTDATED 다', async () => {
      const seeded = await seedPublished(h.prisma);
      const draft = await seedDraftOf(h.prisma, seeded.id, { baseVersion: 1 });

      const response = await setFeatured(seeded.id, { expectedVersion: 1, isFeatured: true });

      expect(response.status).toBe(OK);
      const detail = response.body as AdminDetail;
      expect(detail.draft).toMatchObject({ draftId: draft.id, baseVersion: 1, version: 1 });
      const stillThere = await h.prisma.postDraft.findUniqueOrThrow({
        where: { postId: seeded.id },
      });
      expect(stillThere).toMatchObject({ id: draft.id, baseVersion: 1, version: 1 });

      const published = await h.post(`${postPath(seeded.id)}/draft/publish`, {
        draftId: draft.id,
        expectedVersion: 1,
      });
      expect(published.status).toBe(CONFLICT);
      expect(published.body.code).toBe('DRAFT_BASE_OUTDATED');
    });
  });

  describe('거부', () => {
    it('DRAFT 글은 409 POST_NOT_PUBLISHED 이고 latest 를 준다', async () => {
      const seeded = await seedPost(h.prisma);

      const response = await setFeatured(seeded.id, { expectedVersion: 1, isFeatured: true });

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'POST_NOT_PUBLISHED',
        extraKeys: ['latest'],
        path: featuredPath(seeded.id),
      });
      expect((response.body.latest as AdminDetail).post).toMatchObject({
        id: seeded.id,
        state: 'DRAFT',
      });
      expect(await stored(seeded.id)).toMatchObject({ isFeatured: false, version: 1 });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('expectedVersion 이 다르면 409 VERSION_CONFLICT 와 latest 를 주고 아무것도 바꾸지 않는다', async () => {
      const previous = await seedPublished(h.prisma, { isFeatured: true });
      const seeded = await seedPublished(h.prisma, { version: 3 });

      const response = await setFeatured(seeded.id, { expectedVersion: 1, isFeatured: true });

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'VERSION_CONFLICT',
        extraKeys: ['latest'],
        path: featuredPath(seeded.id),
      });
      expect((response.body.latest as AdminDetail).post).toMatchObject({
        id: seeded.id,
        version: 3,
      });
      expect(await stored(previous.id)).toMatchObject({ isFeatured: true, version: 1 });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('없는 글은 404 POST_NOT_FOUND 다', async () => {
      const response = await setFeatured(NOT_EXISTING_ID, { expectedVersion: 1, isFeatured: true });

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('POST_NOT_FOUND');
    });

    it.each([
      ['expectedVersion 누락', { isFeatured: true }],
      ['isFeatured 누락', { expectedVersion: 1 }],
      ['isFeatured 가 문자열', { expectedVersion: 1, isFeatured: 'yes' }],
      ['expectedVersion 이 0', { expectedVersion: 0, isFeatured: true }],
    ])('요청 형식 오류(%s)는 400 VALIDATION_FAILED 다', async (_name, payload) => {
      const seeded = await seedPublished(h.prisma);

      const response = await setFeatured(seeded.id, payload);

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
      expect(await stored(seeded.id)).toMatchObject({ isFeatured: false, version: 1 });
    });

    it('형식 오류는 없는 글 판정보다 먼저(400)다', async () => {
      const response = await setFeatured(NOT_EXISTING_ID, { isFeatured: true });

      expect(response.status).toBe(BAD_REQUEST);
    });
  });
});
