import { CSRF_HEADER, CSRF_VALUE } from './fixtures/auth-http';
import { withAccess } from './fixtures/auth-session';
import { expectErrorShape } from './fixtures/error-body';
import {
  createHarness,
  daysFromNow,
  eventsOf,
  type Harness,
  NOT_EXISTING_ID,
  seedDraftOf,
  seedPost,
  seedPublished,
  slugRowsOf,
} from './fixtures/admin-posts-app';
import {
  categoryExists,
  categoryPath,
  danglingCategoryReferences,
  deleteCategory,
  deletePath,
  type DeleteQuery,
  insertCategory,
  isCategoryActive,
  REASON_CATEGORY_DELETED,
} from './fixtures/admin-categories';
import { seedMedia, usagesOfMedia } from './fixtures/media-app';

// M3-17 규약 9~11·13·14: 카테고리 삭제와 글 처리(postAction) (백엔드 §5.1-b·§5.7). 실제 PostgreSQL.
// "대상 글" = 공개본 categoryId 가 이 카테고리이거나 작업본 categoryId 가 이 카테고리인 글.
// UNSET·MOVE: 바뀐 글 Post.version+1, 바뀐 작업본 PostDraft.version+1(baseVersion 은 그대로).
// DELETE_POSTS: 공개본이 이 카테고리인 글은 글 삭제(§5.1 글 삭제와 같은 처리), 다른 글의 작업본만 이 카테고리면 null·version+1.

const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CONFLICT = 409;
const DELETED_EVENT = { tags: ['posts'], reason: REASON_CATEGORY_DELETED, status: 'PENDING' };

