import { randomUUID } from 'node:crypto';
import { expectErrorShape } from './fixtures/error-body';
import { MS_PER_SECOND } from './fixtures/revalidate-app';
import {
  type AdminDetail,
  createHarness,
  createViaApi,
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

// M3-05 규약 6·7·9: 발행·비공개·삭제와 outbox 이벤트(같은 트랜잭션). 실제 PostgreSQL. 작업자는 돌지 않아 이벤트는 PENDING 으로 남는다.
// 작업본이 있는 글은 PostDraft 를 DB 에 직접 넣어 준비한다.

const OK = 200;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const CONFLICT = 409;
const CLOCK_TOLERANCE_MS = 10 * MS_PER_SECOND;

describe('발행·비공개·삭제 (실제 PostgreSQL)', () => {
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

  const publish = (id: number, body: Record<string, unknown>) =>
    h.post(`${postPath(id)}/publish`, body);
  const unpublish = (id: number, body: Record<string, unknown>) =>
    h.post(`${postPath(id)}/unpublish`, body);
  const remove = (id: number, expectedVersion: number | string = 1) =>
    h.del(`${postPath(id)}?expectedVersion=${expectedVersion}`);
  const expectNearNow = (iso: string | null) => {
    expect(iso).not.toBeNull();
    expect(Math.abs(Date.parse(iso as string) - Date.now())).toBeLessThan(CLOCK_TOLERANCE_MS);
  };

  describe('발행 POST …/publish', () => {
    it('즉시 발행: PUBLISHED·version+1·발행일은 지금, 이벤트 posts·post:<slug> 1개', async () => {
      const created = await createViaApi(h, { title: 'Go Live' });

      const response = await publish(created.post.id, { expectedVersion: 1 });

      expect(response.status).toBe(OK);
      const { post, draft } = response.body as AdminDetail;
      expect(draft).toBeNull();
      expect(post).toMatchObject({ state: 'PUBLISHED', version: 2, slug: 'go-live' });
      expectNearNow(post.publishedAt);
      expect(await eventsOf(h.prisma)).toEqual([
        { tags: sortedTags('posts', 'post:go-live'), reason: 'post_published', status: 'PENDING' },
      ]);
    });

    it('발행하면 공개 API 에서 읽힌다', async () => {
      const created = await createViaApi(h, { title: 'Public Now', contentMd: '공개 본문' });

      await publish(created.post.id, { expectedVersion: 1 });

      const publicResponse = await h.anonymous().get('/api/posts/public-now');
      expect(publicResponse.status).toBe(OK);
      expect(publicResponse.body.post.title).toBe('Public Now');
    });

    it('예약 발행: 미래 publishedAt 이면 SCHEDULED 이고 이벤트를 만들지 않는다', async () => {
      const created = await createViaApi(h, { title: 'Later' });
      const when = daysFromNow(3);

      const response = await publish(created.post.id, {
        expectedVersion: 1,
        publishedAt: when.toISOString(),
      });

      expect(response.status).toBe(OK);
      const { post } = response.body as AdminDetail;
      expect(post).toMatchObject({ state: 'SCHEDULED', version: 2 });
      expect(new Date(post.publishedAt as string).getTime()).toBe(when.getTime());
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
      expect(stored.status).toBe('PUBLISHED');
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('재발행은 저장된 원래 발행일(과거)을 유지하고 이벤트를 만든다', async () => {
      const original = daysFromNow(-30);
      const seeded = await seedPost(h.prisma, { slug: 'again', publishedAt: original });

      const response = await publish(seeded.id, { expectedVersion: 1 });

      expect(response.status).toBe(OK);
      const { post } = response.body as AdminDetail;
      expect(post.state).toBe('PUBLISHED');
      expect(new Date(post.publishedAt as string).getTime()).toBe(original.getTime());
      expect(await eventsOf(h.prisma)).toEqual([
        { tags: sortedTags('posts', 'post:again'), reason: 'post_published', status: 'PENDING' },
      ]);
    });

    it('저장된 발행일이 미래(예약 후 비공개)이고 요청에 없으면 지금으로 발행한다', async () => {
      const seeded = await seedPost(h.prisma, {
        slug: 'was-scheduled',
        publishedAt: daysFromNow(5),
      });

      const response = await publish(seeded.id, { expectedVersion: 1 });

      const { post } = response.body as AdminDetail;
      expect(post.state).toBe('PUBLISHED');
      expectNearNow(post.publishedAt);
      expect(await eventsOf(h.prisma)).toHaveLength(1);
    });

    it('요청의 미래 publishedAt 은 저장된 발행일보다 우선한다', async () => {
      const seeded = await seedPost(h.prisma, { slug: 'override', publishedAt: daysFromNow(-30) });
      const when = daysFromNow(7);

      const response = await publish(seeded.id, {
        expectedVersion: 1,
        publishedAt: when.toISOString(),
      });

      const { post } = response.body as AdminDetail;
      expect(post.state).toBe('SCHEDULED');
      expect(new Date(post.publishedAt as string).getTime()).toBe(when.getTime());
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('과거 publishedAt 은 400 VALIDATION_FAILED 이고 글은 그대로다', async () => {
      const created = await createViaApi(h, { title: 'Past' });

      const response = await publish(created.post.id, {
        expectedVersion: 1,
        publishedAt: daysFromNow(-1).toISOString(),
      });

      expect(response.status).toBe(BAD_REQUEST);
      expectErrorShape(response.body, {
        statusCode: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        path: `${postPath(created.post.id)}/publish`,
      });
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
      expect(stored).toMatchObject({ status: 'DRAFT', version: 1, publishedAt: null });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('지금보다 몇 초 전 publishedAt 도 400 이다(미래만 허용)', async () => {
      const created = await createViaApi(h, { title: 'Just Past' });

      const response = await publish(created.post.id, {
        expectedVersion: 1,
        publishedAt: new Date(Date.now() - MS_PER_SECOND).toISOString(),
      });

      expect(response.status).toBe(BAD_REQUEST);
    });

    it('발행된 글을 다시 발행하면 409 POST_ALREADY_PUBLISHED 와 latest 를 준다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'live' });

      const response = await publish(seeded.id, { expectedVersion: 1 });

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'POST_ALREADY_PUBLISHED',
        extraKeys: ['latest'],
        path: `${postPath(seeded.id)}/publish`,
      });
      expect((response.body.latest as AdminDetail).post).toMatchObject({
        id: seeded.id,
        state: 'PUBLISHED',
        version: 1,
      });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('예약된 글을 발행해도 409 POST_ALREADY_PUBLISHED 다', async () => {
      const seeded = await seedScheduled(h.prisma);

      const response = await publish(seeded.id, { expectedVersion: 1 });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('POST_ALREADY_PUBLISHED');
      expect((response.body.latest as AdminDetail).post.state).toBe('SCHEDULED');
    });

    it('expectedVersion 이 다르면 409 VERSION_CONFLICT 와 latest 를 주고 발행하지 않는다', async () => {
      const created = await createViaApi(h, { title: 'Stale' });

      const response = await publish(created.post.id, { expectedVersion: 5 });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('VERSION_CONFLICT');
      expect((response.body.latest as AdminDetail).post.version).toBe(1);
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
      expect(stored.status).toBe('DRAFT');
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('없는 글은 404 POST_NOT_FOUND 다', async () => {
      const response = await publish(NOT_EXISTING_ID, { expectedVersion: 1 });

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('POST_NOT_FOUND');
    });

    it('expectedVersion 이 없으면 400 이다', async () => {
      const created = await createViaApi(h, { title: 'No Version' });

      const response = await publish(created.post.id, {});

      expect(response.status).toBe(BAD_REQUEST);
    });
  });

  describe('비공개 POST …/unpublish', () => {
    it('DRAFT 로 되돌리고 version+1, 발행일·Featured 는 유지하며 이벤트를 만든다', async () => {
      const publishedAt = daysFromNow(-4);
      const seeded = await seedPublished(h.prisma, {
        slug: 'hide-me',
        publishedAt,
        isFeatured: true,
      });

      const response = await unpublish(seeded.id, { expectedVersion: 1 });

      expect(response.status).toBe(OK);
      const { post } = response.body as AdminDetail;
      expect(post).toMatchObject({ state: 'DRAFT', version: 2, isFeatured: true });
      expect(new Date(post.publishedAt as string).getTime()).toBe(publishedAt.getTime());
      expect(await eventsOf(h.prisma)).toEqual([
        {
          tags: sortedTags('posts', 'post:hide-me'),
          reason: 'post_unpublished',
          status: 'PENDING',
        },
      ]);
    });

    it('비공개로 돌리면 공개 API 에서 404 가 된다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'gone-from-public' });
      expect((await h.anonymous().get('/api/posts/gone-from-public')).status).toBe(OK);

      await unpublish(seeded.id, { expectedVersion: 1 });

      expect((await h.anonymous().get('/api/posts/gone-from-public')).status).toBe(NOT_FOUND);
    });

    it('예약된 글도 비공개로 돌릴 수 있다', async () => {
      const seeded = await seedScheduled(h.prisma, { slug: 'sched-hide' });

      const response = await unpublish(seeded.id, { expectedVersion: 1 });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post.state).toBe('DRAFT');
      expect(await eventsOf(h.prisma)).toEqual([
        {
          tags: sortedTags('posts', 'post:sched-hide'),
          reason: 'post_unpublished',
          status: 'PENDING',
        },
      ]);
    });

    it('DRAFT 글은 409 POST_NOT_PUBLISHED 와 latest 를 준다', async () => {
      const created = await createViaApi(h, { title: 'Never Live' });

      const response = await unpublish(created.post.id, { expectedVersion: 1 });

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'POST_NOT_PUBLISHED',
        extraKeys: ['latest'],
        path: `${postPath(created.post.id)}/unpublish`,
      });
      expect((response.body.latest as AdminDetail).post.state).toBe('DRAFT');
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('작업본이 있으면 이 작업에서는 항상 409 DRAFT_EXISTS 와 작업본이 담긴 latest 를 준다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'editing-now' });
      const draft = await seedDraftOf(h.prisma, seeded.id);

      const response = await unpublish(seeded.id, { expectedVersion: 1 });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('DRAFT_EXISTS');
      const latest = response.body.latest as AdminDetail;
      expect(latest.post.state).toBe('PUBLISHED');
      expect(latest.draft?.draftId).toBe(draft.id);
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
      expect(stored).toMatchObject({ status: 'PUBLISHED', version: 1 });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('작업본이 있으면 합침 필드를 함께 보내도 합침 처리는 M3-06 이라 409 DRAFT_EXISTS 다', async () => {
      const seeded = await seedPublished(h.prisma);
      const draft = await seedDraftOf(h.prisma, seeded.id);

      const response = await unpublish(seeded.id, {
        expectedVersion: 1,
        mergeDraft: false,
        draftId: draft.id,
        expectedDraftVersion: 1,
      });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('DRAFT_EXISTS');
    });

    it.each([
      ['mergeDraft', { mergeDraft: true }],
      ['mergeDraft(false 도 키가 있으면)', { mergeDraft: false }],
      ['draftId', { draftId: randomUUID() }],
      ['expectedDraftVersion', { expectedDraftVersion: 1 }],
      ['force', { force: true }],
      ['confirmedPostVersion', { confirmedPostVersion: 1 }],
    ])('작업본이 없는데 %s 를 보내면 400 VALIDATION_FAILED 다', async (_name, extra) => {
      const seeded = await seedPublished(h.prisma);

      const response = await unpublish(seeded.id, { expectedVersion: 1, ...extra });

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
      expect(stored.status).toBe('PUBLISHED');
    });

    it('expectedVersion 이 다르면 409 VERSION_CONFLICT 와 latest 다', async () => {
      const seeded = await seedPublished(h.prisma);

      const response = await unpublish(seeded.id, { expectedVersion: 9 });

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('VERSION_CONFLICT');
      expect((response.body.latest as AdminDetail).post.version).toBe(1);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('없는 글은 404 POST_NOT_FOUND 다', async () => {
      const response = await unpublish(NOT_EXISTING_ID, { expectedVersion: 1 });

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('POST_NOT_FOUND');
    });
  });

  describe('삭제 DELETE …/:id?expectedVersion=', () => {
    it('발행된 글: 204, 글·작업본·PostTag 는 지우고 태그는 남기며 slug 는 postId null 로 예약한다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'to-delete', tagNames: ['keep-tag'] });
      await seedDraftOf(h.prisma, seeded.id);

      const response = await remove(seeded.id);

      expect(response.status).toBe(NO_CONTENT);
      expect(await h.prisma.post.findUnique({ where: { id: seeded.id } })).toBeNull();
      expect(await h.prisma.postDraft.count()).toBe(0);
      expect(await h.prisma.postTag.count()).toBe(0);
      expect(await h.prisma.tag.count({ where: { name: 'keep-tag' } })).toBe(1);
      const slug = await h.prisma.postSlug.findUnique({ where: { slug: 'to-delete' } });
      expect(slug).toMatchObject({ postId: null, slug: 'to-delete' });
    });

    it('발행된 글을 지우면 이벤트 posts·post:<slug> (post_deleted) 를 만든다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'to-delete' });

      await remove(seeded.id);

      expect(await eventsOf(h.prisma)).toEqual([
        { tags: sortedTags('posts', 'post:to-delete'), reason: 'post_deleted', status: 'PENDING' },
      ]);
    });

    it('예약된 글을 지워도 이벤트를 만든다', async () => {
      const seeded = await seedScheduled(h.prisma, { slug: 'sched-delete' });

      const response = await remove(seeded.id);

      expect(response.status).toBe(NO_CONTENT);
      expect(await eventsOf(h.prisma)).toEqual([
        {
          tags: sortedTags('posts', 'post:sched-delete'),
          reason: 'post_deleted',
          status: 'PENDING',
        },
      ]);
    });

    it('DRAFT 글을 지울 때는 이벤트를 만들지 않는다', async () => {
      const created = await createViaApi(h, { title: 'Draft Delete' });

      const response = await remove(created.post.id);

      expect(response.status).toBe(NO_CONTENT);
      expect(await h.prisma.post.count()).toBe(0);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('지운 글의 slug 는 계속 예약돼 같은 제목으로 만들면 -2 가 된다', async () => {
      const first = await createViaApi(h, { title: 'Reuse Me' });
      await remove(first.post.id);

      const second = await createViaApi(h, { title: 'Reuse Me' });

      expect(second.post.slug).toBe('reuse-me-2');
    });

    it('expectedVersion 이 다르면 409 VERSION_CONFLICT 와 latest 를 주고 지우지 않는다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'stays' });

      const response = await remove(seeded.id, 4);

      expect(response.status).toBe(CONFLICT);
      expectErrorShape(response.body, {
        statusCode: CONFLICT,
        code: 'VERSION_CONFLICT',
        extraKeys: ['latest'],
        path: postPath(seeded.id),
      });
      expect((response.body.latest as AdminDetail).post.id).toBe(seeded.id);
      expect(await h.prisma.post.count()).toBe(1);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('expectedVersion 이 없으면 400 이다', async () => {
      const created = await createViaApi(h, { title: 'No Version' });

      const response = await h.del(postPath(created.post.id));

      expect(response.status).toBe(BAD_REQUEST);
      expect(await h.prisma.post.count()).toBe(1);
    });

    it('없는 글은 404 POST_NOT_FOUND 다', async () => {
      const response = await remove(NOT_EXISTING_ID);

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('POST_NOT_FOUND');
    });
  });

  it('카테고리가 있는 글도 발행·비공개·삭제가 같은 규칙으로 동작한다', async () => {
    const category = await seedCategory(h.prisma);
    const created = await createViaApi(h, { title: 'Categorized', categoryId: category.id });

    await publish(created.post.id, { expectedVersion: 1 });
    await unpublish(created.post.id, { expectedVersion: 2 });
    const response = await remove(created.post.id, 3);

    expect(response.status).toBe(NO_CONTENT);
    expect((await eventsOf(h.prisma)).map((event) => event.reason)).toEqual([
      'post_published',
      'post_unpublished',
    ]);
  });
});
