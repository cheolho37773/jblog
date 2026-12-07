import type request from 'supertest';
import {
  createHarness,
  daysFromNow,
  type Harness,
  type ListBody,
  POSTS_PATH,
  postPath,
  seedPublished,
} from './fixtures/admin-posts-app';
import { insertCategory, setCategoryActive } from './fixtures/admin-categories';
import { type ErrorBody, expectErrorShape } from './fixtures/error-body';

// M3-17 규약 2·3: 공개 글 판정(백엔드 §5.1-a) = PUBLISHED 그리고 publishedAt <= now() 그리고 (카테고리 없음 또는 활성).
// 비활성 카테고리의 글은 공개 목록·Featured·카테고리 필터·태그 수·검색·상세(현재·이전 slug)·내부 API·이전/다음·관련에서
// 빠지고, 카테고리를 다시 켜면 그대로 돌아온다. 카테고리 없는 글은 영향이 없고, 관리자 글 API 는 모든 글을 다룬다.
// isActive 는 원시 SQL 로 바꾼다(관리 API 와 독립적으로 판정만 본다). 실제 PostgreSQL.

const OK = 200;
const MOVED_PERMANENTLY = 301;
const NOT_FOUND = 404;

interface Summary {
  slug: string;
  title: string;
  category: { name: string; slug: string } | null;
}
interface PublicList {
  items: Summary[];
  totalItems: number;
}
interface Detail {
  post: Summary;
  prev: { slug: string } | null;
  next: { slug: string } | null;
  related: Summary[];
}
interface CountItem {
  name: string;
  slug: string;
  postCount: number;
}

const slugsOf = (items: { slug: string }[]): string[] => items.map((item) => item.slug);

