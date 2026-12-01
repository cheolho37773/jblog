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
  slugRowsOf,
  sortedTags,
} from './fixtures/admin-posts-app';

// M3-07 규약 1·3·6: POST …/slug 즉시 반영과 이전 slug 리다이렉트. 실제 PostgreSQL.

const OK = 200;
const MOVED_PERMANENTLY = 301;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const CONFLICT = 409;
const SUGGESTION_COUNT = 3;

describe('slug 즉시 변경 (실제 PostgreSQL)', () => {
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

  const slugPath = (id: number) => `${postPath(id)}/slug`;
  const changeSlug = (id: number, payload: Record<string, unknown>) =>
    h.post(slugPath(id), payload);
  const stored = (id: number) => h.prisma.post.findUniqueOrThrow({ where: { id } });
  const publicGet = (slug: string) => h.anonymous().get(`/api/posts/${slug}`);

  describe('성공', () => {
    it('이전 행은 isCurrent=false, 새 행은 true, Post.slug 와 version+1, 이벤트 3태그(slug_changed)', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'old-name' });

      const response = await changeSlug(seeded.id, { expectedVersion: 1, slug: 'new-name' });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post).toMatchObject({ slug: 'new-name', version: 2 });
      expect(await stored(seeded.id)).toMatchObject({ slug: 'new-name', version: 2 });
      const rows = await slugRowsOf(h.prisma, seeded.id);
      expect(rows.map((row) => [row.slug, row.isCurrent]).sort()).toEqual([
        ['new-name', true],
        ['old-name', false],
      ]);
      expect(await eventsOf(h.prisma)).toEqual([
        {
          tags: sortedTags('posts', 'post:old-name', 'post:new-name'),
          reason: 'slug_changed',
          status: 'PENDING',
        },
      ]);
    });

    it('예약 글도 slug 를 바꿀 수 있고 상태는 그대로다', async () => {
      const seeded = await seedScheduled(h.prisma, { slug: 'soon' });

      const response = await changeSlug(seeded.id, { expectedVersion: 1, slug: 'later' });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post).toMatchObject({
        slug: 'later',
        state: 'SCHEDULED',
        version: 2,
      });
      expect((await eventsOf(h.prisma))[0]?.reason).toBe('slug_changed');
    });

    it('같은 slug 를 보내면 version 검사만 하고 변경·이벤트가 없다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'same' });

      const response = await changeSlug(seeded.id, { expectedVersion: 1, slug: 'same' });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post).toMatchObject({ slug: 'same', version: 1 });
      expect(await slugRowsOf(h.prisma, seeded.id)).toHaveLength(1);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('같은 slug 여도 expectedVersion 이 다르면 409 VERSION_CONFLICT 다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'same' });

      const response = await changeSlug(seeded.id, { expectedVersion: 5, slug: 'same' });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('VERSION_CONFLICT');
    });

    it('작업본은 그대로 두고 이후 수정사항 발행은 409 DRAFT_BASE_OUTDATED 다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'with-draft' });
      const draft = await seedDraftOf(h.prisma, seeded.id, { baseVersion: 1 });

      const response = await changeSlug(seeded.id, { expectedVersion: 1, slug: 'renamed' });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).draft).toMatchObject({
        draftId: draft.id,
        baseVersion: 1,
      });
      const published = await h.post(`${postPath(seeded.id)}/draft/publish`, {
        draftId: draft.id,
        expectedVersion: 1,
      });
      expect(published.status).toBe(CONFLICT);
      expect(published.body.code).toBe('DRAFT_BASE_OUTDATED');
    });
  });

  describe('공개 응답 (규약 6)', () => {
    it('A→B→C 뒤 A·B 는 체인 없이 현재 slug C 로 301 이고 내부 API 는 redirectTo C 다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'slug-a' });
      await changeSlug(seeded.id, { expectedVersion: 1, slug: 'slug-b' });
      await changeSlug(seeded.id, { expectedVersion: 2, slug: 'slug-c' });

      for (const old of ['slug-a', 'slug-b']) {
        const response = await publicGet(old).redirects(0);
        expect(response.status).toBe(MOVED_PERMANENTLY);
        expect(response.headers.location).toBe('/api/posts/slug-c');
        const internal = await h.internal(old);
        expect(internal.status).toBe(OK);
        expect(internal.body).toEqual({ redirectTo: 'slug-c' });
      }
      expect((await publicGet('slug-c')).status).toBe(OK);
    });

    it('비공개 전환한 글은 현재·이전 slug 모두 404 다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'was-a' });
      await changeSlug(seeded.id, { expectedVersion: 1, slug: 'now-b' });
      await h.post(`${postPath(seeded.id)}/unpublish`, { expectedVersion: 2 });

      for (const slug of ['was-a', 'now-b']) {
        expect((await publicGet(slug).redirects(0)).status).toBe(NOT_FOUND);
        expect((await h.internal(slug)).status).toBe(NOT_FOUND);
      }
    });

    it('예약 글(아직 비공개)은 현재·이전 slug 모두 404 다', async () => {
      const seeded = await seedScheduled(h.prisma, { slug: 'sched-a' });
      await changeSlug(seeded.id, { expectedVersion: 1, slug: 'sched-b' });

      for (const slug of ['sched-a', 'sched-b']) {
        expect((await publicGet(slug).redirects(0)).status).toBe(NOT_FOUND);
        expect((await h.internal(slug)).status).toBe(NOT_FOUND);
      }
    });
  });

  describe('거부', () => {
    it('DRAFT 글은 409 POST_NOT_PUBLISHED 이고 latest 를 준다', async () => {
      const seeded = await seedPost(h.prisma, { slug: 'draft-one' });

      const response = await changeSlug(seeded.id, { expectedVersion: 1, slug: 'other' });

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'POST_NOT_PUBLISHED',
        extraKeys: ['latest'],
        path: slugPath(seeded.id),
      });
      expect((response.body.latest as AdminDetail).post).toMatchObject({ state: 'DRAFT' });
      expect(await stored(seeded.id)).toMatchObject({ slug: 'draft-one', version: 1 });
    });

    it('expectedVersion 이 다르면 409 VERSION_CONFLICT 와 latest 를 주고 그대로다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'versioned', version: 4 });

      const response = await changeSlug(seeded.id, { expectedVersion: 1, slug: 'other' });

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'VERSION_CONFLICT',
        extraKeys: ['latest'],
        path: slugPath(seeded.id),
      });
      expect((response.body.latest as AdminDetail).post).toMatchObject({
        slug: 'versioned',
        version: 4,
      });
      expect(await slugRowsOf(h.prisma, seeded.id)).toHaveLength(1);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('없는 글은 404 POST_NOT_FOUND 다', async () => {
      const response = await changeSlug(NOT_EXISTING_ID, { expectedVersion: 1, slug: 'any' });

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('POST_NOT_FOUND');
    });

    it.each([
      ['slug 누락', { expectedVersion: 1 }],
      ['expectedVersion 누락', { slug: 'ok-slug' }],
      ['대문자', { expectedVersion: 1, slug: 'Upper' }],
      ['공백', { expectedVersion: 1, slug: 'has space' }],
      ['앞쪽 하이픈', { expectedVersion: 1, slug: '-lead' }],
      ['빈 문자열', { expectedVersion: 1, slug: '' }],
    ])('요청 형식 오류(%s)는 400 VALIDATION_FAILED 다', async (_name, payload) => {
      const seeded = await seedPublished(h.prisma, { slug: 'valid-one' });

      const response = await changeSlug(seeded.id, payload);

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
      expect(await stored(seeded.id)).toMatchObject({ slug: 'valid-one', version: 1 });
    });

    it('다른 글의 현재 slug 는 409 SLUG_RESERVED 와 대안 3개를 주고 그대로다', async () => {
      await seedPublished(h.prisma, { slug: 'taken' });
      const seeded = await seedPublished(h.prisma, { slug: 'mine' });

      const response = await changeSlug(seeded.id, { expectedVersion: 1, slug: 'taken' });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('SLUG_RESERVED');
      expect(response.body.suggestions).toEqual(['taken-2', 'taken-3', 'taken-4']);
      expect(response.body.suggestions).toHaveLength(SUGGESTION_COUNT);
      expect(await stored(seeded.id)).toMatchObject({ slug: 'mine', version: 1 });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('다른 글의 이전 slug 도 409 SLUG_RESERVED 다', async () => {
      const other = await seedPublished(h.prisma, { slug: 'other-old' });
      await changeSlug(other.id, { expectedVersion: 1, slug: 'other-new' });
      const seeded = await seedPublished(h.prisma, { slug: 'mine' });

      const response = await changeSlug(seeded.id, { expectedVersion: 1, slug: 'other-old' });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('SLUG_RESERVED');
      expect(response.body.suggestions).toHaveLength(SUGGESTION_COUNT);
    });

    it('삭제된 글의 slug 도 409 SLUG_RESERVED 다', async () => {
      const gone = await seedPublished(h.prisma, { slug: 'gone' });
      await h.prisma.post.delete({ where: { id: gone.id } });
      const seeded = await seedPublished(h.prisma, { slug: 'mine' });

      const response = await changeSlug(seeded.id, { expectedVersion: 1, slug: 'gone' });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('SLUG_RESERVED');
    });

    it('자기 글의 이전 slug 로 되돌리면 409 SLUG_RESERVED 와 대안을 준다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'first-name' });
      await changeSlug(seeded.id, { expectedVersion: 1, slug: 'second-name' });

      const response = await changeSlug(seeded.id, { expectedVersion: 2, slug: 'first-name' });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('SLUG_RESERVED');
      expect(response.body.suggestions).toHaveLength(SUGGESTION_COUNT);
      expect(await stored(seeded.id)).toMatchObject({ slug: 'second-name', version: 2 });
    });
  });
});
