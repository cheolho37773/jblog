import { expectErrorShape } from './fixtures/error-body';
import {
  type AdminDetail,
  createHarness,
  createViaApi,
  type Harness,
  POSTS_PATH,
  postPath,
  seedDraftOf,
  seedPost,
  seedPublished,
} from './fixtures/admin-posts-app';
import { insertCategory } from './fixtures/admin-categories';

// M3-17 규약 12: categoryId 를 쓰는 모든 저장(생성·초안 PATCH·작업본 생성·재저장·수정사항 발행·mergeDraft=true 비공개)은
// 글 행 잠금 뒤 카테고리를 FOR SHARE 로 확인한다. 없으면 400 VALIDATION_FAILED(외래 키 오류 500 이 아님).
// 비활성 카테고리도 고를 수 있다(백엔드 §5.1-b). 동시 실행은 admin-categories-concurrency.int-spec.ts. 실제 PostgreSQL.

const OK = 200;
const CREATED = 201;
const BAD_REQUEST = 400;

describe('글 저장 경로의 카테고리 확인 (실제 PostgreSQL)', () => {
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
  const putDraft = (id: number, body: Record<string, unknown>) =>
    h.put(draftPath(id), { title: '작업본', contentMd: '작업본 본문', tags: [], ...body });

  const seedInactive = () =>
    insertCategory(h.prisma, { name: '숨김', slug: 'hidden', isActive: false });

  /** 만들었다가 지운 카테고리의 id(동시에 삭제된 카테고리를 흉내 낸다). */
  async function deletedCategoryId(): Promise<number> {
    const gone = await insertCategory(h.prisma, { name: '삭제됨', slug: 'gone' });
    await h.prisma.category.delete({ where: { id: gone.id } });
    return gone.id;
  }

  function expectValidationFailed(response: { status: number; body: unknown }, path: string) {
    expect(response.status).toBe(BAD_REQUEST);
    expectErrorShape(response.body as never, {
      statusCode: BAD_REQUEST,
      code: 'VALIDATION_FAILED',
      path,
    });
  }

  describe('비활성 카테고리도 고를 수 있다', () => {
    it('글 생성 → 201, categoryId 저장', async () => {
      const hidden = await seedInactive();

      const response = await h.post(POSTS_PATH, {
        title: '숨김 글',
        contentMd: '본문',
        tags: [],
        categoryId: hidden.id,
      });

      expect(response.status).toBe(CREATED);
      expect((response.body as AdminDetail).post.categoryId).toBe(hidden.id);
    });

    it('초안 PATCH → 200, categoryId 저장', async () => {
      const hidden = await seedInactive();
      const draft = await seedPost(h.prisma, { status: 'DRAFT' });

      const response = await h.patch(postPath(draft.id), {
        expectedVersion: 1,
        categoryId: hidden.id,
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post.categoryId).toBe(hidden.id);
    });

    it('작업본 생성·재저장 → 200, 작업본 categoryId 저장', async () => {
      const hidden = await seedInactive();
      const published = await seedPublished(h.prisma);

      const created = await putDraft(published.id, {
        expectedPostVersion: 1,
        categoryId: hidden.id,
      });
      const draftId = (created.body as AdminDetail).draft?.draftId;
      const resaved = await putDraft(published.id, {
        draftId,
        expectedVersion: 1,
        title: '재저장',
        categoryId: hidden.id,
      });

      expect(created.status).toBe(OK);
      expect(resaved.status).toBe(OK);
      expect((resaved.body as AdminDetail).draft?.categoryId).toBe(hidden.id);
    });

    it('수정사항 발행 → 200, 공개본 categoryId 가 비활성 카테고리', async () => {
      const hidden = await seedInactive();
      const published = await seedPublished(h.prisma);
      const draft = await seedDraftOf(h.prisma, published.id, { categoryId: hidden.id });

      const response = await h.post(`${draftPath(published.id)}/publish`, {
        draftId: draft.id,
        expectedVersion: 1,
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post.categoryId).toBe(hidden.id);
    });

    it('mergeDraft=true 비공개 → 200, 공개본 categoryId 가 비활성 카테고리', async () => {
      const hidden = await seedInactive();
      const published = await seedPublished(h.prisma);
      const draft = await seedDraftOf(h.prisma, published.id, { categoryId: hidden.id });

      const response = await h.post(`${postPath(published.id)}/unpublish`, {
        expectedVersion: 1,
        mergeDraft: true,
        draftId: draft.id,
        expectedDraftVersion: 1,
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post.categoryId).toBe(hidden.id);
    });
  });

  describe('지운 카테고리로 저장하면 400 VALIDATION_FAILED 이고 아무것도 바뀌지 않는다(500 아님)', () => {
    it('글 생성', async () => {
      const goneId = await deletedCategoryId();

      const response = await h.post(POSTS_PATH, {
        title: 'x',
        contentMd: '본문',
        tags: [],
        categoryId: goneId,
      });

      expectValidationFailed(response, POSTS_PATH);
      expect(await h.prisma.post.count()).toBe(0);
    });

    it('초안 PATCH', async () => {
      const goneId = await deletedCategoryId();
      const created = await createViaApi(h, { title: '초안' });

      const response = await h.patch(postPath(created.post.id), {
        expectedVersion: 1,
        categoryId: goneId,
      });

      expectValidationFailed(response, postPath(created.post.id));
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
      expect(stored).toMatchObject({ categoryId: null, version: 1 });
    });

    it('작업본 생성', async () => {
      const goneId = await deletedCategoryId();
      const published = await seedPublished(h.prisma);

      const response = await putDraft(published.id, {
        expectedPostVersion: 1,
        categoryId: goneId,
      });

      expectValidationFailed(response, draftPath(published.id));
      expect(await h.prisma.postDraft.count()).toBe(0);
    });

    it('작업본 재저장', async () => {
      const goneId = await deletedCategoryId();
      const published = await seedPublished(h.prisma);
      const draft = await seedDraftOf(h.prisma, published.id);

      const response = await putDraft(published.id, {
        draftId: draft.id,
        expectedVersion: 1,
        categoryId: goneId,
      });

      expectValidationFailed(response, draftPath(published.id));
      const stored = await h.prisma.postDraft.findUniqueOrThrow({ where: { id: draft.id } });
      expect(stored).toMatchObject({ categoryId: null, version: 1 });
    });

    it('수정사항 발행(작업본의 categoryId 가 그사이 지워진 카테고리)', async () => {
      const published = await seedPublished(h.prisma, { title: '공개 제목' });
      const goneId = await deletedCategoryId();
      // 작업본 categoryId 에는 외래 키가 없어 지워진 카테고리를 가리킬 수 있다.
      const draft = await seedDraftOf(h.prisma, published.id, { categoryId: goneId });

      const response = await h.post(`${draftPath(published.id)}/publish`, {
        draftId: draft.id,
        expectedVersion: 1,
      });

      expectValidationFailed(response, `${draftPath(published.id)}/publish`);
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: published.id } });
      expect(stored).toMatchObject({ title: '공개 제목', version: 1, categoryId: null });
      expect(await h.prisma.postDraft.count()).toBe(1);
    });

    it('mergeDraft=true 비공개(작업본의 categoryId 가 그사이 지워진 카테고리)', async () => {
      const published = await seedPublished(h.prisma);
      const goneId = await deletedCategoryId();
      const draft = await seedDraftOf(h.prisma, published.id, { categoryId: goneId });

      const response = await h.post(`${postPath(published.id)}/unpublish`, {
        expectedVersion: 1,
        mergeDraft: true,
        draftId: draft.id,
        expectedDraftVersion: 1,
      });

      expectValidationFailed(response, `${postPath(published.id)}/unpublish`);
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: published.id } });
      expect(stored).toMatchObject({ status: 'PUBLISHED', version: 1 });
      expect(await h.prisma.postDraft.count()).toBe(1);
    });
  });
});
