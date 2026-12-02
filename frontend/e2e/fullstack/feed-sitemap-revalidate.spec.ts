import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  CSRF_HEADERS,
  loginAsTestAdmin,
  resetFullstackData,
  runBackendJobs,
  SEED,
} from './helpers';

// M3-09 ① 선작성: 발행·비공개 전환이 outbox → 웹훅 → 태그 만료를 거쳐 /feed.xml·/sitemap.xml 에 반영된다.
// 모든 호출은 프록시(baseURL)를 거친다. 백엔드가 프론트 서버로 직접 웹훅을 보낸다(playwright.config.ts).

// DB 하나를 공유하지만 fullstack 프로젝트는 worker 1개·직렬 실행이다(playwright.config.ts). 한 테스트가 실패해도 나머지는 돌린다.

const ADMIN_POSTS_PATH = '/api/admin/posts';
const CREATED = 201;
const OK = 200;
// 웹훅 처리는 jobs/run 으로 결정적으로 돌리고, 그래도 늦게 반영되는 경우를 위해 폴링 상한을 둔다.
const REFLECT_TIMEOUT_MS = 15_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];

const NEW_POST = {
  slug: 'fs-m309-feed-sitemap',
  title: 'M3-09 피드 반영 확인 글',
  contentMd: '## 본문\n\n피드에는 본문이 들어가면 안 된다 FULLTEXT-MARKER-M309',
  excerpt: '피드에 나오는 요약 M309',
  tags: [],
} as const;

test.beforeEach(async ({ request }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(request);
});

const textOf = async (request: APIRequestContext, path: string) => {
  const response = await request.get(path);
  expect(response.status(), `${path} 응답`).toBe(OK);
  return response.text();
};

async function createAndPublish(request: APIRequestContext) {
  const created = await request.post(ADMIN_POSTS_PATH, { headers: CSRF_HEADERS, data: NEW_POST });
  expect(created.status(), '초안 생성').toBe(CREATED);
  const { post } = (await created.json()) as { post: { id: number; version: number } };

  const published = await request.post(`${ADMIN_POSTS_PATH}/${post.id}/publish`, {
    headers: CSRF_HEADERS,
    data: { expectedVersion: post.version },
  });
  expect(published.status(), '발행').toBe(OK);
  return (await published.json()) as { post: { id: number; version: number } };
}

async function unpublish(request: APIRequestContext, post: { id: number; version: number }) {
  const response = await request.post(`${ADMIN_POSTS_PATH}/${post.id}/unpublish`, {
    headers: CSRF_HEADERS,
    data: { expectedVersion: post.version },
  });
  expect(response.status(), '비공개 전환').toBe(OK);
}

// 웹훅 호출이 끝났음을 jobs/run 으로 확정한 뒤, 새 요청의 응답이 기대대로 바뀔 때까지(상한 안에서) 기다린다.
async function expectFeedAndSitemap(request: APIRequestContext, { visible }: { visible: boolean }) {
  await runBackendJobs(request);
  for (const [path, needle] of [
    ['/feed.xml', `/blog/${NEW_POST.slug}`],
    ['/sitemap.xml', `/blog/${NEW_POST.slug}`],
  ] as const) {
    const poll = expect.poll(() => textOf(request, path), {
      timeout: REFLECT_TIMEOUT_MS,
      intervals: POLL_INTERVALS_MS,
      message: `${path} 에서 ${needle} ${visible ? '보임' : '사라짐'}`,
    });
    await (visible ? poll.toContain(needle) : poll.not.toContain(needle));
  }
}

test('발행 전: 피드·사이트맵에 시드 발행 글만 있고 초안과 새 글은 없다', async ({ request }) => {
  const feed = await textOf(request, '/feed.xml');
  const sitemap = await textOf(request, '/sitemap.xml');

  for (const text of [feed, sitemap]) {
    expect(text).toContain(`/blog/${SEED.publishedFirst.slug}`);
    expect(text).not.toContain(`/blog/${SEED.draft.slug}`);
    expect(text).not.toContain(NEW_POST.slug);
  }
});

test('발행하면 outbox 웹훅으로 캐시가 만료되어 새 글이 피드·사이트맵에 나타나고, 비공개 전환하면 사라진다', async ({
  request,
}) => {
  // 발행 전에 두 주소를 한 번씩 불러 캐시를 채워 둔다(무효화 없이는 새 글이 보이지 않는 상태).
  await textOf(request, '/feed.xml');
  await textOf(request, '/sitemap.xml');

  const { post } = await createAndPublish(request);
  await expectFeedAndSitemap(request, { visible: true });

  const feed = await textOf(request, '/feed.xml');
  expect(feed).toContain(NEW_POST.title);
  expect(feed).toContain(NEW_POST.excerpt);
  expect(feed).not.toContain('FULLTEXT-MARKER-M309');
  expect(feed).not.toContain('contentMd');

  await unpublish(request, post);
  await expectFeedAndSitemap(request, { visible: false });
  expect(await textOf(request, '/feed.xml')).not.toContain(NEW_POST.title);
});

test('초안만 만들고 발행하지 않으면 피드·사이트맵에 나타나지 않는다', async ({ request }) => {
  await textOf(request, '/feed.xml');
  await textOf(request, '/sitemap.xml');

  const created = await request.post(ADMIN_POSTS_PATH, { headers: CSRF_HEADERS, data: NEW_POST });
  expect(created.status()).toBe(CREATED);
  await runBackendJobs(request);

  expect(await textOf(request, '/feed.xml')).not.toContain(NEW_POST.slug);
  expect(await textOf(request, '/sitemap.xml')).not.toContain(NEW_POST.slug);
});