describe('공개 글 판정: 비활성 카테고리의 글 숨김 (실제 PostgreSQL)', () => {
  let h: Harness;
  let fixture: Awaited<ReturnType<typeof seedVisibility>>;

  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.reset();
    fixture = await seedVisibility();
  });

  const get = (path: string): Promise<request.Response> => h.anonymous().get(path);

  /**
   * 시간 순(오래된 것부터): on-old(활성) → off-a(비활성, Featured, 이전 slug old-off-a) → none-mid(카테고리 없음)
   * → off-b(비활성) → on-new(활성). 모두 발행 글이고 제목·본문에 검색어 "Lantern" 이 있다. 태그 shared 는 on-old·off-a 에.
   */
  async function seedVisibility() {
    const on = await insertCategory(h.prisma, { name: 'On', slug: 'on', sortOrder: 1 });
    const off = await insertCategory(h.prisma, { name: 'Off', slug: 'off', sortOrder: 2 });
    const onOld = await seedPublished(h.prisma, {
      slug: 'on-old',
      title: 'Lantern On Old',
      categoryId: on.id,
      publishedAt: daysFromNow(-5),
      tagNames: ['shared'],
    });
    const offA = await seedPublished(h.prisma, {
      slug: 'off-a',
      title: 'Lantern Off A',
      categoryId: off.id,
      publishedAt: daysFromNow(-4),
      isFeatured: true,
      tagNames: ['shared'],
    });
    await h.prisma.postSlug.create({
      data: { slug: 'old-off-a', postId: offA.id, isCurrent: false },
    });
    const noneMid = await seedPublished(h.prisma, {
      slug: 'none-mid',
      title: 'Lantern None Mid',
      categoryId: null,
      publishedAt: daysFromNow(-3),
    });
    const offB = await seedPublished(h.prisma, {
      slug: 'off-b',
      title: 'Lantern Off B',
      categoryId: off.id,
      publishedAt: daysFromNow(-2),
    });
    const onNew = await seedPublished(h.prisma, {
      slug: 'on-new',
      title: 'Lantern On New',
      categoryId: on.id,
      publishedAt: daysFromNow(-1),
    });
    return { on, off, onOld, offA, noneMid, offB, onNew };
  }

  const hideOff = () => setCategoryActive(h.prisma, fixture.off.id, false);
  const showOff = () => setCategoryActive(h.prisma, fixture.off.id, true);

  describe('비활성 카테고리의 글은 공개 조회에서 빠진다', () => {
    beforeEach(async () => {
      await hideOff();
    });

    it('GET /api/posts 목록·totalItems 에서 빠지고 카테고리 없는 글은 남는다', async () => {
      const response = await get('/api/posts?size=50');

      expect(response.status).toBe(OK);
      const body = response.body as PublicList;
      expect(slugsOf(body.items)).toEqual(['on-new', 'none-mid', 'on-old']);
      expect(body.totalItems).toBe(3);
    });

    it('Featured 목록에서 빠진다', async () => {
      const body = (await get('/api/posts?featured=true')).body as PublicList;

      expect(body.items).toEqual([]);
      expect(body.totalItems).toBe(0);
    });

    it('비활성 카테고리로 거르면 빈 목록(200)이다', async () => {
      const response = await get('/api/posts?category=off');

      expect(response.status).toBe(OK);
      expect((response.body as PublicList).items).toEqual([]);
      expect((response.body as PublicList).totalItems).toBe(0);
    });

    it('태그로 거른 목록에서도 빠진다', async () => {
      const tagSlug = (await h.prisma.tag.findUniqueOrThrow({ where: { name: 'shared' } })).slug;

      const filtered = (await get(`/api/posts?tag=${tagSlug}`)).body as PublicList;

      expect(slugsOf(filtered.items)).toEqual(['on-old']);
    });

    it('GET /api/categories 는 활성 카테고리만 준다', async () => {
      const body = (await get('/api/categories')).body as CountItem[];

      expect(body).toEqual([{ name: 'On', slug: 'on', postCount: 2 }]);
    });

    it('GET /api/tags 의 글 수에서 빠진다', async () => {
      const body = (await get('/api/tags')).body as CountItem[];

      expect(body.find((tag) => tag.name === 'shared')?.postCount).toBe(1);
    });

    it('검색 결과·totalItems 에서 빠진다', async () => {
      const response = await get('/api/search?q=Lantern&size=50');

      expect(response.status).toBe(OK);
      const body = response.body as PublicList;
      expect(slugsOf(body.items).sort()).toEqual(['none-mid', 'on-new', 'on-old']);
      expect(body.totalItems).toBe(3);
    });

    it('상세는 현재 slug 404 POST_NOT_FOUND 다', async () => {
      const response = await get('/api/posts/off-a');

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('POST_NOT_FOUND');
    });

    it('이전 slug 도 301 이 아니라 404 다', async () => {
      const response = await get('/api/posts/old-off-a');

      expect(response.status).toBe(NOT_FOUND);
      expect(response.headers.location).toBeUndefined();
    });

    it('내부 API 는 현재·이전 slug 모두 404 이고 원문을 주지 않는다', async () => {
      const current = await h.internal('off-a');
      const old = await h.internal('old-off-a');

      expect(current.status).toBe(NOT_FOUND);
      expect(current.body.code).toBe('POST_NOT_FOUND');
      expect(old.status).toBe(NOT_FOUND);
      // 오류 본문은 공통 5키뿐이어야 한다(redirect·post 같은 키로 현재 slug 나 원문을 흘리지 않는다).
      // path 에는 요청한 이전 slug 가 그대로 실리므로 문자열 포함 검사는 path 를 뺀 값에서 한다.
      expectErrorShape(old.body as ErrorBody, {
        statusCode: NOT_FOUND,
        code: 'POST_NOT_FOUND',
        path: '/internal/posts/old-off-a',
      });
      const withoutPath = { ...(old.body as ErrorBody), path: undefined };
      expect(JSON.stringify(withoutPath)).not.toContain('off-a');
      expect(JSON.stringify(withoutPath)).not.toContain('Lantern');
    });

    it('이전/다음은 숨긴 글을 건너뛴다(공개 상세·내부 API 같다)', async () => {
      // 시간 순: on-old → [off-a] → none-mid → [off-b] → on-new
      const onOld = (await get('/api/posts/on-old')).body as Detail;
      const noneMid = (await get('/api/posts/none-mid')).body as Detail;
      const internal = (await h.internal('none-mid')).body as Detail;

      expect(onOld.next?.slug).toBe('none-mid');
      expect(noneMid.prev?.slug).toBe('on-old');
      expect(noneMid.next?.slug).toBe('on-new');
      expect(internal.prev?.slug).toBe('on-old');
      expect(internal.next?.slug).toBe('on-new');
    });

    it('목록·상세·이전/다음·관련 어디에도 숨긴 글 slug 가 나오지 않는다', async () => {
      const paths = [
        '/api/posts?size=50',
        '/api/posts/on-old',
        '/api/posts/none-mid',
        '/api/posts/on-new',
      ];
      const responses = await Promise.all(paths.map((path) => get(path)));

      for (const response of responses) {
        expect(response.status).toBe(OK);
        expect(response.text).not.toMatch(/off-a|off-b/);
      }
    });

    it('관리자 글 API 는 비활성 카테고리의 글도 모두 다룬다(목록·상세)', async () => {
      const list = (await h.get(POSTS_PATH)).body as ListBody;
      const detail = await h.get(postPath(fixture.offA.id));

      expect(slugsOf(list.items)).toEqual(expect.arrayContaining(['off-a', 'off-b']));
      expect(list.totalItems).toBe(5);
      expect(detail.status).toBe(OK);
    });

    it('글의 상태·version 은 바뀌지 않는다', async () => {
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: fixture.offA.id } });

      expect(stored).toMatchObject({ status: 'PUBLISHED', version: 1, isFeatured: true });
    });
  });

  describe('다시 켜면 그대로 돌아온다', () => {
    beforeEach(async () => {
      await hideOff();
      await showOff();
    });

    it('목록·Featured·카테고리 필터에 돌아온다', async () => {
      const all = (await get('/api/posts?size=50')).body as PublicList;
      const featured = (await get('/api/posts?featured=true')).body as PublicList;
      const filtered = (await get('/api/posts?category=off')).body as PublicList;

      expect(slugsOf(all.items)).toEqual(['on-new', 'off-b', 'none-mid', 'off-a', 'on-old']);
      expect(slugsOf(featured.items)).toEqual(['off-a']);
      expect(slugsOf(filtered.items)).toEqual(['off-b', 'off-a']);
    });

    it('카테고리·태그 수·검색에 돌아온다', async () => {
      const categories = (await get('/api/categories')).body as CountItem[];
      const tags = (await get('/api/tags')).body as CountItem[];
      const search = (await get('/api/search?q=Lantern&size=50')).body as PublicList;

      expect(categories).toEqual([
        { name: 'On', slug: 'on', postCount: 2 },
        { name: 'Off', slug: 'off', postCount: 2 },
      ]);
      expect(tags.find((tag) => tag.name === 'shared')?.postCount).toBe(2);
      expect(search.totalItems).toBe(5);
    });

    it('상세 200, 이전 slug 301, 내부 API 200, 이전/다음·관련이 다시 이어진다', async () => {
      const detail = await get('/api/posts/off-a');
      const old = await get('/api/posts/old-off-a');
      const internal = await h.internal('off-a');
      const noneMid = (await get('/api/posts/none-mid')).body as Detail;

      expect(detail.status).toBe(OK);
      expect((detail.body as Detail).related.map((item) => item.slug)).toEqual(['off-b']);
      expect(old.status).toBe(MOVED_PERMANENTLY);
      expect(old.headers.location).toBe('/api/posts/off-a');
      expect(internal.status).toBe(OK);
      expect(noneMid.prev?.slug).toBe('off-a');
      expect(noneMid.next?.slug).toBe('off-b');
    });
  });

  describe('대조군: 모두 활성이면 비활성 판정과 무관하게 기존 결과다', () => {
    it('관련 글은 같은 카테고리의 다른 공개 글이다(off-a → off-b)', async () => {
      const body = (await get('/api/posts/off-a')).body as Detail;

      expect(body.related.map((item) => item.slug)).toEqual(['off-b']);
    });

    it('다른 카테고리를 꺼도 카테고리 없는 글·활성 카테고리 글은 그대로다', async () => {
      await setCategoryActive(h.prisma, fixture.on.id, false);

      const body = (await get('/api/posts?size=50')).body as PublicList;

      expect(slugsOf(body.items)).toEqual(['off-b', 'none-mid', 'off-a']);
      expect((await get('/api/posts/none-mid')).status).toBe(OK);
    });
  });
});
