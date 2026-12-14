import { randomBytes } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  CSRF_HEADERS,
  loginAsTestAdmin,
  resetFullstackData,
  runBackendJobs,
  SEED,
} from './helpers';

// M3-13a ① 선작성: M3 완료 기준 ③ "이벤트 처리 완료 이후의 새 요청은 목록·상세·RSS·사이트맵 모두 최신 상태"를
// 상태 변경(발행·수정사항 발행·비공개·삭제·slug 변경·예약 발행) 각각에 대해 진짜 백엔드·프론트·캐시 갱신으로 확인한다.
// 이미 있는 풀스택 테스트(feed-sitemap-revalidate·admin-posts·admin-post-instant)는 일부 표면만 보므로
// 이 파일은 네 표면(목록 /blog, 상세 /blog/:slug, RSS /feed.xml, 사이트맵 /sitemap.xml)을 한꺼번에 본다.
// 변경은 관리자 API로 하고(화면 조작은 다른 풀스택 파일이 확인한다), 변경 전에 네 표면을 한 번씩 불러 캐시를 채운다.
// 이벤트 처리는 jobs/run으로 끝내고, 그래도 늦는 경우를 위해 폴링 상한을 둔다. 단언은 각 표면의 응답 본문으로 한정한다.

const API_POSTS = '/api/admin/posts';
const OK = 200;
const ACCEPTED = 202;
const REVALIDATE_ALL_PATH = '/api/admin/revalidate/all';
const CREATED = 201;
const NOT_FOUND = 404;
const PERMANENT_REDIRECTS = [301, 308];
const REFLECT_TIMEOUT_MS = 15_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const SCHEDULE_DELAY_MS = 6_000;
const SCHEDULE_WAIT_MARGIN_MS = 1_500;
const LONG_TEST_TIMEOUT_MS = 90_000;

type Surface = 'list' | 'detail' | 'feed' | 'sitemap';
const LIST_PATH = '/blog';
const FEED_PATH = '/feed.xml';
const SITEMAP_PATH = '/sitemap.xml';

// reset은 DB만 비우고 프론트의 캐시는 건드리지 않는다. 앞 테스트·반복 실행이 캐시에 남긴 같은 주소의 응답이
// "변경 전" 확인을 흔들지 않도록 새 글의 주소는 테스트마다 다르게 만든다.
const SLUG_SUFFIX_BYTES = 4;
const newPost = () => ({
  slug: `fs-m313-criteria-${randomBytes(SLUG_SUFFIX_BYTES).toString('hex')}`,
  title: 'M3-13a 완료 기준 글',
  contentMd: '## 본문\n\nM313-ORIGINAL-BODY',
  excerpt: 'M313 요약',
  tags: [],
});
type NewPost = ReturnType<typeof newPost>;

interface PostRef {
  id: number;
  version: number;
}

test.beforeEach(async ({ request }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(request);
  // 목록·피드·사이트맵 캐시도 이번 DB 상태로 맞춘다(전체 갱신 이벤트를 처리).
  const all = await request.post(REVALIDATE_ALL_PATH, { headers: CSRF_HEADERS });
  expect(all.status(), '전체 캐시 갱신 요청').toBe(ACCEPTED);
  await runBackendJobs(request);
});

// ---------- 표면 읽기 ----------

const pathOf = (surface: Surface, slug: string): string =>
  ({
    list: LIST_PATH,
    detail: `${LIST_PATH}/${slug}`,
    feed: FEED_PATH,
    sitemap: SITEMAP_PATH,
  })[surface];

/** 변경 전에 네 표면을 한 번씩 불러 캐시를 채운다(무효화 없이는 바뀐 내용이 보이지 않는 상태). */
async function warmCaches(request: APIRequestContext, slug: string) {
  for (const surface of ['list', 'detail', 'feed', 'sitemap'] as const) {
    await request.get(pathOf(surface, slug), { maxRedirects: 0 });
  }
}

/**
 * 표면 하나에 대한 기대. needle 이 있으면 본문에 보이는지(visible) 확인한다.
 * 상태 코드는 따로 적지 않으면 상세는 visible 일 때 200·아닐 때 404, 나머지 표면은 200 이다. 이동(301/308)은 status 로 직접 적는다.
 */
