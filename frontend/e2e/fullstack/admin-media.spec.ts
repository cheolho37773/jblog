import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page, type Response } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, SEED } from './helpers';

// M3-12c ① 선작성: 관리자 미디어 화면을 진짜 백엔드(NODE_ENV=test)·PostgreSQL·업로드 저장소와 함께 확인한다 (지시서 HTTP(풀스택 E2E)).
// 흐름 1건: 이미지 업로드 → 미디어 화면에서 보임·"미사용" → 글 본문에 넣어 저장 → 사용처 "1곳"·미사용만에서 빠짐
//   → 삭제 409 + 사용처 "글 #<id>" 안내(파일은 남음) → 본문에서 빼고 저장 → 삭제 204 → 목록에서 사라짐.
// fullstack 프로젝트는 worker 1개·직렬이고 테스트마다 reset으로 데이터를 시드만 남긴다.

const MEDIA_UI_PATH = '/admin/media';
const POSTS_UI_PATH = '/admin/posts';
const API_POSTS = '/api/admin/posts';
const API_MEDIA = '/api/admin/media';
const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const CONFLICT = 409;
const FLOW_TIMEOUT_MS = 15_000;
const IMAGE_NAME = 'fs-m312c-media.png';
const IMAGE_FILE = path.join(__dirname, '..', 'fixtures', 'assets', 'cover-indigo.png');
const UPLOAD_URL_PATTERN = /^\/uploads\/.+\.webp$/;

const sourceEditor = (page: Page) => page.locator('.cm-content');
const row = (page: Page) => page.getByRole('row').filter({ hasText: IMAGE_NAME });
const confirmDialog = (page: Page) => page.getByRole('dialog', { name: '파일을 삭제할까요?' });

const isApi = (response: Response, expected: { method: string; path: string; status: number }) =>
  response.request().method() === expected.method &&
  new URL(response.url()).pathname === expected.path &&
  response.status() === expected.status;

async function postIdByTitle(api: APIRequestContext, title: string): Promise<number> {
  const response = await api.get(`${API_POSTS}?q=${encodeURIComponent(title)}`);
  expect(response.status(), '관리자 목록 응답').toBe(OK);
  const { items } = (await response.json()) as { items: Array<{ id: number; title: string }> };
  const found = items.find((item) => item.title === title);
  expect(found, `${title} 글`).toBeDefined();
  return found!.id;
}

/** 실제 PNG를 관리자 API로 올린다(화면 흐름은 "올린 뒤"부터다). */
async function uploadImage(api: APIRequestContext): Promise<{ id: string; url: string }> {
  const response = await api.post(API_MEDIA, {
    headers: CSRF_HEADERS,
    multipart: {
      kind: 'image',
      file: { name: IMAGE_NAME, mimeType: 'image/png', buffer: fs.readFileSync(IMAGE_FILE) },
    },
  });
  expect(response.status(), '이미지 업로드').toBe(CREATED);
  const media = (await response.json()) as { id: string; url: string };
  expect(media.url).toMatch(UPLOAD_URL_PATTERN);
  return media;
}

async function openMedia(page: Page, search = '') {
  await page.goto(`${MEDIA_UI_PATH}${search}`);
  await expect(page.getByRole('heading', { level: 1, name: '미디어' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
}

/** 본문 전체를 text로 바꾸고 임시저장해 서버가 저장(200)했음을 확인한다. */
async function saveBody(page: Page, postId: number, text: string) {
  await page.goto(`${POSTS_UI_PATH}/${postId}`);
  await expect(sourceEditor(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await sourceEditor(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
  const saved = page.waitForResponse(
    (response) => isApi(response, { method: 'PATCH', path: `${API_POSTS}/${postId}`, status: OK }),
    { timeout: FLOW_TIMEOUT_MS },
  );
  await page.getByRole('button', { name: '임시저장' }).click();
  await saved;
}

async function confirmDelete(page: Page, status: number) {
  await row(page)
    .getByRole('button', { name: `${IMAGE_NAME} 삭제` })
    .click();
  await expect(confirmDialog(page)).toBeVisible();
  const deleted = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' &&
      new URL(response.url()).pathname.startsWith(`${API_MEDIA}/`) &&
      response.status() === status,
    { timeout: FLOW_TIMEOUT_MS },
  );
  await confirmDialog(page).getByRole('button', { name: '확인' }).click();
  await deleted;
}

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

test('① 업로드 → 미사용 → 글에 넣으면 1곳 → 삭제 409(글 #id 안내) → 글에서 빼면 삭제 204로 목록에서 사라진다', async ({
  page,
  context,
}) => {
  const media = await uploadImage(context.request);
  const postId = await postIdByTitle(context.request, SEED.draft.title);

  // 올린 이미지가 미디어 화면에 보이고 아직 어디에도 쓰이지 않았다.
  await openMedia(page);
  await expect(row(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expect(row(page).getByText('미사용')).toBeVisible();
  await expect
    .poll(
      () =>
        row(page)
          .locator('img')
          .evaluate((element: HTMLImageElement) => element.naturalWidth),
      {
        timeout: FLOW_TIMEOUT_MS,
      },
    )
    .toBeGreaterThan(0);
  await row(page)
    .getByRole('button', { name: `${IMAGE_NAME} 주소 복사` })
    .waitFor();

  // 글 본문에 넣어 저장하면 사용처가 1곳이 되고 미사용만 목록에서 빠진다.
  await saveBody(page, postId, `본문 ![${IMAGE_NAME}](${media.url})`);
  await openMedia(page);
  await expect(row(page).getByText('1곳')).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await openMedia(page, '?unused=true');
  await expect(page.getByText('사용하지 않는 파일이 없습니다.')).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(row(page)).toHaveCount(0);

  // 사용 중인 파일은 서버가 409로 거부하고 사용처(글 #id, 링크)를 안내한다. 파일은 남는다.
  await openMedia(page);
  await expect(row(page)).toBeVisible();
  await confirmDelete(page, CONFLICT);
  const alert = page.getByRole('alert').filter({ hasText: '사용 중인 파일이라' });
  await expect(alert).toContainText(
    '사용 중인 파일이라 삭제할 수 없습니다. 아래 사용처에서 먼저 빼 주세요.',
  );
  await expect(alert.getByRole('link', { name: `글 #${postId}` })).toHaveAttribute(
    'href',
    `${POSTS_UI_PATH}/${postId}`,
  );
  await expect(row(page)).toBeVisible();
  await expect(row(page).getByText('1곳')).toBeVisible();

  // 본문에서 빼고 저장하면 삭제가 통과(204)하고 목록에서 사라진다.
  await saveBody(page, postId, '이미지를 뺀 본문');
  await openMedia(page);
  await expect(row(page).getByText('미사용')).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await confirmDelete(page, NO_CONTENT);
  await expect(row(page)).toHaveCount(0);
  await expect(
    page.locator('[aria-live="polite"]', { hasText: '파일을 삭제했습니다.' }),
  ).toBeVisible();
  const list = await context.request.get(`${API_MEDIA}?kind=image&page=1&size=20`);
  expect(list.status()).toBe(OK);
  expect(((await list.json()) as { totalItems: number }).totalItems).toBe(0);
});
