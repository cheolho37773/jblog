import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page, type Response } from '@playwright/test';
import { loginAsTestAdmin, resetFullstackData, SEED } from './helpers';

// M3-12a ① 선작성: 이미지 선택 창을 진짜 백엔드(NODE_ENV=test)·PostgreSQL·업로드 저장소와 함께 확인한다 (지시서 HTTP(풀스택)).
// ① 커버: 선택 창에서 실제 PNG 업로드 → 커버 지정 → 저장 → 다시 열어도 커버가 유지되고 실제로 열린다.
// ② 본문: 도구 모음 [이미지] → 선택 창 업로드 → 본문에 `/uploads/…` 주소 → [업로드한 이미지] 탭에 방금 올린 이미지.
// ③ 거부: 형식을 속인 파일(내용이 이미지가 아님)은 서버가 400으로 거부하고 형식 안내가 뜬다.
// fullstack 프로젝트는 worker 1개·직렬이고 테스트마다 reset으로 데이터를 시드만 남긴다.

const POSTS_PATH = '/admin/posts';
const API_POSTS = '/api/admin/posts';
const MEDIA_PATH = '/api/admin/media';
const OK = 200;
const FLOW_TIMEOUT_MS = 15_000;
const PICKER_NAME = '이미지 선택';
const TAB_UPLOADED = '업로드한 이미지';
const TYPE_MESSAGE = 'JPG·PNG·WebP·GIF 이미지만 올릴 수 있습니다.';
const UPLOAD_URL_PATTERN = /^\/uploads\/.+\.webp$/;
const ASSETS = path.join(__dirname, '..', 'fixtures', 'assets');
const COVER_FILE = path.join(ASSETS, 'cover-indigo.png');
const BODY_FILE = path.join(ASSETS, 'cover-emerald.png');

const sourceEditor = (page: Page) => page.locator('.cm-content');
const picker = (page: Page) => page.getByRole('dialog', { name: PICKER_NAME });
const coverButton = (page: Page) => page.getByRole('button', { name: PICKER_NAME, exact: true });
const toolbarImage = (page: Page) => page.getByRole('button', { name: '이미지', exact: true });
const coverField = (page: Page) => page.getByRole('textbox', { name: '커버 이미지 URL' });
const coverPreview = (page: Page) => page.getByRole('img', { name: '커버 미리보기' });

const isApi = (response: Response, expected: { method: string; path: string; status: number }) =>
  response.request().method() === expected.method &&
  new URL(response.url()).pathname === expected.path &&
  response.status() === expected.status;

async function openEditor(page: Page, id: number) {
  await page.goto(`${POSTS_PATH}/${id}`);
  await expect(sourceEditor(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
}

/** 관리자 API로 제목이 같은 글의 id를 찾는다. */
async function postIdByTitle(api: APIRequestContext, title: string): Promise<number> {
  const response = await api.get(`${API_POSTS}?q=${encodeURIComponent(title)}`);
  expect(response.status(), '관리자 목록 응답').toBe(OK);
  const { items } = (await response.json()) as { items: Array<{ id: number; title: string }> };
  const found = items.find((item) => item.title === title);
  expect(found, `${title} 글`).toBeDefined();
  return found!.id;
}

/** 열린 선택 창의 [내 컴퓨터에서]로 실제 파일을 올린다. 업로드 응답(201)을 기다려 돌려준다. */
async function uploadInPicker(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  const uploaded = page.waitForResponse(
    (response) => isApi(response, { method: 'POST', path: MEDIA_PATH, status: 201 }),
    {
      timeout: FLOW_TIMEOUT_MS,
    },
  );
  await picker(page).locator('input[type="file"]').setInputFiles(file);
  return uploaded;
}

async function expectImageLoaded(image: ReturnType<typeof coverPreview>) {
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth), {
      timeout: FLOW_TIMEOUT_MS,
    })
    .toBeGreaterThan(0);
}

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

