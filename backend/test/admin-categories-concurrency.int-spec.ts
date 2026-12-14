import type request from 'supertest';
import {
  createHarness,
  type Harness,
  POSTS_PATH,
  postPath,
  seedDraftOf,
  seedPost,
  seedPublished,
} from './fixtures/admin-posts-app';
import {
  type AdminCategoryBody,
  CATEGORIES_PATH,
  categoryExists,
  danglingCategoryReferences,
  deleteCategory,
  HOLDER_TRANSACTION_TIMEOUT_MS,
  inFlight,
  insertCategory,
  ORDER_PATH,
  waitForLockWaiters,
} from './fixtures/admin-categories';

// M3-17 필수 검증 "동시 실행": 백엔드 §5.8 카테고리 삭제 행 ①~⑤와 동시 생성. 실제 PostgreSQL.
// 잠금 순서(§5.1-b·규약 8·10): 구조 advisory → 글 행(id 순 FOR UPDATE) → 카테고리 행(id 순, 삭제 대상 FOR UPDATE·이동 대상 FOR SHARE)
// → 대상 글 집합 재확인(다르면 롤백 후 처음부터, 최대 3회). 글 저장은 글 행 → 카테고리 FOR SHARE.
//
// 두 가지 방식을 함께 쓴다.
//  - 순서를 고정한 경합: 테스트가 별도 트랜잭션으로 글·카테고리 행 잠금을 먼저 잡고, 요청이 그 잠금을 기다리는지
//    pg_stat_activity(wait_event_type='Lock')로 확인한 뒤 풀어 결과를 본다. 매번 같은 순서라 결과가 정해진다.
//  - 실제 병렬 요청 여러 라운드: 순서는 무작위지만 어느 쪽이 먼저여도 지켜야 할 불변식을 본다.
// 판정: 500(외래 키 오류)·교착 오류 없음, 지워진 카테고리를 가리키는 글·작업본 없음, 확인한 수보다 많이 지우지 않음.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const CONFLICT = 409;
const INTERNAL_SERVER_ERROR = 500;
const ROUNDS = 6;
/**
 * 테스트가 쥔 트랜잭션이 잘못된 잠금 순서 때문에 영영 기다리지 않게 하는 상한(교착 감지 기본 1초보다 길게).
 * 이 시간 초과(55P03)나 교착(40P01)이 나면 holderError 로 잡혀 실패한다.
 */
const HOLDER_LOCK_TIMEOUT = '4s';

interface Outcome {
  status: number;
  code?: string;
}
const outcomeOf = (response: request.Response): Outcome => ({
  status: response.status,
  code: (response.body as { code?: string } | undefined)?.code,
});