interface Expectation {
  surface: Surface;
  slug: string;
  needle?: string;
  visible?: boolean;
  status?: number | number[];
}

/** 경로 하나의 첫 응답. 같은 경로의 모든 단언이 이 하나로 이뤄진다. */
interface StoredResponse {
  status: number;
  body: string;
  location: string | null;
}

const EVENTS_PATH = '/api/admin/revalidate/events';

async function eventTotal(request: APIRequestContext, status: 'PENDING' | 'FAILED') {
  const response = await request.get(`${EVENTS_PATH}?status=${status}`);
  expect(response.status(), `${status} 이벤트 조회 응답`).toBe(OK);
  return ((await response.json()) as { totalItems: number }).totalItems;
}

/**
 * 이벤트 처리 완료를 공개 페이지가 아닌 수단으로 확정한다: jobs/run 을 돌리고, 관리 API로 PENDING·FAILED 가 0건이 될 때까지 기다린다
 * (처리 완료 = 캐시 갱신 요청이 성공해 DONE). 공개 응답은 이 단계에서 보지 않는다.
 */
async function waitForEventsProcessed(request: APIRequestContext) {
  await runBackendJobs(request);
  await expect
    .poll(async () => [await eventTotal(request, 'PENDING'), await eventTotal(request, 'FAILED')], {
      timeout: REFLECT_TIMEOUT_MS,
      intervals: POLL_INTERVALS_MS,
      message: '처리 대기·실패 이벤트가 0건',
    })
    .toEqual([0, 0]);
}

function defaultStatus({ surface, visible }: Expectation): number {
  if (surface !== 'detail') return OK;
  return visible === false ? NOT_FOUND : OK;
}

/**
 * 완료 기준 ③: 처리 완료를 확정한 뒤의 **첫 응답**이 최신 내용이어야 한다.
 * 요청 경로마다 정확히 한 번만 요청해 상태·본문을 저장하고, 그 경로의 모든 단언(새 값 있음·이전 값 없음·404)을
 * 저장한 응답 하나로 한다. 공개 응답은 다시 시도하지 않는다(늦게 갱신되는 회귀를 숨기지 않기 위해).
 * 경로별 저장 응답을 돌려줘 호출 쪽이 이동 위치 같은 값을 더 확인할 수 있다.
 */
async function expectSurfaces(
  request: APIRequestContext,
  expectations: Expectation[],
): Promise<Map<string, StoredResponse>> {
  await waitForEventsProcessed(request);
  const stored = new Map<string, StoredResponse>();
  const requested: string[] = [];
  for (const expectation of expectations) {
    const path = pathOf(expectation.surface, expectation.slug);
    if (stored.has(path)) continue;
    requested.push(path);
    const response = await request.get(path, { maxRedirects: 0 });
    stored.set(path, {
      status: response.status(),
      body: await response.text(),
      location: response.headers().location ?? null,
    });
  }
  // 같은 경로를 두 번 요청하지 않았음을 테스트 안에서 보장한다.
  expect(new Set(requested).size, '경로마다 한 번만 요청').toBe(requested.length);

  for (const expectation of expectations) {
    const path = pathOf(expectation.surface, expectation.slug);
    const response = stored.get(path)!;
    const wanted = [expectation.status ?? defaultStatus(expectation)].flat();
    expect(wanted, `${path} 첫 응답 상태(${response.status})`).toContain(response.status);
    if (expectation.needle === undefined) continue;
    const where = `${path} 첫 응답에서 ${expectation.needle}`;
    if (expectation.visible) expect(response.body, `${where} 보임`).toContain(expectation.needle);
    else expect(response.body, `${where} 안 보임`).not.toContain(expectation.needle);
  }
  return stored;
}

/** 한 글의 slug(주소)와 제목이 네 표면 모두에서 보이는지/안 보이는지. 상세는 본문 제목으로 본다. */
const presence = (slug: string, title: string, visible: boolean): Expectation[] => [
  { surface: 'list', slug, needle: `/blog/${slug}`, visible },
  { surface: 'detail', slug, needle: title, visible },
  { surface: 'feed', slug, needle: `/blog/${slug}`, visible },
  { surface: 'sitemap', slug, needle: `/blog/${slug}`, visible },
];

