import { randomUUID } from 'node:crypto';
import { expectErrorShape } from './fixtures/error-body';
import { sleep } from './fixtures/revalidate-app';
import {
  type AdminDetail,
  createHarness,
  daysFromNow,
  eventsOf,
  type Harness,
  NOT_EXISTING_ID,
  postPath,
  seedCategory,
  seedDraftOf,
  seedPost,
  seedPublished,
  seedScheduled,
  sortedTags,
} from './fixtures/admin-posts-app';

// M3-06 규약 4~6, 9: 수정사항 발행(…/draft/publish), 작업본 폐기(DELETE …/draft), 작업본이 있는 글의 unpublish. 실제 PostgreSQL.

const OK = 200;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const CONFLICT = 409;
const CHARS_PER_MINUTE = 500;

describe('수정사항 발행·폐기·작업본 있는 비공개 (실제 PostgreSQL)', () => {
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

  const publishPath = (id: number) => `${postPath(id)}/draft/publish`;
  const publishDraft = (id: number, payload: Record<string, unknown>) =>
    h.post(publishPath(id), payload);
  const discard = (id: number, draftId: string, expectedVersion: number) =>
    h.del(`${postPath(id)}/draft?draftId=${draftId}&expectedVersion=${expectedVersion}`);
  const unpublish = (id: number, payload: Record<string, unknown>) =>
    h.post(`${postPath(id)}/unpublish`, payload);
  const storedPost = (id: number) =>
    h.prisma.post.findUniqueOrThrow({
      where: { id },
      include: { tags: { include: { tag: true } } },
    });
  const tagNames = (post: Awaited<ReturnType<typeof storedPost>>) =>
    post.tags.map((link) => link.tag.name).sort();

  /** 발행 글 + 모든 필드가 공개본과 다른 작업본. */
  async function seedEditing(options: { scheduled?: boolean } = {}) {
    const oldCategory = await seedCategory(h.prisma, '옛 카테고리', 'old-category');
    const newCategory = await seedCategory(h.prisma, '새 카테고리', 'new-category');
    const seed = {
      slug: 'editing',
      title: '공개 제목',
      contentMd: '공개 본문',
      excerpt: '공개 요약',
      isFeatured: true,
      categoryId: oldCategory.id,
      tagNames: ['old-tag'],
    };
    const post = options.scheduled
      ? await seedScheduled(h.prisma, seed)
      : await seedPublished(h.prisma, seed);
    const draft = await seedDraftOf(h.prisma, post.id, {
      title: '작업본 제목',
      excerpt: '작업본 요약',
      contentMd: '가'.repeat(CHARS_PER_MINUTE * 2 + 1),
      coverImageUrl: '/media/new-cover.webp',
      categoryId: newCategory.id,
      tags: ['new-tag', 'old-tag'],
      seoTitle: '작업본 SEO',
      seoDescription: '작업본 SEO 설명',
      baseVersion: post.version,
    });
    return { post, draft, oldCategory, newCategory };
  }

  describe('수정사항 발행 POST …/draft/publish', () => {
    it('작업본 값을 공개본에 반영하고 version+1·작업본 삭제·이벤트(draft_published)를 남긴다', async () => {
      const { post, draft, newCategory } = await seedEditing();

      const response = await publishDraft(post.id, { draftId: draft.id, expectedVersion: 1 });

      expect(response.status).toBe(OK);
      const detail = response.body as AdminDetail;
      expect(detail.draft).toBeNull();
      expect(detail.post).toMatchObject({
        title: '작업본 제목',
        excerpt: '작업본 요약',
        coverImageUrl: '/media/new-cover.webp',
        categoryId: newCategory.id,
        seoTitle: '작업본 SEO',
        seoDescription: '작업본 SEO 설명',
        readingMinutes: 3,
        version: 2,
      });
      const stored = await storedPost(post.id);
      expect(stored.contentMd).toBe('가'.repeat(CHARS_PER_MINUTE * 2 + 1));
      expect(tagNames(stored)).toEqual(['new-tag', 'old-tag']);
      expect(await h.prisma.postDraft.count()).toBe(0);
      expect(await eventsOf(h.prisma)).toEqual([
        { tags: sortedTags('posts', 'post:editing'), reason: 'draft_published', status: 'PENDING' },
      ]);
    });

    it('slug·Featured·발행일·상태는 그대로다', async () => {
      const { post, draft } = await seedEditing();

      const response = await publishDraft(post.id, { draftId: draft.id, expectedVersion: 1 });

      expect(response.status).toBe(OK);
      const stored = await storedPost(post.id);
      expect(stored).toMatchObject({ slug: 'editing', isFeatured: true, status: 'PUBLISHED' });
      expect(stored.publishedAt?.getTime()).toBe(post.publishedAt?.getTime());
      const slugs = await h.prisma.postSlug.findMany({ where: { postId: post.id } });
      expect(slugs.map((row) => [row.slug, row.isCurrent])).toEqual([['editing', true]]);
    });

    it('새 태그는 만들고 기존 태그는 다시 만들지 않는다', async () => {
      const { post, draft } = await seedEditing();
      const before = await h.prisma.tag.findUniqueOrThrow({ where: { name: 'old-tag' } });

      await publishDraft(post.id, { draftId: draft.id, expectedVersion: 1 });

      expect(await h.prisma.tag.count()).toBe(2);
      const after = await h.prisma.tag.findUniqueOrThrow({ where: { name: 'old-tag' } });
      expect(after.id).toBe(before.id);
    });

    it('작업본 태그가 비어 있으면 공개본의 태그가 모두 빠진다', async () => {
      const { post, draft } = await seedEditing();
      await h.prisma.postDraft.update({ where: { id: draft.id }, data: { tags: [] } });

      await publishDraft(post.id, { draftId: draft.id, expectedVersion: 1 });

      expect(await h.prisma.postTag.count({ where: { postId: post.id } })).toBe(0);
    });

    // M3-17(백엔드 §5.1-b, 규약 12)로 바뀐 동작: 예전(M3-06)에는 지워진 카테고리를 조용히 null 로 바꿔
    // 발행했지만, 이제 수정사항 발행은 작업본 categoryId 를 잠금 조회로 확인하고 없으면 400 으로 거부한다.
    // 정상 경로의 카테고리 삭제는 작업본 categoryId 도 함께 정리하므로 이 상태는 직접 지운 경우에만 생긴다.
    it('작업본의 카테고리가 그 사이 삭제됐으면 400 VALIDATION_FAILED 이고 공개본·작업본은 그대로다 (M3-17, §5.1-b)', async () => {
      const { post, draft, oldCategory, newCategory } = await seedEditing();
      await h.prisma.category.delete({ where: { id: newCategory.id } });

      const response = await publishDraft(post.id, { draftId: draft.id, expectedVersion: 1 });

      expect(response.status).toBe(BAD_REQUEST);
      expectErrorShape(response.body, {
        statusCode: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        path: publishPath(post.id),
      });
      const stored = await storedPost(post.id);
      expect(stored).toMatchObject({ categoryId: oldCategory.id, version: post.version });
      expect(await h.prisma.postDraft.findUnique({ where: { id: draft.id } })).not.toBeNull();
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('발행 뒤 공개 API 와 내부 API 가 새 내용·version 을 준다', async () => {
      const { post, draft } = await seedEditing();
      expect((await h.internal('editing')).body.post).toMatchObject({
        title: '공개 제목',
        version: 1,
      });

      await publishDraft(post.id, { draftId: draft.id, expectedVersion: 1 });

      expect((await h.internal('editing')).body.post).toMatchObject({
        title: '작업본 제목',
        version: 2,
      });
      expect((await h.anonymous().get('/api/posts/editing')).body.post.title).toBe('작업본 제목');
    });

    it('예약 글은 예약을 유지하고 이벤트(draft_published)는 공개 글과 같이 기록한다 (Codex r1 개정)', async () => {
      const { post, draft } = await seedEditing({ scheduled: true });

      const response = await publishDraft(post.id, { draftId: draft.id, expectedVersion: 1 });

      expect(response.status).toBe(OK);
      const detail = response.body as AdminDetail;
      expect(detail.post).toMatchObject({ state: 'SCHEDULED', title: '작업본 제목', version: 2 });
      expect(new Date(detail.post.publishedAt as string).getTime()).toBe(
        post.publishedAt?.getTime(),
      );
      expect(await eventsOf(h.prisma)).toEqual([
        { tags: sortedTags('posts', 'post:editing'), reason: 'draft_published', status: 'PENDING' },
      ]);
    });

    it('잠금 대기 중에 예약 시각이 지나도 이벤트가 기록된다 (Codex r1 경계)', async () => {
      const lockMs = 1_800;
      const scheduleInMs = 1_000;
      const requestDelayMs = 200;
      const seeded = await seedScheduled(h.prisma, {
        slug: 'boundary',
        publishedAt: new Date(Date.now() + scheduleInMs),
      });
      const draft = await seedDraftOf(h.prisma, seeded.id, { title: '경계 작업본' });
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let locked: () => void = () => undefined;
      const lockAcquired = new Promise<void>((resolve) => {
        locked = resolve;
      });
      // 다른 연결이 Post 행을 잠가 수정사항 발행이 잠금 앞에서 기다리게 한다.
      const holder = h.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM posts WHERE id = ${seeded.id} FOR UPDATE`;
          locked();
          await released;
        },
        { timeout: lockMs * 5 },
      );
      await lockAcquired;

      const pending = publishDraft(seeded.id, { draftId: draft.id, expectedVersion: 1 }).then(
        (response) => response,
      );
      await sleep(requestDelayMs);
      await sleep(lockMs - requestDelayMs);
      expect(Date.now()).toBeGreaterThan(seeded.publishedAt?.getTime() ?? 0);
      release();
      await holder;
      const response = await pending;

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post).toMatchObject({
        title: '경계 작업본',
        state: 'PUBLISHED',
      });
      expect(await eventsOf(h.prisma)).toEqual([
        {
          tags: sortedTags('posts', 'post:boundary'),
          reason: 'draft_published',
          status: 'PENDING',
        },
      ]);
    });

    it('force=false 를 명시해도 baseVersion 이 같으면 발행된다', async () => {
      const { post, draft } = await seedEditing();

      const response = await publishDraft(post.id, {
        draftId: draft.id,
        expectedVersion: 1,
        force: false,
      });

      expect(response.status).toBe(OK);
    });

    describe('기준 검사와 강제 발행', () => {
      async function seedOutdated() {
        const editing = await seedEditing();
        // 작업본을 만든 뒤 공개본이 바뀐 상황(Post.version 2, baseVersion 1)
        await h.prisma.post.update({ where: { id: editing.post.id }, data: { version: 2 } });
        return editing;
      }

      it('baseVersion 이 Post.version 과 다르면 409 DRAFT_BASE_OUTDATED 와 latest 를 주고 아무것도 바꾸지 않는다', async () => {
        const { post, draft } = await seedOutdated();

        const response = await publishDraft(post.id, { draftId: draft.id, expectedVersion: 1 });

        expect(response.status).toBe(CONFLICT);
        expectErrorShape(response.body, {
          statusCode: CONFLICT,
          code: 'DRAFT_BASE_OUTDATED',
          path: publishPath(post.id),
          extraKeys: ['latest'],
        });
        const latest = response.body.latest as AdminDetail;
        expect(latest.post.version).toBe(2);
        expect(latest.draft?.baseVersion).toBe(1);
        expect(await h.prisma.postDraft.count()).toBe(1);
        expect((await storedPost(post.id)).title).toBe('공개 제목');
        expect(await eventsOf(h.prisma)).toEqual([]);
      });

      it('DRAFT_BASE_OUTDATED 뒤 force=true + confirmedPostVersion 으로 발행된다', async () => {
        const { post, draft } = await seedOutdated();

        const response = await publishDraft(post.id, {
          draftId: draft.id,
          expectedVersion: 1,
          force: true,
          confirmedPostVersion: 2,
        });

        expect(response.status).toBe(OK);
        expect((response.body as AdminDetail).post).toMatchObject({
          title: '작업본 제목',
          version: 3,
        });
        expect(await h.prisma.postDraft.count()).toBe(0);
        expect((await eventsOf(h.prisma)).map((event) => event.reason)).toEqual([
          'draft_published',
        ]);
      });

      it('확인한 뒤 공개본이 또 바뀌었으면 force 여도 409 DRAFT_BASE_OUTDATED 다', async () => {
        const { post, draft } = await seedOutdated();

        const response = await publishDraft(post.id, {
          draftId: draft.id,
          expectedVersion: 1,
          force: true,
          confirmedPostVersion: 1,
        });

        expect(response.status).toBe(CONFLICT);
        expect(response.body.code).toBe('DRAFT_BASE_OUTDATED');
        expect((response.body.latest as AdminDetail).post.version).toBe(2);
        expect(await h.prisma.postDraft.count()).toBe(1);
      });

      it.each([
        ['force=true 인데 confirmedPostVersion 없음', { force: true }],
        ['force 없이 confirmedPostVersion 만', { confirmedPostVersion: 1 }],
        ['force=false 와 confirmedPostVersion', { force: false, confirmedPostVersion: 1 }],
      ])('%s → 400 VALIDATION_FAILED', async (_name, extra) => {
        const { post, draft } = await seedEditing();

        const response = await publishDraft(post.id, {
          draftId: draft.id,
          expectedVersion: 1,
          ...extra,
        });

        expect(response.status).toBe(BAD_REQUEST);
        expect(response.body.code).toBe('VALIDATION_FAILED');
        expect(await h.prisma.postDraft.count()).toBe(1);
      });
    });

    describe('거부', () => {
      it('작업본이 없으면 409 DRAFT_REPLACED 이고 latest.draft 는 null 이다', async () => {
        const seeded = await seedPublished(h.prisma);

        const response = await publishDraft(seeded.id, {
          draftId: randomUUID(),
          expectedVersion: 1,
        });

        expect(response.status).toBe(CONFLICT);
        expectErrorShape(response.body, {
          statusCode: CONFLICT,
          code: 'DRAFT_REPLACED',
          path: publishPath(seeded.id),
          extraKeys: ['latest'],
        });
        expect((response.body.latest as AdminDetail).draft).toBeNull();
      });

      it('DRAFT 글은 작업본이 없으므로 409 DRAFT_REPLACED 다', async () => {
        const seeded = await seedPost(h.prisma);

        const response = await publishDraft(seeded.id, {
          draftId: randomUUID(),
          expectedVersion: 1,
        });

        expect(response.status).toBe(CONFLICT);
        expect(response.body.code).toBe('DRAFT_REPLACED');
      });

      it('draftId 가 다르면 409 DRAFT_REPLACED 이고 latest 에 현재 작업본이 담긴다', async () => {
        const { post, draft } = await seedEditing();

        const response = await publishDraft(post.id, {
          draftId: randomUUID(),
          expectedVersion: 1,
        });

        expect(response.status).toBe(CONFLICT);
        expect(response.body.code).toBe('DRAFT_REPLACED');
        expect((response.body.latest as AdminDetail).draft?.draftId).toBe(draft.id);
        expect((await storedPost(post.id)).title).toBe('공개 제목');
      });

      it('작업본 version 이 다르면 409 VERSION_CONFLICT 다 (기준 검사보다 먼저)', async () => {
        const { post, draft } = await seedEditing();
        await h.prisma.post.update({ where: { id: post.id }, data: { version: 2 } });

        const response = await publishDraft(post.id, { draftId: draft.id, expectedVersion: 7 });

        expect(response.status).toBe(CONFLICT);
        expect(response.body.code).toBe('VERSION_CONFLICT');
        expect((response.body.latest as AdminDetail).draft?.version).toBe(1);
        expect(await h.prisma.postDraft.count()).toBe(1);
      });

      it('없는 글은 404 POST_NOT_FOUND 다', async () => {
        const response = await publishDraft(NOT_EXISTING_ID, {
          draftId: randomUUID(),
          expectedVersion: 1,
        });

        expect(response.status).toBe(NOT_FOUND);
        expect(response.body.code).toBe('POST_NOT_FOUND');
      });

      it('draftId·expectedVersion 이 없으면 400 이다', async () => {
        const seeded = await seedPublished(h.prisma);

        const response = await publishDraft(seeded.id, {});

        expect(response.status).toBe(BAD_REQUEST);
      });
    });
  });

  describe('작업본 폐기 DELETE …/draft', () => {
    it('작업본을 지우고 Post 는 그대로이며 이벤트도 없다', async () => {
      const { post, draft } = await seedEditing();

      const response = await discard(post.id, draft.id, 1);

      expect(response.status).toBe(OK);
      const detail = response.body as AdminDetail;
      expect(detail.draft).toBeNull();
      expect(detail.post).toMatchObject({ title: '공개 제목', version: 1 });
      expect(await h.prisma.postDraft.count()).toBe(0);
      expect(await storedPost(post.id)).toMatchObject({ title: '공개 제목', version: 1 });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('폐기 뒤 다시 만든 작업본은 새 draftId 를 받는다', async () => {
      const { post, draft } = await seedEditing();
      expect((await discard(post.id, draft.id, 1)).status).toBe(OK);

      const response = await h.put(`${postPath(post.id)}/draft`, {
        title: 't',
        contentMd: 'c',
        tags: [],
        expectedPostVersion: 1,
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).draft?.draftId).not.toBe(draft.id);
    });

    it('작업본이 없으면 409 DRAFT_REPLACED 와 latest(draft null)를 준다', async () => {
      const seeded = await seedPublished(h.prisma);

      const response = await discard(seeded.id, randomUUID(), 1);

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'DRAFT_REPLACED',
        path: `${postPath(seeded.id)}/draft`,
        extraKeys: ['latest'],
      });
      expect((response.body.latest as AdminDetail).draft).toBeNull();
    });

    it('draftId 가 다르면 409 DRAFT_REPLACED 이고 작업본은 남는다', async () => {
      const { post } = await seedEditing();

      const response = await discard(post.id, randomUUID(), 1);

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('DRAFT_REPLACED');
      expect(await h.prisma.postDraft.count()).toBe(1);
    });

    it('version 이 다르면 409 VERSION_CONFLICT 이고 작업본은 남는다', async () => {
      const { post, draft } = await seedEditing();

      const response = await discard(post.id, draft.id, 9);

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('VERSION_CONFLICT');
      expect((response.body.latest as AdminDetail).draft?.draftId).toBe(draft.id);
      expect(await h.prisma.postDraft.count()).toBe(1);
    });

    it('없는 글은 404, 쿼리 누락은 400 이다', async () => {
      const missing = await discard(NOT_EXISTING_ID, randomUUID(), 1);
      const seeded = await seedPublished(h.prisma);
      const noQuery = await h.del(`${postPath(seeded.id)}/draft`);

      expect(missing.status).toBe(NOT_FOUND);
      expect(missing.body.code).toBe('POST_NOT_FOUND');
      expect(noQuery.status).toBe(BAD_REQUEST);
    });
  });

  describe('작업본이 있는 글의 비공개 POST …/unpublish', () => {
    it('합침 선택(mergeDraft·draftId·expectedDraftVersion)이 하나라도 없으면 409 DRAFT_EXISTS 와 latest 다', async () => {
      const { post, draft } = await seedEditing();

      const responses = [
        await unpublish(post.id, { expectedVersion: 1 }),
        await unpublish(post.id, { expectedVersion: 1, mergeDraft: true }),
        await unpublish(post.id, { expectedVersion: 1, mergeDraft: true, draftId: draft.id }),
        await unpublish(post.id, {
          expectedVersion: 1,
          draftId: draft.id,
          expectedDraftVersion: 1,
        }),
      ];

      for (const response of responses) {
        expect(response.status).toBe(CONFLICT);
        expect(response.body.code).toBe('DRAFT_EXISTS');
        expect((response.body.latest as AdminDetail).draft?.draftId).toBe(draft.id);
      }
      expect(await h.prisma.postDraft.count()).toBe(1);
      expect((await storedPost(post.id)).status).toBe('PUBLISHED');
    });

    it('mergeDraft=true: 작업본 내용을 반영해 DRAFT 로 전환하고 version 은 한 번만 오른다', async () => {
      const { post, draft, newCategory } = await seedEditing();

      const response = await unpublish(post.id, {
        expectedVersion: 1,
        mergeDraft: true,
        draftId: draft.id,
        expectedDraftVersion: 1,
      });

      expect(response.status).toBe(OK);
      const detail = response.body as AdminDetail;
      expect(detail.draft).toBeNull();
      expect(detail.post).toMatchObject({
        state: 'DRAFT',
        title: '작업본 제목',
        categoryId: newCategory.id,
        readingMinutes: 3,
        isFeatured: true,
        version: 2,
      });
      const stored = await storedPost(post.id);
      expect(tagNames(stored)).toEqual(['new-tag', 'old-tag']);
      expect(stored.publishedAt?.getTime()).toBe(post.publishedAt?.getTime());
      expect(await h.prisma.postDraft.count()).toBe(0);
      expect(await eventsOf(h.prisma)).toEqual([
        {
          tags: sortedTags('posts', 'post:editing'),
          reason: 'post_unpublished',
          status: 'PENDING',
        },
      ]);
    });

    it('mergeDraft=false: 작업본을 버리고 공개본 내용 그대로 DRAFT 로 전환한다(version 한 번 +1)', async () => {
      const { post, draft } = await seedEditing();

      const response = await unpublish(post.id, {
        expectedVersion: 1,
        mergeDraft: false,
        draftId: draft.id,
        expectedDraftVersion: 1,
      });

      expect(response.status).toBe(OK);
      const detail = response.body as AdminDetail;
      expect(detail.draft).toBeNull();
      expect(detail.post).toMatchObject({
        state: 'DRAFT',
        title: '공개 제목',
        contentMd: '공개 본문',
        isFeatured: true,
        version: 2,
      });
      const stored = await storedPost(post.id);
      expect(tagNames(stored)).toEqual(['old-tag']);
      expect(await h.prisma.postDraft.count()).toBe(0);
      expect((await eventsOf(h.prisma)).map((event) => event.reason)).toEqual(['post_unpublished']);
    });

    it('예약 글도 mergeDraft 선택으로 비공개할 수 있다', async () => {
      const { post, draft } = await seedEditing({ scheduled: true });

      const response = await unpublish(post.id, {
        expectedVersion: 1,
        mergeDraft: true,
        draftId: draft.id,
        expectedDraftVersion: 1,
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post).toMatchObject({
        state: 'DRAFT',
        title: '작업본 제목',
      });
      expect(await eventsOf(h.prisma)).toHaveLength(1);
    });

    it('검사 순서: DRAFT 글은 합침 필드보다 먼저 POST_NOT_PUBLISHED 다', async () => {
      const seeded = await seedPost(h.prisma);

      const response = await unpublish(seeded.id, {
        expectedVersion: 1,
        mergeDraft: true,
        draftId: randomUUID(),
        expectedDraftVersion: 1,
      });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('POST_NOT_PUBLISHED');
    });

    it('검사 순서: 공개본 expectedVersion 이 틀리면 작업본 검사 전에 VERSION_CONFLICT 다', async () => {
      const { post } = await seedEditing();

      const response = await unpublish(post.id, {
        expectedVersion: 9,
        mergeDraft: true,
        draftId: randomUUID(),
        expectedDraftVersion: 1,
      });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('VERSION_CONFLICT');
      expect((response.body.latest as AdminDetail).post.version).toBe(1);
    });

    it.each([true, false])(
      'draftId 가 다르면(mergeDraft=%s) 409 DRAFT_REPLACED 다',
      async (merge) => {
        const { post, draft } = await seedEditing();

        const response = await unpublish(post.id, {
          expectedVersion: 1,
          mergeDraft: merge,
          draftId: randomUUID(),
          expectedDraftVersion: 1,
        });

        expect(response.status).toBe(CONFLICT);
        expect(response.body.code).toBe('DRAFT_REPLACED');
        expect((response.body.latest as AdminDetail).draft?.draftId).toBe(draft.id);
        expect((await storedPost(post.id)).status).toBe('PUBLISHED');
      },
    );

    it.each([true, false])(
      '작업본 version 이 다르면(mergeDraft=%s) 409 VERSION_CONFLICT 다',
      async (merge) => {
        const { post, draft } = await seedEditing();

        const response = await unpublish(post.id, {
          expectedVersion: 1,
          mergeDraft: merge,
          draftId: draft.id,
          expectedDraftVersion: 5,
        });

        expect(response.status).toBe(CONFLICT);
        expect(response.body.code).toBe('VERSION_CONFLICT');
        expect(await h.prisma.postDraft.count()).toBe(1);
      },
    );

    it('mergeDraft=true 인데 기준이 오래됐으면 409 DRAFT_BASE_OUTDATED 이고, force+confirmedPostVersion 으로 성공한다', async () => {
      const { post, draft } = await seedEditing();
      await h.prisma.post.update({ where: { id: post.id }, data: { version: 2 } });
      const selector = { mergeDraft: true, draftId: draft.id, expectedDraftVersion: 1 };

      const outdated = await unpublish(post.id, { expectedVersion: 2, ...selector });
      const forced = await unpublish(post.id, {
        expectedVersion: 2,
        ...selector,
        force: true,
        confirmedPostVersion: 2,
      });

      expect(outdated.status).toBe(CONFLICT);
      expect(outdated.body.code).toBe('DRAFT_BASE_OUTDATED');
      expect(forced.status).toBe(OK);
      expect((forced.body as AdminDetail).post).toMatchObject({
        state: 'DRAFT',
        title: '작업본 제목',
        version: 3,
      });
    });

    it('mergeDraft=false 에는 기준이 오래됐어도 상관없이 성공한다', async () => {
      const { post, draft } = await seedEditing();
      await h.prisma.post.update({ where: { id: post.id }, data: { version: 2 } });

      const response = await unpublish(post.id, {
        expectedVersion: 2,
        mergeDraft: false,
        draftId: draft.id,
        expectedDraftVersion: 1,
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post.version).toBe(3);
    });

    it.each([
      ['mergeDraft=true, force 만', { mergeDraft: true, force: true }],
      ['mergeDraft=true, confirmedPostVersion 만', { mergeDraft: true, confirmedPostVersion: 1 }],
      ['mergeDraft=false, force', { mergeDraft: false, force: true }],
      ['mergeDraft=false, confirmedPostVersion', { mergeDraft: false, confirmedPostVersion: 1 }],
    ])(
      'force·confirmedPostVersion 조합 오류(%s)는 400 이고 아무것도 바꾸지 않는다',
      async (_name, extra) => {
        const { post, draft } = await seedEditing();

        const response = await unpublish(post.id, {
          expectedVersion: 1,
          draftId: draft.id,
          expectedDraftVersion: 1,
          ...extra,
        });

        expect(response.status).toBe(BAD_REQUEST);
        expect(response.body.code).toBe('VALIDATION_FAILED');
        expect(await h.prisma.postDraft.count()).toBe(1);
        expect((await storedPost(post.id)).status).toBe('PUBLISHED');
        expect(await eventsOf(h.prisma)).toEqual([]);
      },
    );
  });

  it('미래 발행일의 DRAFT 글(예약 후 비공개)에는 작업본이 없어 수정사항 발행이 DRAFT_REPLACED 다', async () => {
    const seeded = await seedPost(h.prisma, { publishedAt: daysFromNow(3) });

    const response = await publishDraft(seeded.id, { draftId: randomUUID(), expectedVersion: 1 });

    expect(response.status).toBe(CONFLICT);
    expect(response.body.code).toBe('DRAFT_REPLACED');
  });
});
