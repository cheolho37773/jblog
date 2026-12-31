import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page, type Response } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, SEED } from './helpers';

// M4-U8a: 표가 카드 목록으로 바뀌었다(행 → 카드 li). 흐름 ②는 화면에서 실제 PNG를 올리고 카드에서 받는 것까지 본다(CI에서만 실행).
// M3-12c ① 선작성: 관리자 미디어 화면을 진짜 백엔드(NODE_ENV=test)·PostgreSQL·업로드 저장소와 함께 확인한다 (지시서 HTTP(풀스택 E2E)).
// 흐름 1건: 이미지 업로드 → 미디어 화면에서 보임·"미사용" → 글 본문에 넣어 저장 → 사용처 "1곳"·미사용만에서 빠짐
//   → 삭제 409 + 사용처 글 제목 링크 안내(파일은 남음, M4-U8f) → 본문에서 빼고 저장 → 삭제 204 → 목록에서 사라짐.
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
/** 파일 이름(h2)이 있는 카드(li). 표 행 대신이다. */
const row = (page: Page) =>
  page
    .getByRole('list', { name: '미디어 목록', exact: true })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 2, name: IMAGE_NAME, exact: true }) });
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

test('① 업로드 → 미사용 → 글에 넣으면 1곳 → 삭제 409(글 제목 사용처 안내) → 글에서 빼면 삭제 204로 목록에서 사라진다', async ({
  page,
  context,
}) => {
  const media = await uploadImage(context.request);
  const postId = await postIdByTitle(context.request, SEED.draft.title);

  // 올린 이미지가 미디어 화면에 보이고 아직 어디에도 쓰이지 않았다.
  await openMedia(page);
  await expect(row(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expect(row(page).getByText('미사용', { exact: true })).toBeVisible();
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
  await row(page)
    .getByRole('link', { name: `${IMAGE_NAME} 다운로드` })
    .waitFor();

  // 글 본문에 넣어 저장하면 사용처가 1곳이 되고 미사용만 목록에서 빠진다.
  await saveBody(page, postId, `본문 ![${IMAGE_NAME}](${media.url})`);
  await openMedia(page);
  await expect(row(page).getByText('사용 1곳', { exact: true })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await openMedia(page, '?unused=true');
  await expect(page.getByText('사용하지 않는 파일이 없습니다.')).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(row(page)).toHaveCount(0);

  // 사용 중인 파일은 서버가 409로 거부하고 사용처(글 #id, 링크)를 안내한다. 파일은 남는다.
  await openMedia(page);
  await expect(row(page)).toBeVisible();
  await confirmDelete(page, CONFLICT);
  // M4-U8f: 번호("글 #id")가 아니라, alert 아래에 사용처 조회가 준 글 제목을 링크로 보인다.
  const alert = page.getByRole('alert').filter({ hasText: '사용 중인 파일이라' });
  await expect(alert).toHaveText(
    '사용 중인 파일이라 삭제할 수 없습니다. 아래 사용처에서 먼저 빼 주세요.',
  );
  const usages = page.getByRole('list', { name: '사용처', exact: true });
  await expect(usages.getByRole('link', { name: SEED.draft.title, exact: true })).toHaveAttribute(
    'href',
    `${POSTS_UI_PATH}/${postId}`,
  );
  await expect(page.getByText(`글 #${postId}`)).toHaveCount(0);
  await expect(row(page)).toBeVisible();
  await expect(row(page).getByText('사용 1곳', { exact: true })).toBeVisible();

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

// ② 화면에서 실제 PNG를 올려(버튼) 카드에 보이고, 카드·크게 보기 창의 다운로드가 "저장된 WebP"를 받는지 본다.
// 백엔드는 올린 이미지를 WebP로 바꿔 저장한다(원본은 남기지 않는다). 다운로드 이름은 원래 이름에서 확장자만 .webp로 바뀐다.
const UPLOAD_NAME = 'fs-m8a-upload.PNG';
const DOWNLOAD_NAME = 'fs-m8a-upload.webp';
const RIFF = 'RIFF';
const WEBP = 'WEBP';
const RIFF_FORMAT_OFFSET = 8;

async function savedBytes(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  return { name: download.suggestedFilename(), bytes: fs.readFileSync((await download.path())!) };
}

function expectWebp(bytes: Buffer) {
  expect(bytes.subarray(0, RIFF.length).toString('latin1'), 'RIFF 머리').toBe(RIFF);
  expect(
    bytes.subarray(RIFF_FORMAT_OFFSET, RIFF_FORMAT_OFFSET + WEBP.length).toString('latin1'),
    'WEBP 형식',
  ).toBe(WEBP);
}

test('② 화면에서 실제 PNG를 올리면 카드에 보이고, 카드와 크게 보기 창의 다운로드는 저장된 WebP를 .webp 이름으로 준다', async ({
  page,
}) => {
  await openMedia(page);
  const uploaded = page.waitForResponse(
    (response) => isApi(response, { method: 'POST', path: API_MEDIA, status: CREATED }),
    { timeout: FLOW_TIMEOUT_MS },
  );
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '이미지 올리기', exact: true }).click();
  await (
    await chooser
  ).setFiles({
    name: UPLOAD_NAME,
    mimeType: 'image/png',
    buffer: fs.readFileSync(IMAGE_FILE),
  });

  const media = (await (await uploaded).json()) as { url: string; originalName: string };
  expect(media.url).toMatch(UPLOAD_URL_PATTERN);
  const card = page
    .getByRole('list', { name: '미디어 목록', exact: true })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 2, name: UPLOAD_NAME, exact: true }) });
  await expect(card).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expect(
    page.locator('[aria-live="polite"]', { hasText: '1개를 올렸습니다.' }),
  ).toBeVisible();
  await expect(card.getByText('미사용', { exact: true })).toBeVisible();
  await expect(card).toContainText(/\d+ × \d+ · .+ · \d{4}\. \d{1,2}\. \d{1,2}\./);

  const link = card.getByRole('link', { name: `${UPLOAD_NAME} 다운로드`, exact: true });
  await expect(link).toHaveAttribute('href', media.url);
  await expect(link).toHaveAttribute('download', DOWNLOAD_NAME);
  const fromCard = await savedBytes(page, () => link.click());
  expect(fromCard.name).toBe(DOWNLOAD_NAME);
  expectWebp(fromCard.bytes);

  await card.getByRole('button', { name: `${UPLOAD_NAME} 크게 보기`, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: UPLOAD_NAME, exact: true });
  await expect(dialog).toBeVisible();
  const fromDialog = await savedBytes(page, () =>
    dialog.getByRole('link', { name: '다운로드', exact: true }).click(),
  );
  expect(fromDialog.name).toBe(DOWNLOAD_NAME);
  expectWebp(fromDialog.bytes);
});

