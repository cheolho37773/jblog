import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M3-11b ① 선작성: 관리자 API로 배치·갤러리가 든 글을 만들어 발행하면 (지시서 "HTTP (풀스택 E2E)")
// ① 공개 상세에 배치·갤러리로 렌더되고 ② 목록·RSS의 자동 요약에 `{width`·`:::`가 없으며
// ③ 본문에 쓴 업로드 이미지는 사용 중이라 삭제하면 409 MEDIA_IN_USE다.
// 모든 호출은 프록시(baseURL)를 거친다. fullstack 프로젝트는 worker 1개·직렬이고 테스트마다 reset으로 시드만 남긴다.

const MEDIA_PATH = '/api/admin/media';
const POSTS_PATH = '/api/admin/posts';
const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const CONFLICT = 409;
const REFLECT_TIMEOUT_MS = 15_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
// 업로드에 쓰는 이미지: 픽스처 PNG(코드로 만든 색 그라디언트, 외부 이미지 아님).
const IMAGE_FILE = path.join(__dirname, '..', 'fixtures', 'assets', 'cover-solid.png');
const SLUG_PREFIX = 'fs-m311b-markdown-layout';
// 테스트마다 DB를 초기화해도 프론트 서버의 `post:<slug>` 캐시는 남으므로, 글마다 slug를 다르게 쓴다.
let slugSeq = 0;
const nextSlug = () => `${SLUG_PREFIX}-${++slugSeq}`;
const EXCERPT_NEEDLES = ['{width', '{align', ':::'];

interface UploadedMedia {
  id: string;
  url: string;
}
interface CreatedPost {
  id: number;
  version: number;
}

test.beforeEach(async ({ request }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(request);
});

async function uploadImage(request: APIRequestContext, name: string): Promise<UploadedMedia> {
  const response = await request.post(MEDIA_PATH, {
    headers: CSRF_HEADERS,
    multipart: {
      kind: 'image',
      file: { name, mimeType: 'image/png', buffer: fs.readFileSync(IMAGE_FILE) },
    },
  });
  expect(response.status(), `${name} 업로드: ${await response.text()}`).toBe(CREATED);
  return (await response.json()) as UploadedMedia;
}

/** 본문에 배치 이미지 2장(하나는 캡션)과 갤러리(이미지 2장)를 쓴 글. 요약은 따로 주지 않아 본문에서 자동으로 만들어진다. */
const layoutMarkdown = (urls: { single: string; captioned: string; a: string; b: string }) =>
  [
    '## 배치와 갤러리',
    '',
    '배치 확인용 첫 문단입니다.',
    '',
    `![단독](${urls.single}){width=50% align=left}`,
    '',
    `![캡션](${urls.captioned} "배치 캡션"){width=75% align=right}`,
    '',
    ':::gallery',
    `![갤러리 하나](${urls.a})`,
    `![갤러리 둘](${urls.b})`,
    ':::',
    '',
    '배치 확인용 마지막 문단입니다.',
  ].join('\n');

async function createAndPublish(
  request: APIRequestContext,
  slug: string,
  contentMd: string,
): Promise<CreatedPost> {
  const created = await request.post(POSTS_PATH, {
    headers: CSRF_HEADERS,
    data: { slug, title: '확장 문법 풀스택 확인 글', contentMd, tags: [] },
  });
  expect(created.status(), '초안 생성').toBe(CREATED);
  const { post } = (await created.json()) as { post: CreatedPost };

  const published = await request.post(`${POSTS_PATH}/${post.id}/publish`, {
    headers: CSRF_HEADERS,
    data: { expectedVersion: post.version },
  });
  expect(published.status(), '발행').toBe(OK);
  return ((await published.json()) as { post: CreatedPost }).post;
}

/** 이미지 4장(단독·캡션·갤러리 2)을 올리고 글을 발행한다. */
async function publishLayoutPost(request: APIRequestContext) {
  const [single, captioned, a, b] = await Promise.all(
    ['single.png', 'captioned.png', 'gallery-a.png', 'gallery-b.png'].map((name) =>
      uploadImage(request, name),
    ),
  );
  const media = { single: single!, captioned: captioned!, a: a!, b: b! };
  const slug = nextSlug();
  const post = await createAndPublish(
    request,
    slug,
    layoutMarkdown({
      single: media.single.url,
      captioned: media.captioned.url,
      a: media.a.url,
      b: media.b.url,
    }),
  );
  return { post, media, slug };
}

const bodyOf = (page: Page) => page.getByTestId('post-body');

