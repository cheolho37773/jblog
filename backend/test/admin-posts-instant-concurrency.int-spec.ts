import {
  createHarness,
  daysFromNow,
  eventsOf,
  type Harness,
  postPath,
  seedPublished,
  seedScheduled,
  slugRowsOf,
  withFailingInserts,
} from './fixtures/admin-posts-app';

// M3-07 필수 검증 §5.8(즉시 반영 동시 시나리오)과 롤백. 실제 PostgreSQL, 실제 병렬 요청.

const OK = 200;
const CONFLICT = 409;
const INTERNAL_SERVER_ERROR = 500;
const ROUNDS = 5;

describe('즉시 반영 동시 실행·롤백 (실제 PostgreSQL)', () => {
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

  const changeSlug = (id: number, expectedVersion: number, slug: string) =>
    h.post(`${postPath(id)}/slug`, { expectedVersion, slug });
  const setFeatured = (id: number, expectedVersion: number, isFeatured: boolean) =>
    h.patch(`${postPath(id)}/featured`, { expectedVersion, isFeatured });
  const reschedule = (id: number, expectedVersion: number, publishedAt: Date) =>
    h.post(`${postPath(id)}/schedule`, { expectedVersion, publishedAt: publishedAt.toISOString() });
  const statusesOf = (responses: { status: number }[]) =>
    responses.map((response) => response.status).sort();

  describe('§5.8 동시 시나리오', () => {
    it('서로 다른 두 글을 같은 slug 로 동시에 바꾸면 1개 성공, 1개 409 SLUG_RESERVED 다', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const first = await seedPublished(h.prisma, { slug: 'first-origin' });
        const second = await seedPublished(h.prisma, { slug: 'second-origin' });

        const responses = await Promise.all([
          changeSlug(first.id, 1, 'contested'),
          changeSlug(second.id, 1, 'contested'),
        ]);

        expect(statusesOf(responses)).toEqual([OK, CONFLICT]);
        const loser = responses.find((response) => response.status === CONFLICT);
        expect(loser?.body.code).toBe('SLUG_RESERVED');
        expect(Array.isArray(loser?.body.suggestions)).toBe(true);
        expect(await h.prisma.postSlug.count({ where: { slug: 'contested' } })).toBe(1);
        expect(await h.prisma.post.count({ where: { slug: 'contested' } })).toBe(1);
        expect(await eventsOf(h.prisma)).toHaveLength(1);
      }
    });

    it('같은 글·같은 version 으로 즉시 반영 2개(slug·Featured)를 동시에 보내면 1개 성공, 1개 409 VERSION_CONFLICT 다', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const seeded = await seedPublished(h.prisma, { slug: 'race-origin' });

        const responses = await Promise.all([
          changeSlug(seeded.id, 1, 'race-new'),
          setFeatured(seeded.id, 1, true),
        ]);

        expect(statusesOf(responses)).toEqual([OK, CONFLICT]);
        const loser = responses.find((response) => response.status === CONFLICT);
        expect(loser?.body.code).toBe('VERSION_CONFLICT');
        const post = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
        expect(post.version).toBe(2);
        expect(await eventsOf(h.prisma)).toHaveLength(1);
      }
    });

    it('같은 글·같은 version 으로 예약 시각 변경 2개를 동시에 보내면 1개 성공, 1개 409 VERSION_CONFLICT 다', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const seeded = await seedScheduled(h.prisma);

        const responses = await Promise.all([
          reschedule(seeded.id, 1, daysFromNow(4)),
          reschedule(seeded.id, 1, daysFromNow(6)),
        ]);

        expect(statusesOf(responses)).toEqual([OK, CONFLICT]);
        const post = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
        expect(post.version).toBe(2);
        expect(await eventsOf(h.prisma)).toHaveLength(1);
      }
    });

    it('서로 다른 두 글의 Featured 를 동시에 켜도 Featured 는 1개만 남고 5xx 가 없다', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await h.reset();
        const first = await seedPublished(h.prisma);
        const second = await seedPublished(h.prisma);

        const responses = await Promise.all([
          setFeatured(first.id, 1, true),
          setFeatured(second.id, 1, true),
        ]);

        for (const response of responses)
          expect(response.status).toBeLessThan(INTERNAL_SERVER_ERROR);
        expect(responses.some((response) => response.status === OK)).toBe(true);
        expect(await h.prisma.post.count({ where: { isFeatured: true } })).toBe(1);
      }
    });
  });

  describe('롤백: 오류가 나면 글·slug 행·Featured 가 모두 그대로다', () => {
    it('slug 변경 중 이벤트 기록이 실패하면 글·slug 행이 그대로다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'keep-me' });

      const response = await withFailingInserts(h.prisma, 'revalidate_events', () =>
        changeSlug(seeded.id, 1, 'never-applied'),
      );

      expect(response.status).toBe(INTERNAL_SERVER_ERROR);
      const post = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
      expect(post).toMatchObject({ slug: 'keep-me', version: 1 });
      const rows = await slugRowsOf(h.prisma, seeded.id);
      expect(rows.map((row) => [row.slug, row.isCurrent])).toEqual([['keep-me', true]]);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('slug 행 삽입이 실패하면 이전 slug 행의 isCurrent 와 Post.slug 가 그대로다', async () => {
      const seeded = await seedPublished(h.prisma, { slug: 'keep-me' });

      const response = await withFailingInserts(h.prisma, 'post_slugs', () =>
        changeSlug(seeded.id, 1, 'never-applied'),
      );

      expect(response.status).toBe(INTERNAL_SERVER_ERROR);
      const post = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
      expect(post).toMatchObject({ slug: 'keep-me', version: 1 });
      const rows = await slugRowsOf(h.prisma, seeded.id);
      expect(rows.map((row) => [row.slug, row.isCurrent])).toEqual([['keep-me', true]]);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('Featured 변경 중 이벤트 기록이 실패하면 대상·기존 Featured 글 모두 그대로다', async () => {
      const previous = await seedPublished(h.prisma, { isFeatured: true });
      const seeded = await seedPublished(h.prisma);

      const response = await withFailingInserts(h.prisma, 'revalidate_events', () =>
        setFeatured(seeded.id, 1, true),
      );

      expect(response.status).toBe(INTERNAL_SERVER_ERROR);
      expect(await h.prisma.post.findUniqueOrThrow({ where: { id: previous.id } })).toMatchObject({
        isFeatured: true,
        version: 1,
      });
      expect(await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } })).toMatchObject({
        isFeatured: false,
        version: 1,
      });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('예약 시각 변경 중 이벤트 기록이 실패하면 시각·version 이 그대로다', async () => {
      const original = daysFromNow(2);
      const seeded = await seedScheduled(h.prisma, { publishedAt: original });

      const response = await withFailingInserts(h.prisma, 'revalidate_events', () =>
        reschedule(seeded.id, 1, daysFromNow(8)),
      );

      expect(response.status).toBe(INTERNAL_SERVER_ERROR);
      const post = await h.prisma.post.findUniqueOrThrow({ where: { id: seeded.id } });
      expect(post.version).toBe(1);
      expect(post.publishedAt?.getTime()).toBe(original.getTime());
      expect(await eventsOf(h.prisma)).toEqual([]);
    });
  });
});
