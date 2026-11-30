import { randomUUID } from 'node:crypto';
import {
  type AdminDetail,
  createHarness,
  eventsOf,
  type Harness,
  type ListBody,
  postPath,
  seedDraftOf,
  seedPost,
  seedPublished,
} from './fixtures/admin-posts-app';

// M3-06 ③ 독립 검증이 더한 빈틈 테스트: 검사 순서(규약 6), 대문자 draftId, 강제 발행 재확인 흐름, 목록 갱신. 실제 PostgreSQL.

const OK = 200;
const BAD_REQUEST = 400;
const CONFLICT = 409;

describe('작업본 독립 검증 보강 (실제 PostgreSQL)', () => {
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
  const unpublish = (id: number, payload: Record<string, unknown>) =>
    h.post(`${postPath(id)}/unpublish`, payload);
  const list = async (query: string): Promise<ListBody> =>
    (await h.get(`/api/admin/posts${query}`)).body as ListBody;

  describe('unpublish 검사 순서 (규약 6: 404 → POST_NOT_PUBLISHED → 공개본 version → 작업본)', () => {
    it('작업본이 없고 공개본 expectedVersion 이 틀리면 합침 필드가 있어도 409 VERSION_CONFLICT 가 먼저다', async () => {
      const seeded = await seedPublished(h.prisma);

      const response = await unpublish(seeded.id, { expectedVersion: 9, mergeDraft: true });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('VERSION_CONFLICT');
      expect((response.body.latest as AdminDetail).post.version).toBe(1);
    });

    it('작업본이 없고 version 이 맞을 때 합침 필드가 있으면 400 이다', async () => {
      const seeded = await seedPublished(h.prisma);

      const response = await unpublish(seeded.id, { expectedVersion: 1, mergeDraft: true });

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('작업본이 없는 DRAFT 글은 합침 필드가 있어도 POST_NOT_PUBLISHED 가 먼저다', async () => {
      const seeded = await seedPost(h.prisma);

      const response = await unpublish(seeded.id, { expectedVersion: 9, draftId: randomUUID() });

      expect(response.body.code).toBe('POST_NOT_PUBLISHED');
    });
  });

  describe('대문자 draftId 는 같은 작업본으로 본다', () => {
    it('재저장·수정사항 발행·폐기·mergeDraft 비공개 모두 대문자 UUID 로 성공한다', async () => {
      const seeded = await seedPublished(h.prisma);
      const draft = await seedDraftOf(h.prisma, seeded.id);
      const upper = draft.id.toUpperCase();

      const resaved = await h.put(draftPath(seeded.id), {
        title: 't2',
        contentMd: 'c2',
        tags: [],
        draftId: upper,
        expectedVersion: 1,
      });
      const published = await h.post(`${draftPath(seeded.id)}/publish`, {
        draftId: upper,
        expectedVersion: 2,
      });

      expect(resaved.status).toBe(OK);
      expect((resaved.body as AdminDetail).draft?.draftId).toBe(draft.id);
      expect(published.status).toBe(OK);
      expect((published.body as AdminDetail).post.title).toBe('t2');
    });

    it('폐기와 mergeDraft 비공개도 대문자 draftId 를 받아들인다', async () => {
      const first = await seedPublished(h.prisma, { slug: 'upper-a' });
      const firstDraft = await seedDraftOf(h.prisma, first.id);
      const second = await seedPublished(h.prisma, { slug: 'upper-b' });
      const secondDraft = await seedDraftOf(h.prisma, second.id);

      const discarded = await h.del(
        `${draftPath(first.id)}?draftId=${firstDraft.id.toUpperCase()}&expectedVersion=1`,
      );
      const hidden = await unpublish(second.id, {
        expectedVersion: 1,
        mergeDraft: false,
        draftId: secondDraft.id.toUpperCase(),
        expectedDraftVersion: 1,
      });

      expect(discarded.status).toBe(OK);
      expect(hidden.status).toBe(OK);
      expect(await h.prisma.postDraft.count()).toBe(0);
    });
  });

  describe('강제 발행 재확인 흐름', () => {
    it('force 확인 뒤 공개본이 또 바뀌어 DRAFT_BASE_OUTDATED 로 거부되고, 새 version 으로 다시 확인하면 성공한다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'reconfirm', title: '공개 제목' });
      const draft = await seedDraftOf(h.prisma, seeded.id, { title: '작업본 제목' });
      await h.prisma.post.update({ where: { id: seeded.id }, data: { version: 2 } });
      const target = { draftId: draft.id, expectedVersion: 1, force: true };
      const publish = (confirmedPostVersion: number) =>
        h.post(`${draftPath(seeded.id)}/publish`, { ...target, confirmedPostVersion });

      const first = await publish(2);
      expect(first.status).toBe(OK);
      // 첫 시도가 성공했으므로 같은 흐름을 새 글로 다시 만든다: 확인(2) 뒤 공개본이 3으로 바뀐 경우.
      const other = await seedPublished(h.prisma, { slug: 'reconfirm-2', title: '공개 제목 2' });
      const otherDraft = await seedDraftOf(h.prisma, other.id, { title: '작업본 제목 2' });
      await h.prisma.post.update({ where: { id: other.id }, data: { version: 3 } });
      const stale = await h.post(`${draftPath(other.id)}/publish`, {
        draftId: otherDraft.id,
        expectedVersion: 1,
        force: true,
        confirmedPostVersion: 2,
      });
      const latest = stale.body.latest as AdminDetail;
      const retry = await h.post(`${draftPath(other.id)}/publish`, {
        draftId: otherDraft.id,
        expectedVersion: 1,
        force: true,
        confirmedPostVersion: latest.post.version,
      });

      expect(stale.status).toBe(CONFLICT);
      expect(stale.body.code).toBe('DRAFT_BASE_OUTDATED');
      expect(latest.post.version).toBe(3);
      expect(retry.status).toBe(OK);
      expect((retry.body as AdminDetail).post).toMatchObject({
        title: '작업본 제목 2',
        version: 4,
      });
      expect((await eventsOf(h.prisma)).map((event) => event.reason)).toEqual([
        'draft_published',
        'draft_published',
      ]);
    });
  });

  describe('목록의 hasDraft·editing 이 작업본 변화를 따라간다', () => {
    it('저장 → editing 포함, 수정사항 발행·폐기·mergeDraft 비공개 → 제외', async () => {
      const toPublish = await seedPublished(h.prisma, { slug: 'list-publish' });
      const toDiscard = await seedPublished(h.prisma, { slug: 'list-discard' });
      const toHide = await seedPublished(h.prisma, { slug: 'list-hide' });
      const save = (id: number) =>
        h.put(draftPath(id), { title: 't', contentMd: 'c', tags: [], expectedPostVersion: 1 });
      const drafts = await Promise.all(
        [toPublish, toDiscard, toHide].map(
          async (post) => (await save(post.id)).body as AdminDetail,
        ),
      );
      expect((await list('?status=editing')).items).toHaveLength(3);

      await h.post(`${draftPath(toPublish.id)}/publish`, {
        draftId: drafts[0]?.draft?.draftId,
        expectedVersion: 1,
      });
      await h.del(
        `${draftPath(toDiscard.id)}?draftId=${drafts[1]?.draft?.draftId}&expectedVersion=1`,
      );
      await unpublish(toHide.id, {
        expectedVersion: 1,
        mergeDraft: true,
        draftId: drafts[2]?.draft?.draftId,
        expectedDraftVersion: 1,
      });

      expect((await list('?status=editing')).items).toEqual([]);
      const all = await list('');
      expect(all.items.every((item) => !item.hasDraft)).toBe(true);
      expect(all.items.find((item) => item.id === toHide.id)?.state).toBe('DRAFT');
    });
  });
});
