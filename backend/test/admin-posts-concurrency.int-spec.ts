import {
  type AdminDetail,
  createHarness,
  createViaApi,
  eventsOf,
  type Harness,
  POSTS_PATH,
  postPath,
} from './fixtures/admin-posts-app';

// M3-05 필수 검증 §5.8: 실제 병렬 요청으로 버전 저장·slug 예약의 동시 실행을 확인한다. 실제 PostgreSQL.

const OK = 200;
const CREATED = 201;
const CONFLICT = 409;
const PARALLEL = 4;

describe('동시 실행 (실제 PostgreSQL)', () => {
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

  const parallel = <T>(count: number, run: (index: number) => PromiseLike<T>): Promise<T[]> =>
    Promise.all(Array.from({ length: count }, (_, index) => run(index)));

  it('같은 expectedVersion 으로 저장 2개를 동시에 보내면 1개만 성공하고 1개는 409 VERSION_CONFLICT 다', async () => {
    const created = await createViaApi(h, { title: 'race' });

    const responses = await parallel(2, (index) =>
      h.patch(postPath(created.post.id), { expectedVersion: 1, title: `writer ${index}` }),
    );

    expect(responses.map((response) => response.status).sort()).toEqual([OK, CONFLICT]);
    const loser = responses.find((response) => response.status === CONFLICT);
    expect(loser?.body.code).toBe('VERSION_CONFLICT');
    expect((loser?.body.latest as AdminDetail).post.version).toBe(2);
    const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } });
    expect(stored.version).toBe(2);
    const winner = responses.find((response) => response.status === OK);
    expect(stored.title).toBe((winner?.body as AdminDetail).post.title);
  });

  it(`같은 expectedVersion 저장 ${PARALLEL}개를 동시에 보내도 성공은 정확히 1개다`, async () => {
    const created = await createViaApi(h, { title: 'race many' });

    const responses = await parallel(PARALLEL, (index) =>
      h.patch(postPath(created.post.id), { expectedVersion: 1, title: `writer ${index}` }),
    );

    expect(responses.filter((response) => response.status === OK)).toHaveLength(1);
    expect(responses.filter((response) => response.status === CONFLICT)).toHaveLength(PARALLEL - 1);
    expect(
      (await h.prisma.post.findUniqueOrThrow({ where: { id: created.post.id } })).version,
    ).toBe(2);
  });

  it('같은 expectedVersion 으로 발행 2개를 동시에 보내면 1개만 성공하고 이벤트는 1개다', async () => {
    const created = await createViaApi(h, { title: 'publish race' });

    const responses = await parallel(2, () =>
      h.post(`${postPath(created.post.id)}/publish`, { expectedVersion: 1 }),
    );

    expect(responses.map((response) => response.status).sort()).toEqual([OK, CONFLICT]);
    expect(await eventsOf(h.prisma)).toHaveLength(1);
  });

  it('같은 slug 로 글 생성 2개를 동시에 보내면 1개는 성공하고 1개는 409 SLUG_RESERVED 다', async () => {
    const responses = await parallel(2, (index) =>
      h.post(POSTS_PATH, { title: `same ${index}`, contentMd: '', tags: [], slug: 'contested' }),
    );

    expect(responses.map((response) => response.status).sort()).toEqual([CREATED, CONFLICT]);
    const loser = responses.find((response) => response.status === CONFLICT);
    expect(loser?.body.code).toBe('SLUG_RESERVED');
    expect(loser?.body.suggestions).toEqual(['contested-2', 'contested-3', 'contested-4']);
    expect(await h.prisma.post.count()).toBe(1);
    expect(await h.prisma.postSlug.count({ where: { slug: 'contested' } })).toBe(1);
  });

  it('같은 제목으로 자동 slug 글 생성 2개를 동시에 보내면 둘 다 성공하고 slug 는 서로 다르다', async () => {
    const responses = await parallel(2, () =>
      h.post(POSTS_PATH, { title: 'Twin Title', contentMd: '', tags: [] }),
    );

    expect(responses.map((response) => response.status)).toEqual([CREATED, CREATED]);
    const slugs = responses.map((response) => (response.body as AdminDetail).post.slug);
    expect(new Set(slugs).size).toBe(2);
    for (const slug of slugs) expect(slug).toMatch(/^twin-title(-\d+)?$/);
    expect(await h.prisma.postSlug.count()).toBe(2);
  });

  it(`같은 제목 ${PARALLEL}개를 동시에 만들어도 모두 성공하고 slug 가 모두 다르다`, async () => {
    const responses = await parallel(PARALLEL, () =>
      h.post(POSTS_PATH, { title: 'Quad', contentMd: '', tags: [] }),
    );

    expect(responses.every((response) => response.status === CREATED)).toBe(true);
    const slugs = responses.map((response) => (response.body as AdminDetail).post.slug);
    expect(new Set(slugs).size).toBe(PARALLEL);
    expect(await h.prisma.post.count()).toBe(PARALLEL);
  });

  it('같은 새 태그를 쓰는 글 2개를 동시에 만들어도 둘 다 성공하고 태그는 1개다', async () => {
    const responses = await parallel(2, (index) =>
      h.post(POSTS_PATH, { title: `tag race ${index}`, contentMd: '', tags: ['shared-tag'] }),
    );

    expect(responses.map((response) => response.status)).toEqual([CREATED, CREATED]);
    expect(await h.prisma.tag.count({ where: { name: 'shared-tag' } })).toBe(1);
    expect(await h.prisma.postTag.count()).toBe(2);
  });

  describe('서로 다른 두 글을 동시에 Featured 로 저장', () => {
    const REPEAT = 10;
    const featuredCount = () => h.prisma.post.count({ where: { isFeatured: true } });
    const expectAllSucceeded = (responses: { status: number }[]) =>
      expect(responses.map((response) => response.status).every((status) => status < 300)).toBe(
        true,
      );

    it(`생성 2개: ${REPEAT}회 반복해도 오류·교착 없이 Featured 는 정확히 1개다`, async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        const responses = await parallel(2, (index) =>
          h.post(POSTS_PATH, {
            title: `star ${round}-${index}`,
            contentMd: '',
            tags: [],
            isFeatured: true,
          }),
        );

        expect(responses.map((response) => response.status)).toEqual([CREATED, CREATED]);
        expect(await featuredCount()).toBe(1);
      }
    });

    it(`생성 1개와 PATCH 1개: ${REPEAT}회 반복해도 Featured 는 정확히 1개다`, async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        const existing = await createViaApi(h, { title: `existing ${round}` });

        const responses = await Promise.all([
          h.post(POSTS_PATH, {
            title: `new star ${round}`,
            contentMd: '',
            tags: [],
            isFeatured: true,
          }),
          h.patch(postPath(existing.post.id), { expectedVersion: 1, isFeatured: true }),
        ]);

        expectAllSucceeded(responses);
        expect(await featuredCount()).toBe(1);
      }
    });

    it(`PATCH 2개: ${REPEAT}회 반복해도 Featured 는 정확히 1개다`, async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        const first = await createViaApi(h, { title: `first ${round}` });
        const second = await createViaApi(h, { title: `second ${round}` });

        const responses = await Promise.all([
          h.patch(postPath(first.post.id), { expectedVersion: 1, isFeatured: true }),
          h.patch(postPath(second.post.id), { expectedVersion: 1, isFeatured: true }),
        ]);

        expectAllSucceeded(responses);
        expect(await featuredCount()).toBe(1);
      }
    });
  });

  describe('자동 slug 생성이 많이 몰려도 오류 없이 서로 다른 slug 를 받는다 (Codex r2)', () => {
    const REPEAT = 5;
    const MANY = 8;
    const BASE = 'burst-title';
    const slugsOf = (responses: { body: unknown }[]): string[] =>
      responses.map((response) => (response.body as AdminDetail).post.slug);

    it(`같은 제목 ${MANY}개 동시 생성 ${REPEAT}회: 모두 201 이고 slug 는 ${BASE}, -2 … -${MANY} 로 모두 다르다`, async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        await h.reset();

        const responses = await parallel(MANY, () =>
          h.post(POSTS_PATH, { title: 'Burst Title', contentMd: '', tags: [] }),
        );

        expect(responses.map((response) => response.status)).toEqual(
          Array.from({ length: MANY }, () => CREATED),
        );
        const expected = [BASE, ...Array.from({ length: MANY - 1 }, (_, i) => `${BASE}-${i + 2}`)];
        expect(slugsOf(responses).sort()).toEqual(expected.sort());
        expect(await h.prisma.postSlug.count()).toBe(MANY);
      }
    });

    it(`자동 slug 생성 ${MANY}개와 그 후보(-2~-4)를 직접 적은 생성 3개가 섞여도 자동 요청은 모두 201 이고 500 은 없다`, async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        await h.reset();

        const automatic = parallel(MANY, () =>
          h.post(POSTS_PATH, { title: 'Burst Title', contentMd: '', tags: [] }),
        );
        const explicit = parallel(3, (index) =>
          h.post(POSTS_PATH, {
            title: `explicit ${index}`,
            contentMd: '',
            tags: [],
            slug: `${BASE}-${index + 2}`,
          }),
        );
        const [autoResponses, explicitResponses] = await Promise.all([automatic, explicit]);

        expect(autoResponses.every((response) => response.status === CREATED)).toBe(true);
        for (const response of explicitResponses) {
          expect([CREATED, CONFLICT]).toContain(response.status);
          if (response.status === CONFLICT) expect(response.body.code).toBe('SLUG_RESERVED');
        }
        const slugs = await h.prisma.postSlug.findMany();
        expect(new Set(slugs.map((row) => row.slug)).size).toBe(slugs.length);
        const created =
          MANY + explicitResponses.filter((response) => response.status === CREATED).length;
        expect(await h.prisma.post.count()).toBe(created);
      }
    });
  });
});