// M4-U8d: 실제 서버로 올린 한글 이름 파일(macOS식 풀린 형태 NFD와 조합형 NFC)을 화면의 검색 칸으로 찾는다.
// 저장된 이름은 바꾸지 않으므로 카드의 이름은 올린 그대로다. 검색은 조합형·풀린 형태 어느 쪽으로 쳐도 찾는다.
const SEARCH_NAME_STEM = '검색-캐시-설정';
const SEARCH_OTHER_STEM = '검색-리액트-훅';

async function uploadImageNamed(api: APIRequestContext, name: string): Promise<void> {
  const response = await api.post(API_MEDIA, {
    headers: CSRF_HEADERS,
    multipart: {
      kind: 'image',
      file: { name, mimeType: 'image/png', buffer: fs.readFileSync(IMAGE_FILE) },
    },
  });
  expect(response.status(), `${name} 업로드`).toBe(CREATED);
}

test('③ 한글 이름 파일을 올리고 검색 칸에 한글을 치면 이름의 부분으로 찾고, 지우면 전체 목록으로 돌아온다', async ({
  page,
  context,
}) => {
  const decomposed = `${SEARCH_NAME_STEM}.png`.normalize('NFD');
  const composed = `${SEARCH_OTHER_STEM}.png`.normalize('NFC');
  expect(decomposed).not.toBe(decomposed.normalize('NFC'));
  await uploadImageNamed(context.request, decomposed);
  await uploadImageNamed(context.request, composed);
  const cardNamed = (name: string) =>
    page
      .getByRole('list', { name: '미디어 목록', exact: true })
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });
  await openMedia(page);
  await expect(cardNamed(decomposed)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expect(cardNamed(composed)).toBeVisible();
  const field = page.getByRole('searchbox', { name: '파일 이름 검색', exact: true });

  // 조합형으로 친 검색어가 풀린 형태로 저장된 이름을 찾는다.
  await field.fill('캐시'.normalize('NFC'));
  await field.press('Enter');
  await expect(cardNamed(decomposed)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expect(cardNamed(composed)).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get('q')?.normalize('NFC')).toBe('캐시');

  // 새로고침해도 주소의 검색어가 검색 칸과 목록에 그대로 있다.
  await page.reload();
  await expect(field).toHaveValue(/캐시/);
  await expect(cardNamed(decomposed)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });

  // 풀린 형태로 친 검색어가 조합형으로 저장된 이름을 찾는다.
  await field.fill('리액트'.normalize('NFD'));
  await field.press('Enter');
  await expect(cardNamed(composed)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expect(cardNamed(decomposed)).toHaveCount(0);

  // 맞는 이름이 없으면 결과 없음 문구.
  await field.fill('없는-이름-zzz');
  await field.press('Enter');
  await expect(page.getByText('검색 결과가 없습니다.', { exact: true })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });

  // 비우면 두 파일이 모두 돌아온다.
  await field.fill('');
  await field.press('Enter');
  await expect(cardNamed(decomposed)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expect(cardNamed(composed)).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
});

