import {
  type AdminDetail,
  createHarness,
  createViaApi,
  eventsOf,
  type Harness,
  POSTS_PATH,
  postPath,
  seedPost,
} from './fixtures/admin-posts-app';

// M3-05 Codex r1 재현 테스트: Featured 해제와 발행 교차, 태그 slug 순서 교착, null 입력의 500. 실제 PostgreSQL.

const OK = 200;
const CREATED = 201;
const BAD_REQUEST = 400;
const REPEAT = 10;
const IS_SUCCESS = (status: number): boolean => status >= OK && status < 300;

describe('Codex r1 재현 (실제 PostgreSQL)', () => {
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

  describe('[높음] 발행과 다른 글의 Featured 저장이 교차해도 해제된 글의 version·이벤트가 맞다', () => {
    it(`${REPEAT}회 반복: 최종 Featured 는 B 하나이고, A 의 version 은 해제 시점 상태와 이벤트에 일치한다`, async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        await h.reset();
        const a = await seedPost(h.prisma, { slug: `star-a-${round}`, isFeatured: true });
        const b = await createViaApi(h, { title: `star b ${round}` });

        const [published, saved] = await Promise.all([
          h.post(`${postPath(a.id)}/publish`, { expectedVersion: 1 }),
          h.patch(postPath(b.post.id), { expectedVersion: 1, isFeatured: true }),
        ]);

        expect([published.status, saved.status]).toEqual([OK, OK]);
        const storedA = await h.prisma.post.findUniqueOrThrow({ where: { id: a.id } });
        const storedB = await h.prisma.post.findUniqueOrThrow({ where: { id: b.post.id } });
        expect(storedB.isFeatured).toBe(true);
        expect(storedA).toMatchObject({ isFeatured: false, status: 'PUBLISHED' });
        expect(await h.prisma.post.count({ where: { isFeatured: true } })).toBe(1);

        // 발행이 먼저 커밋됐으면 해제 때 PUBLISHED 라 version 이 한 번 더 오르고 이벤트가 남는다(합계 3).
        // 해제가 먼저면 그때 A 는 DRAFT 라 발행의 +1 만 있다(합계 2, featured_changed 없음).
        const reasons = (await eventsOf(h.prisma)).map((event) => event.reason);
        const released = reasons.filter((reason) => reason === 'featured_changed');
        expect(reasons.filter((reason) => reason === 'post_published')).toHaveLength(1);
        expect(storedA.version === 3).toBe(released.length === 1);
        expect([2, 3]).toContain(storedA.version);
        expect(released.length).toBeLessThanOrEqual(1);
        if (released.length === 1) {
          const events = await eventsOf(h.prisma);
          expect(events.find((event) => event.reason === 'featured_changed')?.tags).toEqual([
            'posts',
          ]);
        }
      }
    });
  });

  describe('[중간] 대소문자가 다른 태그 이름을 반대 순서로 쓰는 동시 저장은 교착 없이 끝난다', () => {
    it(`생성 2개 ['B','a']·['A','b'] ${REPEAT}회: 둘 다 201, 태그 4개, slug 는 모두 다르다`, async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        await h.reset();

        const responses = await Promise.all([
          h.post(POSTS_PATH, { title: `tags one ${round}`, contentMd: '', tags: ['B', 'a'] }),
          h.post(POSTS_PATH, { title: `tags two ${round}`, contentMd: '', tags: ['A', 'b'] }),
        ]);

        expect(responses.map((response) => response.status)).toEqual([CREATED, CREATED]);
        const tags = await h.prisma.tag.findMany();
        expect(tags.map((tag) => tag.name).sort()).toEqual(['A', 'B', 'a', 'b']);
        expect(new Set(tags.map((tag) => tag.slug)).size).toBe(4);
      }
    });

    it(`PATCH 2개 ${REPEAT}회: 둘 다 200, 태그 4개, slug 는 모두 다르다`, async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        await h.reset();
        const first = await createViaApi(h, { title: `first ${round}` });
        const second = await createViaApi(h, { title: `second ${round}` });

        const responses = await Promise.all([
          h.patch(postPath(first.post.id), { expectedVersion: 1, tags: ['B', 'a'] }),
          h.patch(postPath(second.post.id), { expectedVersion: 1, tags: ['A', 'b'] }),
        ]);

        expect(responses.every((response) => IS_SUCCESS(response.status))).toBe(true);
        const tags = await h.prisma.tag.findMany();
        expect(tags).toHaveLength(4);
        expect(new Set(tags.map((tag) => tag.slug)).size).toBe(4);
      }
    });
  });

  describe('[중간] 본문의 null 필드는 500 이 아니라 400 VALIDATION_FAILED 다', () => {
    // M3-11a: excerpt·coverImageUrl·categoryId·seoTitle·seoDescription 은 비울 수 있는 필드라
    // null 을 받는다(admin-posts-nullable.int-spec.ts). 여기에는 비울 수 없는 필드만 남긴다.
    const CONTENT_FIELDS = ['title', 'contentMd', 'tags', 'slug', 'isFeatured'];

    it.each(CONTENT_FIELDS)(
      'POST 의 %s 가 null 이면 400 이고 글을 만들지 않는다',
      async (field) => {
        const response = await h.post(POSTS_PATH, {
          title: 'valid',
          contentMd: 'body',
          tags: [],
          [field]: null,
        });

        expect(response.status).toBe(BAD_REQUEST);
        expect(response.body.code).toBe('VALIDATION_FAILED');
        expect(await h.prisma.post.count()).toBe(0);
        expect(await h.prisma.postSlug.count()).toBe(0);
      },
    );

    it.each([...CONTENT_FIELDS, 'expectedVersion'])(
      'PATCH 의 %s 가 null 이면 400 이고 기존 데이터·version 은 그대로다',
      async (field) => {
        const created = await createViaApi(h, {
          title: 'before',
          contentMd: 'original body',
          tags: ['keep'],
        });

        const response = await h.patch(postPath(created.post.id), {
          expectedVersion: 1,
          [field]: null,
        });

        expect(response.status).toBe(BAD_REQUEST);
        expect(response.body.code).toBe('VALIDATION_FAILED');
        const stored = await h.prisma.post.findUniqueOrThrow({
          where: { id: created.post.id },
          include: { tags: { include: { tag: true } } },
        });
        expect(stored).toMatchObject({ title: 'before', contentMd: 'original body', version: 1 });
        expect(stored.tags.map((link) => link.tag.name)).toEqual(['keep']);
        const detail = (await h.get(postPath(created.post.id))).body as AdminDetail;
        expect(detail.post.version).toBe(1);
      },
    );
  });
});
