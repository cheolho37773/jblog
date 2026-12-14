import { randomUUID } from 'node:crypto';
import {
  type AdminDetail,
  createViaApi,
  eventsOf,
  NOT_EXISTING_ID,
  POSTS_PATH,
  postPath,
  seedCategory,
  seedPost,
  seedPublished,
} from './fixtures/admin-posts-app';
import {
  createMediaHarness,
  imageMarkdown,
  type MediaHarness,
  mediaPath,
  seedMedia,
  urlOf,
  usedPathsOf,
} from './fixtures/media-app';

// M3-11a 규약 2~5: 비울 수 있는 필드(coverImageUrl·categoryId·excerpt·seoTitle·seoDescription)의 null.
// 초안 PATCH 는 비우기, 생성·작업본 저장은 "없음". 비울 수 없는 필드의 null 은 400 VALIDATION_FAILED. 실제 PostgreSQL.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const CONFLICT = 409;

const NULLABLE_FIELDS = [
  'coverImageUrl',
  'categoryId',
  'excerpt',
  'seoTitle',
  'seoDescription',
] as const;

describe('비울 수 있는 필드의 null (M3-11a, 실제 PostgreSQL)', () => {
  let h: MediaHarness;

  beforeAll(async () => {
    h = await createMediaHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.reset();
  });

  const patch = (id: number, body: Record<string, unknown>) => h.patch(postPath(id), body);
  const putDraft = (id: number, body: Record<string, unknown>) =>
    h.put(`${postPath(id)}/draft`, {
      title: '작업본',
      contentMd: '작업본 본문',
      tags: [],
      ...body,
    });
  const storedPost = (id: number) => h.prisma.post.findUniqueOrThrow({ where: { id } });

  /** 다섯 필드를 모두 채운 초안. */
  async function createFilledDraft() {
    const category = await seedCategory(h.prisma);
    const created = await createViaApi(h, {
      title: '채운 초안',
      contentMd: '본문',
      tags: ['t'],
      excerpt: '요약',
      coverImageUrl: '/media/cover.webp',
      categoryId: category.id,
      seoTitle: 'SEO 제목',
      seoDescription: 'SEO 설명',
    });
    return { id: created.post.id, category };
  }

  describe('초안 PATCH: null = 비우기 (규약 2)', () => {
    it.each(NULLABLE_FIELDS)(
      '%s 에 null 을 보내면 비우고 version 을 1 올리며 다른 필드는 그대로 둔다',
      async (field) => {
        const { id } = await createFilledDraft();
        const before = await storedPost(id);

        const response = await patch(id, { expectedVersion: 1, [field]: null });

        expect(response.status).toBe(OK);
        const after = await storedPost(id);
        expect(after[field]).toBeNull();
        expect(after.version).toBe(2);
        const untouched = NULLABLE_FIELDS.filter((name) => name !== field);
        for (const name of untouched) expect(after[name]).toEqual(before[name]);
        expect(after).toMatchObject({ title: '채운 초안', contentMd: '본문', slug: before.slug });
        const detail = (await h.get(postPath(id))).body as AdminDetail;
        expect(detail.post[field]).toBeNull();
        expect(detail.post.version).toBe(2);
        expect(detail.post.tags.map((tag) => tag.name)).toEqual(['t']);
      },
    );

    it('초안 PATCH 의 null 비우기는 캐시 갱신 이벤트를 만들지 않는다', async () => {
      const { id } = await createFilledDraft();

      await patch(id, {
        expectedVersion: 1,
        coverImageUrl: null,
        categoryId: null,
        excerpt: null,
        seoTitle: null,
        seoDescription: null,
      });

      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('다섯 필드를 한 번에 null 로 보내면 모두 비운다', async () => {
      const { id } = await createFilledDraft();

      const response = await patch(id, {
        expectedVersion: 1,
        coverImageUrl: null,
        categoryId: null,
        excerpt: null,
        seoTitle: null,
        seoDescription: null,
      });

      expect(response.status).toBe(OK);
      expect(await storedPost(id)).toMatchObject({
        coverImageUrl: null,
        categoryId: null,
        excerpt: null,
        seoTitle: null,
        seoDescription: null,
        version: 2,
      });
    });

    it('필드를 빠뜨리면 그대로 둔다(null 과 구별한다)', async () => {
      const { id, category } = await createFilledDraft();

      await patch(id, { expectedVersion: 1, title: '제목만' });

      expect(await storedPost(id)).toMatchObject({
        excerpt: '요약',
        coverImageUrl: '/media/cover.webp',
        categoryId: category.id,
        seoTitle: 'SEO 제목',
        seoDescription: 'SEO 설명',
      });
    });

    it.each([
      ['빈 문자열', ''],
      ['공백', '   '],
    ])('excerpt 를 %s 로 보내도 비운다(null 과 같다)', async (_name, value) => {
      const { id } = await createFilledDraft();

      await patch(id, { expectedVersion: 1, excerpt: value });

      expect((await storedPost(id)).excerpt).toBeNull();
    });

    it('categoryId null 은 카테고리 존재 검사를 하지 않는다(카테고리가 이미 사라졌어도 비운다)', async () => {
      const { id, category } = await createFilledDraft();
      await h.prisma.category.delete({ where: { id: category.id } });

      const response = await patch(id, { expectedVersion: 1, categoryId: null });

      expect(response.status).toBe(OK);
      expect((await storedPost(id)).categoryId).toBeNull();
    });

    it('null 과 함께 보낸 다른 필드도 같은 요청에서 바뀌고 version 은 1만 오른다', async () => {
      const { id } = await createFilledDraft();

      await patch(id, { expectedVersion: 1, title: '새 제목', coverImageUrl: null });

      expect(await storedPost(id)).toMatchObject({
        title: '새 제목',
        coverImageUrl: null,
        version: 2,
      });
    });
  });

  describe('값이 있으면 기존 검증 그대로 (규약 6)', () => {
    it('없는 categoryId 는 400 이고 아무것도 바꾸지 않는다', async () => {
      const { id } = await createFilledDraft();

      const response = await patch(id, { expectedVersion: 1, categoryId: NOT_EXISTING_ID });

      expect(response.status).toBe(BAD_REQUEST);
      expect(await storedPost(id)).toMatchObject({
        version: 1,
        coverImageUrl: '/media/cover.webp',
      });
    });

    it.each([
      ['coverImageUrl', 123],
      ['categoryId', 'abc'],
      ['excerpt', 7],
      ['seoTitle', true],
      ['seoDescription', {}],
    ])('%s 가 문자열·정수가 아니면 400 VALIDATION_FAILED 다', async (field, value) => {
      const { id } = await createFilledDraft();

      const response = await patch(id, { expectedVersion: 1, [field]: value });

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
      expect((await storedPost(id)).version).toBe(1);
    });

    it('excerpt 가 300자를 넘으면 400 이다', async () => {
      const { id } = await createFilledDraft();

      const response = await patch(id, { expectedVersion: 1, excerpt: 'a'.repeat(301) });

      expect(response.status).toBe(BAD_REQUEST);
    });
  });

  describe('비울 수 없는 필드의 null 은 400 VALIDATION_FAILED (규약 4)', () => {
    const NON_NULLABLE = ['title', 'contentMd', 'tags', 'slug', 'isFeatured', 'expectedVersion'];

    it.each(NON_NULLABLE)(
      'PATCH 의 %s 가 null 이면 400 이고 메시지에 필드 이름이 있으며 데이터는 그대로다',
      async (field) => {
        const { id } = await createFilledDraft();

        const response = await patch(id, { expectedVersion: 1, [field]: null });

        expect(response.status).toBe(BAD_REQUEST);
        expect(response.body.code).toBe('VALIDATION_FAILED');
        expect(JSON.stringify(response.body.message)).toContain(field);
        expect(await storedPost(id)).toMatchObject({ version: 1, title: '채운 초안' });
      },
    );

    it.each(['title', 'contentMd', 'tags', 'slug', 'isFeatured'])(
      'POST 의 %s 가 null 이면 400 이고 메시지에 필드 이름이 있으며 글을 만들지 않는다',
      async (field) => {
        const response = await h.post(POSTS_PATH, {
          title: 'valid',
          contentMd: 'body',
          tags: [],
          [field]: null,
        });

        expect(response.status).toBe(BAD_REQUEST);
        expect(response.body.code).toBe('VALIDATION_FAILED');
        expect(JSON.stringify(response.body.message)).toContain(field);
        expect(await h.prisma.post.count()).toBe(0);
      },
    );

    it.each(['title', 'contentMd', 'tags', 'expectedPostVersion'])(
      'PUT 작업본 최초 생성의 %s 가 null 이면 400 이고 메시지에 필드 이름이 있으며 작업본을 만들지 않는다',
      async (field) => {
        const seeded = await seedPublished(h.prisma);

        const response = await putDraft(seeded.id, { expectedPostVersion: 1, [field]: null });

        expect(response.status).toBe(BAD_REQUEST);
        expect(response.body.code).toBe('VALIDATION_FAILED');
        expect(JSON.stringify(response.body.message)).toContain(field);
        expect(await h.prisma.postDraft.count()).toBe(0);
      },
    );

    it.each(['draftId', 'expectedVersion'])(
      'PUT 작업본 재저장의 %s 가 null 이면 400 이고 메시지에 필드 이름이 있으며 작업본은 그대로다',
      async (field) => {
        const seeded = await seedPublished(h.prisma);
        const first = (await putDraft(seeded.id, { expectedPostVersion: 1 })).body as AdminDetail;
        const resave = { draftId: first.draft?.draftId, expectedVersion: 1, title: '바꾼 제목' };

        const response = await putDraft(seeded.id, { ...resave, [field]: null });

        expect(response.status).toBe(BAD_REQUEST);
        expect(response.body.code).toBe('VALIDATION_FAILED');
        expect(JSON.stringify(response.body.message)).toContain(field);
        const draft = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: seeded.id } });
        expect(draft).toMatchObject({ title: '작업본', version: 1 });
      },
    );
  });

  describe('생성·작업본 저장: null = 없음 (규약 3)', () => {
    it('생성에서 다섯 필드를 null 로 보내면 빠뜨린 것과 같은 결과(비어 있는 글)다', async () => {
      const nulls = Object.fromEntries(NULLABLE_FIELDS.map((field) => [field, null]));

      const withNulls = await h.post(POSTS_PATH, {
        title: 'null 생성',
        contentMd: 'body',
        tags: [],
        ...nulls,
      });
      const omitted = await h.post(POSTS_PATH, { title: '생략 생성', contentMd: 'body', tags: [] });

      expect(withNulls.status).toBe(CREATED);
      expect(omitted.status).toBe(CREATED);
      const stored = await storedPost((withNulls.body as AdminDetail).post.id);
      const baseline = await storedPost((omitted.body as AdminDetail).post.id);
      for (const field of NULLABLE_FIELDS) {
        expect(stored[field]).toBeNull();
        expect(stored[field]).toEqual(baseline[field]);
      }
      expect(stored).toMatchObject({ status: 'DRAFT', version: 1 });
    });

    it.each(NULLABLE_FIELDS)('생성에서 %s 하나만 null 이어도 201 이다', async (field) => {
      const response = await h.post(POSTS_PATH, {
        title: '하나만 null',
        contentMd: 'body',
        tags: [],
        [field]: null,
      });

      expect(response.status).toBe(CREATED);
      expect((response.body as AdminDetail).post[field]).toBeNull();
    });

    it('생성에서 categoryId null 은 카테고리 존재 검사를 하지 않는다', async () => {
      const response = await h.post(POSTS_PATH, {
        title: '카테고리 없음',
        contentMd: 'body',
        tags: [],
        categoryId: null,
      });

      expect(response.status).toBe(CREATED);
    });

    it('작업본 저장(전체 교체)에서 다섯 필드를 null 로 보내면 비어 있는 작업본이다', async () => {
      const seeded = await seedPublished(h.prisma, { excerpt: '공개 요약' });
      const nulls = Object.fromEntries(NULLABLE_FIELDS.map((field) => [field, null]));

      const response = await putDraft(seeded.id, { expectedPostVersion: 1, ...nulls });

      expect(response.status).toBe(OK);
      const draft = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: seeded.id } });
      expect(draft).toMatchObject(nulls);
      expect((response.body as AdminDetail).draft).toMatchObject(nulls);
    });

    it('작업본 재저장도 전체 교체라 이전에 채운 필드를 null 로 비운다', async () => {
      const category = await seedCategory(h.prisma);
      const seeded = await seedPublished(h.prisma);
      const first = await putDraft(seeded.id, {
        expectedPostVersion: 1,
        excerpt: '요약',
        coverImageUrl: '/media/c.webp',
        categoryId: category.id,
        seoTitle: 's',
        seoDescription: 'd',
      });
      const draftId = (first.body as AdminDetail).draft?.draftId;

      const response = await putDraft(seeded.id, {
        draftId,
        expectedVersion: 1,
        excerpt: null,
        coverImageUrl: null,
        categoryId: null,
        seoTitle: null,
        seoDescription: null,
      });

      expect(response.status).toBe(OK);
      const draft = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: seeded.id } });
      expect(draft).toMatchObject({
        excerpt: null,
        coverImageUrl: null,
        categoryId: null,
        seoTitle: null,
        seoDescription: null,
        version: 2,
      });
    });

    it('작업본 저장에서 categoryId null 은 카테고리 존재 검사를 하지 않는다', async () => {
      const seeded = await seedPublished(h.prisma);

      const response = await putDraft(seeded.id, { expectedPostVersion: 1, categoryId: null });

      expect(response.status).toBe(OK);
    });

    it('작업본 저장에서 값이 있는 없는 categoryId 는 여전히 400 이다', async () => {
      const seeded = await seedPublished(h.prisma);

      const response = await putDraft(seeded.id, {
        expectedPostVersion: 1,
        categoryId: NOT_EXISTING_ID,
      });

      expect(response.status).toBe(BAD_REQUEST);
    });
  });

  describe('커버 null → 미디어 사용처 다시 계산 (규약 5)', () => {
    it('커버로만 쓰던 미디어는 커버를 비우면 사용처가 사라져 삭제 204 다', async () => {
      const media = await seedMedia(h.prisma, { withFile: true });
      const created = await createViaApi(h, { title: '커버만', coverImageUrl: urlOf(media.path) });
      expect(await usedPathsOf(h.prisma, 'post', created.post.id)).toEqual([media.path]);

      const cleared = await patch(created.post.id, { expectedVersion: 1, coverImageUrl: null });

      expect(cleared.status).toBe(OK);
      expect(await usedPathsOf(h.prisma, 'post', created.post.id)).toEqual([]);
      const removed = await h.del(mediaPath(media.id));
      expect(removed.status).toBe(NO_CONTENT);
      expect(await h.prisma.media.count()).toBe(0);
    });

    it('커버를 비워도 본문 이미지의 사용처는 남는다(저장된 본문 기준으로 다시 계산)', async () => {
      const cover = await seedMedia(h.prisma);
      const inBody = await seedMedia(h.prisma);
      const created = await createViaApi(h, {
        title: '커버+본문',
        contentMd: imageMarkdown(inBody.path),
        coverImageUrl: urlOf(cover.path),
      });

      await patch(created.post.id, { expectedVersion: 1, coverImageUrl: null });

      expect(await usedPathsOf(h.prisma, 'post', created.post.id)).toEqual([inBody.path]);
      expect((await h.del(mediaPath(cover.id))).status).toBe(NO_CONTENT);
      expect((await h.del(mediaPath(inBody.id))).status).toBe(CONFLICT);
    });

    it('같은 미디어가 본문에도 있으면 커버를 비워도 사용처는 남아 삭제는 409 MEDIA_IN_USE 다', async () => {
      const media = await seedMedia(h.prisma);
      const created = await createViaApi(h, {
        title: '둘 다',
        contentMd: imageMarkdown(media.path),
        coverImageUrl: urlOf(media.path),
      });

      await patch(created.post.id, { expectedVersion: 1, coverImageUrl: null });

      const response = await h.del(mediaPath(media.id));
      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('MEDIA_IN_USE');
    });

    it('커버를 비웠어도 본문에 파일 UUID 가 남아 있으면 삭제는 여전히 409 다(UUID 안전장치)', async () => {
      const uuid = randomUUID();
      const media = await seedMedia(h.prisma, { path: `2026/12/${uuid}.webp` });
      const created = await createViaApi(h, {
        title: 'UUID 본문',
        contentMd: `본문에 적힌 파일 ${uuid}`,
        coverImageUrl: urlOf(media.path),
      });

      await patch(created.post.id, { expectedVersion: 1, coverImageUrl: null });

      expect(await usedPathsOf(h.prisma, 'post', created.post.id)).toEqual([]);
      const response = await h.del(mediaPath(media.id));
      expect(response.status).toBe(CONFLICT);
      expect(await h.prisma.media.count()).toBe(1);
    });

    it('커버를 새 URL 로 바꾸면 이전 커버의 사용처는 사라지고 새 커버가 기록된다', async () => {
      const oldCover = await seedMedia(h.prisma);
      const newCover = await seedMedia(h.prisma);
      const created = await createViaApi(h, { title: '교체', coverImageUrl: urlOf(oldCover.path) });

      await patch(created.post.id, { expectedVersion: 1, coverImageUrl: urlOf(newCover.path) });

      expect(await usedPathsOf(h.prisma, 'post', created.post.id)).toEqual([newCover.path]);
    });

    it('커버 null 이 아닌 다른 필드 null(요약)은 사용처에 영향을 주지 않는다', async () => {
      const media = await seedMedia(h.prisma);
      const created = await createViaApi(h, {
        title: '요약 비우기',
        excerpt: '요약',
        coverImageUrl: urlOf(media.path),
      });

      await patch(created.post.id, { expectedVersion: 1, excerpt: null });

      expect(await usedPathsOf(h.prisma, 'post', created.post.id)).toEqual([media.path]);
    });
  });

  describe('발행 글 PATCH 회귀', () => {
    it('발행 글에 null 비우기를 보내도 409 POST_PUBLISHED_USE_DRAFT 이고 아무것도 바꾸지 않는다', async () => {
      const seeded = await seedPublished(h.prisma, { excerpt: '공개 요약' });

      const response = await patch(seeded.id, { expectedVersion: 1, excerpt: null });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('POST_PUBLISHED_USE_DRAFT');
      expect(await storedPost(seeded.id)).toMatchObject({ excerpt: '공개 요약', version: 1 });
    });

    it('없는 글에 null 비우기를 보내면 404 POST_NOT_FOUND 다', async () => {
      const response = await patch(NOT_EXISTING_ID, { expectedVersion: 1, coverImageUrl: null });

      expect(response.status).toBe(404);
      expect(response.body.code).toBe('POST_NOT_FOUND');
    });

    it('expectedVersion 이 다르면 null 비우기도 409 이고 비우지 않는다', async () => {
      const seeded = await seedPost(h.prisma, { excerpt: '요약' });

      const response = await patch(seeded.id, { expectedVersion: 9, excerpt: null });

      expect(response.status).toBe(CONFLICT);
      expect((await storedPost(seeded.id)).excerpt).toBe('요약');
    });
  });
});
