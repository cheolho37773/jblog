import { randomUUID } from 'node:crypto';
import { expectErrorShape } from './fixtures/error-body';
import {
  type AdminDetail,
  createHarness,
  eventsOf,
  type Harness,
  NOT_EXISTING_ID,
  postPath,
  seedCategory,
  seedDraftOf,
  seedPost,
  seedPublished,
  seedScheduled,
} from './fixtures/admin-posts-app';

// M3-06 규약 1~3, 9: 작업본 저장 PUT /api/admin/posts/:id/draft (최초 생성·재저장). 실제 PostgreSQL.
// 작업본이 있는 상태는 PostDraft 를 DB 에 직접 넣어 준비한다.

const OK = 200;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const CONFLICT = 409;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('작업본 저장 PUT …/draft (실제 PostgreSQL)', () => {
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

  const draftPath = (id: number) => `${postPath(id)}/draft`;
  const body = (extra: Record<string, unknown> = {}) => ({
    title: '새 제목',
    contentMd: '새 본문',
    tags: [],
    ...extra,
  });
  const put = (id: number, payload: Record<string, unknown>) => h.put(draftPath(id), payload);
  const storedPost = (id: number) => h.prisma.post.findUniqueOrThrow({ where: { id } });

  describe('최초 생성 (expectedPostVersion)', () => {
    it('발행 글에 작업본을 만든다: draft version 1·baseVersion=Post.version, Post 는 그대로, 이벤트 없음', async () => {
      const seeded = await seedPublished(h.prisma, {
        slug: 'live',
        title: '공개 제목',
        contentMd: '공개 본문',
        version: 3,
      });

      const response = await put(seeded.id, body({ expectedPostVersion: 3 }));

      expect(response.status).toBe(OK);
      const { post, draft } = response.body as AdminDetail;
      expect(post).toMatchObject({ title: '공개 제목', contentMd: '공개 본문', version: 3 });
      expect(draft).toMatchObject({
        title: '새 제목',
        contentMd: '새 본문',
        version: 1,
        baseVersion: 3,
      });
      expect(draft?.draftId).toMatch(UUID_PATTERN);
      const stored = await storedPost(seeded.id);
      expect(stored).toMatchObject({ title: '공개 제목', version: 3, status: 'PUBLISHED' });
      expect(await h.prisma.postDraft.count({ where: { postId: seeded.id } })).toBe(1);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('예약 글에도 작업본을 만들 수 있다', async () => {
      const seeded = await seedScheduled(h.prisma);

      const response = await put(seeded.id, body({ expectedPostVersion: 1 }));

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post.state).toBe('SCHEDULED');
      expect((response.body as AdminDetail).draft?.baseVersion).toBe(1);
    });

    it('본문은 전체 교체라 빠진 선택 필드는 null 로 저장한다', async () => {
      const seeded = await seedPublished(h.prisma, { excerpt: '공개 요약' });

      const response = await put(seeded.id, body({ expectedPostVersion: 1 }));

      const draft = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: seeded.id } });
      expect(draft).toMatchObject({
        excerpt: null,
        coverImageUrl: null,
        categoryId: null,
        seoTitle: null,
        seoDescription: null,
      });
      expect((response.body as AdminDetail).draft).toMatchObject({
        excerpt: null,
        coverImageUrl: null,
        categoryId: null,
        seoTitle: null,
        seoDescription: null,
      });
    });

    it('보낸 선택 필드는 그대로 저장하고, 요약이 공백뿐이면 null 이다', async () => {
      const category = await seedCategory(h.prisma);
      const seeded = await seedPublished(h.prisma);

      const full = await put(
        seeded.id,
        body({
          expectedPostVersion: 1,
          excerpt: '내 요약',
          coverImageUrl: '/media/cover.webp',
          categoryId: category.id,
          seoTitle: 'SEO 제목',
          seoDescription: 'SEO 설명',
        }),
      );

      expect((full.body as AdminDetail).draft).toMatchObject({
        excerpt: '내 요약',
        coverImageUrl: '/media/cover.webp',
        categoryId: category.id,
        seoTitle: 'SEO 제목',
        seoDescription: 'SEO 설명',
      });
      await h.prisma.postDraft.deleteMany();
      const blank = await put(seeded.id, body({ expectedPostVersion: 1, excerpt: ' \n ' }));
      expect((blank.body as AdminDetail).draft?.excerpt).toBeNull();
    });

    it('태그는 앞뒤 공백 제거·빈 이름 제외·중복 제거 후 이름 배열로만 저장하고 Tag 행을 만들지 않는다', async () => {
      const seeded = await seedPublished(h.prisma);

      const response = await put(
        seeded.id,
        body({ expectedPostVersion: 1, tags: ['  nest ', 'nest', '', '   ', 'prisma'] }),
      );

      expect((response.body as AdminDetail).draft?.tags).toEqual(['nest', 'prisma']);
      expect(await h.prisma.tag.count()).toBe(0);
      expect(await h.prisma.postTag.count()).toBe(0);
    });

    it('작업본을 저장해도 공개 API·내부 API 응답은 달라지지 않는다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'unchanged', contentMd: '공개 본문' });
      const publicBefore = (await h.anonymous().get('/api/posts/unchanged')).body;
      const internalBefore = (await h.internal('unchanged')).body;

      const saved = await put(
        seeded.id,
        body({ expectedPostVersion: 1, title: '다른 제목', contentMd: '다른' }),
      );

      expect(saved.status).toBe(OK);

      expect((await h.anonymous().get('/api/posts/unchanged')).body).toEqual(publicBefore);
      expect((await h.internal('unchanged')).body).toEqual(internalBefore);
    });

    it('작업본이 생기면 상세 draft·목록 hasDraft·editing 필터에 반영된다', async () => {
      const seeded = await seedPublished(h.prisma);
      await put(seeded.id, body({ expectedPostVersion: 1 }));

      const detail = (await h.get(postPath(seeded.id))).body as AdminDetail;
      const list = (await h.get('/api/admin/posts?status=editing')).body;

      expect(detail.draft?.title).toBe('새 제목');
      expect(list.items.map((item: { id: number }) => item.id)).toEqual([seeded.id]);
      expect(list.items[0].hasDraft).toBe(true);
    });
  });

  describe('최초 생성 거부', () => {
    it('DRAFT 글은 409 POST_NOT_PUBLISHED 와 latest 를 준다', async () => {
      const seeded = await seedPost(h.prisma);

      const response = await put(seeded.id, body({ expectedPostVersion: 1 }));

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'POST_NOT_PUBLISHED',
        path: draftPath(seeded.id),
        extraKeys: ['latest'],
      });
      expect((response.body.latest as AdminDetail).post.state).toBe('DRAFT');
      expect(await h.prisma.postDraft.count()).toBe(0);
    });

    it('이미 작업본이 있으면 409 DRAFT_EXISTS 와 기존 작업본이 담긴 latest 를 준다', async () => {
      const seeded = await seedPublished(h.prisma);
      const existing = await seedDraftOf(h.prisma, seeded.id);

      const response = await put(seeded.id, body({ expectedPostVersion: 1 }));

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'DRAFT_EXISTS',
        path: draftPath(seeded.id),
        extraKeys: ['latest'],
      });
      expect((response.body.latest as AdminDetail).draft?.draftId).toBe(existing.id);
      const stored = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: seeded.id } });
      expect(stored.title).toBe('작업본 제목');
    });

    it('expectedPostVersion 이 Post.version 과 다르면 409 POST_CHANGED 와 latest 를 준다', async () => {
      const seeded = await seedPublished(h.prisma, { version: 4 });

      const response = await put(seeded.id, body({ expectedPostVersion: 3 }));

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('POST_CHANGED');
      expect((response.body.latest as AdminDetail).post.version).toBe(4);
      expect(await h.prisma.postDraft.count()).toBe(0);
    });

    it('작업본도 있고 expectedPostVersion 도 틀리면 DRAFT_EXISTS 가 먼저다', async () => {
      const seeded = await seedPublished(h.prisma, { version: 4 });
      await seedDraftOf(h.prisma, seeded.id, 4);

      const response = await put(seeded.id, body({ expectedPostVersion: 1 }));

      expect(response.body.code).toBe('DRAFT_EXISTS');
    });

    it('없는 카테고리는 400 VALIDATION_FAILED 이고 작업본을 만들지 않는다', async () => {
      const seeded = await seedPublished(h.prisma);

      const response = await put(
        seeded.id,
        body({ expectedPostVersion: 1, categoryId: NOT_EXISTING_ID }),
      );

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
      expect(await h.prisma.postDraft.count()).toBe(0);
    });

    it('없는 글은 404 POST_NOT_FOUND 다', async () => {
      const response = await put(NOT_EXISTING_ID, body({ expectedPostVersion: 1 }));

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('POST_NOT_FOUND');
    });

    it('로그인하지 않으면 401 이다', async () => {
      const seeded = await seedPublished(h.prisma);

      const response = await h
        .anonymous()
        .put(draftPath(seeded.id))
        .set('X-Requested-With', 'jblog')
        .send(body({ expectedPostVersion: 1 }));

      expect(response.status).toBe(401);
    });
  });

  describe('요청 방식은 정확히 하나여야 한다 (400 VALIDATION_FAILED)', () => {
    const DRAFT_ID = randomUUID();
    it.each([
      ['아무것도 없음', {}],
      [
        'expectedPostVersion 과 draftId·expectedVersion 모두',
        {
          expectedPostVersion: 1,
          draftId: DRAFT_ID,
          expectedVersion: 1,
        },
      ],
      ['draftId 만', { draftId: DRAFT_ID }],
      ['expectedVersion 만', { expectedVersion: 1 }],
      ['expectedPostVersion 과 draftId', { expectedPostVersion: 1, draftId: DRAFT_ID }],
      ['expectedPostVersion 과 expectedVersion', { expectedPostVersion: 1, expectedVersion: 1 }],
    ])('%s', async (_name, selector) => {
      const seeded = await seedPublished(h.prisma);
      const existing = await seedDraftOf(h.prisma, seeded.id);

      const response = await put(seeded.id, body(selector));

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
      const stored = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: seeded.id } });
      expect(stored).toMatchObject({ id: existing.id, version: 1, title: '작업본 제목' });
    });

    it.each([
      ['title 없음', { contentMd: 'x', tags: [], expectedPostVersion: 1 }],
      ['contentMd 없음', { title: 'x', tags: [], expectedPostVersion: 1 }],
      ['tags 없음', { title: 'x', contentMd: 'x', expectedPostVersion: 1 }],
    ])('필수 본문 필드 누락(%s)도 400 이다', async (_name, payload) => {
      const seeded = await seedPublished(h.prisma);

      const response = await put(seeded.id, payload);

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('재저장 (draftId + expectedVersion)', () => {
    it('작업본 version 을 1 올리고 baseVersion·draftId 는 유지하며 Post 와 이벤트는 건드리지 않는다', async () => {
      const seeded = await seedPublished(h.prisma, { version: 5 });
      const existing = await seedDraftOf(h.prisma, seeded.id, { baseVersion: 2 });

      const response = await put(
        seeded.id,
        body({ draftId: existing.id, expectedVersion: 1, title: '고친 제목' }),
      );

      expect(response.status).toBe(OK);
      const { post, draft } = response.body as AdminDetail;
      expect(post.version).toBe(5);
      expect(draft).toMatchObject({
        draftId: existing.id,
        version: 2,
        baseVersion: 2,
        title: '고친 제목',
      });
      expect((await storedPost(seeded.id)).version).toBe(5);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('연속 재저장마다 version 이 1씩 오른다', async () => {
      const seeded = await seedPublished(h.prisma);
      const existing = await seedDraftOf(h.prisma, seeded.id);

      await put(seeded.id, body({ draftId: existing.id, expectedVersion: 1 }));
      const response = await put(seeded.id, body({ draftId: existing.id, expectedVersion: 2 }));

      expect((response.body as AdminDetail).draft?.version).toBe(3);
    });

    it('재저장도 전체 교체라 빠진 선택 필드는 null 이 되고 태그는 이름 배열로 정리된다', async () => {
      const seeded = await seedPublished(h.prisma);
      const existing = await seedDraftOf(h.prisma, seeded.id, {
        excerpt: '이전 요약',
        seoTitle: '이전 SEO',
        tags: ['old'],
      });

      const response = await put(
        seeded.id,
        body({ draftId: existing.id, expectedVersion: 1, tags: [' a ', 'a', 'b'] }),
      );

      expect((response.body as AdminDetail).draft).toMatchObject({
        excerpt: null,
        seoTitle: null,
        tags: ['a', 'b'],
      });
      expect(await h.prisma.tag.count()).toBe(0);
    });

    it('예약 글의 작업본도 재저장할 수 있다', async () => {
      const seeded = await seedScheduled(h.prisma);
      const existing = await seedDraftOf(h.prisma, seeded.id);

      const response = await put(seeded.id, body({ draftId: existing.id, expectedVersion: 1 }));

      expect(response.status).toBe(OK);
    });

    it('작업본이 없으면 409 DRAFT_REPLACED 이고 latest.draft 는 null 이다', async () => {
      const seeded = await seedPublished(h.prisma);

      const response = await put(seeded.id, body({ draftId: randomUUID(), expectedVersion: 1 }));

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'DRAFT_REPLACED',
        path: draftPath(seeded.id),
        extraKeys: ['latest'],
      });
      expect((response.body.latest as AdminDetail).draft).toBeNull();
      expect(await h.prisma.postDraft.count()).toBe(0);
    });

    it('draftId 가 다르면 409 DRAFT_REPLACED 이고 latest 에 현재 작업본이 담긴다', async () => {
      const seeded = await seedPublished(h.prisma);
      const current = await seedDraftOf(h.prisma, seeded.id);

      const response = await put(seeded.id, body({ draftId: randomUUID(), expectedVersion: 1 }));

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('DRAFT_REPLACED');
      expect((response.body.latest as AdminDetail).draft?.draftId).toBe(current.id);
      const stored = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: seeded.id } });
      expect(stored).toMatchObject({ version: 1, title: '작업본 제목' });
    });

    it('draftId 는 같은데 version 이 다르면 409 VERSION_CONFLICT 와 현재 작업본(latest)을 준다', async () => {
      const seeded = await seedPublished(h.prisma);
      const current = await seedDraftOf(h.prisma, seeded.id, { version: 3 });

      const response = await put(seeded.id, body({ draftId: current.id, expectedVersion: 1 }));

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('VERSION_CONFLICT');
      expect((response.body.latest as AdminDetail).draft).toMatchObject({
        draftId: current.id,
        version: 3,
      });
      const stored = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: seeded.id } });
      expect(stored).toMatchObject({ version: 3, title: '작업본 제목' });
    });

    it('DRAFT 글의 재저장은 409 POST_NOT_PUBLISHED 다', async () => {
      const seeded = await seedPost(h.prisma);

      const response = await put(seeded.id, body({ draftId: randomUUID(), expectedVersion: 1 }));

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('POST_NOT_PUBLISHED');
    });

    it('없는 카테고리는 400 이고 작업본은 그대로다', async () => {
      const seeded = await seedPublished(h.prisma);
      const current = await seedDraftOf(h.prisma, seeded.id);

      const response = await put(
        seeded.id,
        body({ draftId: current.id, expectedVersion: 1, categoryId: NOT_EXISTING_ID }),
      );

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
      const stored = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: seeded.id } });
      expect(stored).toMatchObject({ version: 1, title: '작업본 제목' });
    });

    it('없는 글은 404 POST_NOT_FOUND 다', async () => {
      const response = await put(
        NOT_EXISTING_ID,
        body({ draftId: randomUUID(), expectedVersion: 1 }),
      );

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('POST_NOT_FOUND');
    });
  });

  it('발행·예약 글 PATCH 는 여전히 409 POST_PUBLISHED_USE_DRAFT 다 (M3-05 회귀)', async () => {
    const seeded = await seedPublished(h.prisma);

    const response = await h.patch(postPath(seeded.id), { expectedVersion: 1, title: 'x' });

    expect(response.status).toBe(CONFLICT);
    expect(response.body.code).toBe('POST_PUBLISHED_USE_DRAFT');
  });
});
