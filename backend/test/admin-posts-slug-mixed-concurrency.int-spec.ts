import {
  createHarness,
  eventsOf,
  type Harness,
  POSTS_PATH,
  postPath,
  seedPublished,
} from './fixtures/admin-posts-app';

// M3-13a: 백엔드 §5.8 "slug 예약" 시나리오 중 "생성"과 "변경"이 섞인 경우.
// 같은 slug 를 쓰는 생성끼리(admin-posts-concurrency), 변경끼리(admin-posts-instant-concurrency)는 이미 있다.
// 실제 PostgreSQL, 실제 병렬 요청.

const OK = 200;
const CREATED = 201;
const CONFLICT = 409;
const ROUNDS = 5;
const CONTESTED = 'contested';

describe('같은 slug 로 생성과 변경이 동시에 오면 (실제 PostgreSQL)', () => {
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

  it('다른 글의 slug 변경 1개와 새 글 생성 1개가 같은 slug 를 노리면 1개만 성공하고 1개는 409 SLUG_RESERVED 다', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await h.reset();
      const existing = await seedPublished(h.prisma, { slug: 'existing-origin' });

      const [renamed, created] = await Promise.all([
        h.post(`${postPath(existing.id)}/slug`, { expectedVersion: 1, slug: CONTESTED }),
        h.post(POSTS_PATH, { title: '새 글', contentMd: '', tags: [], slug: CONTESTED }),
      ]);

      const loser = renamed.status === CONFLICT ? renamed : created;
      const winner = renamed.status === CONFLICT ? created : renamed;
      expect([OK, CREATED]).toContain(winner.status);
      expect(loser.status).toBe(CONFLICT);
      expect(loser.body.code).toBe('SLUG_RESERVED');
      expect(await h.prisma.postSlug.count({ where: { slug: CONTESTED } })).toBe(1);
      expect(await h.prisma.post.count({ where: { slug: CONTESTED } })).toBe(1);
      // 변경이 이기면 변경 이벤트 1개, 생성이 이기면 초안 생성이라 이벤트가 없다. 어느 쪽이든 두 번 기록되지 않는다.
      expect((await eventsOf(h.prisma)).length).toBeLessThanOrEqual(1);
    }
  });
});
