import { expectErrorShape } from './fixtures/error-body';
import {
  type AdminDetail,
  createHarness,
  eventsOf,
  type Harness,
  NOT_EXISTING_ID,
  POSTS_PATH,
  postPath,
  seedCategory,
  seedPost,
  slugRowsOf,
} from './fixtures/admin-posts-app';

// M3-05 규약 1·2·10: 글 생성(POST /api/admin/posts), 자동 slug, slug 예약. 실제 PostgreSQL.

const CREATED = 201;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CONFLICT = 409;
const SUGGESTION_COUNT = 3;

describe('글 생성 POST /api/admin/posts (실제 PostgreSQL)', () => {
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

  const create = (body: Record<string, unknown>) =>
    h.post(POSTS_PATH, { contentMd: '본문', tags: [], ...body });

  describe('성공', () => {
    it('초안(DRAFT)·version 1·발행일 없음으로 만들고 작업본은 null 이다', async () => {
      const response = await create({ title: 'Hello World', contentMd: '본문입니다', tags: [] });

      expect(response.status).toBe(CREATED);
      const { post, draft } = response.body as AdminDetail;
      expect(draft).toBeNull();
      expect(post).toMatchObject({
        title: 'Hello World',
        contentMd: '본문입니다',
        state: 'DRAFT',
        version: 1,
        publishedAt: null,
        isFeatured: false,
        tags: [],
      });
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: post.id } });
      expect(stored.status).toBe('DRAFT');
      expect(stored.version).toBe(1);
      expect(stored.publishedAt).toBeNull();
    });

    it('영문 제목에서 slug 를 만들고 PostSlug 에 현재 slug 1행을 남긴다', async () => {
      const { post } = (await create({ title: 'Hello, World!' })).body as AdminDetail;

      expect(post.slug).toBe('hello-world');
      const rows = await slugRowsOf(h.prisma, post.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ slug: 'hello-world', isCurrent: true, postId: post.id });
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: post.id } });
      expect(stored.slug).toBe('hello-world');
    });

    it('한글 제목처럼 slug 가 빈 값이면 post-<글 id> 가 된다', async () => {
      const { post } = (await create({ title: '안녕하세요' })).body as AdminDetail;

      expect(post.slug).toBe(`post-${post.id}`);
      const rows = await slugRowsOf(h.prisma, post.id);
      expect(rows.map((row) => row.slug)).toEqual([`post-${post.id}`]);
    });

    it('같은 제목을 또 만들면 -2, -3 을 붙여 오류 없이 만든다', async () => {
      const first = (await create({ title: 'Same Title' })).body as AdminDetail;
      const second = (await create({ title: 'Same Title' })).body as AdminDetail;
      const third = (await create({ title: 'Same Title' })).body as AdminDetail;

      expect([first.post.slug, second.post.slug, third.post.slug]).toEqual([
        'same-title',
        'same-title-2',
        'same-title-3',
      ]);
    });

    it('자동 slug 는 이미 예약된 -2 를 건너뛰고 첫 빈 값을 쓴다', async () => {
      await seedPost(h.prisma, { slug: 'topic' });
      await seedPost(h.prisma, { slug: 'topic-2' });

      const { post } = (await create({ title: 'Topic' })).body as AdminDetail;

      expect(post.slug).toBe('topic-3');
    });

    it('요청에 slug 가 있으면 제목과 상관없이 그대로 쓴다', async () => {
      const { post } = (await create({ title: '아무 제목', slug: 'my-own-slug' }))
        .body as AdminDetail;

      expect(post.slug).toBe('my-own-slug');
    });

    it('글 생성은 캐시 갱신 이벤트를 만들지 않는다', async () => {
      const response = await create({ title: 'No Event' });

      expect(response.status).toBe(CREATED);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('만든 글을 상세 조회로 그대로 읽을 수 있다', async () => {
      const { post } = (await create({ title: 'Readable' })).body as AdminDetail;

      const response = await h.get(postPath(post.id));

      expect(response.status).toBe(200);
      expect((response.body as AdminDetail).post.id).toBe(post.id);
    });
  });

  describe('거부', () => {
    it('직접 적은 slug 가 이미 예약돼 있으면 409 SLUG_RESERVED 와 -2 부터 빈 값 3개를 준다', async () => {
      await seedPost(h.prisma, { slug: 'taken' });

      const response = await create({ title: 'x', slug: 'taken' });

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'SLUG_RESERVED',
        extraKeys: ['suggestions'],
        path: POSTS_PATH,
      });
      expect(response.body.suggestions).toEqual(['taken-2', 'taken-3', 'taken-4']);
      expect(await h.prisma.post.count()).toBe(1);
    });

    it('제안 slug 는 이미 예약된 값을 건너뛰고 3개를 채운다', async () => {
      await seedPost(h.prisma, { slug: 'taken' });
      await seedPost(h.prisma, { slug: 'taken-2' });
      await seedPost(h.prisma, { slug: 'taken-4' });

      const response = await create({ title: 'x', slug: 'taken' });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.suggestions).toEqual(['taken-3', 'taken-5', 'taken-6']);
      expect(response.body.suggestions).toHaveLength(SUGGESTION_COUNT);
    });

    it('삭제된 글의 slug(postId null)도 계속 예약돼 있어 409 SLUG_RESERVED 다', async () => {
      const gone = await seedPost(h.prisma, { slug: 'gone' });
      await h.prisma.post.delete({ where: { id: gone.id } });

      const response = await create({ title: 'x', slug: 'gone' });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('SLUG_RESERVED');
    });

    it('없는 카테고리면 400 VALIDATION_FAILED 이고 아무것도 만들지 않는다', async () => {
      const response = await create({ title: 'Bad Category', categoryId: NOT_EXISTING_ID });

      expect(response.status).toBe(BAD_REQUEST);
      expectErrorShape(response.body, {
        statusCode: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        path: POSTS_PATH,
      });
      expect(await h.prisma.post.count()).toBe(0);
      expect(await h.prisma.postSlug.count()).toBe(0);
    });

    it.each([
      ['제목 없음', { contentMd: '본문', tags: [] }],
      ['대문자 slug', { title: 'x', slug: 'Upper' }],
      ['tags 가 배열이 아님', { title: 'x', tags: 'a' }],
    ])('입력 검증 실패는 400 VALIDATION_FAILED (%s)', async (_name, body) => {
      const response = await h.post(POSTS_PATH, body);

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
      expect(await h.prisma.post.count()).toBe(0);
    });

    it('로그인하지 않으면 401 이다', async () => {
      const response = await h
        .anonymous()
        .post(POSTS_PATH)
        .set('X-Requested-With', 'jblog')
        .send({ title: 'x', contentMd: '', tags: [] });

      expect(response.status).toBe(UNAUTHORIZED);
      expect(await h.prisma.post.count()).toBe(0);
    });

    it('CSRF 헤더가 없으면 403 CSRF_REQUIRED 다', async () => {
      const response = await h
        .anonymous()
        .post(POSTS_PATH)
        .set('Cookie', `jb_at=${h.admin.access}`)
        .send({ title: 'x', contentMd: '', tags: [] });

      expect(response.status).toBe(FORBIDDEN);
      expect(response.body.code).toBe('CSRF_REQUIRED');
    });
  });

  describe('상세 조회 GET /api/admin/posts/:id', () => {
    it('없는 글은 404 POST_NOT_FOUND 다', async () => {
      const response = await h.get(postPath(NOT_EXISTING_ID));

      expect(response.status).toBe(NOT_FOUND);
      expectErrorShape(response.body, {
        statusCode: NOT_FOUND,
        code: 'POST_NOT_FOUND',
        path: postPath(NOT_EXISTING_ID),
      });
    });

    it('카테고리를 지정한 글은 categoryId 를 돌려준다', async () => {
      const category = await seedCategory(h.prisma);

      const { post } = (await create({ title: 'With Category', categoryId: category.id }))
        .body as AdminDetail;

      expect(post.categoryId).toBe(category.id);
    });
  });
});
