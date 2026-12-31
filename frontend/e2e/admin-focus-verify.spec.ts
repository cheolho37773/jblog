import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ADMIN_SEED_PATH } from './fixtures/server';
import { signIn } from './helpers/admin';
import {
  afterPaint,
  delayRequests,
  failRequests,
  focusIsLost,
  makeMediaItems,
  mockMediaApi,
  pressOn,
} from './helpers/admin-focus';
import { FIXED_CATEGORIES, makeCategory, mockCategoryApi } from './helpers/categories-mock';
import { makeExperience, mockExperienceApi } from './helpers/experiences-mock';
import { FIXTURE_API_ORIGIN } from './helpers/post';
import { editorMenuButton, chooseEditorAction } from './helpers/post-editor';
import { FIXED_PROJECTS, mockProjectApi } from './helpers/projects-mock';
import { FIXED_SITE_MENUS, mockSiteMenuApi } from './helpers/site-menus-mock';
import { mockSiteSettingsApiWith } from './helpers/site-settings-mock';

// M4-U9b ③ 독립 검증: 선작성 시험이 놓친 경우. 규약 8·10·11·13과 공통 원칙("옮긴 포커스를 빼앗지 않음").
// 마우스로 눌렀을 때, 프로젝트·미디어·경력 화면의 "빼앗지 않음", 글 편집의 예약·비공개 실패·단축키 발행, 끄는 확인창을 거친 편집 창.

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

const dialogNamed = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const confirmIn = (page: Page) =>
  page.getByRole('dialog').getByRole('button', { name: '확인', exact: true });

async function seedPost(request: APIRequestContext, state: 'DRAFT' | 'PUBLISHED') {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
    data: { state, withDraft: false },
  });
  expect(response.status(), '시험 글 만들기').toBe(201);
  return (await response.json()) as { post: { id: number } };
}

async function openEditor(page: Page, id: number) {
  await page.goto(`/admin/posts/${id}`);
  await expect(page.locator('.cm-content')).toBeVisible();
}

test.describe('마우스로 눌렀을 때도 같다 (규약 8·11)', () => {
  test('공개 메뉴 스위치를 마우스로 끄면 요청이 끝난 뒤 그 스위치에 포커스가 있다', async ({
    page,
  }) => {
    await mockSiteMenuApi(page, FIXED_SITE_MENUS);
    await mockSiteSettingsApiWith(page, { publicTheme: 'LIGHT', sections: {} });
    await page.goto('/admin/settings/menus');
    await delayRequests(page, '**/api/admin/site-menus**', ['PATCH']);
    const target = page.getByRole('switch', { name: 'Blog 표시', exact: true });

    await target.click();
    await expect(target).toBeDisabled();

    await expect(target).toHaveAttribute('aria-checked', 'false');
    await expect(target).toBeEnabled();
    await expect(target).toBeFocused();
  });

  test('카테고리를 마우스로 지우면 같은 자리 줄의 삭제 아이콘으로 간다', async ({ page }) => {
    await mockCategoryApi(page, [
      makeCategory(1, ['카테고리 알파', 'alpha']),
      makeCategory(2, ['카테고리 베타', 'beta']),
      makeCategory(3, ['카테고리 감마', 'gamma']),
    ]);
    await page.goto('/admin/categories');
    await expect(page.getByRole('table')).toBeVisible();
    await delayRequests(page, '**/api/admin/categories**', ['DELETE']);

    await page.getByRole('button', { name: '카테고리 베타 삭제' }).click();
    await confirmIn(page).click();

    await expect(page.getByRole('button', { name: '카테고리 베타 삭제' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '카테고리 감마 삭제' })).toBeFocused();
  });
});