test('① 커버: 선택 창에서 실제 PNG를 올려 커버로 지정 → 저장 → 다시 열어도 유지되고 이미지가 열린다', async ({
  page,
  context,
}) => {
  const id = await postIdByTitle(context.request, SEED.draft.title);
  await openEditor(page, id);
  await coverButton(page).click();
  await expect(picker(page)).toBeVisible();

  const uploaded = await uploadInPicker(page, {
    name: 'fs-m312a-cover.png',
    mimeType: 'image/png',
    buffer: fs.readFileSync(COVER_FILE),
  });

  const media = (await uploaded.json()) as { url: string; originalName: string; kind: string };
  expect(media.kind).toBe('IMAGE');
  expect(media.originalName).toBe('fs-m312a-cover.png');
  expect(media.url).toMatch(UPLOAD_URL_PATTERN);
  await expect(picker(page)).toHaveCount(0);
  await expect(coverField(page)).toHaveValue(media.url);
  await expectImageLoaded(coverPreview(page));

  const saved = page.waitForResponse((response) =>
    isApi(response, { method: 'PATCH', path: `${API_POSTS}/${id}`, status: OK }),
  );
  await page.getByRole('button', { name: '임시저장' }).click();
  await saved;

  await openEditor(page, id);
  await expect(coverField(page)).toHaveValue(media.url);
  await expectImageLoaded(coverPreview(page));
  const detail = await context.request.get(`${API_POSTS}/${id}`);
  expect(((await detail.json()) as { post: { coverImageUrl: string } }).post.coverImageUrl).toBe(
    media.url,
  );
});

test('② 본문: 도구 모음 [이미지]로 올리면 본문에 /uploads/ 주소가 들어가고 [업로드한 이미지] 탭에 보인다', async ({
  page,
  context,
}) => {
  const id = await postIdByTitle(context.request, SEED.draft.title);
  await openEditor(page, id);
  await sourceEditor(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('앞 문장 선택할 글자');
  for (let step = 0; step < '선택할 글자'.length; step += 1) {
    await page.keyboard.press('Shift+ArrowLeft');
  }
  await toolbarImage(page).click();
  await expect(picker(page)).toBeVisible();

  const uploaded = await uploadInPicker(page, {
    name: 'fs-m312a-body.png',
    mimeType: 'image/png',
    buffer: fs.readFileSync(BODY_FILE),
  });

  const media = (await uploaded.json()) as { url: string };
  expect(media.url).toMatch(UPLOAD_URL_PATTERN);
  await expect(picker(page)).toHaveCount(0);
  await expect(sourceEditor(page)).toHaveText(`앞 문장 ![fs-m312a-body.png](${media.url})`);

  // 같은 이미지를 [업로드한 이미지] 탭에서 다시 고를 수 있다(목록 캐시가 무효화되어 방금 올린 것이 보인다).
  await toolbarImage(page).click();
  await picker(page).getByRole('tab', { name: TAB_UPLOADED }).click();
  const thumbnail = picker(page).getByRole('button', { name: 'fs-m312a-body.png' });
  await expect(thumbnail).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await expectImageLoaded(thumbnail.locator('img'));
  await picker(page).getByRole('button', { name: '닫기' }).click();
  await expect(picker(page)).toHaveCount(0);

  const saved = page.waitForResponse((response) =>
    isApi(response, { method: 'PATCH', path: `${API_POSTS}/${id}`, status: OK }),
  );
  await page.getByRole('button', { name: '임시저장' }).click();
  await saved;
  const detail = await context.request.get(`${API_POSTS}/${id}`);
  expect(((await detail.json()) as { post: { contentMd: string } }).post.contentMd).toContain(
    `![fs-m312a-body.png](${media.url})`,
  );

  const list = await context.request.get(`${MEDIA_PATH}?kind=image&page=1&size=24`);
  expect(list.status()).toBe(OK);
  const { items } = (await list.json()) as { items: Array<{ originalName: string; url: string }> };
  expect(items[0]).toMatchObject({ originalName: 'fs-m312a-body.png', url: media.url });
});

test('③ 거부: 이미지처럼 이름 붙였지만 내용이 이미지가 아닌 파일은 서버(400)가 거부하고 형식 안내가 뜬다', async ({
  page,
  context,
}) => {
  const id = await postIdByTitle(context.request, SEED.draft.title);
  await openEditor(page, id);
  const before = await coverField(page).inputValue();
  await coverButton(page).click();
  const rejected = page.waitForResponse(
    (response) => isApi(response, { method: 'POST', path: MEDIA_PATH, status: 400 }),
    {
      timeout: FLOW_TIMEOUT_MS,
    },
  );

  await picker(page)
    .locator('input[type="file"]')
    .setInputFiles({
      name: 'fake.png',
      mimeType: 'image/png',
      buffer: Buffer.from('이 파일은 이미지가 아닙니다'),
    });

  await rejected;
  await expect(picker(page).getByRole('alert')).toHaveText(TYPE_MESSAGE);
  await expect(picker(page)).toBeVisible();
  await picker(page).getByRole('button', { name: '닫기' }).click();
  await expect(coverField(page)).toHaveValue(before);
});
