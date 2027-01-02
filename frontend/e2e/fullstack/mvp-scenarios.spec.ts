import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page, type Response } from '@playwright/test';
import {
  CSRF_HEADERS,
  loginAsTestAdmin,
  resetFullstackData,
  runBackendJobs,
  SEED,
} from './helpers';

// M5-08 (프론트 §10 "E2E M5, 운영 오픈 기준"): 방문자와 관리자가 실제로 밟는 길을 처음부터 끝까지 한 번에 잇는다.
// - 방문자: Home → 글 상세 → 태그 필터 → 프로젝트 상세
// - 관리자: 로그인 → 글 작성 → 이미지 업로드 → 발행 → 로그인하지 않은 방문자의 공개 페이지에 반영
// 화면별 세부는 다른 풀스택 스펙이 본다. GitHub 로그인은 시험용 세션으로 대신하고, 실제 인증 절차는 auth-login.int-spec.ts가 본다.

test.describe.configure({ mode: 'serial' });

const API_POSTS = '/api/admin/posts';
const API_PROJECTS = '/api/admin/projects';
const API_MEDIA = '/api/admin/media';
const REVALIDATE_ALL_PATH = '/api/admin/revalidate/all';
const OK = 200;
const CREATED = 201;
const FLOW_TIMEOUT_MS = 15_000;
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const IMAGE_NAME = 'fs-m508-body.png';
const IMAGE_FILE = path.join(__dirname, '..', 'fixtures', 'assets', 'cover-emerald.png');
const UPLOADED_IMAGE = /^\/uploads\/.+\.webp$/;

// reset은 프론트 캐시를 비우지 않으므로, 반복 실행이 남긴 응답과 섞이지 않게 주소를 매번 다르게 만든다.
const runId = randomBytes(4).toString('hex');
const TAG = `fs-m508-${runId}`;

let projectIds: number[] = [];

test.beforeEach(async ({ request, page }) => {
  projectIds = [];
  await resetFullstackData(request);
  await loginAsTestAdmin(request);
  await refreshPublicPages(request);
  await page.setViewportSize(DESKTOP);
});

// 프로젝트는 reset 대상이 아닌 다른 스펙의 "빈 상태" 확인에 남지 않게 지운다.
test.afterEach(async ({ request }) => {
  await loginAsTestAdmin(request);
  for (const id of projectIds) {
    await request.delete(`${API_PROJECTS}/${id}`, { headers: CSRF_HEADERS });
  }
  await runBackendJobs(request);
});

async function refreshPublicPages(admin: APIRequestContext) {
  const response = await admin.post(REVALIDATE_ALL_PATH, { headers: CSRF_HEADERS });
  expect(response.ok(), `전체 캐시 갱신 ${response.status()}`).toBe(true);
  await runBackendJobs(admin);
}

async function createJson<T>(admin: APIRequestContext, url: string, body: object): Promise<T> {
  const response = await admin.post(url, { headers: CSRF_HEADERS, data: body });
  expect(response.ok(), `${url} 응답 ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}

async function publishPostByApi(admin: APIRequestContext, post: { slug: string; title: string }) {
  const { post: created } = await createJson<{ post: { id: number; version: number } }>(
    admin,
    API_POSTS,
    {
      ...post,
      contentMd: `## 본문\n\n${post.title} 본문입니다.`,
      excerpt: `${post.title} 요약`,
      tags: [TAG],
    },
  );
  await createJson(admin, `${API_POSTS}/${created.id}/publish`, {
    expectedVersion: created.version,
  });
}

async function publishProjectByApi(admin: APIRequestContext, project: object) {
  const { id } = await createJson<{ id: number }>(admin, API_PROJECTS, {
    thumbnailUrl: '/uploads/dummy-thumbnail.png',
    isFeatured: false,
    isPublished: true,
    techStackIds: [],
    ...project,
  });
  projectIds.push(id);
}

/** 캐시 갱신이 늦을 수 있어 링크가 보일 때까지 공개 화면을 다시 연다. */
async function openUntilLinkVisible(page: Page, url: string, linkName: string) {
  const link = page.getByRole('main').getByRole('link', { name: linkName, exact: true });
  await expect
    .poll(
      async () => {
        await page.goto(url);
        return link.count();
      },
      {
        timeout: REFLECT_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
        message: `${url}의 ${linkName}`,
      },
    )
    .toBeGreaterThan(0);
  return link.first();
}

const pathnameOf = (page: Page) => new URL(page.url()).pathname;
/** 성공한 POST 응답인지. 기다리는 쪽이 경로와 상태를 정한다. */
const isPosted = (response: Response, pathname: string, status: number) =>
  response.request().method() === 'POST' &&
  new URL(response.url()).pathname === pathname &&
  response.status() === status;

