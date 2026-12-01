import {
  createHarness,
  createViaApi,
  eventsOf,
  type Harness,
  POSTS_PATH,
  postPath,
  seedDraftOf,
  seedPublished,
  withFailingInserts,
} from './fixtures/admin-posts-app';

// M3-05 필수 검증(롤백): 이벤트 기록이나 태그 처리 중 오류가 나면 글 변경도 남지 않는다.
// DB 트리거로 해당 INSERT 를 강제로 실패시킨다(구현의 호출 순서에 기대지 않는다). 실제 PostgreSQL.

// 강제 실패는 처리되지 않은 오류(500)여야 한다. 501(미구현)이나 4xx 로 거부된 것과 구분한다.
const INTERNAL_SERVER_ERROR = 500;

describe('롤백 (실제 PostgreSQL)', () => {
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

  const expectServerError = (status: number) => expect(status).toBe(INTERNAL_SERVER_ERROR);

  it('발행 중 이벤트 기록이 실패하면 글은 DRAFT·version 1 그대로다', async () => {
    const created = await createViaApi(h, { title: 'Rollback Publish' });

    const response = await withFailingInserts(h.prisma, 'revalidate_events', () =>
      h.post(`${postPath(created.post.id)}/publish`, { expectedVersion: 1 }),
    );

    expectServerError(response.status);
    const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
    expect(stored).toMatchObject({ status: 'DRAFT', version: 1, publishedAt: null });
    expect(await eventsOf(h.prisma)).toEqual([]);
  });

  it('비공개 중 이벤트 기록이 실패하면 글은 PUBLISHED·version 1 그대로다', async () => {
    const seeded = await seedPublished(h.prisma, { slug: 'rb-unpublish' });

    const response = await withFailingInserts(h.prisma, 'revalidate_events', () =>
      h.post(`${postPath(seeded.id)}/unpublish`, { expectedVersion: 1 }),
    );

    expectServerError(response.status);
    const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
    expect(stored).toMatchObject({ status: 'PUBLISHED', version: 1 });
  });

  it('삭제 중 이벤트 기록이 실패하면 글·작업본·slug 연결이 그대로다', async () => {
    const seeded = await seedPublished(h.prisma, { slug: 'rb-delete', tagNames: ['t'] });
    await seedDraftOf(h.prisma, seeded.id);

    const response = await withFailingInserts(h.prisma, 'revalidate_events', () =>
      h.del(`${postPath(seeded.id)}?expectedVersion=1`),
    );

    expectServerError(response.status);
    expect(await h.prisma.post.count({ where: { id: seeded.id } })).toBe(1);
    expect(await h.prisma.postDraft.count()).toBe(1);
    expect(await h.prisma.postTag.count()).toBe(1);
    const slug = await h.prisma.postSlug.findUniqueOrThrow({ where: { slug: 'rb-delete' } });
    expect(slug.postId).toBe(seeded.id);
  });

  it('Featured 해제 이벤트 기록이 실패하면 새 글도 만들어지지 않고 이전 Featured 도 그대로다', async () => {
    const previous = await seedPublished(h.prisma, { slug: 'rb-prev', isFeatured: true });

    const response = await withFailingInserts(h.prisma, 'revalidate_events', () =>
      h.post(POSTS_PATH, { title: 'Rollback Star', contentMd: '', tags: [], isFeatured: true }),
    );

    expectServerError(response.status);
    expect(await h.prisma.post.count()).toBe(1);
    expect(await h.prisma.postSlug.count()).toBe(1);
    const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: previous.id } });
    expect(stored).toMatchObject({ isFeatured: true, version: 1 });
  });

  it('생성 중 새 태그 저장이 실패하면 글·slug·태그 연결이 하나도 남지 않는다', async () => {
    const response = await withFailingInserts(h.prisma, 'tags', () =>
      h.post(POSTS_PATH, { title: 'Rollback Create', contentMd: '', tags: ['brand-new'] }),
    );

    expectServerError(response.status);
    expect(await h.prisma.post.count()).toBe(0);
    expect(await h.prisma.postSlug.count()).toBe(0);
    expect(await h.prisma.postTag.count()).toBe(0);
  });

  it('초안 저장 중 PostTag 교체가 실패하면 제목·version·기존 태그가 그대로다', async () => {
    const created = await createViaApi(h, { title: 'Before', tags: ['keep'] });

    const response = await withFailingInserts(h.prisma, 'post_tags', () =>
      h.patch(postPath(created.post.id), {
        expectedVersion: 1,
        title: 'After',
        slug: 'after-slug',
        tags: ['other'],
      }),
    );

    expectServerError(response.status);
    const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
    expect(stored).toMatchObject({ title: 'Before', slug: 'before', version: 1 });
    const links = await h.prisma.postTag.findMany({
      where: { postId: created.post.id },
      include: { tag: true },
    });
    expect(links.map((link) => link.tag.name)).toEqual(['keep']);
    const slugs = await h.prisma.postSlug.findMany({ where: { postId: created.post.id } });
    expect(slugs.map((row) => row.slug)).toEqual(['before']);
  });

  it('초안 저장 중 slug 행 저장이 실패하면 이전 slug 반납도 취소된다', async () => {
    const created = await createViaApi(h, { title: 'Keep Slug' });

    const response = await withFailingInserts(h.prisma, 'post_slugs', () =>
      h.patch(postPath(created.post.id), { expectedVersion: 1, slug: 'moved' }),
    );

    expectServerError(response.status);
    const slugs = await h.prisma.postSlug.findMany({ where: { postId: created.post.id } });
    expect(slugs.map((row) => [row.slug, row.isCurrent])).toEqual([['keep-slug', true]]);
    expect((await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } })).slug).toBe(
      'keep-slug',
    );
  });
});
