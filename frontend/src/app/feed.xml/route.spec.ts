import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M3-09 ① 선작성: GET /feed.xml (RSS) 계약 (지시서 규약 3·6). 구현 전이라 동적 import 한다.
 * createServerApi를 모의해 태그·쿼리·XML 내용을 확인한다.
 */

const getMock = vi.hoisted(() => vi.fn());
const createServerApiMock = vi.hoisted(() => vi.fn());
vi.mock('server-only', () => ({}));
vi.mock('@/lib/api/server', () => ({ createServerApi: createServerApiMock }));

const SITE_URL = 'http://site.dummy.invalid:3000';
vi.mock('@/lib/env', () => ({ env: { public: { NEXT_PUBLIC_SITE_URL: SITE_URL } } }));

const RECENT_COUNT = 20;
const RFC_822 = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} (GMT|[+-]\d{4})$/;
const BODY_MARKER = 'BODY-MARKER-DO-NOT-LEAK';

interface PostSummary {
  slug: string;
  title: string;
  excerpt: string;
  publishedAt: string;
  category: { name: string; slug: string } | null;
  [extra: string]: unknown;
}

const post = (overrides: Partial<PostSummary> = {}): PostSummary => ({
  slug: 'first-post',
  title: '첫 글',
  excerpt: '첫 글 요약입니다.',
  publishedAt: '2026-11-20T09:00:00.000Z',
  category: { name: '프론트엔드', slug: 'frontend' },
  coverImageUrl: null,
  readingMinutes: 3,
  viewCount: 0,
  likeCount: 0,
  ...overrides,
});

const listOf = (items: PostSummary[]) => ({
  data: { items, page: 1, size: RECENT_COUNT, totalItems: items.length, totalPages: 1 },
  response: { ok: true, status: 200 },
});

async function callFeed(): Promise<Response> {
  const path = './route';
  const { GET } = (await import(/* @vite-ignore */ path)) as { GET: () => Promise<Response> };
  return GET();
}

// 오류는 throw(=Next가 500) 또는 5xx 응답 둘 다 "오류로 끝남"으로 본다.
async function statusOf(): Promise<number> {
  try {
    return (await callFeed()).status;
  } catch {
    return 500;
  }
}

beforeEach(() => {
  createServerApiMock.mockReturnValue({ GET: getMock });
  getMock.mockResolvedValue(listOf([post()]));
});

describe('GET /feed.xml: API 호출', () => {
  it("태그 ['posts'] 로 GET /api/posts?page=1&size=20 을 부른다", async () => {
    await callFeed();

    expect(createServerApiMock).toHaveBeenCalledWith(['posts']);
    expect(getMock).toHaveBeenCalledTimes(1);
    const [path, options] = getMock.mock.calls[0] as [string, { params: { query: object } }];
    expect(path).toBe('/api/posts');
    expect(options.params.query).toMatchObject({ page: 1, size: RECENT_COUNT });
  });
});