test.describe('줄을 지우는 동안 사용자가 옮긴 포커스를 빼앗지 않는다 (공통 원칙)', () => {
  test('경력: 삭제 응답을 기다리는 동안 다른 줄로 옮겼으면 그대로 둔다', async ({ page }) => {
    await mockExperienceApi(page, [
      makeExperience(1, ['회사 알파', '직함 하나']),
      makeExperience(2, ['회사 베타', '직함 둘']),
      makeExperience(3, ['회사 감마', '직함 셋']),
    ]);
    await page.goto('/admin/experiences');
    await expect(page.getByRole('table')).toBeVisible();
    await delayRequests(page, '**/api/admin/experiences**', ['DELETE']);

    await pressOn(page.getByRole('button', { name: '회사 베타 직함 둘 삭제' }));
    await confirmIn(page).click();
    // 모달이 열려 있는 동안은 사용자가 다른 곳으로 옮길 수 없으므로, 창이 닫힌 뒤에 옮긴다.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const elsewhere = page.getByRole('button', { name: '회사 알파 직함 하나 삭제' });
    await elsewhere.focus();

    await expect(page.getByRole('button', { name: '회사 베타 직함 둘 삭제' })).toHaveCount(0);
    await afterPaint(page);
    await expect(elsewhere).toBeFocused();
  });

  test('프로젝트: 삭제 응답을 기다리는 동안 다른 줄로 옮겼으면 그대로 둔다', async ({ page }) => {
    await mockProjectApi(
      page,
      FIXED_PROJECTS.slice(0, 3).map((project, index) => ({
        ...project,
        title: ['프로젝트 알파', '프로젝트 베타', '프로젝트 감마'][index]!,
      })),
    );
    await page.goto('/admin/projects');
    await expect(page.getByRole('list', { name: '프로젝트 목록' })).toBeVisible();
    await delayRequests(page, '**/api/admin/projects**', ['DELETE']);

    await pressOn(page.getByRole('button', { name: '프로젝트 베타 삭제' }));
    await confirmIn(page).click();
    // 모달이 열려 있는 동안은 사용자가 다른 곳으로 옮길 수 없으므로, 창이 닫힌 뒤에 옮긴다.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const elsewhere = page.getByRole('button', { name: '프로젝트 알파 삭제' });
    await elsewhere.focus();

    await expect(page.getByRole('button', { name: '프로젝트 베타 삭제' })).toHaveCount(0);
    await afterPaint(page);
    await expect(elsewhere).toBeFocused();
  });

  test('미디어: 삭제 응답을 기다리는 동안 다른 파일로 옮겼으면 그대로 둔다', async ({ page }) => {
    await mockMediaApi(page, makeMediaItems(3));
    await page.goto('/admin/media');
    await expect(page.getByRole('list', { name: '미디어 목록', exact: true })).toBeVisible();
    await delayRequests(page, (url) => url.pathname.startsWith('/api/admin/media'), ['DELETE']);

    await pressOn(page.getByRole('button', { name: 'focus-2.png 삭제' }));
    await confirmIn(page).click();
    // 모달이 열려 있는 동안은 사용자가 다른 곳으로 옮길 수 없으므로, 창이 닫힌 뒤에 옮긴다.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const elsewhere = page.getByRole('button', { name: 'focus-1.png 삭제' });
    await elsewhere.focus();

    await expect(page.getByRole('button', { name: 'focus-2.png 삭제' })).toHaveCount(0);
    await afterPaint(page);
    await expect(elsewhere).toBeFocused();
  });
});

test.describe('글 편집: 예약·실패·단축키 (규약 13)', () => {
  test('예약 발행으로 ⋯ 메뉴가 생기면 ⋯ 버튼으로 간다', async ({ page, request }) => {
    const seeded = await seedPost(request, 'DRAFT');
    await openEditor(page, seeded.post.id);
    await delayRequests(page, '**/api/admin/posts/*/publish', ['POST']);

    await page.getByRole('button', { name: '발행', exact: true }).click();
    const dialog = dialogNamed(page, '글을 발행할까요?');
    await dialog.getByRole('radio', { name: '예약' }).check();
    const later = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const pad = (value: number) => String(value).padStart(2, '0');
    await dialog
      .getByLabel('예약 시각')
      .fill(`${later.getFullYear()}-${pad(later.getMonth() + 1)}-${pad(later.getDate())}T10:00`);
    await dialog.getByRole('button', { name: '확인', exact: true }).click();

    await expect(editorMenuButton(page)).toBeVisible();
    await expect(editorMenuButton(page)).toBeFocused();
  });

  test('비공개 전환이 실패해 창이 닫히면 ⋯ 버튼에 포커스가 남는다', async ({ page, request }) => {
    const seeded = await seedPost(request, 'PUBLISHED');
    await openEditor(page, seeded.post.id);
    await failRequests(page, '**/api/admin/posts/*/unpublish', { methods: ['POST'] });

    await chooseEditorAction(page, '비공개로 전환');
    await confirmIn(page).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(editorMenuButton(page)).toBeVisible();
    await afterPaint(page);
    await expect(editorMenuButton(page)).toBeFocused();
  });

  test('Cmd/Ctrl+Enter로 발행한 뒤에도 포커스가 body로 사라지지 않는다', async ({
    page,
    request,
  }) => {
    const seeded = await seedPost(request, 'DRAFT');
    await openEditor(page, seeded.post.id);
    await delayRequests(page, '**/api/admin/posts/*/publish', ['POST']);
    await page.locator('.cm-content').click();

    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(dialogNamed(page, '글을 발행할까요?')).toBeVisible();
    await confirmIn(page).click();

    await expect(editorMenuButton(page)).toBeVisible();
    await afterPaint(page);
    // 발행으로 본문 편집기가 다시 만들어져 포커스가 ⋯ 버튼으로 이어진다(관찰: focusin 순서 본문 -> ⋯). 어디든 있으면 된다.
    expect(await focusIsLost(page)).toBe(false);
  });
});

test.describe('끄는 확인창을 거친 편집 창 (규약 10)', () => {
  test('카테고리 편집에서 활성을 끄고 저장이 실패하면 [저장]에 포커스가 있다', async ({ page }) => {
    await mockCategoryApi(page, FIXED_CATEGORIES);
    await page.goto('/admin/categories');
    await expect(page.getByRole('table')).toBeVisible();
    await page.getByRole('button', { name: '백엔드 편집' }).click();
    const dialog = dialogNamed(page, '카테고리 편집');
    await dialog.getByRole('checkbox', { name: '활성' }).uncheck();
    await failRequests(page, '**/api/admin/categories**', { methods: ['PATCH'] });
    const save = dialog.getByRole('button', { name: '저장', exact: true });

    await pressOn(save);
    await expect(dialogNamed(page, '카테고리를 비활성으로 바꿀까요?')).toBeVisible();
    await confirmIn(page).click();

    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(save).toBeEnabled();
    await expect(save).toBeFocused();
  });
});
