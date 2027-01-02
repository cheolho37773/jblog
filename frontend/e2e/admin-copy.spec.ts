import { expect, test, type APIRequestContext } from '@playwright/test';
import { ADMIN_SEED_PATH } from './fixtures/server';
import { signIn } from './helpers/admin';
import { FIXTURE_API_ORIGIN } from './helpers/post';
import {
  MOD,
  SENTINEL,
  grantClipboard,
  lastEvent,
  primeClipboard,
  readClipboard,
  recordEvents,
  selectionText,
  toast,
} from './helpers/protection';

// M5-07: 복사 방지는 공개 화면에만 적용한다. 관리자 편집기와 미리보기에서는 복사가 그대로 된다 (04 §2.1·§2.5).

const TYPED = 'copy-me-in-editor';

async function seedDraft(request: APIRequestContext): Promise<number> {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
    data: { state: 'DRAFT', withDraft: false },
  });
  expect(response.status(), '시험 글 만들기').toBe(201);
  return ((await response.json()) as { post: { id: number } }).post.id;
}

test.beforeEach(async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!);
  await grantClipboard(page);
});

test('편집기: 본문을 선택해 복사·잘라내기 할 수 있고 우클릭 메뉴와 안내 토스트가 막거나 뜨지 않는다', async ({
  page,
  request,
}) => {
  await page.goto(`/admin/posts/${await seedDraft(request)}`);
  const editor = page.locator('.cm-content');
  await expect(editor).toBeVisible();
  await recordEvents(page);
  await expect(page.locator('.content-protected')).toHaveCount(0);
  await primeClipboard(page);

  await editor.click();
  await page.keyboard.press(`${MOD}+End`);
  await page.keyboard.insertText(`\n\n${TYPED}`);
  for (let index = 0; index < TYPED.length; index += 1) {
    await page.keyboard.press('Shift+ArrowLeft');
  }
  await page.keyboard.press(`${MOD}+c`);
  await expect.poll(() => readClipboard(page)).toBe(TYPED);

  await primeClipboard(page);
  await page.keyboard.press(`${MOD}+x`);
  await expect.poll(() => readClipboard(page)).toBe(TYPED);
  await expect(editor).not.toContainText(TYPED);

  await editor.click({ button: 'right' });
  expect((await lastEvent(page, 'contextmenu'))?.prevented).toBe(false);
  await expect(toast(page)).toHaveCount(0);
});

test('미리보기: 본문을 선택해 복사할 수 있다', async ({ page, request }) => {
  await page.goto(`/admin/preview/${await seedDraft(request)}`);
  const paragraph = page.locator('.prose-jblog p').first();
  await expect(paragraph).toBeVisible();
  await recordEvents(page);
  await expect(page.locator('.content-protected')).toHaveCount(0);
  await primeClipboard(page);

  await paragraph.click({ clickCount: 3 });
  const selected = (await selectionText(page)).trim();
  expect(selected).not.toBe('');
  await page.keyboard.press(`${MOD}+c`);

  await expect.poll(async () => (await readClipboard(page)).trim()).toBe(selected);
  expect(selected).not.toBe(SENTINEL);
  await expect(toast(page)).toHaveCount(0);
});
