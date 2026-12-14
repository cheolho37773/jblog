import { buildAutoExcerpt } from '../src/modules/posts/excerpt';
import {
  type AdminDetail,
  createHarness,
  createViaApi,
  eventsOf,
  type Harness,
  postPath,
  seedPost,
  seedPublished,
  seedScheduled,
} from './fixtures/admin-posts-app';

// M3-05 규약 8: 저장 공통 처리(읽는 시간·요약·태그·카테고리·Featured). 생성과 초안 저장이 같은 규칙을 쓴다. 실제 PostgreSQL.

const OK = 200;
const CHARS_PER_MINUTE = 500;
const FENCE = '```';

describe('저장 공통 처리 (실제 PostgreSQL)', () => {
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

  const storedPost = (id: number) => h.prisma.post.findUniqueOrThrow({ where: { id } });

  describe('읽는 시간', () => {
    it.each([
      [0, 1],
      [CHARS_PER_MINUTE, 1],
      [CHARS_PER_MINUTE + 1, 2],
    ])('본문 %i자로 만들면 readingMinutes 는 %i 다', async (length, minutes) => {
      const { post } = await createViaApi(h, { title: 'rm', contentMd: '가'.repeat(length) });

      expect(post.readingMinutes).toBe(minutes);
      expect((await storedPost(post.id)).readingMinutes).toBe(minutes);
    });

    it('코드 블록의 글자는 읽는 시간에 넣지 않는다', async () => {
      const contentMd = `${'가'.repeat(100)}\n\n${FENCE}\n${'x'.repeat(5000)}\n${FENCE}`;

      const { post } = await createViaApi(h, { title: 'code', contentMd });

      expect(post.readingMinutes).toBe(1);
    });

    it('초안 저장으로 본문을 바꾸면 readingMinutes 도 다시 계산한다', async () => {
      const created = await createViaApi(h, { title: 'grow', contentMd: '짧다' });

      const response = await h.patch(postPath(created.post.id), {
        expectedVersion: 1,
        contentMd: '가'.repeat(CHARS_PER_MINUTE * 3),
      });

      expect((response.body as AdminDetail).post.readingMinutes).toBe(3);
      expect((await storedPost(created.post.id)).readingMinutes).toBe(3);
    });
  });

  describe('요약', () => {
    it('작성자가 적은 요약은 그대로 저장한다', async () => {
      const { post } = await createViaApi(h, { title: 'ex', excerpt: '내가 쓴 요약' });

      expect(post.excerpt).toBe('내가 쓴 요약');
      expect((await storedPost(post.id)).excerpt).toBe('내가 쓴 요약');
    });

    it.each([
      ['빈 문자열', ''],
      ['공백만', '   \n '],
    ])(
      '요약이 %s 이면 null 로 저장하고 본문에서 만든 요약을 저장하지 않는다',
      async (_name, excerpt) => {
        const { post } = await createViaApi(h, {
          title: 'ex',
          excerpt,
          contentMd: '본문 내용입니다',
        });

        expect(post.excerpt).toBeNull();
        expect((await storedPost(post.id)).excerpt).toBeNull();
      },
    );

    it('요약을 보내지 않아도 null 이다', async () => {
      const { post } = await createViaApi(h, { title: 'ex', contentMd: '본문 내용입니다' });

      expect((await storedPost(post.id)).excerpt).toBeNull();
    });

    it('요약이 null 인 발행 글은 공개 API 가 본문에서 자동 요약을 만든다(코드 블록 제외)', async () => {
      const contentMd = `# 제목\n\n앞 문장\n\n  ${FENCE}ts\nhidden();\n  ${FENCE}\n\n뒤 문장`;
      const created = await createViaApi(h, { title: 'Auto Excerpt', contentMd });
      await h.post(`${postPath(created.post.id)}/publish`, { expectedVersion: 1 });

      const response = await h.anonymous().get('/api/posts/auto-excerpt');

      expect(response.status).toBe(OK);
      expect(response.body.post.excerpt).toBe(buildAutoExcerpt(contentMd));
      expect(response.body.post.excerpt).toBe('제목 앞 문장 뒤 문장');
    });
  });

  describe('태그', () => {
    it('앞뒤 공백을 지우고 빈 이름과 중복(정확히 같은 이름)을 뺀 뒤 PostTag 를 만든다', async () => {
      const { post } = await createViaApi(h, {
        title: 'tags',
        tags: ['  nest ', 'nest', '', '   ', 'prisma'],
      });

      expect(post.tags.map((tag) => tag.name).sort()).toEqual(['nest', 'prisma']);
      expect(await h.prisma.postTag.count({ where: { postId: post.id } })).toBe(2);
      expect(await h.prisma.tag.count()).toBe(2);
    });

    it('대소문자가 다른 이름은 서로 다른 태그다', async () => {
      const { post } = await createViaApi(h, { title: 'case', tags: ['React', 'react'] });

      expect(post.tags.map((tag) => tag.name).sort()).toEqual(['React', 'react']);
      expect(await h.prisma.tag.count()).toBe(2);
    });

    it('같은 이름의 기존 태그는 다시 만들지 않고 쓴다', async () => {
      const existing = await h.prisma.tag.create({ data: { name: 'nest', slug: 'nest' } });

      const { post } = await createViaApi(h, { title: 'reuse', tags: ['nest'] });

      expect(await h.prisma.tag.count()).toBe(1);
      const links = await h.prisma.postTag.findMany({ where: { postId: post.id } });
      expect(links.map((link) => link.tagId)).toEqual([existing.id]);
    });

    it('새 태그의 slug 는 영문·숫자만 남긴 소문자 하이픈 형태다', async () => {
      const { post } = await createViaApi(h, { title: 'slugs', tags: ['Hello World', 'C++'] });

      const bySlug = Object.fromEntries(post.tags.map((tag) => [tag.name, tag.slug]));
      expect(bySlug).toEqual({ 'Hello World': 'hello-world', 'C++': 'c' });
    });

    it('한글처럼 slug 가 빈 값이 되는 태그는 tag-<태그 id> 가 된다', async () => {
      const { post } = await createViaApi(h, { title: 'kr tag', tags: ['리액트'] });

      const stored = await h.prisma.tag.findUniqueOrThrow({ where: { name: '리액트' } });
      expect(stored.slug).toBe(`tag-${stored.id}`);
      expect(post.tags).toEqual([{ name: '리액트', slug: `tag-${stored.id}` }]);
    });

    it('태그 slug 가 이미 있으면 -2, -3 을 붙인다', async () => {
      await h.prisma.tag.create({ data: { name: 'Nest JS', slug: 'nest-js' } });

      const { post } = await createViaApi(h, { title: 'dup', tags: ['nest js', 'nest.js'] });

      const slugs = post.tags.map((tag) => tag.slug).sort();
      expect(slugs).toEqual(['nest-js-2', 'nest-js-3']);
    });

    it('초안 저장에서도 같은 규칙으로 태그를 정리한다', async () => {
      const created = await createViaApi(h, { title: 'patch tags', tags: ['old'] });

      const response = await h.patch(postPath(created.post.id), {
        expectedVersion: 1,
        tags: [' new ', 'new', '리액트'],
      });

      const { post } = response.body as AdminDetail;
      expect(post.tags.map((tag) => tag.name).sort()).toEqual(['new', '리액트']);
      expect(await h.prisma.postTag.count({ where: { postId: created.post.id } })).toBe(2);
    });
  });

  describe('카테고리', () => {
    it('없는 categoryId 는 400 VALIDATION_FAILED 다 (생성)', async () => {
      const response = await h.post('/api/admin/posts', {
        title: 'x',
        contentMd: '',
        tags: [],
        categoryId: 424242,
      });

      expect(response.status).toBe(400);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('Featured 는 한 글만 유지한다', () => {
    it('새 글을 Featured 로 만들면 발행 글의 Featured 를 해제하고 그 글 version+1 과 이벤트 featured_changed 를 남긴다', async () => {
      const previous = await seedPublished(h.prisma, { slug: 'prev', isFeatured: true });

      const { post } = await createViaApi(h, { title: 'New Star', isFeatured: true });

      expect(post.isFeatured).toBe(true);
      const released = await storedPost(previous.id);
      expect(released).toMatchObject({ isFeatured: false, version: 2, status: 'PUBLISHED' });
      expect(await h.prisma.post.count({ where: { isFeatured: true } })).toBe(1);
      expect(await eventsOf(h.prisma)).toEqual([
        { tags: ['posts'], reason: 'featured_changed', status: 'PENDING' },
      ]);
    });

    it('해제된 글이 예약 글이어도 version+1 과 이벤트를 남긴다', async () => {
      const previous = await seedScheduled(h.prisma, { isFeatured: true });

      await createViaApi(h, { title: 'New Star', isFeatured: true });

      expect((await storedPost(previous.id)).version).toBe(2);
      expect((await eventsOf(h.prisma)).map((event) => event.reason)).toEqual(['featured_changed']);
    });

    it('해제된 글이 DRAFT 면 Featured 만 해제하고 version·이벤트는 건드리지 않는다', async () => {
      const previous = await seedPost(h.prisma, { isFeatured: true });

      await createViaApi(h, { title: 'New Star', isFeatured: true });

      expect(await storedPost(previous.id)).toMatchObject({ isFeatured: false, version: 1 });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('초안 저장으로 Featured 를 켤 때도 다른 글을 해제한다', async () => {
      const previous = await seedPublished(h.prisma, { isFeatured: true });
      const created = await createViaApi(h, { title: 'Later Star' });

      const response = await h.patch(postPath(created.post.id), {
        expectedVersion: 1,
        isFeatured: true,
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post).toMatchObject({ isFeatured: true, version: 2 });
      expect(await storedPost(previous.id)).toMatchObject({ isFeatured: false, version: 2 });
      expect(await h.prisma.post.count({ where: { isFeatured: true } })).toBe(1);
      expect((await eventsOf(h.prisma)).map((event) => event.reason)).toEqual(['featured_changed']);
    });

    it('Featured 를 끄거나 보내지 않으면 다른 글은 그대로다', async () => {
      const previous = await seedPublished(h.prisma, { isFeatured: true });

      await createViaApi(h, { title: 'Plain', isFeatured: false });
      await createViaApi(h, { title: 'Plain 2' });

      expect(await storedPost(previous.id)).toMatchObject({ isFeatured: true, version: 1 });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });
  });
});