describe('카테고리 삭제·생성 동시 실행 (실제 PostgreSQL)', () => {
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

  /** 모든 라운드·시나리오의 공통 불변식. */
  async function expectNoDanglingReferences() {
    expect(await danglingCategoryReferences(h.prisma)).toEqual([]);
  }

  function expectNoServerError(...responses: request.Response[]) {
    for (const response of responses) {
      expect(outcomeOf(response).status).toBeLessThan(INTERNAL_SERVER_ERROR);
    }
  }

  // ---------------------------------------------------------------------------
  describe('① 카테고리 삭제와 그 카테고리로 글 저장', () => {
    describe('삭제가 먼저(테스트가 카테고리 행을 FOR UPDATE 로 쥐고 지운다) → 저장은 기다렸다가 400 VALIDATION_FAILED', () => {
      /**
       * 테스트 트랜잭션이 카테고리 행을 잠근 채 저장 요청을 보내고, 저장이 카테고리 확인(FOR SHARE)에서 기다리는지 본 뒤
       * 카테고리를 지우고 커밋한다. 저장은 카테고리가 없어 400 이어야 한다(외래 키 오류 500·조용히 저장 모두 실패).
       */
      async function deleteWhileSaving(categoryId: number, save: () => request.Test) {
        let blocked = false;
        let pending: Promise<request.Response> | undefined;
        await h.prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM categories WHERE id = ${categoryId} FOR UPDATE`;
            pending = inFlight(save());
            blocked = await waitForLockWaiters(h.prisma);
            await tx.$executeRaw`DELETE FROM categories WHERE id = ${categoryId}`;
          },
          { timeout: HOLDER_TRANSACTION_TIMEOUT_MS },
        );
        const response = await (pending as Promise<request.Response>);
        return { blocked, response };
      }

      it('글 생성', async () => {
        const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });

        const { blocked, response } = await deleteWhileSaving(c.id, () =>
          h.post(POSTS_PATH, { title: '새 글', contentMd: '본문', tags: [], categoryId: c.id }),
        );

        expect({ blocked, ...outcomeOf(response) }).toEqual({
          blocked: true,
          status: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
        });
        expect(await h.prisma.post.count()).toBe(0);
        await expectNoDanglingReferences();
      });

      it('초안 PATCH', async () => {
        const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
        const draft = await seedPost(h.prisma, { status: 'DRAFT' });

        const { blocked, response } = await deleteWhileSaving(c.id, () =>
          h.patch(postPath(draft.id), { expectedVersion: 1, categoryId: c.id }),
        );

        expect({ blocked, ...outcomeOf(response) }).toEqual({
          blocked: true,
          status: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
        });
        const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: draft.id } });
        expect(stored).toMatchObject({ categoryId: null, version: 1 });
      });

      it('작업본 생성', async () => {
        const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
        const published = await seedPublished(h.prisma);

        const { blocked, response } = await deleteWhileSaving(c.id, () =>
          putDraft(published.id, { expectedPostVersion: 1, categoryId: c.id }),
        );

        expect({ blocked, ...outcomeOf(response) }).toEqual({
          blocked: true,
          status: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
        });
        expect(await h.prisma.postDraft.count()).toBe(0);
        await expectNoDanglingReferences();
      });

      it('작업본 재저장', async () => {
        const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
        const published = await seedPublished(h.prisma);
        const draft = await seedDraftOf(h.prisma, published.id);

        const { blocked, response } = await deleteWhileSaving(c.id, () =>
          putDraft(published.id, { draftId: draft.id, expectedVersion: 1, categoryId: c.id }),
        );

        expect({ blocked, ...outcomeOf(response) }).toEqual({
          blocked: true,
          status: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
        });
        const stored = await h.prisma.postDraft.findUniqueOrThrow({ where: { id: draft.id } });
        expect(stored).toMatchObject({ categoryId: null, version: 1 });
        await expectNoDanglingReferences();
      });
    });

    describe('저장이 먼저(테스트가 글에 카테고리를 쓰고 커밋 전) → 삭제는 기다렸다가 그 글도 처리한다', () => {
      /**
       * 테스트 트랜잭션이 글 행을 잠그고 categoryId=C 로 바꾼다(아직 커밋 전, 외래 키 검사로 C 에 KEY SHARE).
       * 그때 보낸 삭제는 커밋된 대상 집합에 이 글이 없으므로 글이 아니라 카테고리 행(FOR UPDATE)에서 기다린다.
       * 커밋 뒤 삭제는 대상 집합 재확인(③)에서 새 글을 발견해 처음부터 다시 하고, 그 글도 postAction 대로 처리해야 한다.
       */
      async function saveWhileDeleting(
        postId: number,
        categoryId: number,
        call: () => request.Test,
      ) {
        let blocked = false;
        let pending: Promise<request.Response> | undefined;
        await h.prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM posts WHERE id = ${postId} FOR UPDATE`;
            await tx.$executeRaw`
              UPDATE posts SET category_id = ${categoryId}, version = version + 1 WHERE id = ${postId}`;
            pending = inFlight(call());
            blocked = await waitForLockWaiters(h.prisma);
          },
          { timeout: HOLDER_TRANSACTION_TIMEOUT_MS },
        );
        const response = await (pending as Promise<request.Response>);
        return { blocked, response };
      }

      it('UNSET: 커밋된 저장의 글도 카테고리 없음으로 바꾸고 version 을 올린다', async () => {
        const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
        const post = await seedPublished(h.prisma);

        const { blocked, response } = await saveWhileDeleting(post.id, c.id, () =>
          deleteCategory(h, c.id, { postAction: 'UNSET' }),
        );

        expect({ blocked, ...outcomeOf(response) }).toEqual({ blocked: true, status: NO_CONTENT });
        expect(await categoryExists(h.prisma, c.id)).toBe(false);
        // 1 → 2(테스트의 저장) → 3(삭제의 UNSET)
        const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: post.id } });
        expect(stored).toMatchObject({ categoryId: null, version: 3 });
        await expectNoDanglingReferences();
      });

      it('MOVE: 커밋된 저장의 글도 대상 카테고리로 옮긴다', async () => {
        const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
        const destination = await insertCategory(h.prisma, { name: '이동', slug: 'dest' });
        const post = await seedPublished(h.prisma);

        const { blocked, response } = await saveWhileDeleting(post.id, c.id, () =>
          deleteCategory(h, c.id, { postAction: 'MOVE', targetCategoryId: destination.id }),
        );

        expect({ blocked, ...outcomeOf(response) }).toEqual({ blocked: true, status: NO_CONTENT });
        const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: post.id } });
        expect(stored).toMatchObject({ categoryId: destination.id, version: 3 });
        await expectNoDanglingReferences();
      });

      it('postAction 없이(목록을 열 때는 참조 0) 보낸 삭제는 그사이 생긴 참조 때문에 409 CATEGORY_HAS_POSTS 이고 글·카테고리는 그대로다', async () => {
        const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
        const post = await seedPublished(h.prisma);

        const { blocked, response } = await saveWhileDeleting(post.id, c.id, () =>
          deleteCategory(h, c.id),
        );

        expect({ blocked, ...outcomeOf(response) }).toEqual({
          blocked: true,
          status: CONFLICT,
          code: 'CATEGORY_HAS_POSTS',
        });
        expect(response.body).toMatchObject({ postCount: 1, draftOnlyCount: 0 });
        expect(await categoryExists(h.prisma, c.id)).toBe(true);
        const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: post.id } });
        expect(stored).toMatchObject({ categoryId: c.id, version: 2 });
      });
    });

    describe(`실제 병렬 요청 ${ROUNDS}라운드: 어느 쪽이 먼저여도 500 없음·끊긴 참조 없음`, () => {
      it.each([
        ['글 생성', 'create'],
        ['초안 PATCH', 'patch'],
        ['작업본 생성', 'draft'],
        ['작업본 재저장', 'resave'],
        ['수정사항 발행', 'publish'],
        ['mergeDraft 비공개', 'merge'],
      ] as const)('%s 과 UNSET 삭제', async (_label, kind) => {
        for (let round = 0; round < ROUNDS; round += 1) {
          await h.reset();
          const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
          // 이미 이 카테고리의 글이 하나 있어 삭제는 늘 글 처리를 한다.
          await seedPublished(h.prisma, { categoryId: c.id });
          const save = await prepareSave(kind, c.id);

          const [removed, saved] = await Promise.all([
            deleteCategory(h, c.id, { postAction: 'UNSET' }),
            save(),
          ]);

          expectNoServerError(removed, saved);
          expect(outcomeOf(removed)).toEqual({ status: NO_CONTENT });
          // 저장은 성공(삭제 전에 커밋) 또는 400(삭제 뒤, 카테고리 없음)·409(삭제가 작업본 version 을 올림).
          expect([OK, CREATED, BAD_REQUEST, CONFLICT]).toContain(saved.status);
          expect(await categoryExists(h.prisma, c.id)).toBe(false);
          await expectNoDanglingReferences();
          expect(await h.prisma.post.count({ where: { categoryId: c.id } })).toBe(0);
        }
      });

      /** 저장 종류별 시드를 만들고 그 저장 요청을 돌려준다. */
      async function prepareSave(
        kind: 'create' | 'patch' | 'draft' | 'resave' | 'publish' | 'merge',
        categoryId: number,
      ): Promise<() => request.Test> {
        if (kind === 'create') {
          return () =>
            h.post(POSTS_PATH, { title: '새 글', contentMd: '본문', tags: [], categoryId });
        }
        if (kind === 'patch') {
          const draft = await seedPost(h.prisma, { status: 'DRAFT' });
          return () => h.patch(postPath(draft.id), { expectedVersion: 1, categoryId });
        }
        const published = await seedPublished(h.prisma);
        if (kind === 'draft') {
          return () => putDraft(published.id, { expectedPostVersion: 1, categoryId });
        }
        if (kind === 'resave') {
          const draft = await seedDraftOf(h.prisma, published.id);
          return () =>
            putDraft(published.id, { draftId: draft.id, expectedVersion: 1, categoryId });
        }
        // 발행·합침: 작업본이 이미 이 카테고리를 고른 상태(삭제의 대상 글이기도 하다).
        const draft = await seedDraftOf(h.prisma, published.id, { categoryId });
        if (kind === 'publish') {
          return () =>
            h.post(`${draftPath(published.id)}/publish`, { draftId: draft.id, expectedVersion: 1 });
        }
        return () =>
          h.post(`${postPath(published.id)}/unpublish`, {
            expectedVersion: 1,
            mergeDraft: true,
            draftId: draft.id,
            expectedDraftVersion: 1,
          });
      }
    });
  });

  // ---------------------------------------------------------------------------
  describe('② 이미 잠긴 글의 작업본 저장과 삭제(글 → 카테고리 / 카테고리 → 글 순환 대기)', () => {
    it('저장이 글 행을 쥔 채 카테고리 FOR SHARE 를 잡아도 교착 없이 둘 다 끝난다(삭제는 글 행에서 기다린다)', async () => {
      const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
      const other = await insertCategory(h.prisma, { name: '다른', slug: 'other' });
      const post = await seedPublished(h.prisma, { categoryId: other.id });
      await seedDraftOf(h.prisma, post.id, { categoryId: c.id });
      let blocked = false;
      let holderError: unknown = null;
      let pending: Promise<request.Response> | undefined;

      // 테스트 트랜잭션 = "이미 글을 잠근 작업본 저장": 글 행 FOR UPDATE → (삭제가 끼어듦) → 카테고리 FOR SHARE → 작업본 갱신.
      await h.prisma
        .$transaction(
          async (tx) => {
            await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${HOLDER_LOCK_TIMEOUT}'`);
            await tx.$queryRaw`SELECT id FROM posts WHERE id = ${post.id} FOR UPDATE`;
            pending = inFlight(deleteCategory(h, c.id, { postAction: 'UNSET' }));
            blocked = await waitForLockWaiters(h.prisma);
            // 삭제가 카테고리를 글보다 먼저 잠갔다면 여기서 교착(40P01) 또는 잠금 시간 초과가 난다.
            await tx.$queryRaw`SELECT id FROM categories WHERE id = ${c.id} FOR SHARE`;
            await tx.$executeRaw`
              UPDATE post_drafts SET title = '저장됨', version = version + 1 WHERE post_id = ${post.id}`;
          },
          { timeout: HOLDER_TRANSACTION_TIMEOUT_MS },
        )
        .catch((error: unknown) => {
          holderError = error;
        });
      const removed = await (pending as Promise<request.Response>);

      expect({ blocked, holderError, ...outcomeOf(removed) }).toEqual({
        blocked: true,
        holderError: null,
        status: NO_CONTENT,
      });
      // 저장(version 2)이 먼저 커밋됐고, 삭제가 그 작업본을 처리했다(→ null, version 3).
      const draft = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: post.id } });
      expect(draft).toMatchObject({ title: '저장됨', categoryId: null, version: 3 });
      await expectNoDanglingReferences();
    });

    it(`테스트가 글 행을 쥔 동안 작업본 재저장과 삭제를 함께 보내 ${ROUNDS}라운드: 교착·500 없이 둘 다 끝난다`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
        const post = await seedPublished(h.prisma, { categoryId: c.id });
        const draft = await seedDraftOf(h.prisma, post.id, { categoryId: c.id });
        let waiters = false;
        let pending: Promise<[request.Response, request.Response]> | undefined;

        await h.prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM posts WHERE id = ${post.id} FOR UPDATE`;
            pending = Promise.all([
              inFlight(
                putDraft(post.id, {
                  draftId: draft.id,
                  expectedVersion: 1,
                  title: '재저장',
                  categoryId: c.id,
                }),
              ),
              inFlight(deleteCategory(h, c.id, { postAction: 'UNSET' })),
            ]);
            waiters = await waitForLockWaiters(h.prisma, 2);
          },
          { timeout: HOLDER_TRANSACTION_TIMEOUT_MS },
        );
        const [saved, removed] = await (pending as Promise<[request.Response, request.Response]>);

        expect(waiters).toBe(true);
        expectNoServerError(saved, removed);
        expect(outcomeOf(removed)).toEqual({ status: NO_CONTENT });
        expect([OK, BAD_REQUEST, CONFLICT]).toContain(saved.status);
        await expectNoDanglingReferences();
      }
    });
  });

  // ---------------------------------------------------------------------------
  describe('③ DELETE_POSTS 중 새 글이 그 카테고리로 저장', () => {
    it('확인한 수(1)를 받은 삭제가 기다리는 동안 새 글이 커밋되면 409 CATEGORY_POSTS_CHANGED 이고 아무 글도 지우지 않는다', async () => {
      const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
      const existing = await seedPublished(h.prisma, { slug: 'existing', categoryId: c.id });
      let blocked = false;
      let pending: Promise<request.Response> | undefined;
      let lateId = 0;

      await h.prisma.$transaction(
        async (tx) => {
          // 새 글 저장(커밋 전). 외래 키 검사로 카테고리 행에 KEY SHARE 가 걸려 삭제의 FOR UPDATE 가 기다린다.
          const late = await tx.post.create({
            data: { title: '늦은 글', contentMd: '본문', slug: 'late', categoryId: c.id },
          });
          lateId = late.id;
          pending = inFlight(
            deleteCategory(h, c.id, { postAction: 'DELETE_POSTS', expectedPostCount: 1 }),
          );
          blocked = await waitForLockWaiters(h.prisma);
        },
        { timeout: HOLDER_TRANSACTION_TIMEOUT_MS },
      );
      const removed = await (pending as Promise<request.Response>);

      expect({ blocked, ...outcomeOf(removed) }).toEqual({
        blocked: true,
        status: CONFLICT,
        code: 'CATEGORY_POSTS_CHANGED',
      });
      expect(removed.body).toMatchObject({ postCount: 2, draftOnlyCount: 0 });
      expect(await h.prisma.post.count({ where: { id: { in: [existing.id, lateId] } } })).toBe(2);
      expect(await categoryExists(h.prisma, c.id)).toBe(true);
    });

    it(`실제 병렬 요청 ${ROUNDS}라운드: 지운 글 수는 확인한 수를 넘지 않는다`, async () => {
      const confirmed = 2;
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
        for (let index = 0; index < confirmed; index += 1) {
          await seedPublished(h.prisma, { categoryId: c.id });
        }
        const before = await h.prisma.post.count();

        const [removed, created] = await Promise.all([
          deleteCategory(h, c.id, { postAction: 'DELETE_POSTS', expectedPostCount: confirmed }),
          h.post(POSTS_PATH, { title: '새 글', contentMd: '본문', tags: [], categoryId: c.id }),
        ]);

        expectNoServerError(removed, created);
        const createdCount = created.status === CREATED ? 1 : 0;
        const deletedCount = before + createdCount - (await h.prisma.post.count());
        expect(deletedCount).toBeLessThanOrEqual(confirmed);
        if (removed.status === NO_CONTENT) {
          // 삭제가 이겼다: 새 글은 카테고리가 없어 400 이고, 확인한 글만 지웠다.
          expect(outcomeOf(created)).toEqual({ status: BAD_REQUEST, code: 'VALIDATION_FAILED' });
          expect(deletedCount).toBe(confirmed);
        } else {
          // 새 글이 먼저 커밋됐다: 삭제는 수가 달라 409, 아무것도 지우지 않았다.
          expect(outcomeOf(removed)).toEqual({ status: CONFLICT, code: 'CATEGORY_POSTS_CHANGED' });
          expect(created.status).toBe(CREATED);
          expect(deletedCount).toBe(0);
        }
        await expectNoDanglingReferences();
      }
    });
  });

  // ---------------------------------------------------------------------------
  describe('④ A 를 B 로 MOVE 삭제하는 중 B 삭제', () => {
    it('B 가 잠긴 채 지워지면 A 의 MOVE 는 기다렸다가 400 VALIDATION_FAILED, A 와 그 글·작업본은 그대로다', async () => {
      const a = await insertCategory(h.prisma, { name: 'A', slug: 'a' });
      const b = await insertCategory(h.prisma, { name: 'B', slug: 'b' });
      const post = await seedPublished(h.prisma, { categoryId: a.id });
      const draftOnly = await seedPublished(h.prisma);
      await seedDraftOf(h.prisma, draftOnly.id, { categoryId: a.id });
      let blocked = false;
      let pending: Promise<request.Response> | undefined;

      // 테스트 트랜잭션 = "B 삭제": B 행 FOR UPDATE → (A 의 MOVE 가 B FOR SHARE 에서 기다림) → B 삭제 커밋.
      await h.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM categories WHERE id = ${b.id} FOR UPDATE`;
          pending = inFlight(
            deleteCategory(h, a.id, { postAction: 'MOVE', targetCategoryId: b.id }),
          );
          blocked = await waitForLockWaiters(h.prisma);
          await tx.$executeRaw`DELETE FROM categories WHERE id = ${b.id}`;
        },
        { timeout: HOLDER_TRANSACTION_TIMEOUT_MS },
      );
      const moved = await (pending as Promise<request.Response>);

      expect({ blocked, ...outcomeOf(moved) }).toEqual({
        blocked: true,
        status: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
      });
      expect(await categoryExists(h.prisma, a.id)).toBe(true);
      expect(await h.prisma.post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
        categoryId: a.id,
        version: 1,
      });
      expect(
        await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: draftOnly.id } }),
      ).toMatchObject({ categoryId: a.id, version: 1 });
      await expectNoDanglingReferences();
    });

    it(`실제 병렬 요청 ${ROUNDS}라운드: 하나는 성공, 다른 하나는 400 또는 처리 선택(UNSET)으로 성공, 끊긴 참조 없음`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const a = await insertCategory(h.prisma, { name: 'A', slug: 'a' });
        const b = await insertCategory(h.prisma, { name: 'B', slug: 'b' });
        const inA = await seedPublished(h.prisma, { categoryId: a.id });
        await seedDraftOf(h.prisma, inA.id, { categoryId: a.id });
        // 작업본만 A 인 글(작업본만 이동하는 경우).
        const draftOnlyA = await seedPublished(h.prisma);
        await seedDraftOf(h.prisma, draftOnlyA.id, { categoryId: a.id });
        await seedPublished(h.prisma, { categoryId: b.id });

        const [moveA, deleteB] = await Promise.all([
          deleteCategory(h, a.id, { postAction: 'MOVE', targetCategoryId: b.id }),
          deleteCategory(h, b.id, { postAction: 'UNSET' }),
        ]);

        expectNoServerError(moveA, deleteB);
        expect(outcomeOf(deleteB)).toEqual({ status: NO_CONTENT });
        if (moveA.status === NO_CONTENT) {
          // A → B 이동이 먼저, 그 뒤 B 삭제가 옮겨 온 글까지 UNSET.
          expect(await categoryExists(h.prisma, a.id)).toBe(false);
          expect(await h.prisma.post.count({ where: { categoryId: { not: null } } })).toBe(0);
          expect(await h.prisma.postDraft.count({ where: { categoryId: { not: null } } })).toBe(0);
        } else {
          // B 삭제가 먼저: A 의 이동 대상이 없어 400, A 와 그 글은 그대로.
          expect(outcomeOf(moveA)).toEqual({ status: BAD_REQUEST, code: 'VALIDATION_FAILED' });
          expect(await categoryExists(h.prisma, a.id)).toBe(true);
          expect(await h.prisma.post.count({ where: { categoryId: a.id } })).toBe(1);
          expect(await h.prisma.postDraft.count({ where: { categoryId: a.id } })).toBe(2);
        }
        expect(await categoryExists(h.prisma, b.id)).toBe(false);
        await expectNoDanglingReferences();
      }
    });
  });

  // ---------------------------------------------------------------------------
  describe('⑤ A→B MOVE 삭제와 B→A MOVE 삭제 동시', () => {
    it(`실제 병렬 요청 ${ROUNDS}라운드: 교착 없이 하나 204, 다른 하나 400 VALIDATION_FAILED, 모든 참조는 남은 카테고리로`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const a = await insertCategory(h.prisma, { name: 'A', slug: 'a' });
        const b = await insertCategory(h.prisma, { name: 'B', slug: 'b' });
        await seedPublished(h.prisma, { categoryId: a.id });
        await seedPublished(h.prisma, { categoryId: b.id });
        // 두 삭제의 대상 글이 겹친다: 공개본 A·작업본 B.
        const crossed = await seedPublished(h.prisma, { categoryId: a.id });
        await seedDraftOf(h.prisma, crossed.id, { categoryId: b.id });

        const responses = await Promise.all([
          deleteCategory(h, a.id, { postAction: 'MOVE', targetCategoryId: b.id }),
          deleteCategory(h, b.id, { postAction: 'MOVE', targetCategoryId: a.id }),
        ]);

        expectNoServerError(...responses);
        expect(responses.map((response) => response.status).sort()).toEqual([
          NO_CONTENT,
          BAD_REQUEST,
        ]);
        const loser = responses.find((response) => response.status === BAD_REQUEST);
        expect(loser?.body.code).toBe('VALIDATION_FAILED');
        const remaining = await h.prisma.category.findMany();
        expect(remaining).toHaveLength(1);
        const survivorId = remaining[0]?.id;
        expect(await h.prisma.post.count({ where: { categoryId: survivorId } })).toBe(3);
        expect(await h.prisma.postDraft.count({ where: { categoryId: survivorId } })).toBe(1);
        await expectNoDanglingReferences();
      }
    });
  });

  // ---------------------------------------------------------------------------
  // d463002 회귀: Featured 를 켜는 저장은 Featured advisory → 자기 글 행 → 다른 글 행(이전 Featured 해제) 순으로 잠그고,
  // 카테고리 삭제는 대상 글을 id 순으로 잠근다. 두 글이 모두 삭제 대상이고 id 가 큰 글을 켜면 순서가 엇갈려 교착(40P01)할 수
  // 있었다. 삭제가 Featured advisory 잠금을 첫 잠금으로 잡아 둘이 직렬화되는지 본다(잠금 순서: Featured → 카테고리 구조 → 글 행).
  describe('Featured 켜기와 카테고리 삭제 (Featured 잠금 → 글 행 순서, 교착 없음)', () => {
    type FeaturedRoute = 'draft PATCH' | 'featured API';

    /**
     * 같은 카테고리의 글 둘. id 가 작은 글이 Featured 다. 'draft PATCH' 는 DRAFT 글(초안 PATCH),
     * 'featured API' 는 발행 글(PATCH …/featured)이 대상이다.
     */
    async function seedFeaturedPair(route: FeaturedRoute) {
      const c = await insertCategory(h.prisma, { name: '대상', slug: 'target' });
      const seed = route === 'draft PATCH' ? seedPost : seedPublished;
      const featured = await seed(h.prisma, { isFeatured: true, categoryId: c.id });
      const other = await seed(h.prisma, { categoryId: c.id });
      expect(featured.id).toBeLessThan(other.id);
      return { c, featured, other };
    }

    const turnOnFeatured = (route: FeaturedRoute, id: number) =>
      route === 'draft PATCH'
        ? h.patch(postPath(id), { expectedVersion: 1, isFeatured: true })
        : h.patch(`${postPath(id)}/featured`, { expectedVersion: 1, isFeatured: true });

    async function featuredIds(): Promise<number[]> {
      const rows = await h.prisma.post.findMany({
        where: { isFeatured: true },
        select: { id: true },
      });
      return rows.map((row) => row.id);
    }

    // 버전: 초안 PATCH 는 켠 글만 +1(DRAFT 인 이전 Featured 는 그대로), featured API 는 켠 글 +1·해제된 발행 글 +1.
    // 그 뒤 UNSET 이 두 글 모두 +1.
    const EXPECTED_VERSIONS: Record<FeaturedRoute, { featured: number; other: number }> = {
      'draft PATCH': { featured: 2, other: 3 },
      'featured API': { featured: 3, other: 3 },
    };

    it.each<FeaturedRoute>(['draft PATCH', 'featured API'])(
      '%s 가 큰 id 글 행에서 기다리는 중 삭제(UNSET)를 보내도 교착 없이 200·204, Featured 는 그 글 하나',
      async (route) => {
        const { c, featured, other } = await seedFeaturedPair(route);
        let firstBlocked = false;
        let bothBlocked = false;
        let holderError: unknown = null;
        let pendingSave: Promise<request.Response> | undefined;
        let pendingDelete: Promise<request.Response> | undefined;

        // 순서 고정: 테스트가 큰 id 글 행을 쥔다 → 저장이 Featured 잠금을 잡고 그 글 행에서 기다린다 → 삭제를 보낸다.
        // 고치기 전 삭제는 작은 id 글 행을 잡고 큰 id 글 행에서 기다렸다. 테스트가 풀면 저장이 큰 글을 얻고 작은 글(Featured
        // 해제)을 기다려 서로 맞물린다. 고친 뒤 삭제는 Featured 잠금에서 기다리므로 저장이 끝난 뒤 진행한다.
        await h.prisma
          .$transaction(
            async (tx) => {
              await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${HOLDER_LOCK_TIMEOUT}'`);
              await tx.$queryRaw`SELECT id FROM posts WHERE id = ${other.id} FOR UPDATE`;
              pendingSave = inFlight(turnOnFeatured(route, other.id));
              firstBlocked = await waitForLockWaiters(h.prisma, 1);
              pendingDelete = inFlight(deleteCategory(h, c.id, { postAction: 'UNSET' }));
              bothBlocked = await waitForLockWaiters(h.prisma, 2);
            },
            { timeout: HOLDER_TRANSACTION_TIMEOUT_MS },
          )
          .catch((error: unknown) => {
            holderError = error;
          });
        const saved = await (pendingSave as Promise<request.Response>);
        const removed = await (pendingDelete as Promise<request.Response>);

        expect({
          firstBlocked,
          bothBlocked,
          holderError,
          save: outcomeOf(saved).status,
          remove: outcomeOf(removed),
        }).toEqual({
          firstBlocked: true,
          bothBlocked: true,
          holderError: null,
          save: OK,
          remove: { status: NO_CONTENT, code: undefined },
        });
        expect(await featuredIds()).toEqual([other.id]);
        const posts = await h.prisma.post.findMany({
          where: { id: { in: [featured.id, other.id] } },
          select: { id: true, categoryId: true, version: true },
          orderBy: { id: 'asc' },
        });
        expect(posts).toEqual([
          { id: featured.id, categoryId: null, version: EXPECTED_VERSIONS[route].featured },
          { id: other.id, categoryId: null, version: EXPECTED_VERSIONS[route].other },
        ]);
        expect(await categoryExists(h.prisma, c.id)).toBe(false);
        await expectNoDanglingReferences();
      },
    );

    // #159: 삭제(UNSET)가 먼저 실행되면 대상 글 version 이 +1 되므로(§5.1-b "버전을 올리는 이유") 뒤따르는 Featured 켜기의
    // expectedVersion: 1 은 낡은 값이다. 서버 규칙대로 409 VERSION_CONFLICT 이며 Featured 는 원래 글 그대로다.
    // 아래 두 테스트는 이 순서를 고정해서 확인하고, 병렬 테스트는 두 순서(저장 먼저·삭제 먼저)를 모두 받아들인다.
    // featured-lock.ts 의 FEATURED_SLOT_LOCK_KEY 와 같은 값(구현 상수는 import 하지 않는다).
    const FEATURED_ADVISORY_LOCK_KEY = 5_730_001n;

    it.each<FeaturedRoute>(['draft PATCH', 'featured API'])(
      '%s: 삭제(UNSET)가 먼저 실행되면 Featured 켜기는 409 VERSION_CONFLICT, Featured 는 원래 글 그대로 (#159)',
      async (route) => {
        const { c, featured, other } = await seedFeaturedPair(route);
        let firstBlocked = false;
        let bothBlocked = false;
        let holderError: unknown = null;
        let pendingSave: Promise<request.Response> | undefined;
        let pendingDelete: Promise<request.Response> | undefined;

        // 순서 고정: 테스트가 Featured 잠금을 쥔다 → 삭제를 먼저 보내 대기시킨다 → 저장을 보내 대기시킨다 → 푼다.
        // advisory 잠금 대기열은 먼저 온 쪽부터 깨우므로 삭제가 먼저 실행된다.
        await h.prisma
          .$transaction(
            async (tx) => {
              await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${HOLDER_LOCK_TIMEOUT}'`);
              await tx.$executeRaw`SELECT pg_advisory_xact_lock(${FEATURED_ADVISORY_LOCK_KEY}::bigint)`;
              pendingDelete = inFlight(deleteCategory(h, c.id, { postAction: 'UNSET' }));
              firstBlocked = await waitForLockWaiters(h.prisma, 1);
              pendingSave = inFlight(turnOnFeatured(route, other.id));
              bothBlocked = await waitForLockWaiters(h.prisma, 2);
            },
            { timeout: HOLDER_TRANSACTION_TIMEOUT_MS },
          )
          .catch((error: unknown) => {
            holderError = error;
          });
        const saved = await (pendingSave as Promise<request.Response>);
        const removed = await (pendingDelete as Promise<request.Response>);

        expect({
          firstBlocked,
          bothBlocked,
          holderError,
          save: outcomeOf(saved),
          remove: outcomeOf(removed),
        }).toEqual({
          firstBlocked: true,
          bothBlocked: true,
          holderError: null,
          save: { status: CONFLICT, code: 'VERSION_CONFLICT' },
          remove: { status: NO_CONTENT, code: undefined },
        });
        expect(await featuredIds()).toEqual([featured.id]);
        const posts = await h.prisma.post.findMany({
          where: { id: { in: [featured.id, other.id] } },
          select: { id: true, categoryId: true, version: true },
          orderBy: { id: 'asc' },
        });
        expect(posts).toEqual([
          { id: featured.id, categoryId: null, version: 2 },
          { id: other.id, categoryId: null, version: 2 },
        ]);
        expect(await categoryExists(h.prisma, c.id)).toBe(false);
        await expectNoDanglingReferences();
      },
    );

    it.each<FeaturedRoute>(['draft PATCH', 'featured API'])(
      `%s 와 삭제(UNSET) 병렬 ${ROUNDS}라운드: 저장 먼저 [200,204] 또는 삭제 먼저 [409 VERSION_CONFLICT,204], 교착·500 없음, Featured 는 한 글뿐 (#159)`,
      async (route) => {
        for (let round = 0; round < ROUNDS; round += 1) {
          await h.reset();
          const { c, featured, other } = await seedFeaturedPair(route);

          const [saved, removed] = await Promise.all([
            turnOnFeatured(route, other.id),
            deleteCategory(h, c.id, { postAction: 'UNSET' }),
          ]);

          expectNoServerError(saved, removed);
          expect(outcomeOf(removed)).toEqual({ status: NO_CONTENT, code: undefined });
          // 두 순서 중 하나만 허용한다. 그 밖의 조합(500·다른 409·둘 다 200 아님 등)은 실패.
          const savedFirst = outcomeOf(saved).status === OK;
          if (savedFirst) {
            // 저장이 먼저: Featured 는 켠 글.
            expect(await featuredIds()).toEqual([other.id]);
          } else {
            // 삭제가 먼저: version 이 올라 expectedVersion 이 낡았다. Featured 는 원래 글.
            expect(outcomeOf(saved)).toEqual({ status: CONFLICT, code: 'VERSION_CONFLICT' });
            expect(await featuredIds()).toEqual([featured.id]);
          }
          expect(await h.prisma.post.count({ where: { categoryId: { not: null } } })).toBe(0);
          await expectNoDanglingReferences();
        }
      },
    );
  });

  // ---------------------------------------------------------------------------
  describe('동시 생성·순서 변경 (규약 5·7·8)', () => {
    it(`같은 이름 동시 생성 ${ROUNDS}라운드 → 하나 201, 나머지 409 CATEGORY_NAME_TAKEN(500 없음)`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();

        const responses = await Promise.all([
          h.post(CATEGORIES_PATH, { name: '동시' }),
          h.post(CATEGORIES_PATH, { name: '동시' }),
        ]);

        expect(responses.map(outcomeOf).sort((x, y) => x.status - y.status)).toEqual([
          expect.objectContaining({ status: CREATED }),
          { status: CONFLICT, code: 'CATEGORY_NAME_TAKEN' },
        ]);
        expect(await h.prisma.category.count()).toBe(1);
      }
    });

    it(`같은 직접 slug 동시 생성 ${ROUNDS}라운드 → 하나 201, 나머지 409 CATEGORY_SLUG_TAKEN`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();

        const responses = await Promise.all([
          h.post(CATEGORIES_PATH, { name: '첫째', slug: 'same' }),
          h.post(CATEGORIES_PATH, { name: '둘째', slug: 'same' }),
        ]);

        expect(responses.map(outcomeOf).sort((x, y) => x.status - y.status)).toEqual([
          expect.objectContaining({ status: CREATED }),
          { status: CONFLICT, code: 'CATEGORY_SLUG_TAKEN' },
        ]);
        expect(await h.prisma.category.count()).toBe(1);
      }
    });

    it(`같은 자동 slug 가 되는 이름 동시 생성 ${ROUNDS}라운드 → 둘 다 201, slug 는 dev-ops·dev-ops-2`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();

        const responses = await Promise.all([
          h.post(CATEGORIES_PATH, { name: 'Dev Ops' }),
          h.post(CATEGORIES_PATH, { name: 'dev-ops' }),
        ]);

        expect(responses.map((response) => response.status)).toEqual([CREATED, CREATED]);
        const slugs = responses.map((response) => (response.body as AdminCategoryBody).slug);
        expect(slugs.sort()).toEqual(['dev-ops', 'dev-ops-2']);
        const sortOrders = responses.map(
          (response) => (response.body as AdminCategoryBody).sortOrder,
        );
        expect(new Set(sortOrders).size).toBe(2);
      }
    });

    it(`순서 변경과 생성 동시 ${ROUNDS}라운드 → 생성 201, 순서는 200 또는 409 CATEGORY_ORDER_OUTDATED(새 카테고리 포함 목록)`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const a = await insertCategory(h.prisma, { name: 'A', slug: 'a', sortOrder: 0 });
        const b = await insertCategory(h.prisma, { name: 'B', slug: 'b', sortOrder: 1 });

        const [reordered, created] = await Promise.all([
          h.patch(ORDER_PATH, { ids: [b.id, a.id] }),
          h.post(CATEGORIES_PATH, { name: 'C', slug: 'c' }),
        ]);

        expect(created.status).toBe(CREATED);
        const list = (await h.get(CATEGORIES_PATH)).body as AdminCategoryBody[];
        if (reordered.status === OK) {
          // 순서가 먼저: 새 카테고리는 그 뒤 맨 뒤에 붙는다.
          expect(list.map((item) => item.slug)).toEqual(['b', 'a', 'c']);
        } else {
          expect(outcomeOf(reordered)).toEqual({
            status: CONFLICT,
            code: 'CATEGORY_ORDER_OUTDATED',
          });
          expect(
            (reordered.body.categories as AdminCategoryBody[]).map((item) => item.slug),
          ).toEqual(['a', 'b', 'c']);
          expect(list.map((item) => item.slug)).toEqual(['a', 'b', 'c']);
        }
      }
    });
  });
});