// ---------- 관리자 API ----------

async function createDraft(request: APIRequestContext, post: NewPost): Promise<PostRef> {
  const created = await request.post(API_POSTS, { headers: CSRF_HEADERS, data: post });
  expect(created.status(), '초안 생성').toBe(CREATED);
  return ((await created.json()) as { post: PostRef }).post;
}

async function publish(request: APIRequestContext, post: PostRef, publishedAt?: string) {
  const response = await request.post(`${API_POSTS}/${post.id}/publish`, {
    headers: CSRF_HEADERS,
    data: { expectedVersion: post.version, ...(publishedAt ? { publishedAt } : {}) },
  });
  expect(response.status(), '발행').toBe(OK);
  return ((await response.json()) as { post: PostRef }).post;
}

async function seedPostRef(request: APIRequestContext, title: string): Promise<PostRef> {
  const response = await request.get(`${API_POSTS}?q=${encodeURIComponent(title)}`);
  expect(response.status(), '관리자 목록 응답').toBe(OK);
  const { items } = (await response.json()) as {
    items: Array<{ id: number; title: string; version: number }>;
  };
  const found = items.find((item) => item.title === title);
  expect(found, `${title} 글`).toBeDefined();
  return { id: found!.id, version: found!.version };
}

// ---------- 시나리오 ----------

test('발행: 목록·상세·RSS·사이트맵 모두에 새 글이 나타난다', async ({ request }) => {
  const post = newPost();
  const draft = await createDraft(request, post);
  await warmCaches(request, post.slug);
  await expectSurfaces(request, presence(post.slug, post.title, false));

  await publish(request, draft);

  await expectSurfaces(request, presence(post.slug, post.title, true));
});

test('수정사항 발행: 작업본 저장만으로는 네 표면이 그대로이고, 수정사항 발행 뒤에는 목록·상세·RSS에 새 제목이 보인다', async ({
  request,
}) => {
  const { slug, title } = SEED.publishedFirst;
  const newTitle = `${title} (M313 수정)`;
  const post = await seedPostRef(request, title);
  await warmCaches(request, slug);

  const saved = await request.put(`${API_POSTS}/${post.id}/draft`, {
    headers: CSRF_HEADERS,
    data: {
      expectedPostVersion: post.version,
      title: newTitle,
      contentMd: '## 본문\n\nM313-REVISED-BODY',
      tags: [],
    },
  });
  expect(saved.status(), '작업본 저장').toBe(OK);
  const { draft } = (await saved.json()) as { draft: { draftId: string; version: number } };

  // 완료 기준 ①: 이벤트를 처리해도 공개 표면은 바뀌지 않는다(경로마다 첫 응답 하나로 확인).
  await expectSurfaces(request, [
    { surface: 'list', slug, needle: newTitle, visible: false },
    { surface: 'detail', slug, needle: newTitle, visible: false, status: OK },
    { surface: 'detail', slug, needle: title, visible: true },
    { surface: 'feed', slug, needle: newTitle, visible: false },
    { surface: 'sitemap', slug, needle: `/blog/${slug}`, visible: true },
  ]);

  const published = await request.post(`${API_POSTS}/${post.id}/draft/publish`, {
    headers: CSRF_HEADERS,
    data: { draftId: draft.draftId, expectedVersion: draft.version },
  });
  expect(published.status(), '수정사항 발행').toBe(OK);

  await expectSurfaces(request, [
    { surface: 'list', slug, needle: newTitle, visible: true },
    { surface: 'detail', slug, needle: newTitle, visible: true },
    { surface: 'detail', slug, needle: 'M313-REVISED-BODY', visible: true },
    { surface: 'feed', slug, needle: newTitle, visible: true },
    // 주소는 그대로라 사이트맵에는 계속 있다.
    { surface: 'sitemap', slug, needle: `/blog/${slug}`, visible: true },
  ]);
});