describe('카테고리 삭제 DELETE /api/admin/categories/:id (실제 PostgreSQL)', () => {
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

  const postOf = (id: number) => h.prisma.post.findUnique({ where: { id } });
  const draftOf = (postId: number) => h.prisma.postDraft.findUnique({ where: { postId } });

  /**
   * 대상 카테고리 C 를 여러 방식으로 참조하는 글 묶음.
   * - bothInC: 공개본 C, 작업본 C
   * - publicOnlyInC: 공개본 C, 작업본 없음
   * - publicCDraftOther: 공개본 C, 작업본 다른 카테고리
   * - draftOnlyInC: 공개본 다른 카테고리, 작업본 C
   * - uncategorizedDraftInC: 공개본 카테고리 없음, 작업본 C
   * - unrelated: 다른 카테고리, 작업본도 다른 카테고리(손대지 않아야 한다)
   */
  async function seedReferences() {
    const c = await insertCategory(h.prisma, { name: '대상', slug: 'target', sortOrder: 1 });
    const other = await insertCategory(h.prisma, { name: '다른', slug: 'other', sortOrder: 2 });
    const bothInC = await seedPublished(h.prisma, { slug: 'both-in-c', categoryId: c.id });
    await seedDraftOf(h.prisma, bothInC.id, { categoryId: c.id, baseVersion: 1 });
    const publicOnlyInC = await seedPublished(h.prisma, { slug: 'public-only', categoryId: c.id });
    const publicCDraftOther = await seedPublished(h.prisma, {
      slug: 'public-c-draft-other',
      categoryId: c.id,
    });
    await seedDraftOf(h.prisma, publicCDraftOther.id, { categoryId: other.id });
    const draftOnlyInC = await seedPublished(h.prisma, {
      slug: 'draft-only',
      categoryId: other.id,
    });
    await seedDraftOf(h.prisma, draftOnlyInC.id, { categoryId: c.id });
    const uncategorizedDraftInC = await seedPublished(h.prisma, {
      slug: 'uncategorized',
      categoryId: null,
    });
    await seedDraftOf(h.prisma, uncategorizedDraftInC.id, { categoryId: c.id });
    const unrelated = await seedPublished(h.prisma, { slug: 'unrelated', categoryId: other.id });
    await seedDraftOf(h.prisma, unrelated.id, { categoryId: other.id });
    return {
      c,
      other,
      bothInC,
      publicOnlyInC,
      publicCDraftOther,
      draftOnlyInC,
      uncategorizedDraftInC,
      unrelated,
    };
  }

  async function snapshot() {
    const posts = await h.prisma.post.findMany({ orderBy: { id: 'asc' } });
    const drafts = await h.prisma.postDraft.findMany({ orderBy: { postId: 'asc' } });
    const categories = await h.prisma.category.findMany({ orderBy: { id: 'asc' } });
    return { posts, drafts, categories };
  }

  /** 거부된 삭제 뒤 아무것도 바뀌지 않았는지. */
  async function expectNothingChanged(before: Awaited<ReturnType<typeof snapshot>>) {
    expect(await snapshot()).toEqual(before);
    expect(await eventsOf(h.prisma)).toEqual([]);
  }

  describe('UNSET (규약 11)', () => {
    it('공개본·작업본의 이 카테고리를 null 로, 바뀐 글·작업본만 version+1, 카테고리는 삭제, 204', async () => {
      const seeded = await seedReferences();

      const response = await deleteCategory(h, seeded.c.id, { postAction: 'UNSET' });

      expect(response.status).toBe(NO_CONTENT);
      expect(response.text).toBe('');
      expect(await categoryExists(h.prisma, seeded.c.id)).toBe(false);
      // 공개본이 C 였던 글: null, version 2. 작업본도 C 였으면 null·version 2, baseVersion 1 그대로.
      expect(await postOf(seeded.bothInC.id)).toMatchObject({ categoryId: null, version: 2 });
      expect(await draftOf(seeded.bothInC.id)).toMatchObject({
        categoryId: null,
        version: 2,
        baseVersion: 1,
      });
      expect(await postOf(seeded.publicOnlyInC.id)).toMatchObject({ categoryId: null, version: 2 });
      expect(await postOf(seeded.publicCDraftOther.id)).toMatchObject({
        categoryId: null,
        version: 2,
      });
      // 작업본이 다른 카테고리면 작업본은 바뀌지 않는다.
      expect(await draftOf(seeded.publicCDraftOther.id)).toMatchObject({
        categoryId: seeded.other.id,
        version: 1,
      });
      // 작업본만 C 인 글: 공개본은 그대로(version 1), 작업본 null·version 2.
      expect(await postOf(seeded.draftOnlyInC.id)).toMatchObject({
        categoryId: seeded.other.id,
        version: 1,
      });
      expect(await draftOf(seeded.draftOnlyInC.id)).toMatchObject({ categoryId: null, version: 2 });
      expect(await postOf(seeded.uncategorizedDraftInC.id)).toMatchObject({ version: 1 });
      expect(await draftOf(seeded.uncategorizedDraftInC.id)).toMatchObject({
        categoryId: null,
        version: 2,
      });
      // 관계없는 글은 그대로.
      expect(await postOf(seeded.unrelated.id)).toMatchObject({
        categoryId: seeded.other.id,
        version: 1,
      });
      expect(await draftOf(seeded.unrelated.id)).toMatchObject({
        categoryId: seeded.other.id,
        version: 1,
      });
      expect(await danglingCategoryReferences(h.prisma)).toEqual([]);
    });

    it('캐시 이벤트는 ["posts"] 한 건(category_deleted)이다', async () => {
      const seeded = await seedReferences();

      await deleteCategory(h, seeded.c.id, { postAction: 'UNSET' });

      expect(await eventsOf(h.prisma)).toEqual([DELETED_EVENT]);
    });

    it('글은 지우지 않고 상태·slug 도 그대로다', async () => {
      const seeded = await seedReferences();
      const before = await h.prisma.post.findMany({ orderBy: { id: 'asc' } });

      await deleteCategory(h, seeded.c.id, { postAction: 'UNSET' });

      const after = await h.prisma.post.findMany({ orderBy: { id: 'asc' } });
      expect(after.map((post) => [post.id, post.slug, post.status])).toEqual(
        before.map((post) => [post.id, post.slug, post.status]),
      );
    });
  });

  describe('MOVE (규약 11)', () => {
    it('공개본·작업본의 이 카테고리를 대상 카테고리로, 바뀐 글·작업본만 version+1', async () => {
      const seeded = await seedReferences();
      const target = await insertCategory(h.prisma, { name: '이동', slug: 'moved', sortOrder: 3 });

      const response = await deleteCategory(h, seeded.c.id, {
        postAction: 'MOVE',
        targetCategoryId: target.id,
      });

      expect(response.status).toBe(NO_CONTENT);
      expect(await categoryExists(h.prisma, seeded.c.id)).toBe(false);
      expect(await postOf(seeded.bothInC.id)).toMatchObject({ categoryId: target.id, version: 2 });
      expect(await draftOf(seeded.bothInC.id)).toMatchObject({
        categoryId: target.id,
        version: 2,
        baseVersion: 1,
      });
      expect(await postOf(seeded.publicOnlyInC.id)).toMatchObject({
        categoryId: target.id,
        version: 2,
      });
      expect(await postOf(seeded.publicCDraftOther.id)).toMatchObject({
        categoryId: target.id,
        version: 2,
      });
      expect(await draftOf(seeded.publicCDraftOther.id)).toMatchObject({
        categoryId: seeded.other.id,
        version: 1,
      });
      expect(await postOf(seeded.draftOnlyInC.id)).toMatchObject({
        categoryId: seeded.other.id,
        version: 1,
      });
      expect(await draftOf(seeded.draftOnlyInC.id)).toMatchObject({
        categoryId: target.id,
        version: 2,
      });
      expect(await draftOf(seeded.uncategorizedDraftInC.id)).toMatchObject({
        categoryId: target.id,
        version: 2,
      });
      expect(await postOf(seeded.unrelated.id)).toMatchObject({ version: 1 });
      expect(await draftOf(seeded.unrelated.id)).toMatchObject({ version: 1 });
      expect(await danglingCategoryReferences(h.prisma)).toEqual([]);
      expect(await eventsOf(h.prisma)).toEqual([DELETED_EVENT]);
    });

    it('비활성 카테고리로도 옮길 수 있고 대상은 비활성 그대로다', async () => {
      const seeded = await seedReferences();
      const hidden = await insertCategory(h.prisma, {
        name: '숨김',
        slug: 'hidden',
        isActive: false,
      });

      const response = await deleteCategory(h, seeded.c.id, {
        postAction: 'MOVE',
        targetCategoryId: hidden.id,
      });

      expect(response.status).toBe(NO_CONTENT);
      expect(await postOf(seeded.bothInC.id)).toMatchObject({ categoryId: hidden.id });
      expect(await isCategoryActive(h.prisma, hidden.id)).toBe(false);
    });
  });

  describe('DELETE_POSTS (규약 11)', () => {
    async function seedForDeletion() {
      const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
      const other = await insertCategory(h.prisma, { name: '다른', slug: 'other' });
      const media = await seedMedia(h.prisma);
      const keptMedia = await seedMedia(h.prisma);
      // 발행 글(이전 slug·태그·작업본·미디어 사용처 있음), 초안 글, 예약 글: 모두 공개본 C.
      const published = await seedPublished(h.prisma, {
        slug: 'pub-c',
        categoryId: c.id,
        tagNames: ['kept-tag'],
      });
      await h.prisma.postSlug.create({
        data: { slug: 'old-pub-c', postId: published.id, isCurrent: false },
      });
      const publishedDraft = await seedDraftOf(h.prisma, published.id, { categoryId: c.id });
      await h.prisma.mediaUsage.createMany({
        data: [
          { mediaId: media.id, ownerType: 'post', ownerId: String(published.id) },
          { mediaId: media.id, ownerType: 'post_draft', ownerId: publishedDraft.id },
        ],
      });
      const draft = await seedPost(h.prisma, {
        slug: 'draft-c',
        status: 'DRAFT',
        categoryId: c.id,
      });
      const scheduled = await seedPost(h.prisma, {
        slug: 'sched-c',
        status: 'PUBLISHED',
        publishedAt: daysFromNow(3),
        categoryId: c.id,
      });
      // 다른 카테고리 글의 작업본만 C: 글은 남고 작업본만 null·version+1.
      const draftOnly = await seedPublished(h.prisma, {
        slug: 'draft-only',
        categoryId: other.id,
        tagNames: ['kept-tag'],
      });
      await seedDraftOf(h.prisma, draftOnly.id, { categoryId: c.id, baseVersion: 1 });
      await h.prisma.mediaUsage.create({
        data: { mediaId: keptMedia.id, ownerType: 'post', ownerId: String(draftOnly.id) },
      });
      return { c, other, media, keptMedia, published, publishedDraft, draft, scheduled, draftOnly };
    }

    it('공개본이 이 카테고리인 글(모든 상태)을 지우고 slug 예약은 남긴다', async () => {
      const seeded = await seedForDeletion();

      const response = await deleteCategory(h, seeded.c.id, {
        postAction: 'DELETE_POSTS',
        expectedPostCount: 3,
      });

      expect(response.status).toBe(NO_CONTENT);
      expect(await categoryExists(h.prisma, seeded.c.id)).toBe(false);
      for (const post of [seeded.published, seeded.draft, seeded.scheduled]) {
        expect(await postOf(post.id)).toBeNull();
      }
      // slug 예약 유지: post_slugs 행은 남고 postId 만 null(§5.1 글 삭제).
      const reserved = await h.prisma.postSlug.findMany({
        where: { slug: { in: ['pub-c', 'old-pub-c', 'draft-c', 'sched-c'] } },
        orderBy: { slug: 'asc' },
      });
      expect(reserved.map((row) => [row.slug, row.postId])).toEqual([
        ['draft-c', null],
        ['old-pub-c', null],
        ['pub-c', null],
        ['sched-c', null],
      ]);
      // 작업본·태그 연결도 함께 사라진다. 태그 자체는 남는다.
      expect(await draftOf(seeded.published.id)).toBeNull();
      expect(await h.prisma.postTag.count({ where: { postId: seeded.published.id } })).toBe(0);
      expect(await h.prisma.tag.count({ where: { name: 'kept-tag' } })).toBe(1);
    });

    it('지운 글·그 작업본의 미디어 사용처를 지우고 다른 글의 사용처·미디어 행은 남긴다', async () => {
      const seeded = await seedForDeletion();

      await deleteCategory(h, seeded.c.id, { postAction: 'DELETE_POSTS', expectedPostCount: 3 });

      expect(await usagesOfMedia(h.prisma, seeded.media.id)).toEqual([]);
      expect(await usagesOfMedia(h.prisma, seeded.keptMedia.id)).toEqual([
        { ownerType: 'post', ownerId: String(seeded.draftOnly.id) },
      ]);
      expect(await h.prisma.media.count()).toBe(2);
    });

    it('다른 카테고리 글의 작업본만 이 카테고리면 글은 남고 작업본만 null·version+1', async () => {
      const seeded = await seedForDeletion();

      await deleteCategory(h, seeded.c.id, { postAction: 'DELETE_POSTS', expectedPostCount: 3 });

      expect(await postOf(seeded.draftOnly.id)).toMatchObject({
        categoryId: seeded.other.id,
        version: 1,
      });
      expect(await draftOf(seeded.draftOnly.id)).toMatchObject({
        categoryId: null,
        version: 2,
        baseVersion: 1,
      });
      expect(await slugRowsOf(h.prisma, seeded.draftOnly.id)).toHaveLength(1);
      expect(await danglingCategoryReferences(h.prisma)).toEqual([]);
    });

    it('캐시 이벤트는 ["posts"] 와 지운 글 중 PUBLISHED 였던 글의 post:<slug> 다(category_deleted)', async () => {
      const seeded = await seedForDeletion();

      await deleteCategory(h, seeded.c.id, { postAction: 'DELETE_POSTS', expectedPostCount: 3 });

      const events = await eventsOf(h.prisma);
      expect(events.length).toBeGreaterThan(0);
      for (const event of events) expect(event.reason).toBe(REASON_CATEGORY_DELETED);
      const tags = [...new Set(events.flatMap((event) => event.tags))].sort();
      // 초안(draft-c)은 공개된 적이 없어 상세 태그가 없다. 예약 글은 status=PUBLISHED 라 포함한다.
      expect(tags).toEqual(['post:pub-c', 'post:sched-c', 'posts']);
    });

    it('실행 시 글 수가 expectedPostCount 와 다르면 409 CATEGORY_POSTS_CHANGED + 현재 수, 아무것도 지우지 않는다', async () => {
      const seeded = await seedForDeletion();
      const before = await snapshot();

      const response = await deleteCategory(h, seeded.c.id, {
        postAction: 'DELETE_POSTS',
        expectedPostCount: 2,
      });

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'CATEGORY_POSTS_CHANGED',
        path: categoryPath(seeded.c.id),
        extraKeys: ['draftOnlyCount', 'postCount'],
      });
      expect(response.body).toMatchObject({ postCount: 3, draftOnlyCount: 1 });
      await expectNothingChanged(before);
      expect(await h.prisma.mediaUsage.count()).toBe(3);
    });
  });

  describe('참조가 없는 카테고리', () => {
    it('공개본·작업본 참조가 모두 0 이면 postAction 없이 204 로 지운다', async () => {
      const empty = await insertCategory(h.prisma, { name: '빈', slug: 'empty' });

      const response = await deleteCategory(h, empty.id);

      expect(response.status).toBe(NO_CONTENT);
      expect(await categoryExists(h.prisma, empty.id)).toBe(false);
    });

    it('참조가 0 이어도 postAction 을 보내도 된다', async () => {
      const empty = await insertCategory(h.prisma, { name: '빈', slug: 'empty' });

      const response = await deleteCategory(h, empty.id, { postAction: 'UNSET' });

      expect(response.status).toBe(NO_CONTENT);
      expect(await categoryExists(h.prisma, empty.id)).toBe(false);
    });

    it('삭제는 캐시 이벤트 ["posts"] 한 건(category_deleted)을 남긴다(가정: 참조 없는 삭제도 카테고리 목록이 바뀐다)', async () => {
      const empty = await insertCategory(h.prisma, { name: '빈', slug: 'empty' });

      await deleteCategory(h, empty.id);

      expect(await eventsOf(h.prisma)).toEqual([DELETED_EVENT]);
    });

    it('다른 카테고리의 sortOrder 는 바꾸지 않는다', async () => {
      const first = await insertCategory(h.prisma, { name: '하나', slug: 'one', sortOrder: 4 });
      const empty = await insertCategory(h.prisma, { name: '빈', slug: 'empty', sortOrder: 5 });
      const last = await insertCategory(h.prisma, { name: '셋', slug: 'three', sortOrder: 6 });

      await deleteCategory(h, empty.id);

      const stored = await h.prisma.category.findMany({ orderBy: { id: 'asc' } });
      expect(stored.map((item) => [item.id, item.sortOrder])).toEqual([
        [first.id, 4],
        [last.id, 6],
      ]);
    });
  });

  describe('거부 (규약 9)', () => {
    it('공개본 참조가 있는데 postAction 이 없으면 409 CATEGORY_HAS_POSTS + { postCount, draftOnlyCount }', async () => {
      const seeded = await seedReferences();
      const before = await snapshot();

      const response = await deleteCategory(h, seeded.c.id);

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'CATEGORY_HAS_POSTS',
        path: categoryPath(seeded.c.id),
        extraKeys: ['draftOnlyCount', 'postCount'],
      });
      expect(response.body).toMatchObject({ postCount: 3, draftOnlyCount: 2 });
      await expectNothingChanged(before);
    });

    it('작업본 참조만 있어도 postAction 이 없으면 409 CATEGORY_HAS_POSTS 다', async () => {
      const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
      const post = await seedPublished(h.prisma);
      await seedDraftOf(h.prisma, post.id, { categoryId: c.id });
      const before = await snapshot();

      const response = await deleteCategory(h, c.id);

      expect(response.status).toBe(CONFLICT);
      expect(response.body).toMatchObject({
        code: 'CATEGORY_HAS_POSTS',
        postCount: 0,
        draftOnlyCount: 1,
      });
      await expectNothingChanged(before);
    });

    it('없는 id 는 404 CATEGORY_NOT_FOUND 다(postAction 유무와 무관)', async () => {
      const plain = await deleteCategory(h, NOT_EXISTING_ID);
      const withAction = await deleteCategory(h, NOT_EXISTING_ID, { postAction: 'UNSET' });

      for (const response of [plain, withAction]) {
        expect(response.status).toBe(NOT_FOUND);
        expectErrorShape(response.body, {
          statusCode: NOT_FOUND,
          code: 'CATEGORY_NOT_FOUND',
          path: categoryPath(NOT_EXISTING_ID),
        });
      }
    });

    type QueryOf = (ids: { c: number; other: number }) => DeleteQuery;
    it.each<[string, QueryOf]>([
      ['MOVE 인데 targetCategoryId 없음', () => ({ postAction: 'MOVE' })],
      ['MOVE 대상이 자기 자신', ({ c }) => ({ postAction: 'MOVE', targetCategoryId: c })],
      ['MOVE 대상이 없는 id', () => ({ postAction: 'MOVE', targetCategoryId: NOT_EXISTING_ID })],
      ['MOVE 대상이 정수 아님', () => ({ postAction: 'MOVE', targetCategoryId: 'abc' })],
      [
        'UNSET 인데 targetCategoryId',
        ({ other }) => ({ postAction: 'UNSET', targetCategoryId: other }),
      ],
      [
        'DELETE_POSTS 인데 targetCategoryId',
        ({ other }) => ({
          postAction: 'DELETE_POSTS',
          expectedPostCount: 3,
          targetCategoryId: other,
        }),
      ],
      ['postAction 없이 targetCategoryId', ({ other }) => ({ targetCategoryId: other })],
      ['DELETE_POSTS 인데 expectedPostCount 없음', () => ({ postAction: 'DELETE_POSTS' })],
      [
        'DELETE_POSTS 인데 expectedPostCount 가 정수 아님',
        () => ({ postAction: 'DELETE_POSTS', expectedPostCount: 'three' }),
      ],
      ['UNSET 인데 expectedPostCount', () => ({ postAction: 'UNSET', expectedPostCount: 3 })],
      [
        'MOVE 인데 expectedPostCount',
        ({ other }) => ({ postAction: 'MOVE', targetCategoryId: other, expectedPostCount: 3 }),
      ],
      ['postAction 없이 expectedPostCount', () => ({ expectedPostCount: 3 })],
      ['알 수 없는 postAction', () => ({ postAction: 'ARCHIVE' })],
      ['소문자 postAction', () => ({ postAction: 'unset' })],
    ])('%s → 400 VALIDATION_FAILED, 아무것도 바뀌지 않는다', async (_label, queryOf) => {
      const seeded = await seedReferences();
      const before = await snapshot();
      const path = deletePath(seeded.c.id, queryOf({ c: seeded.c.id, other: seeded.other.id }));

      const response = await h.del(path);

      expect(response.status).toBe(BAD_REQUEST);
      expectErrorShape(response.body, {
        statusCode: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        path: categoryPath(seeded.c.id),
      });
      await expectNothingChanged(before);
    });

    it('쿠키가 없으면 401, CSRF 헤더가 없으면 403 이고 지우지 않는다', async () => {
      const empty = await insertCategory(h.prisma, { name: '빈', slug: 'empty' });

      const anonymous = await h
        .anonymous()
        .delete(categoryPath(empty.id))
        .set(CSRF_HEADER, CSRF_VALUE);
      const noCsrf = await withAccess(h.anonymous().delete(categoryPath(empty.id)), h.admin.access);

      expect(anonymous.status).toBe(UNAUTHORIZED);
      expect(anonymous.body.code).toBe('UNAUTHORIZED');
      expect(noCsrf.status).toBe(FORBIDDEN);
      expect(noCsrf.body.code).toBe('CSRF_REQUIRED');
      expect(await categoryExists(h.prisma, empty.id)).toBe(true);
    });
  });
});