describe('GET /feed.xml: RSS 2.0 형식', () => {
  it('200 이고 Content-Type 이 application/rss+xml; charset=utf-8 이다', async () => {
    const response = await callFeed();

    expect(response.status).toBe(200);
    const type = (response.headers.get('content-type') ?? '').toLowerCase();
    expect(type).toContain('application/rss+xml');
    expect(type).toContain('charset=utf-8');
  });

  it('rss 2.0 과 atom 이름공간, channel 필드(title·link·description·language·atom:link self)를 담는다', async () => {
    const xml = await (await callFeed()).text();

    expect(xml).toContain('<rss');
    expect(xml).toMatch(/version="2\.0"/);
    expect(xml).toContain('xmlns:atom="http://www.w3.org/2005/Atom"');
    const channel = xml.slice(xml.indexOf('<channel>'), xml.indexOf('<item>'));
    expect(channel).toContain('<title>jblog</title>');
    expect(channel).toMatch(/<link>http:\/\/site\.dummy\.invalid:3000\/?<\/link>/);
    expect(channel).toMatch(/<description>[^<]+<\/description>/);
    expect(channel).toContain('<language>ko</language>');
    const atomLink = channel.match(/<atom:link[^>]*>/)?.[0] ?? '';
    expect(atomLink).toContain('href="http://site.dummy.invalid:3000/feed.xml"');
    expect(atomLink).toContain('rel="self"');
  });

  it('item 에 title·link·guid(permalink)·pubDate(RFC 822)·description(excerpt)·category 를 담는다', async () => {
    const xml = await (await callFeed()).text();

    const item = xml.slice(xml.indexOf('<item>'), xml.indexOf('</item>'));
    expect(item).toContain('<title>첫 글</title>');
    expect(item).toContain('<link>http://site.dummy.invalid:3000/blog/first-post</link>');
    expect(item).toContain(
      '<guid isPermaLink="true">http://site.dummy.invalid:3000/blog/first-post</guid>',
    );
    const pubDate = item.match(/<pubDate>([^<]+)<\/pubDate>/)?.[1] ?? '';
    expect(pubDate).toMatch(RFC_822);
    expect(new Date(pubDate).toISOString()).toBe('2026-11-20T09:00:00.000Z');
    expect(item).toContain('<description>첫 글 요약입니다.</description>');
    expect(item).toContain('<category>프론트엔드</category>');
  });

  it('카테고리가 없는 글에는 category 를 넣지 않는다', async () => {
    getMock.mockResolvedValue(listOf([post({ category: null })]));

    const xml = await (await callFeed()).text();

    const item = xml.slice(xml.indexOf('<item>'), xml.indexOf('</item>'));
    expect(item).not.toContain('<category');
  });

  it('API가 준 글 수만큼 item 을 만든다(순서 유지)', async () => {
    const items = Array.from({ length: RECENT_COUNT }, (_, i) =>
      post({ slug: `post-${i}`, title: `글 ${i}` }),
    );
    getMock.mockResolvedValue(listOf(items));

    const xml = await (await callFeed()).text();

    expect(xml.match(/<item>/g)).toHaveLength(RECENT_COUNT);
    expect(xml.indexOf('/blog/post-0<')).toBeLessThan(xml.indexOf('/blog/post-19<'));
  });

  it('빈 목록이면 item 없는 정상 피드(200)다', async () => {
    getMock.mockResolvedValue(listOf([]));

    const response = await callFeed();
    const xml = await response.text();

    expect(response.status).toBe(200);
    expect(xml).toContain('<channel>');
    expect(xml).not.toContain('<item>');
  });
});

describe('GET /feed.xml: 요약만 · 이스케이프', () => {
  it('본문 전문(contentMd 등)은 넣지 않는다', async () => {
    getMock.mockResolvedValue(
      listOf([post({ contentMd: BODY_MARKER, content: BODY_MARKER, html: BODY_MARKER })]),
    );

    const xml = await (await callFeed()).text();

    expect(xml).not.toContain(BODY_MARKER);
    expect(xml).not.toContain('contentMd');
    expect(xml).not.toContain('content:encoded');
  });

  it('제목·요약·카테고리의 & < > " \' 를 XML 이스케이프 한다', async () => {
    getMock.mockResolvedValue(
      listOf([
        post({
          title: `A & B <script>alert("x")</script> 'q'`,
          excerpt: `1 < 2 && 3 > 2 "따옴표" '작은따옴표'`,
          category: { name: 'R&D <팀>', slug: 'rnd' },
        }),
      ]),
    );

    const xml = await (await callFeed()).text();

    expect(xml).not.toContain('<script>');
    expect(xml).not.toContain('A & B');
    expect(xml).not.toContain('1 < 2');
    expect(xml).toContain('A &amp; B &lt;script&gt;alert(');
    expect(xml).toContain('1 &lt; 2 &amp;&amp; 3 &gt; 2');
    expect(xml).toContain('R&amp;D &lt;팀&gt;');
    expect(xml).toMatch(/&quot;|&#34;/);
    expect(xml).toMatch(/&apos;|&#39;/);
  });

  it('slug 에 특수 문자가 있어도 주소가 깨지지 않는다(& 이스케이프)', async () => {
    getMock.mockResolvedValue(listOf([post({ slug: 'a-b' })]));

    const xml = await (await callFeed()).text();

    expect(xml).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;)/);
  });
});

