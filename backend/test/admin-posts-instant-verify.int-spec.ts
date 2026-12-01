import {
  createHarness,
  eventsOf,
  type Harness,
  postPath,
  seedPublished,
  seedScheduled,
} from './fixtures/admin-posts-app';

// M3-07 독립 검증 보강: 비공개 전환 뒤 거부, 응답·DB 일치, 서로 다른 즉시 반영의 교차 동시성. 실제 PostgreSQL.

const OK = 200;
const CONFLICT = 409;
const INTERNAL_SERVER_ERROR = 500;
const ROUNDS = 5;

describe('즉시 반영 독립 검증 (실제 PostgreSQL)', () => {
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

  it('비공개로 돌린 글에 slug 변경과 Featured 는 409 POST_NOT_PUBLISHED 다', async () => {
    const seeded = await seedPublished(h.prisma, { slug: 'was-public' });
    await h.post(`${postPath(seeded.id)}/unpublish`, { expectedVersion: 1 });

    const slug = await h.post(`${postPath(seeded.id)}/slug`, { expectedVersion: 2, slug: 'x-new' });
    const featured = await h.patch(`${postPath(seeded.id)}/featured`, {
      expectedVersion: 2,
      isFeatured: true,
    });

    expect([slug.status, featured.status]).toEqual([CONFLICT, CONFLICT]);
    expect([slug.body.code, featured.body.code]).toEqual([
      'POST_NOT_PUBLISHED',
      'POST_NOT_PUBLISHED',
    ]);
  });

  it('slug 변경 응답의 값이 DB 와 상세 조회 응답과 같다', async () => {
    const seeded = await seedScheduled(h.prisma, { slug: 'before' });

    const response = await h.post(`${postPath(seeded.id)}/slug`, {
      expectedVersion: 1,
      slug: 'after',
    });

    expect(response.status).toBe(OK);
    const detail = await h.get(postPath(seeded.id));
    expect(detail.body.post).toMatchObject({ slug: 'after', version: 2 });
    expect(response.body.post.version).toBe(detail.body.post.version);
    expect(response.body.post.updatedAt).toBe(detail.body.post.updatedAt);
  });

  it('같은 slug 로 같은 글의 slug 변경과 Featured 변경을 서로 다른 글에 동시에 보내도 모두 성공한다', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await h.reset();
      const first = await seedPublished(h.prisma, { slug: 'cross-a' });
      const second = await seedPublished(h.prisma, { slug: 'cross-b' });

      const responses = await Promise.all([
        h.post(`${postPath(first.id)}/slug`, { expectedVersion: 1, slug: 'cross-a2' }),
        h.patch(`${postPath(second.id)}/featured`, { expectedVersion: 1, isFeatured: true }),
      ]);

      expect(responses.map((response) => response.status)).toEqual([OK, OK]);
      expect(await eventsOf(h.prisma)).toHaveLength(2);
    }
  });

  it('같은 글의 Featured 켜기 2개를 같은 version 으로 동시에 보내면 1개 성공, 1개 VERSION_CONFLICT 다', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await h.reset();
      const seeded = await seedPublished(h.prisma);

      const responses = await Promise.all([
        h.patch(`${postPath(seeded.id)}/featured`, { expectedVersion: 1, isFeatured: true }),
        h.patch(`${postPath(seeded.id)}/featured`, { expectedVersion: 1, isFeatured: true }),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([OK, CONFLICT]);
      for (const response of responses) {
        expect(response.status).toBeLessThan(INTERNAL_SERVER_ERROR);
      }
      expect(await eventsOf(h.prisma)).toHaveLength(1);
    }
  });
});