test('방문자: Home → 글 상세 → 태그 필터 → 프로젝트 상세를 링크만 눌러 지나간다', async ({
  page,
  request,
}) => {
  const post = { slug: `fs-m508-visitor-${runId}`, title: 'FS 방문자 시나리오 글' };
  const project = {
    slug: `fs-m508-project-${runId}`,
    title: 'FS 방문자 시나리오 프로젝트',
    summary: 'FS 방문자 시나리오 요약',
    contentMd: 'FS 방문자 시나리오 프로젝트 본문',
  };
  await publishPostByApi(request, post);
  await publishProjectByApi(request, project);
  await runBackendJobs(request);

  await (await openUntilLinkVisible(page, '/', post.title)).click();
  await page.waitForURL(`**/blog/${post.slug}`);
  await expect(page.getByRole('heading', { level: 1, name: post.title })).toBeVisible();
  await expect(page.getByText(`${post.title} 본문입니다.`)).toBeVisible();

  await page.getByRole('navigation', { name: '태그' }).getByRole('link', { name: TAG }).click();
  await page.waitForURL((url) => url.searchParams.get('tag') === TAG);
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: post.title, exact: true })).toBeVisible();
  await expect(main.getByRole('link', { name: `#${TAG} 필터 해제` })).toBeVisible();
  // 태그가 없는 시드 글은 걸러진다.
  await expect(main.getByRole('link', { name: SEED.publishedFirst.title })).toHaveCount(0);

  await page.getByRole('banner').getByRole('link', { name: 'Projects', exact: true }).click();
  await page.waitForURL('**/projects');
  await main.getByRole('link', { name: new RegExp(project.title) }).click();
  await page.waitForURL(`**/projects/${project.slug}`);
  await expect(page.getByRole('heading', { level: 1, name: project.title })).toBeVisible();
  await expect(page.getByTestId('project-body')).toContainText(project.contentMd);
});

test('관리자: 로그인 → 글 작성 → 이미지 업로드 → 발행하면 로그인하지 않은 방문자에게 보인다', async ({
  page,
  context,
  request,
  browser,
  baseURL,
}) => {
  const post = { slug: `fs-m508-admin-${runId}`, title: 'FS 관리자 시나리오 글' };
  const bodyText = 'FS 관리자 시나리오 본문';

  // 로그인: 로그인 전에는 로그인 화면으로 가고, 로그인하면 대시보드가 열린다.
  await page.goto('/admin');
  await expect(page.getByRole('link', { name: 'GitHub로 로그인' })).toBeVisible();
  await loginAsTestAdmin(context.request);
  await page.goto('/admin');
  await expect(page.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();

  // 글 작성
  await page.getByRole('main').getByRole('link', { name: '새 글', exact: true }).click();
  await page.waitForURL('**/admin/posts/new');
  const source = page.locator('.cm-content');
  await expect(source).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await page.getByRole('textbox', { name: '제목', exact: true }).fill(post.title);
  await page.getByRole('textbox', { name: '주소(slug)' }).fill(post.slug);
  const tagInput = page.getByRole('textbox', { name: '태그', exact: true });
  await tagInput.fill(TAG);
  await tagInput.press('Enter');
  await source.click();
  await page.keyboard.insertText(`${bodyText}\n\n`);

  // 이미지 업로드
  await page.getByRole('button', { name: '이미지', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '이미지 선택' });
  const uploaded = page.waitForResponse((response) => isPosted(response, API_MEDIA, CREATED));
  await picker.locator('input[type="file"]').setInputFiles({
    name: IMAGE_NAME,
    mimeType: 'image/png',
    buffer: fs.readFileSync(IMAGE_FILE),
  });
  const media = (await (await uploaded).json()) as { url: string };
  expect(media.url).toMatch(UPLOADED_IMAGE);
  await expect(source).toContainText(media.url);

  // 저장하고 발행
  await page.getByRole('button', { name: '임시저장' }).click();
  await page.waitForURL((url) => /^\/admin\/posts\/\d+$/.test(url.pathname), {
    timeout: FLOW_TIMEOUT_MS,
  });
  const postApi = `${API_POSTS}/${pathnameOf(page).split('/').at(-1)}`;
  const published = page.waitForResponse((response) =>
    isPosted(response, `${postApi}/publish`, OK),
  );
  await page.getByRole('button', { name: '발행', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();
  await published;
  await runBackendJobs(request);

  // 공개 페이지 반영: 관리자 쿠키가 없는 새 브라우저로 확인한다.
  const visitor = await browser.newContext({ baseURL: baseURL!, viewport: DESKTOP });
  try {
    const publicPage = await visitor.newPage();
    await (await openUntilLinkVisible(publicPage, '/blog', post.title)).click();
    await publicPage.waitForURL(`**/blog/${post.slug}`);
    await expect(publicPage.getByRole('heading', { level: 1, name: post.title })).toBeVisible();
    await expect(publicPage.getByText(bodyText)).toBeVisible();
    await expect(
      publicPage.getByRole('navigation', { name: '태그' }).getByRole('link', { name: TAG }),
    ).toBeVisible();
    const image = publicPage.locator(`.prose-jblog img[src="${media.url}"]`);
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBeGreaterThan(0);
  } finally {
    await visitor.close();
  }
});