describe('GET /feed.xml: XML 1.0 에서 허용하지 않는 문자 (Codex r1 #1)', () => {
  // XML 1.0 이 허용하지 않는 문자. 제목·요약·카테고리 어디에 있어도 피드 전체가 깨지면 안 된다.
  const FORBIDDEN = '\u0001\u0008\u000B\u000C\u001F\uFFFE\uFFFF\uD800'; // 끝은 짝 없는 high surrogate
  const LONE_LOW_SURROGATE = '\uDC00';

  function parseXml(xml: string): Document {
    return new DOMParser().parseFromString(xml, 'application/xml');
  }

  it('금지 문자가 든 제목·요약·카테고리로 만든 피드를 XML 파서가 오류 없이 읽는다', async () => {
    getMock.mockResolvedValue(
      listOf([
        post({
          title: `제${FORBIDDEN}목${LONE_LOW_SURROGATE}`,
          excerpt: `요${FORBIDDEN}약`,
          category: { name: `분${FORBIDDEN}류`, slug: 'cat' },
        }),
      ]),
    );

    const doc = parseXml(await (await callFeed()).text());

    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  });

  it('금지 문자는 제거하고 나머지 글자는 그대로 둔다', async () => {
    getMock.mockResolvedValue(
      listOf([
        post({
          title: `제${FORBIDDEN}목${LONE_LOW_SURROGATE}`,
          excerpt: `요${FORBIDDEN}약`,
          category: { name: `분${FORBIDDEN}류`, slug: 'cat' },
        }),
      ]),
    );

    const doc = parseXml(await (await callFeed()).text());
    const item = doc.getElementsByTagName('item')[0];

    expect(item?.getElementsByTagName('title')[0]?.textContent).toBe('제목');
    expect(item?.getElementsByTagName('description')[0]?.textContent).toBe('요약');
    expect(item?.getElementsByTagName('category')[0]?.textContent).toBe('분류');
  });

  it('허용 문자(탭·줄바꿈·CR·한글·이모지 서로게이트 쌍)는 보존한다', async () => {
    getMock.mockResolvedValue(
      listOf([post({ title: '가\tA\n😀', excerpt: '줄\r\n바꿈 한글 🎉 𝒳' })]),
    );

    const doc = parseXml(await (await callFeed()).text());
    const item = doc.getElementsByTagName('item')[0];

    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(item?.getElementsByTagName('title')[0]?.textContent).toBe('가\tA\n😀');
    // XML 파서는 줄바꿈을 \n 으로 정규화하므로 CR 은 파서 결과에서 \n 이다.
    expect(item?.getElementsByTagName('description')[0]?.textContent).toBe('줄\n바꿈 한글 🎉 𝒳');
  });
});

describe('GET /feed.xml: 조회 실패는 5xx (빈 피드로 숨기지 않는다)', () => {
  it('API가 오류를 던지면(5xx·네트워크 오류) 5xx 로 끝난다', async () => {
    getMock.mockRejectedValue(new Error('API 서버 오류: 503'));

    expect(await statusOf()).toBeGreaterThanOrEqual(500);
  });

  it('API가 4xx(data 없음)를 돌려줘도 빈 피드가 아니라 5xx 로 끝난다', async () => {
    getMock.mockResolvedValue({ error: { statusCode: 400 }, response: { ok: false, status: 400 } });

    expect(await statusOf()).toBeGreaterThanOrEqual(500);
  });
});