test('발행한 글의 공개 상세에 배치 이미지와 갤러리가 클래스로 렌더된다', async ({
  page,
  request,
}) => {
  const { slug } = await publishLayoutPost(request);

  await page.goto(`/blog/${slug}`);

  const body = bodyOf(page);
  await expect(body.locator('figure.md-figure.md-w-50.md-align-left img[alt="단독"]')).toHaveCount(
    1,
  );
  const captioned = body.locator('figure.md-figure.md-w-75.md-align-right');
  await expect(captioned.locator('img[alt="캡션"]')).toHaveCount(1);
  await expect(captioned.locator('figcaption')).toHaveText('배치 캡션');
  const gallery = body.locator('div.md-gallery.md-gallery-2');
  await expect(gallery.locator('> figure.md-gallery-item')).toHaveCount(2);
  // 표시 글자는 화면에 남지 않는다.
  await expect(body).not.toContainText('{width');
  await expect(body).not.toContainText(':::');
});

test('업로드한 이미지가 배치된 figure 안에서 실제로 내려받아진다', async ({ page, request }) => {
  const { media, slug } = await publishLayoutPost(request);

  await page.goto(`/blog/${slug}`);

  const image = bodyOf(page).locator('figure.md-w-50 img[alt="단독"]');
  await expect(image).toHaveAttribute('src', media.single.url);
  await image.scrollIntoViewIfNeeded();
  await expect
    .poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth), {
      timeout: REFLECT_TIMEOUT_MS,
    })
    .toBeGreaterThan(0);
});

test('목록 요약과 RSS 설명에 배치 표시({width…})·갤러리 표시(:::)가 없다', async ({ request }) => {
  const { slug } = await publishLayoutPost(request);
  await runBackendJobs(request);

  const list = await request.get('/api/posts');
  expect(list.status()).toBe(OK);
  const { items } = (await list.json()) as { items: Array<{ slug: string; excerpt: string }> };
  const excerpt = items.find((item) => item.slug === slug)?.excerpt ?? '';
  expect(excerpt, '자동 요약').toContain('배치 확인용 첫 문단입니다.');
  for (const needle of EXCERPT_NEEDLES) expect(excerpt).not.toContain(needle);

  await expect
    .poll(async () => (await request.get('/feed.xml')).text(), {
      timeout: REFLECT_TIMEOUT_MS,
      intervals: POLL_INTERVALS_MS,
      message: '/feed.xml 에서 새 글이 보임',
    })
    .toContain(`/blog/${slug}`);
  const feed = await (await request.get('/feed.xml')).text();
  for (const needle of EXCERPT_NEEDLES) expect(feed).not.toContain(needle);
});

test('배치·갤러리로 쓴 업로드 이미지는 사용 중이라 삭제하면 409 MEDIA_IN_USE이고, 글에서 빼면 지워진다', async ({
  request,
}) => {
  const { post, media } = await publishLayoutPost(request);

  // 단독(배치 표시 붙음)·갤러리 안 이미지 모두 사용처로 잡힌다.
  for (const target of [media.single, media.captioned, media.a, media.b]) {
    const denied = await request.delete(`${MEDIA_PATH}/${target.id}`, { headers: CSRF_HEADERS });
    expect(denied.status(), `${target.url} 삭제`).toBe(CONFLICT);
    expect(((await denied.json()) as { code: string }).code).toBe('MEDIA_IN_USE');
  }

  // 발행 글은 작업본으로 고친다. 본문에서 갤러리를 빼고 수정사항을 발행하면 갤러리 이미지는 사용처에서 빠진다.
  const draft = await request.put(`${POSTS_PATH}/${post.id}/draft`, {
    headers: CSRF_HEADERS,
    data: {
      title: '확장 문법 풀스택 확인 글',
      contentMd: `![단독](${media.single.url}){width=50%}\n\n![캡션](${media.captioned.url}){width=25%}`,
      tags: [],
      expectedPostVersion: post.version,
    },
  });
  expect(draft.status(), '작업본 저장').toBe(OK);
  const { draft: saved } = (await draft.json()) as {
    draft: { draftId: string; version: number };
  };
  const revised = await request.post(`${POSTS_PATH}/${post.id}/draft/publish`, {
    headers: CSRF_HEADERS,
    data: { draftId: saved.draftId, expectedVersion: saved.version },
  });
  expect(revised.status(), '수정사항 발행').toBe(OK);

  const freed = await request.delete(`${MEDIA_PATH}/${media.a.id}`, { headers: CSRF_HEADERS });
  expect(freed.status(), '갤러리에서 빠진 이미지 삭제').toBe(NO_CONTENT);
  const stillUsed = await request.delete(`${MEDIA_PATH}/${media.single.id}`, {
    headers: CSRF_HEADERS,
  });
  expect(stillUsed.status(), '배치 이미지는 여전히 사용 중').toBe(CONFLICT);
});
