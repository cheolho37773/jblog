import {
  type AdminDetail,
  createHarness,
  eventsOf,
  type Harness,
  postPath,
  seedCategory,
  seedDraftOf,
  seedPublished,
  withFailingInserts,
} from './fixtures/admin-posts-app';
import { sleep } from './fixtures/revalidate-app';

// M3-06 필수 검증 §5.8(작업본 동시 시나리오 6종)과 롤백. 실제 PostgreSQL, 실제 병렬 요청.

const OK = 200;
const CONFLICT = 409;
const INTERNAL_SERVER_ERROR = 500;
const ROUNDS = 5;
const READERS = 12;
const READER_STAGGER_MS = 3;

describe('작업본 동시 실행·롤백 (실제 PostgreSQL)', () => {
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
  const save = (id: number, payload: Record<string, unknown>) =>
    h.put(draftPath(id), { title: '저장', contentMd: '저장 본문', tags: [], ...payload });
  const publishDraft = (id: number, draftId: string, expectedVersion: number) =>
    h.post(`${draftPath(id)}/publish`, { draftId, expectedVersion });
  const statusesOf = (responses: { status: number }[]) =>
    responses.map((response) => response.status).sort();
  const codesOf = (responses: { status: number; body: { code?: string } }[]) =>
    responses
      .filter((response) => response.status === CONFLICT)
      .map((response) => response.body.code);

  describe('§5.8 동시 시나리오', () => {
    it('최초 생성 2개 동시 → 1개 성공, 1개 409 DRAFT_EXISTS, 작업본은 1개', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const seeded = await seedPublished(h.prisma);

        const responses = await Promise.all([
          save(seeded.id, { expectedPostVersion: 1, title: '첫째' }),
          save(seeded.id, { expectedPostVersion: 1, title: '둘째' }),
        ]);

        expect(statusesOf(responses)).toEqual([OK, CONFLICT]);
        expect(codesOf(responses)).toEqual(['DRAFT_EXISTS']);
        const drafts = await h.prisma.postDraft.findMany({ where: { postId: seeded.id } });
        expect(drafts).toHaveLength(1);
        const winner = responses.find((response) => response.status === OK);
        expect(drafts[0]?.title).toBe((winner?.body as AdminDetail).draft?.title);
      }
    });

    it('최초 생성과 수정사항 발행 동시 → 발행은 성공하고, 생성은 409 로 거부되어 작업본을 덮어쓰지 않는다', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const seeded = await seedPublished(h.prisma, { title: '공개 제목' });
        const existing = await seedDraftOf(h.prisma, seeded.id, { title: '발행될 작업본' });

        const [published, created] = await Promise.all([
          publishDraft(seeded.id, existing.id, 1),
          save(seeded.id, { expectedPostVersion: 1, title: '끼어든 작업본' }),
        ]);

        expect(published.status).toBe(OK);
        expect(created.status).toBe(CONFLICT);
        expect(['DRAFT_EXISTS', 'POST_CHANGED']).toContain(created.body.code);
        const post = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
        expect(post).toMatchObject({ title: '발행될 작업본', version: 2 });
        expect(await h.prisma.postDraft.count()).toBe(0);
      }
    });

    it('같은 version 재저장 2개 동시 → 1개 성공, 1개 409 VERSION_CONFLICT', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const seeded = await seedPublished(h.prisma);
        const existing = await seedDraftOf(h.prisma, seeded.id);

        const responses = await Promise.all([
          save(seeded.id, { draftId: existing.id, expectedVersion: 1, title: '첫째' }),
          save(seeded.id, { draftId: existing.id, expectedVersion: 1, title: '둘째' }),
        ]);

        expect(statusesOf(responses)).toEqual([OK, CONFLICT]);
        expect(codesOf(responses)).toEqual(['VERSION_CONFLICT']);
        const stored = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: seeded.id } });
        expect(stored.version).toBe(2);
        const winner = responses.find((response) => response.status === OK);
        expect(stored.title).toBe((winner?.body as AdminDetail).draft?.title);
      }
    });

    it('수정사항 발행 2개 동시 → 정확히 1개 성공, 나머지는 409, 이벤트·version 증가는 한 번', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const seeded = await seedPublished(h.prisma);
        const existing = await seedDraftOf(h.prisma, seeded.id);

        const responses = await Promise.all([
          publishDraft(seeded.id, existing.id, 1),
          publishDraft(seeded.id, existing.id, 1),
        ]);

        expect(statusesOf(responses)).toEqual([OK, CONFLICT]);
        expect(['DRAFT_REPLACED', 'VERSION_CONFLICT']).toContain(codesOf(responses)[0]);
        const post = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
        expect(post.version).toBe(2);
        expect(await eventsOf(h.prisma)).toHaveLength(1);
        expect(await h.prisma.postDraft.count()).toBe(0);
      }
    });

    it('수정사항 발행과 재저장 동시 → 한쪽만 성공하고, 재저장이 지면 DRAFT_REPLACED 또는 VERSION_CONFLICT 이며 결과가 섞이지 않는다', async () => {
      for (let round = 0; round < ROUNDS * 2; round += 1) {
        await h.reset();
        const seeded = await seedPublished(h.prisma, { title: '공개 제목' });
        const existing = await seedDraftOf(h.prisma, seeded.id, { title: '발행될 작업본' });

        const [published, resaved] = await Promise.all([
          publishDraft(seeded.id, existing.id, 1),
          save(seeded.id, { draftId: existing.id, expectedVersion: 1, title: '재저장본' }),
        ]);

        const post = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
        const remaining = await h.prisma.postDraft.findMany({ where: { postId: seeded.id } });
        if (published.status === OK) {
          // 발행이 먼저: 공개본은 발행 시점의 작업본이고, 재저장은 졌다.
          expect(resaved.status).toBe(CONFLICT);
          expect(['DRAFT_REPLACED', 'VERSION_CONFLICT']).toContain(resaved.body.code);
          expect(post).toMatchObject({ title: '발행될 작업본', version: 2 });
          expect(remaining).toHaveLength(0);
        } else {
          // 재저장이 먼저: 발행은 작업본 version 이 바뀌어 졌고 공개본은 그대로다.
          expect(resaved.status).toBe(OK);
          expect(published.status).toBe(CONFLICT);
          expect(published.body.code).toBe('VERSION_CONFLICT');
          expect(post).toMatchObject({ title: '공개 제목', version: 1 });
          expect(remaining[0]).toMatchObject({ title: '재저장본', version: 2 });
          expect(await eventsOf(h.prisma)).toEqual([]);
        }
      }
    });

    it('상세 조회 중 수정사항 발행 → /internal/posts/:slug 응답의 메타·원문·version 이 발행 전 또는 발행 후 한쪽과 정확히 일치한다', async () => {
      const fields = (body: { post: Record<string, unknown> }) => {
        const post = body.post;
        return {
          title: post.title,
          excerpt: post.excerpt,
          contentMd: post.contentMd,
          version: post.version,
          readingMinutes: post.readingMinutes,
          coverImageUrl: post.coverImageUrl,
          category: post.category,
          seoTitle: post.seoTitle,
          seoDescription: post.seoDescription,
          tags: [...(post.tags as { name: string }[])].map((tag) => tag.name).sort(),
        };
      };
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const oldCategory = await seedCategory(h.prisma, '옛', 'old');
        const newCategory = await seedCategory(h.prisma, '새', 'new');
        const seeded = await seedPublished(h.prisma, {
          slug: 'reading',
          title: '공개 제목',
          contentMd: '공개 본문',
          excerpt: '공개 요약',
          categoryId: oldCategory.id,
          tagNames: ['old-tag'],
        });
        const existing = await seedDraftOf(h.prisma, seeded.id, {
          title: '작업본 제목',
          excerpt: '작업본 요약',
          contentMd: '작업본 본문 '.repeat(200),
          categoryId: newCategory.id,
          tags: ['new-tag-a', 'new-tag-b'],
          seoTitle: '작업본 SEO',
        });
        const before = fields((await h.internal('reading')).body);

        const publishing = publishDraft(seeded.id, existing.id, 1);
        const reads = Array.from({ length: READERS }, async (_, index) => {
          await sleep(index * READER_STAGGER_MS);
          return h.internal('reading');
        });
        const [published, ...readResponses] = await Promise.all([publishing, ...reads]);

        expect(published.status).toBe(OK);
        const after = fields((await h.internal('reading')).body);
        expect(after.version).toBe(2);
        expect(after).not.toEqual(before);
        for (const response of readResponses) {
          expect(response.status).toBe(OK);
          const seen = fields(response.body);
          expect([before, after]).toContainEqual(seen);
        }
      }
    });
  });

  describe('롤백: 수정사항 발행 중 오류가 나면 공개본·작업본이 모두 그대로다', () => {
    async function seedEditing() {
      const post = await seedPublished(h.prisma, {
        slug: 'rollback',
        title: '공개 제목',
        contentMd: '공개 본문',
        tagNames: ['keep'],
      });
      const draft = await seedDraftOf(h.prisma, post.id, {
        title: '작업본 제목',
        tags: ['brand-new', 'keep'],
      });
      return { post, draft };
    }

    async function expectUntouched(postId: number, draftId: string) {
      const post = await h.prisma.post.findUniqueOrThrow({
        where: { id: postId },
        include: { tags: { include: { tag: true } } },
      });
      expect(post).toMatchObject({ title: '공개 제목', contentMd: '공개 본문', version: 1 });
      expect(post.tags.map((link) => link.tag.name)).toEqual(['keep']);
      const draft = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId } });
      expect(draft).toMatchObject({ id: draftId, version: 1, title: '작업본 제목' });
      expect(await eventsOf(h.prisma)).toEqual([]);
    }

    it('이벤트 기록이 실패하면 수정사항 발행 전체가 롤백된다', async () => {
      const { post, draft } = await seedEditing();

      const response = await withFailingInserts(h.prisma, 'revalidate_events', () =>
        publishDraft(post.id, draft.id, 1),
      );

      expect(response.status).toBe(INTERNAL_SERVER_ERROR);
      await expectUntouched(post.id, draft.id);
    });

    it('새 태그 저장이 실패하면 수정사항 발행 전체가 롤백된다', async () => {
      const { post, draft } = await seedEditing();

      const response = await withFailingInserts(h.prisma, 'tags', () =>
        publishDraft(post.id, draft.id, 1),
      );

      expect(response.status).toBe(INTERNAL_SERVER_ERROR);
      await expectUntouched(post.id, draft.id);
    });

    it('PostTag 교체가 실패하면 수정사항 발행 전체가 롤백된다', async () => {
      const { post, draft } = await seedEditing();

      const response = await withFailingInserts(h.prisma, 'post_tags', () =>
        publishDraft(post.id, draft.id, 1),
      );

      expect(response.status).toBe(INTERNAL_SERVER_ERROR);
      await expectUntouched(post.id, draft.id);
    });

    it('mergeDraft 비공개 중 이벤트 기록이 실패하면 글은 PUBLISHED·작업본도 그대로다', async () => {
      const { post, draft } = await seedEditing();

      const response = await withFailingInserts(h.prisma, 'revalidate_events', () =>
        h.post(`${postPath(post.id)}/unpublish`, {
          expectedVersion: 1,
          mergeDraft: true,
          draftId: draft.id,
          expectedDraftVersion: 1,
        }),
      );

      expect(response.status).toBe(INTERNAL_SERVER_ERROR);
      await expectUntouched(post.id, draft.id);
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: post.id } });
      expect(stored.status).toBe('PUBLISHED');
    });
  });
});