test('비공개: 목록·상세(404)·RSS·사이트맵에서 모두 사라진다', async ({ request }) => {
  const { slug, title } = SEED.publishedFirst;
  const post = await seedPostRef(request, title);
  await warmCaches(request, slug);
  await expectSurfaces(request, presence(slug, title, true));

  const response = await request.post(`${API_POSTS}/${post.id}/unpublish`, {
    headers: CSRF_HEADERS,
    data: { expectedVersion: post.version },
  });
  expect(response.status(), '비공개 전환').toBe(OK);

  await expectSurfaces(request, presence(slug, title, false));
});

test('삭제: 발행 글을 지우면 목록·상세(404)·RSS·사이트맵에서 모두 사라진다', async ({
  request,
}) => {
  const { slug, title } = SEED.publishedSecond;
  const post = await seedPostRef(request, title);
  await warmCaches(request, slug);
  await expectSurfaces(request, presence(slug, title, true));

  const response = await request.delete(`${API_POSTS}/${post.id}?expectedVersion=${post.version}`, {
    headers: CSRF_HEADERS,
  });
  expect(response.status(), '삭제').toBe(204);

  await expectSurfaces(request, presence(slug, title, false));
});

test('slug 변경: 목록·RSS·사이트맵이 새 주소로 바뀌고 새 상세는 200, 이전 주소는 영구 이동한다', async ({
  request,
}) => {
  const { slug: oldSlug, title } = SEED.publishedFirst;
  const newSlug = `fs-m313-renamed-${randomBytes(SLUG_SUFFIX_BYTES).toString('hex')}`;
  const post = await seedPostRef(request, title);
  await warmCaches(request, oldSlug);

  const response = await request.post(`${API_POSTS}/${post.id}/slug`, {
    headers: CSRF_HEADERS,
    data: { expectedVersion: post.version, slug: newSlug },
  });
  expect(response.status(), 'slug 변경').toBe(OK);

  const stored = await expectSurfaces(request, [
    { surface: 'list', slug: newSlug, needle: `/blog/${newSlug}`, visible: true },
    { surface: 'list', slug: oldSlug, needle: `/blog/${oldSlug}`, visible: false },
    { surface: 'detail', slug: newSlug, needle: title, visible: true },
    { surface: 'detail', slug: oldSlug, status: PERMANENT_REDIRECTS },
    { surface: 'feed', slug: newSlug, needle: `/blog/${newSlug}`, visible: true },
    { surface: 'feed', slug: oldSlug, needle: `/blog/${oldSlug}`, visible: false },
    { surface: 'sitemap', slug: newSlug, needle: `/blog/${newSlug}`, visible: true },
    { surface: 'sitemap', slug: oldSlug, needle: `/blog/${oldSlug}`, visible: false },
  ]);
  const moved = stored.get(pathOf('detail', oldSlug))!;
  expect(new URL(moved.location!, 'http://localhost').pathname).toBe(`/blog/${newSlug}`);
});

test('예약 발행: 예약 시각 전에는 네 표면에 없고, 시각이 지나 이벤트를 처리하면 모두에 나타난다', async ({
  request,
}) => {
  test.setTimeout(LONG_TEST_TIMEOUT_MS);
  const post = newPost();
  const draft = await createDraft(request, post);
  // 예약 감지의 시작 지점(JobState)을 지금으로 맞춰 둔다.
  await runBackendJobs(request);
  await warmCaches(request, post.slug);
  // 느린 환경에서 캐시 채우기가 길어져도 예약 시각이 지나지 않도록 발행 직전에 시각을 정한다.
  const scheduledAt = new Date(Date.now() + SCHEDULE_DELAY_MS);

  await publish(request, draft, scheduledAt.toISOString());

  // 예약 시각 전: 발행 이벤트를 처리해도 공개 표면에는 아직 없다.
  await expectSurfaces(request, presence(post.slug, post.title, false));

  const remainingMs = scheduledAt.getTime() - Date.now() + SCHEDULE_WAIT_MARGIN_MS;
  await new Promise((done) => setTimeout(done, Math.max(remainingMs, 0)));

  // 예약 시각 후: 예약 발행 감지가 만든 이벤트를 처리한 뒤의 새 요청에 나타난다.
  await expectSurfaces(request, presence(post.slug, post.title, true));
});
