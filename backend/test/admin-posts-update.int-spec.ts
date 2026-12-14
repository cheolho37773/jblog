import { expectErrorShape } from './fixtures/error-body';
import {
  type AdminDetail,
  createHarness,
  createViaApi,
  daysFromNow,
  eventsOf,
  type Harness,
  NOT_EXISTING_ID,
  POSTS_PATH,
  postPath,
  seedPost,
  seedPublished,
  seedScheduled,
  slugRowsOf,
} from './fixtures/admin-posts-app';

// M3-05 규약 5: 초안 저장 PATCH /api/admin/posts/:id (부분 갱신·태그 교체·slug 반납/예약 유지·상태 불일치). 실제 PostgreSQL.

const OK = 200;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const CONFLICT = 409;

describe('초안 저장 PATCH /api/admin/posts/:id (실제 PostgreSQL)', () => {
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

  const patch = (id: number, body: Record<string, unknown>) => h.patch(postPath(id), body);

  describe('성공', () => {
    it('보낸 필드만 바꾸고 version 을 1 올린다', async () => {
      const created = await createViaApi(h, {
        title: '원래 제목',
        contentMd: '원래 본문',
        excerpt: '원래 요약',
        seoTitle: '원래 SEO',
      });

      const response = await patch(created.post.id, { expectedVersion: 1, title: '새 제목' });

      expect(response.status).toBe(OK);
      const { post } = response.body as AdminDetail;
      expect(post).toMatchObject({
        title: '새 제목',
        contentMd: '원래 본문',
        excerpt: '원래 요약',
        seoTitle: '원래 SEO',
        slug: created.post.slug,
        state: 'DRAFT',
        version: 2,
      });
    });

    it('연속 저장마다 version 이 1씩 오른다', async () => {
      const created = await createViaApi(h, { title: 'v' });

      await patch(created.post.id, { expectedVersion: 1, title: 'v2' });
      const response = await patch(created.post.id, { expectedVersion: 2, title: 'v3' });

      expect((response.body as AdminDetail).post.version).toBe(3);
    });

    it('초안 저장은 캐시 갱신 이벤트를 만들지 않는다', async () => {
      const created = await createViaApi(h, { title: 'quiet' });

      await patch(created.post.id, { expectedVersion: 1, title: 'still quiet', slug: 'quiet-2' });

      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('tags 를 보내면 전체를 교체하고, 안 보내면 그대로 둔다', async () => {
      const created = await createViaApi(h, { title: 'tagged', tags: ['a', 'b'] });

      const replaced = await patch(created.post.id, { expectedVersion: 1, tags: ['b', 'c'] });
      const kept = await patch(created.post.id, { expectedVersion: 2, title: 'tagged 2' });

      const names = (body: AdminDetail) => body.post.tags.map((tag) => tag.name).sort();
      expect(names(replaced.body)).toEqual(['b', 'c']);
      expect(names(kept.body)).toEqual(['b', 'c']);
      const links = await h.prisma.postTag.findMany({
        where: { postId: created.post.id },
        include: { tag: true },
      });
      expect(links.map((link) => link.tag.name).sort()).toEqual(['b', 'c']);
    });

    it('빈 tags 배열을 보내면 태그가 모두 빠진다', async () => {
      const created = await createViaApi(h, { title: 'tagged', tags: ['a'] });

      const response = await patch(created.post.id, { expectedVersion: 1, tags: [] });

      expect((response.body as AdminDetail).post.tags).toEqual([]);
      expect(await h.prisma.postTag.count({ where: { postId: created.post.id } })).toBe(0);
    });

    it('slug 를 바꾸면 Post.slug 와 현재 slug 행이 새 값이 된다', async () => {
      const created = await createViaApi(h, { title: 'Old Name' });

      const response = await patch(created.post.id, { expectedVersion: 1, slug: 'new-name' });

      expect((response.body as AdminDetail).post.slug).toBe('new-name');
      const current = await h.prisma.postSlug.findMany({
        where: { postId: created.post.id, isCurrent: true },
      });
      expect(current.map((row) => row.slug)).toEqual(['new-name']);
    });

    it('발행한 적 없는 초안의 slug 를 바꾸면 이전 slug 를 반납해 다른 글이 쓸 수 있다', async () => {
      const created = await createViaApi(h, { title: 'Old Name' });
      expect(created.post.slug).toBe('old-name');

      await patch(created.post.id, { expectedVersion: 1, slug: 'new-name' });

      const rows = await slugRowsOf(h.prisma, created.post.id);
      expect(rows.map((row) => row.slug)).toEqual(['new-name']);
      expect(await h.prisma.postSlug.findUnique({ where: { slug: 'old-name' } })).toBeNull();
      const another = await h.post(POSTS_PATH, {
        title: 'x',
        contentMd: '',
        tags: [],
        slug: 'old-name',
      });
      expect(another.status).toBe(201);
    });

    it('발행한 적 있는 DRAFT 는 slug 를 바꿔도 이전 slug 가 예약된 채 남는다', async () => {
      const seeded = await seedPost(h.prisma, {
        slug: 'was-live',
        publishedAt: daysFromNow(-10),
      });

      await patch(seeded.id, { expectedVersion: 1, slug: 'renamed' });

      const rows = await slugRowsOf(h.prisma, seeded.id);
      expect(rows.map((row) => [row.slug, row.isCurrent]).sort()).toEqual([
        ['renamed', true],
        ['was-live', false],
      ]);
      const other = await h.post(POSTS_PATH, {
        title: 'x',
        contentMd: '',
        tags: [],
        slug: 'was-live',
      });
      expect(other.status).toBe(CONFLICT);
      expect(other.body.code).toBe('SLUG_RESERVED');
    });

    it('현재와 같은 slug 를 보내면 slug 는 그대로이고 오류도 없다', async () => {
      const created = await createViaApi(h, { title: 'Stay' });

      const response = await patch(created.post.id, {
        expectedVersion: 1,
        slug: created.post.slug,
        title: 'Stay 2',
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post.slug).toBe('stay');
      const rows = await slugRowsOf(h.prisma, created.post.id);
      expect(rows.map((row) => [row.slug, row.isCurrent])).toEqual([['stay', true]]);
    });

    it('excerpt 를 빈 문자열이나 공백으로 보내면 null 로 저장한다', async () => {
      const created = await createViaApi(h, { title: 'ex', excerpt: '요약' });

      const response = await patch(created.post.id, { expectedVersion: 1, excerpt: '   ' });

      expect((response.body as AdminDetail).post.excerpt).toBeNull();
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
      expect(stored.excerpt).toBeNull();
    });
  });

  describe('거부', () => {
    it('발행된 글은 409 POST_PUBLISHED_USE_DRAFT 와 latest 를 주고 아무것도 바꾸지 않는다', async () => {
      const seeded = await seedPublished(h.prisma, { title: '발행됨' });

      const response = await patch(seeded.id, { expectedVersion: 1, title: '바꾸려는 제목' });

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'POST_PUBLISHED_USE_DRAFT',
        extraKeys: ['latest'],
        path: postPath(seeded.id),
      });
      expect((response.body.latest as AdminDetail).post).toMatchObject({
        id: seeded.id,
        title: '발행됨',
        state: 'PUBLISHED',
      });
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
      expect(stored).toMatchObject({ title: '발행됨', version: 1 });
    });

    it('예약된 글도 409 POST_PUBLISHED_USE_DRAFT 다', async () => {
      const seeded = await seedScheduled(h.prisma);

      const response = await patch(seeded.id, { expectedVersion: 1, title: 'x' });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('POST_PUBLISHED_USE_DRAFT');
      expect((response.body.latest as AdminDetail).post.state).toBe('SCHEDULED');
    });

    it('expectedVersion 이 다르면 409 VERSION_CONFLICT 와 최신 내용(latest)을 주고 저장하지 않는다', async () => {
      const created = await createViaApi(h, { title: '현재 제목' });
      await patch(created.post.id, { expectedVersion: 1, title: '두 번째 제목' });

      const response = await patch(created.post.id, { expectedVersion: 1, title: '낡은 저장' });

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'VERSION_CONFLICT',
        extraKeys: ['latest'],
        path: postPath(created.post.id),
      });
      expect((response.body.latest as AdminDetail).post).toMatchObject({
        title: '두 번째 제목',
        version: 2,
      });
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
      expect(stored).toMatchObject({ title: '두 번째 제목', version: 2 });
    });

    it('다른 글이 예약한 slug 로 바꾸면 409 SLUG_RESERVED 와 suggestions 를 주고 저장하지 않는다', async () => {
      await seedPost(h.prisma, { slug: 'taken' });
      const created = await createViaApi(h, { title: 'Mine' });

      const response = await patch(created.post.id, {
        expectedVersion: 1,
        title: '바뀌면 안 됨',
        slug: 'taken',
      });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('SLUG_RESERVED');
      expect(response.body.suggestions).toEqual(['taken-2', 'taken-3', 'taken-4']);
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
      expect(stored).toMatchObject({ title: 'Mine', slug: 'mine', version: 1 });
    });

    it('이 글의 이전 slug 로 되돌리면 409 SLUG_RESERVED 다', async () => {
      const seeded = await seedPost(h.prisma, {
        slug: 'first-name',
        publishedAt: daysFromNow(-10),
      });
      await patch(seeded.id, { expectedVersion: 1, slug: 'second-name' });

      const response = await patch(seeded.id, { expectedVersion: 2, slug: 'first-name' });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('SLUG_RESERVED');
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
      expect(stored).toMatchObject({ slug: 'second-name', version: 2 });
    });

    it('없는 카테고리면 400 VALIDATION_FAILED 이고 글은 그대로다', async () => {
      const created = await createViaApi(h, { title: 'keep' });

      const response = await patch(created.post.id, {
        expectedVersion: 1,
        title: '바뀌면 안 됨',
        categoryId: NOT_EXISTING_ID,
      });

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
      expect(stored).toMatchObject({ title: 'keep', version: 1 });
    });

    it('expectedVersion 이 없으면 400 VALIDATION_FAILED 다', async () => {
      const created = await createViaApi(h, { title: 'need version' });

      const response = await patch(created.post.id, { title: 'x' });

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('없는 글은 404 POST_NOT_FOUND 다', async () => {
      const response = await patch(NOT_EXISTING_ID, { expectedVersion: 1, title: 'x' });

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('POST_NOT_FOUND');
    });

    it('로그인하지 않으면 401 이다', async () => {
      const created = await createViaApi(h, { title: 'auth' });

      const response = await h
        .anonymous()
        .patch(postPath(created.post.id))
        .set('X-Requested-With', 'jblog')
        .send({ expectedVersion: 1, title: 'x' });

      expect(response.status).toBe(401);
    });
  });
});