// ④ M4-U8f: 실제 서버에서 올린 이미지를 글에 넣고, 상세 창(크게 보기)의 사용처에서 글 제목을 눌러 편집 화면으로 간다.
// 사용처 이름·글 번호는 실제 백엔드의 GET /api/admin/media/{id}/usages가 준다. 뒤로 가면 미디어 목록 조건이 그대로이고 창은 닫혀 있다.
test('④ 글에 넣은 이미지의 상세 창에 글 제목이 사용처로 보이고, 눌러 편집 화면으로 갔다가 뒤로 가면 목록 조건이 그대로다', async ({
  page,
  context,
}) => {
  const media = await uploadImage(context.request);
  const postId = await postIdByTitle(context.request, SEED.draft.title);
  await saveBody(page, postId, `본문 ![${IMAGE_NAME}](${media.url})`);
  await openMedia(page, '?kind=image');
  await expect(row(page).getByText('사용 1곳', { exact: true })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });

  await row(page)
    .getByRole('button', { name: `${IMAGE_NAME} 크게 보기`, exact: true })
    .click();

  const dialog = page.getByRole('dialog', { name: IMAGE_NAME, exact: true });
  await expect(dialog).toBeVisible();
  const area = dialog.getByRole('region', { name: '사용처', exact: true });
  await expect(area.getByRole('listitem')).toHaveText([new RegExp(`^글\\s*${SEED.draft.title}$`)], {
    timeout: FLOW_TIMEOUT_MS,
  });
  await area.getByRole('link', { name: SEED.draft.title, exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`${POSTS_UI_PATH}/${postId}$`), {
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(sourceEditor(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  expect(context.pages(), '새 탭을 열지 않는다').toHaveLength(1);

  await page.goBack();

  await expect(page).toHaveURL(new RegExp(`${MEDIA_UI_PATH}\\?kind=image$`));
  await expect(page.getByRole('heading', { level: 1, name: '미디어' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row(page)).toBeVisible();
});
