import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { ADMIN_REVALIDATE_SEED_PATH, ADMIN_SEED_PATH } from './fixtures/server';
import { adminScreens, signIn } from './helpers/admin';
import {
  afterPaint,
  delayRequests,
  expectHeadingFocused,
  failRequests,
  focusIsLost,
  makeMediaItems,
  makePostRows,
  mockMediaApi,
  mockPostListApi,
  pressOn,
} from './helpers/admin-focus';
import {
  FIXED_CATEGORIES,
  makeCategory,
  mockCategoryApi,
  type CategoryApiMock,
} from './helpers/categories-mock';
import { makeExperience, mockExperienceApi } from './helpers/experiences-mock';
import { FIXED_PROFILE, mockProfileApi } from './helpers/profile-mock';
import { FIXED_PROJECTS, mockProjectApi } from './helpers/projects-mock';
import { FIXTURE_API_ORIGIN } from './helpers/post';
import { chooseEditorAction, editorMenuButton } from './helpers/post-editor';
import { chooseRowMenuItem, openRowMenu, rowMenuButton, menuItem } from './helpers/post-list-menu';
import { FIXED_SITE_MENUS, mockSiteMenuApi } from './helpers/site-menus-mock';
import { mockSiteSettingsApiWith, type PublicThemeValue } from './helpers/site-settings-mock';
import {
  FIXED_PROJECT_TECH_STACKS,
  FIXED_TECH_STACKS,
  makeTechStack,
  mockTechStackApi,
} from './helpers/tech-stacks-mock';
import { freezeColorTransitions, pinTheme } from './helpers/theme';

// M4-U9b ① 선작성: 관리자 조작 뒤 키보드 포커스 (지시서 규약 8~15, 필수 검증 "실패·거부"). prod 프로젝트.
// 방법: 응답을 약 350ms 늦춰(helpers/admin-focus.ts) 요청 때문에 조작한 요소가 잠기는 순간을 지나게 하고, 끝난 뒤의 document.activeElement를 본다.
// 고정 시간 대기로 판정하지 않는다: 요청이 끝나 화면이 갱신된 것(aria-checked·목록·안내)을 확인한 뒤 toBeFocused로 본다.
// "빼앗지 않음"은 잠긴 동안 사용자가 다른 곳으로 옮기고, 요청이 끝나고 화면이 갱신된 뒤에도 거기에 있어야 한다.
// 가정 B1: 요청 중 "잠김"은 toBeDisabled(disabled 또는 aria-disabled)로 본다.
// 가정 B2: 규약 11의 "목록이 비었으면 화면의 h1"은 h1이 tabindex="-1"이고 포커스를 받은 것으로 본다.
// 가정 B3: 규약 10의 "임시저장"·"프로필·프로젝트 저장"은 요청이 끝난 뒤 같은 이름의 버튼이 남아 있고 포커스를 받은 것으로 본다(잠기지 않는 구현이면 이미 통과하는 회귀 검사다).

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

const dialogNamed = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const confirmIn = (page: Page) =>
  page.getByRole('dialog').getByRole('button', { name: '확인', exact: true });

async function seedPost(
  request: APIRequestContext,
  state: 'DRAFT' | 'PUBLISHED',
  options: { withDraft?: boolean } = {},
) {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
    data: { state, withDraft: options.withDraft ?? false },
  });
  expect(response.status(), '시험 글 만들기').toBe(201);
  return (await response.json()) as {
    post: { id: number; slug: string; title: string; version: number };
  };
}

async function openEditor(page: Page, id: number) {
  await page.goto(`/admin/posts/${id}`);
  await expect(page.locator('.cm-content')).toBeVisible();
}

// =====================================================================
// 규약 8: 스위치
// =====================================================================

const MENUS_PATH = '/admin/settings/menus';
const SITE_MENUS = '**/api/admin/site-menus**';
const SITE_SETTINGS = '**/api/admin/site-settings**';

async function openMenus(page: Page, publicTheme: PublicThemeValue = 'LIGHT') {
  await mockSiteMenuApi(page, FIXED_SITE_MENUS);
  await mockSiteSettingsApiWith(page, { publicTheme, sections: { showHomeProfile: true } });
  await page.goto(MENUS_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '메뉴 설정' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(5);
  await expect(page.getByRole('radiogroup', { name: '공개 화면 테마' })).toBeVisible();
}

const menuSwitch = (page: Page, label: string) =>
  page.getByRole('switch', { name: `${label} 표시`, exact: true });
const sectionSwitch = (page: Page) =>
  page.getByRole('switch', { name: '프로필 소개 표시', exact: true });

test.describe('스위치: 요청이 끝나면 누른 스위치로 돌아온다 (규약 8)', () => {
  test('화면을 처음 열 때는 포커스를 옮기지 않는다(원래 없던 때)', async ({ page }) => {
    await openMenus(page);

    expect(await focusIsLost(page)).toBe(true);
  });

  test('공개 메뉴 스위치: 키보드로 끄면 요청이 끝난 뒤(성공) 그 스위치에 포커스가 있다', async ({
    page,
  }) => {
    await openMenus(page);
    await delayRequests(page, SITE_MENUS, ['PATCH']);
    const target = menuSwitch(page, 'Blog');

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();

    await expect(target).toHaveAttribute('aria-checked', 'false');
    await expect(target).toBeEnabled();
    await expect(target).toBeFocused();
  });

  test('공개 메뉴 스위치: 요청이 실패해도 원래 값으로 돌아온 그 스위치에 포커스가 있다', async ({
    page,
  }) => {
    await openMenus(page);
    await failRequests(page, SITE_MENUS, { methods: ['PATCH'] });
    const target = menuSwitch(page, 'Blog');

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();

    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toContainText(
      '메뉴 설정을 바꾸지 못했습니다',
    );
    await expect(target).toBeEnabled();
    await expect(target).toHaveAttribute('aria-checked', 'true');
    await expect(target).toBeFocused();
  });

  test('공개 메뉴 스위치: 잠긴 동안 사용자가 다른 스위치로 옮겼으면 빼앗지 않는다', async ({
    page,
  }) => {
    await openMenus(page);
    await delayRequests(page, SITE_MENUS, ['PATCH']);
    const target = menuSwitch(page, 'Blog');
    const elsewhere = menuSwitch(page, 'About');

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();
    await elsewhere.focus();

    await expect(target).toHaveAttribute('aria-checked', 'false');
    await expect(target).toBeEnabled();
    await afterPaint(page);
    await expect(elsewhere).toBeFocused();
  });

  test('공개 메뉴 스위치: 401이면 안내도 포커스 이동도 하지 않고 로그인으로 보낸다', async ({
    page,
  }) => {
    await openMenus(page);
    await page.route('**/api/auth/refresh**', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }),
    );
    await failRequests(page, SITE_MENUS, { methods: ['PATCH'], status: 401, code: 'UNAUTHORIZED' });

    await pressOn(menuSwitch(page, 'Blog'), 'Space');

    await page.waitForURL((url) => url.pathname === '/admin/login');
    await expect(
      page.getByRole('alert').filter({ hasText: /\S/ }).filter({ hasText: '바꾸지 못했습니다' }),
    ).toHaveCount(0);
  });

  test('Home 섹션 스위치: 끈 뒤 요청이 끝나면 그 스위치에 포커스가 있다(성공·실패)', async ({
    page,
  }) => {
    await openMenus(page);
    await delayRequests(page, SITE_SETTINGS, ['PATCH']);
    const target = sectionSwitch(page);

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();
    await expect(target).toHaveAttribute('aria-checked', 'false');
    await expect(target).toBeEnabled();
    await expect(target).toBeFocused();
  });

  test('Home 섹션 스위치: 실패해도 원래 값의 그 스위치에 포커스가 있다', async ({ page }) => {
    await openMenus(page);
    await failRequests(page, SITE_SETTINGS, { methods: ['PATCH'] });
    const target = sectionSwitch(page);

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();

    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible();
    await expect(target).toBeEnabled();
    await expect(target).toHaveAttribute('aria-checked', 'true');
    await expect(target).toBeFocused();
  });

  test('Home 섹션 스위치: 잠긴 동안 다른 곳으로 옮겼으면 빼앗지 않는다', async ({ page }) => {
    await openMenus(page);
    await delayRequests(page, SITE_SETTINGS, ['PATCH']);
    const target = sectionSwitch(page);
    const elsewhere = menuSwitch(page, 'Home');

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();
    await elsewhere.focus();

    await expect(target).toHaveAttribute('aria-checked', 'false');
    await expect(target).toBeEnabled();
    await afterPaint(page);
    await expect(elsewhere).toBeFocused();
  });
});

async function openCategories(page: Page, items = FIXED_CATEGORIES): Promise<CategoryApiMock> {
  const api = await mockCategoryApi(page, items);
  await page.goto('/admin/categories');
  await expect(page.getByRole('heading', { level: 1, name: '카테고리' })).toBeVisible();
  await expect(page.getByRole('table')).toBeVisible();
  return api;
}

const CATEGORIES_PATTERN = '**/api/admin/categories**';
const activeSwitch = (page: Page, name: string) =>
  page.getByRole('switch', { name: `${name} 활성`, exact: true });

test.describe('카테고리 활성 스위치 (규약 8)', () => {
  test('글이 없는 카테고리를 끄면 요청이 끝난 뒤 그 스위치에 포커스가 있다', async ({ page }) => {
    await openCategories(page);
    await delayRequests(page, CATEGORIES_PATTERN, ['PATCH']);
    const target = activeSwitch(page, '빈 분류');

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();

    await expect(target).toHaveAttribute('aria-checked', 'false');
    await expect(target).toBeEnabled();
    await expect(target).toBeFocused();
  });

  test('끄는 확인창을 거친 때도(성공) 확인 뒤 요청이 끝나면 그 스위치에 포커스가 있다', async ({
    page,
  }) => {
    await openCategories(page);
    await delayRequests(page, CATEGORIES_PATTERN, ['PATCH']);
    const target = activeSwitch(page, '백엔드');

    await pressOn(target, 'Space');
    await expect(dialogNamed(page, '카테고리를 비활성으로 바꿀까요?')).toBeVisible();
    await confirmIn(page).click();

    await expect(target).toHaveAttribute('aria-checked', 'false');
    await expect(target).toBeEnabled();
    await expect(target).toBeFocused();
  });

  test('끄는 확인창을 거친 뒤 요청이 실패해도 원래 값의 그 스위치에 포커스가 있다', async ({
    page,
  }) => {
    await openCategories(page);
    await failRequests(page, CATEGORIES_PATTERN, { methods: ['PATCH'] });
    const target = activeSwitch(page, '백엔드');

    await pressOn(target, 'Space');
    await confirmIn(page).click();

    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toContainText(
      '활성 상태를 바꾸지 못했습니다',
    );
    await expect(target).toBeEnabled();
    await expect(target).toHaveAttribute('aria-checked', 'true');
    await expect(target).toBeFocused();
  });

  test('잠긴 동안 다른 스위치로 옮겼으면 빼앗지 않는다', async ({ page }) => {
    await openCategories(page);
    await delayRequests(page, CATEGORIES_PATTERN, ['PATCH']);
    const target = activeSwitch(page, '빈 분류');
    const elsewhere = activeSwitch(page, '프론트엔드');

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();
    await elsewhere.focus();

    await expect(target).toHaveAttribute('aria-checked', 'false');
    await expect(target).toBeEnabled();
    await afterPaint(page);
    await expect(elsewhere).toBeFocused();
  });
});

const homeSwitch = (page: Page, name: string) =>
  page.getByRole('switch', { name: `${name} Home 노출`, exact: true });

test.describe('기술스택 Home 노출 스위치 (규약 8)', () => {
  test('끄면 요청이 끝난 뒤(성공) 그 스위치에 포커스가 있고, 실패해도 같다', async ({ page }) => {
    await mockTechStackApi(page, { ABOUT: FIXED_TECH_STACKS });
    await page.goto('/admin/tech-stacks/about');
    await expect(page.getByRole('table')).toBeVisible();
    await delayRequests(page, '**/api/admin/tech-stacks**', ['PATCH']);
    const target = homeSwitch(page, 'TypeScript');

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();
    await expect(target).toHaveAttribute('aria-checked', 'false');
    await expect(target).toBeEnabled();
    await expect(target).toBeFocused();
  });

  test('실패하면 원래 값의 그 스위치에 포커스가 있다', async ({ page }) => {
    await mockTechStackApi(page, { ABOUT: FIXED_TECH_STACKS });
    await page.goto('/admin/tech-stacks/about');
    await expect(page.getByRole('table')).toBeVisible();
    await failRequests(page, '**/api/admin/tech-stacks**', { methods: ['PATCH'] });
    const target = homeSwitch(page, 'TypeScript');

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();

    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible();
    await expect(target).toBeEnabled();
    await expect(target).toHaveAttribute('aria-checked', 'true');
    await expect(target).toBeFocused();
  });

  test('잠긴 동안 다른 스위치로 옮겼으면 빼앗지 않는다', async ({ page }) => {
    await mockTechStackApi(page, { ABOUT: FIXED_TECH_STACKS });
    await page.goto('/admin/tech-stacks/about');
    await expect(page.getByRole('table')).toBeVisible();
    await delayRequests(page, '**/api/admin/tech-stacks**', ['PATCH']);
    const target = homeSwitch(page, 'TypeScript');
    const elsewhere = homeSwitch(page, 'React');

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();
    await elsewhere.focus();

    await expect(target).toHaveAttribute('aria-checked', 'false');
    await expect(target).toBeEnabled();
    await afterPaint(page);
    await expect(elsewhere).toBeFocused();
  });
});

test.describe('글 Featured 스위치 (규약 8, 지금 동작 유지)', () => {
  test('발행 글의 Featured를 켜면 요청이 끝난 뒤 그 스위치에 포커스가 있다(회귀)', async ({
    page,
    request,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED');
    await openEditor(page, seeded.post.id);
    await delayRequests(page, '**/api/admin/posts/*/featured', ['PATCH']);
    const target = page.getByRole('switch', { name: 'Featured', exact: true });

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();

    await expect(target).toHaveAttribute('aria-checked', 'true');
    await expect(target).toBeEnabled();
    await expect(target).toBeFocused();
  });

  test('요청이 실패해도 원래 값의 그 스위치에 포커스가 있다', async ({ page, request }) => {
    const seeded = await seedPost(request, 'PUBLISHED');
    await openEditor(page, seeded.post.id);
    await failRequests(page, '**/api/admin/posts/*/featured', { methods: ['PATCH'] });
    const target = page.getByRole('switch', { name: 'Featured', exact: true });

    await pressOn(target, 'Space');
    await expect(target).toBeDisabled();

    await expect(target).toBeEnabled();
    await expect(target).toHaveAttribute('aria-checked', 'false');
    await expect(target).toBeFocused();
  });
});

// =====================================================================
// 규약 9: 테마 라디오
// =====================================================================

const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });

test.describe('테마 라디오 (규약 9)', () => {
  test('방향키로 다른 테마를 고르면 요청이 끝난 뒤 그때 선택된 라디오에 포커스가 있다', async ({
    page,
  }) => {
    await openMenus(page, 'LIGHT');
    await delayRequests(page, SITE_SETTINGS, ['PATCH']);

    await pressOn(radio(page, '라이트'), 'ArrowRight');
    await expect(radio(page, '다크')).toBeDisabled();

    await expect(radio(page, '다크')).toBeChecked();
    await expect(radio(page, '다크')).toBeEnabled();
    await expect(radio(page, '다크')).toBeFocused();
  });

  test('요청이 실패해 원래 값이 되면 원래 라디오에 포커스가 있다', async ({ page }) => {
    await openMenus(page, 'LIGHT');
    await failRequests(page, SITE_SETTINGS, { methods: ['PATCH'] });

    await pressOn(radio(page, '라이트'), 'ArrowRight');
    await expect(radio(page, '다크')).toBeDisabled();

    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toContainText(
      '공개 화면 테마를 바꾸지 못했습니다',
    );
    await expect(radio(page, '라이트')).toBeChecked();
    await expect(radio(page, '라이트')).toBeEnabled();
    await expect(radio(page, '라이트')).toBeFocused();
  });

  test('잠긴 동안 사용자가 다른 곳으로 옮겼으면 빼앗지 않는다', async ({ page }) => {
    await openMenus(page, 'LIGHT');
    await delayRequests(page, SITE_SETTINGS, ['PATCH']);
    const elsewhere = sectionSwitch(page);

    await pressOn(radio(page, '라이트'), 'ArrowRight');
    await expect(radio(page, '다크')).toBeDisabled();
    await elsewhere.focus();

    await expect(radio(page, '다크')).toBeChecked();
    await expect(radio(page, '다크')).toBeEnabled();
    await afterPaint(page);
    await expect(elsewhere).toBeFocused();
  });
});

// =====================================================================
// 규약 10: 누른 버튼이 요청 중 잠기는 곳
// =====================================================================

test.describe('창의 확정 버튼: 요청이 실패해 창이 남으면 그 버튼에 포커스가 있다 (규약 10)', () => {
  test('새 카테고리 [저장] 실패', async ({ page }) => {
    await openCategories(page);
    await page.getByRole('button', { name: '새 카테고리' }).click();
    const dialog = dialogNamed(page, '새 카테고리');
    await dialog.getByRole('textbox', { name: '이름' }).fill('새로 만들 카테고리');
    await failRequests(page, CATEGORIES_PATTERN, { methods: ['POST'] });
    const save = dialog.getByRole('button', { name: '저장', exact: true });

    await pressOn(save);
    await expect(save).toBeDisabled();

    await expect(dialog.getByRole('alert')).toContainText('저장하지 못했습니다');
    await expect(save).toBeEnabled();
    await expect(save).toBeFocused();
  });

  test('카테고리 삭제 창 [삭제] 실패', async ({ page }) => {
    await openCategories(page);
    await page.getByRole('button', { name: '백엔드 삭제' }).click();
    const dialog = dialogNamed(page, '카테고리 삭제');
    await dialog.getByRole('radio', { name: '카테고리 없음으로' }).check();
    await failRequests(page, CATEGORIES_PATTERN, { methods: ['DELETE'] });
    const remove = dialog.getByRole('button', { name: '삭제', exact: true });

    await pressOn(remove);
    await expect(remove).toBeDisabled();

    await expect(dialog.getByRole('alert')).toContainText('카테고리를 삭제하지 못했습니다');
    await expect(remove).toBeEnabled();
    await expect(remove).toBeFocused();
  });

  test('경력 [저장] 실패', async ({ page }) => {
    await mockExperienceApi(page, [makeExperience(1, ['Alpha Labs', 'Backend Developer'])]);
    await page.goto('/admin/experiences');
    await page.getByRole('button', { name: '새 경력' }).click();
    const dialog = dialogNamed(page, '새 경력');
    await dialog.getByRole('textbox', { name: '회사', exact: true }).fill('새 회사');
    await dialog.getByRole('textbox', { name: '직함', exact: true }).fill('새 직함');
    await dialog.getByLabel('시작일', { exact: true }).fill('2024-01-01');
    await dialog.getByLabel('종료일', { exact: true }).fill('2024-06-30');
    await dialog.getByRole('textbox', { name: '설명', exact: true }).fill('새 설명');
    await failRequests(page, '**/api/admin/experiences**', { methods: ['POST'] });
    const save = dialog.getByRole('button', { name: '저장', exact: true });

    await pressOn(save);
    await expect(save).toBeDisabled();

    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(save).toBeEnabled();
    await expect(save).toBeFocused();
  });

  test('새 기술 [저장] 실패', async ({ page }) => {
    await mockTechStackApi(page, { ABOUT: FIXED_TECH_STACKS });
    await page.goto('/admin/tech-stacks/about');
    await page.getByRole('button', { name: '새 기술' }).click();
    const dialog = dialogNamed(page, '새 기술');
    await dialog.getByRole('textbox', { name: '이름' }).fill('Rust');
    await dialog.getByLabel('아이콘 키').fill('rust');
    await dialog
      .getByRole('group', { name: '로고 검색 결과' })
      .getByRole('button', { name: 'Rust 로고 선택', exact: true })
      .click();
    await failRequests(page, '**/api/admin/tech-stacks**', { methods: ['POST'] });
    const save = dialog.getByRole('button', { name: '저장', exact: true });

    await pressOn(save);
    await expect(save).toBeDisabled();

    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(save).toBeEnabled();
    await expect(save).toBeFocused();
  });

  test('주소 변경 [변경]이 거부되어 창이 남으면 [변경]에 포커스가 있다', async ({
    page,
    request,
  }) => {
    const mine = await seedPost(request, 'PUBLISHED');
    const other = await seedPost(request, 'PUBLISHED');
    await openEditor(page, mine.post.id);
    await page.getByRole('button', { name: '주소 변경' }).click();
    const dialog = dialogNamed(page, '주소 변경');
    await dialog.getByRole('textbox', { name: '새 주소' }).fill(other.post.slug);
    await delayRequests(page, '**/api/admin/posts/*/slug', ['POST']);
    const change = dialog.getByRole('button', { name: '변경', exact: true });

    await pressOn(change);
    await expect(change).toBeDisabled();

    await expect(dialog.getByRole('alert')).toContainText('이미 쓰였거나 예약된 주소입니다');
    await expect(change).toBeEnabled();
    await expect(change).toBeFocused();
  });
});

test.describe('화면의 저장 버튼 (규약 10)', () => {
  test('글 [임시저장]을 키보드로 누르면 저장이 끝난 뒤 그 버튼에 포커스가 있다', async ({
    page,
    request,
  }) => {
    const seeded = await seedPost(request, 'DRAFT');
    await openEditor(page, seeded.post.id);
    await page.getByRole('textbox', { name: '제목', exact: true }).fill('포커스 시험 제목');
    await delayRequests(page, '**/api/admin/posts/**', ['PATCH', 'PUT']);
    const save = page.getByRole('button', { name: '임시저장', exact: true });

    await pressOn(save);

    await expect(page.getByText(/저장됨 · \d{2}:\d{2}/)).toBeVisible();
    await expect(save).toBeEnabled();
    await expect(save).toBeFocused();
  });

  test('프로필 [저장]을 키보드로 누르면 끝난 뒤 그 버튼에 포커스가 있다', async ({ page }) => {
    await mockProfileApi(page, FIXED_PROFILE);
    await page.goto('/admin/profile');
    await expect(page.getByRole('textbox', { name: '이름' })).toHaveValue(FIXED_PROFILE.name);
    await page.getByRole('textbox', { name: '직함' }).fill('Staff Engineer');
    await delayRequests(page, '**/api/admin/profile**', ['PUT']);
    const save = page.getByRole('button', { name: '저장', exact: true });

    await pressOn(save);
    await expect(page.getByRole('button', { name: '저장 중…' })).toBeDisabled();

    await expect(page.getByRole('button', { name: '저장', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: '저장', exact: true })).toBeFocused();
  });

  test('프로젝트 [저장]을 키보드로 누르면 끝난 뒤 그 버튼에 포커스가 있다', async ({ page }) => {
    await mockTechStackApi(page, { PROJECT: FIXED_PROJECT_TECH_STACKS });
    await mockProjectApi(page, FIXED_PROJECTS);
    await page.goto(`/admin/projects/${FIXED_PROJECTS[0]!.id}`);
    await expect(page.locator('.cm-content')).toBeVisible();
    await page.getByLabel('제목', { exact: true }).fill('포커스 시험 제목');
    await delayRequests(page, '**/api/admin/projects**', ['PATCH']);
    const save = page.getByRole('button', { name: '저장', exact: true });
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname.startsWith('/api/admin/projects/'),
    );

    await pressOn(save);
    await saved;

    await expect(save).toBeEnabled();
    await expect(save).toBeFocused();
  });
});

// =====================================================================
// 규약 11: 목록에서 줄이 사라진 뒤
// =====================================================================

const categoryRows = () => [
  makeCategory(1, ['카테고리 알파', 'alpha']),
  makeCategory(2, ['카테고리 베타', 'beta']),
  makeCategory(3, ['카테고리 감마', 'gamma']),
];

async function deleteWithConfirm(page: Page, trigger: Locator) {
  await pressOn(trigger);
  await expect(page.getByRole('dialog')).toBeVisible();
  await confirmIn(page).click();
}

test.describe('카테고리: 지운 뒤 포커스 (규약 11)', () => {
  test('가운데 줄을 지우면 같은 자리로 올라온 줄의 삭제 아이콘으로 간다', async ({ page }) => {
    await openCategories(page, categoryRows());
    await delayRequests(page, CATEGORIES_PATTERN, ['DELETE']);

    await deleteWithConfirm(page, page.getByRole('button', { name: '카테고리 베타 삭제' }));

    await expect(page.getByRole('button', { name: '카테고리 베타 삭제' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '카테고리 감마 삭제' })).toBeFocused();
  });

  test('마지막 줄을 지우면 그 앞 줄의 삭제 아이콘으로 간다', async ({ page }) => {
    await openCategories(page, categoryRows());
    await delayRequests(page, CATEGORIES_PATTERN, ['DELETE']);

    await deleteWithConfirm(page, page.getByRole('button', { name: '카테고리 감마 삭제' }));

    await expect(page.getByRole('button', { name: '카테고리 감마 삭제' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '카테고리 베타 삭제' })).toBeFocused();
  });

  test('목록이 비면 화면의 h1(tabindex=-1)로 간다', async ({ page }) => {
    await openCategories(page, [makeCategory(1, ['카테고리 알파', 'alpha'])]);
    await delayRequests(page, CATEGORIES_PATTERN, ['DELETE']);

    await deleteWithConfirm(page, page.getByRole('button', { name: '카테고리 알파 삭제' }));

    await expect(page.getByText('카테고리가 없습니다.')).toBeVisible();
    await expectHeadingFocused(page, '카테고리');
  });

  test('이미 지워진 항목(404)이라 줄이 사라진 때도 같은 자리의 줄로 간다', async ({ page }) => {
    const api = await openCategories(page, categoryRows());
    await mockCategoryApiGone(page, api);
    await delayRequests(page, CATEGORIES_PATTERN, ['DELETE']);

    await deleteWithConfirm(page, page.getByRole('button', { name: '카테고리 베타 삭제' }));

    await expect(page.getByText('이미 삭제된 카테고리입니다.')).toBeVisible();
    await expect(page.getByRole('button', { name: '카테고리 베타 삭제' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '카테고리 감마 삭제' })).toBeFocused();
  });

  test('삭제 요청이 실패해 줄이 남으면 연 삭제 아이콘 그대로 간다', async ({ page }) => {
    await openCategories(page, categoryRows());
    await failRequests(page, CATEGORIES_PATTERN, { methods: ['DELETE'] });
    const opener = page.getByRole('button', { name: '카테고리 베타 삭제' });

    await deleteWithConfirm(page, opener);

    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toContainText(
      '카테고리를 삭제하지 못했습니다',
    );
    await expect(opener).toBeFocused();
  });

  test('삭제 확인창을 취소하거나 Esc로 닫으면 연 버튼으로 돌아온다(규약 15)', async ({ page }) => {
    await openCategories(page, categoryRows());
    const opener = page.getByRole('button', { name: '카테고리 베타 삭제' });

    await pressOn(opener);
    await page.getByRole('dialog').getByRole('button', { name: '취소', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused();

    await pressOn(opener);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
});

/** 다음 DELETE는 서버에서 이미 지워진 것처럼 404로 답하고 목록에서도 뺀다(그 뒤 목록 재조회에 줄이 없다). */
async function mockCategoryApiGone(page: Page, api: CategoryApiMock) {
  await page.route(CATEGORIES_PATTERN, async (route) => {
    if (route.request().method() !== 'DELETE') {
      await route.fallback();
      return;
    }
    const id = Number(/\/(\d+)$/.exec(new URL(route.request().url()).pathname)?.[1]);
    api.replaceItems(api.items().filter((item) => item.id !== id));
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ statusCode: 404, code: 'CATEGORY_NOT_FOUND', message: 'x' }),
    });
  });
}

const experienceRows = () => [
  makeExperience(1, ['회사 알파', '직함 하나']),
  makeExperience(2, ['회사 베타', '직함 둘']),
  makeExperience(3, ['회사 감마', '직함 셋']),
];

test.describe('경력: 지운 뒤 포커스 (규약 11)', () => {
  async function openExperiences(page: Page, rows = experienceRows()) {
    await mockExperienceApi(page, rows);
    await page.goto('/admin/experiences');
    await expect(page.getByRole('heading', { level: 1, name: '경력' })).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await delayRequests(page, '**/api/admin/experiences**', ['DELETE']);
  }

  test('가운데 줄을 지우면 같은 자리 줄의 삭제 아이콘으로 간다', async ({ page }) => {
    await openExperiences(page);

    await deleteWithConfirm(page, page.getByRole('button', { name: '회사 베타 직함 둘 삭제' }));

    await expect(page.getByRole('button', { name: '회사 베타 직함 둘 삭제' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '회사 감마 직함 셋 삭제' })).toBeFocused();
  });

  test('마지막 줄을 지우면 그 앞 줄의 삭제 아이콘으로 간다', async ({ page }) => {
    await openExperiences(page);

    await deleteWithConfirm(page, page.getByRole('button', { name: '회사 감마 직함 셋 삭제' }));

    await expect(page.getByRole('button', { name: '회사 감마 직함 셋 삭제' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '회사 베타 직함 둘 삭제' })).toBeFocused();
  });

  test('목록이 비면 화면의 h1로 간다', async ({ page }) => {
    await openExperiences(page, [makeExperience(1, ['회사 알파', '직함 하나'])]);

    await deleteWithConfirm(page, page.getByRole('button', { name: '회사 알파 직함 하나 삭제' }));

    await expect(page.getByText('경력이 없습니다.')).toBeVisible();
    await expectHeadingFocused(page, '경력');
  });
});

const techRows = () => [
  makeTechStack(1, ['기술 알파', 'tech-alpha', 'react']),
  makeTechStack(2, ['기술 베타', 'tech-beta', 'react']),
  makeTechStack(3, ['기술 감마', 'tech-gamma', 'react']),
];

for (const scope of ['about', 'project'] as const) {
  test.describe(`기술스택(${scope}): 지운 뒤 포커스 (규약 11)`, () => {
    async function openTechStacks(page: Page, rows = techRows()) {
      await mockTechStackApi(
        page,
        scope === 'about' ? { ABOUT: rows } : { PROJECT: rows.map((row) => ({ ...row })) },
      );
      await page.goto(`/admin/tech-stacks/${scope}`);
      await expect(page.getByRole('table')).toBeVisible();
      await delayRequests(page, '**/api/admin/tech-stacks**', ['DELETE']);
    }
    const heading = scope === 'about' ? 'About 기술스택' : '프로젝트 기술스택';

    test('가운데 줄을 지우면 같은 자리 줄의 삭제 아이콘으로 간다', async ({ page }) => {
      await openTechStacks(page);

      await deleteWithConfirm(page, page.getByRole('button', { name: '기술 베타 삭제' }));

      await expect(page.getByRole('button', { name: '기술 베타 삭제' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: '기술 감마 삭제' })).toBeFocused();
    });

    test('마지막 줄을 지우면 그 앞 줄로 가고, 목록이 비면 h1로 간다', async ({ page }) => {
      await openTechStacks(page, [
        makeTechStack(1, ['기술 알파', 'tech-alpha', 'react']),
        makeTechStack(2, ['기술 베타', 'tech-beta', 'react']),
      ]);

      await deleteWithConfirm(page, page.getByRole('button', { name: '기술 베타 삭제' }));
      await expect(page.getByRole('button', { name: '기술 베타 삭제' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: '기술 알파 삭제' })).toBeFocused();

      await deleteWithConfirm(page, page.getByRole('button', { name: '기술 알파 삭제' }));
      await expect(page.getByText('기술스택이 없습니다.')).toBeVisible();
      await expectHeadingFocused(page, heading);
    });
  });
}

test.describe('프로젝트: 지운 뒤 포커스 (규약 11)', () => {
  const titles = ['프로젝트 알파', '프로젝트 베타', '프로젝트 감마'];

  async function openProjects(page: Page, count = 3) {
    await mockProjectApi(
      page,
      FIXED_PROJECTS.slice(0, count).map((project, index) => ({
        ...project,
        title: titles[index]!,
      })),
    );
    await page.goto('/admin/projects');
    await expect(page.getByRole('heading', { level: 1, name: '프로젝트' })).toBeVisible();
    await expect(page.getByRole('list', { name: '프로젝트 목록' })).toBeVisible();
    await delayRequests(page, '**/api/admin/projects**', ['DELETE']);
  }

  test('가운데 줄을 지우면 같은 자리 줄의 삭제 아이콘으로 가고, 마지막 줄이면 그 앞 줄로 간다', async ({
    page,
  }) => {
    await openProjects(page);

    await deleteWithConfirm(page, page.getByRole('button', { name: '프로젝트 베타 삭제' }));
    await expect(page.getByRole('button', { name: '프로젝트 베타 삭제' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '프로젝트 감마 삭제' })).toBeFocused();

    await deleteWithConfirm(page, page.getByRole('button', { name: '프로젝트 감마 삭제' }));
    await expect(page.getByRole('button', { name: '프로젝트 감마 삭제' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '프로젝트 알파 삭제' })).toBeFocused();
  });

  test('목록이 비면 화면의 h1로 간다', async ({ page }) => {
    await openProjects(page, 1);

    await deleteWithConfirm(page, page.getByRole('button', { name: '프로젝트 알파 삭제' }));

    await expectHeadingFocused(page, '프로젝트');
  });
});

test.describe('미디어: 지운 뒤 포커스 (규약 11)', () => {
  async function openMediaPage(page: Page, count: number) {
    const api = await mockMediaApi(page, makeMediaItems(count));
    await page.goto('/admin/media');
    await expect(page.getByRole('list', { name: '미디어 목록', exact: true })).toBeVisible();
    await delayRequests(page, (url) => url.pathname.startsWith('/api/admin/media'), ['DELETE']);
    return api;
  }

  test('가운데 파일을 지우면 같은 자리 파일의 삭제 아이콘으로, 마지막이면 그 앞으로 간다', async ({
    page,
  }) => {
    await openMediaPage(page, 3);

    await deleteWithConfirm(page, page.getByRole('button', { name: 'focus-2.png 삭제' }));
    await expect(page.getByRole('button', { name: 'focus-2.png 삭제' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'focus-3.png 삭제' })).toBeFocused();

    await deleteWithConfirm(page, page.getByRole('button', { name: 'focus-3.png 삭제' }));
    await expect(page.getByRole('button', { name: 'focus-3.png 삭제' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'focus-1.png 삭제' })).toBeFocused();
  });

  test('목록이 비면 화면의 h1로 간다', async ({ page }) => {
    await openMediaPage(page, 1);

    await deleteWithConfirm(page, page.getByRole('button', { name: 'focus-1.png 삭제' }));

    await expectHeadingFocused(page, '미디어');
  });
});

test.describe('글 목록: 지우거나 상태가 바뀐 뒤 포커스 (규약 11)', () => {
  async function openPostList(page: Page, path = '/admin/posts') {
    const api = await mockPostListApi(page, makePostRows(3));
    await page.goto(path);
    await expect(page.getByRole('link', { name: '포커스 글 1', exact: true })).toBeVisible();
    await delayRequests(page, (url) => url.pathname.startsWith('/api/admin/posts'), [
      'DELETE',
      'POST',
    ]);
    return api;
  }

  test('가운데 글을 지우면 같은 자리 글의 ⋯ 버튼으로 간다', async ({ page }) => {
    await openPostList(page);

    await chooseRowMenuItem(page, '포커스 글 2', '삭제');
    await confirmIn(page).click();

    await expect(page.getByRole('link', { name: '포커스 글 2', exact: true })).toHaveCount(0);
    await expect(rowMenuButton(page, '포커스 글 3')).toBeFocused();
  });

  test('마지막 글을 지우면 그 앞 글의 ⋯ 버튼으로 간다', async ({ page }) => {
    await openPostList(page);

    await chooseRowMenuItem(page, '포커스 글 3', '삭제');
    await confirmIn(page).click();

    await expect(page.getByRole('link', { name: '포커스 글 3', exact: true })).toHaveCount(0);
    await expect(rowMenuButton(page, '포커스 글 2')).toBeFocused();
  });

  test('"발행" 탭에서 비공개로 바꿔 줄이 빠지면 같은 자리 글의 ⋯ 버튼으로 간다', async ({
    page,
  }) => {
    await openPostList(page, '/admin/posts?status=published');

    const menu = await openRowMenu(page, '포커스 글 1');
    await menuItem(menu, '비공개로 전환').click();
    await confirmIn(page).click();

    await expect(page.getByRole('link', { name: '포커스 글 1', exact: true })).toHaveCount(0);
    await expect(rowMenuButton(page, '포커스 글 2')).toBeFocused();
  });
});

// =====================================================================
// 규약 12: 쪽 이동
// =====================================================================

test.describe('쪽 이동 (규약 12)', () => {
  test('글 목록: 다음으로 마지막 쪽에 닿으면(다음이 잠기면) 이전으로 간다', async ({ page }) => {
    await page.goto('/admin/posts');
    await expect(page.getByRole('navigation', { name: '페이지' })).toBeVisible();
    await delayRequests(page, (url) => url.pathname === '/api/admin/posts', ['GET']);
    const next = page.getByRole('button', { name: '다음', exact: true });

    await pressOn(next);

    await expect(page.getByRole('navigation', { name: '페이지' })).toContainText('2 / 2');
    await expect(next).toBeDisabled();
    await expect(page.getByRole('button', { name: '이전', exact: true })).toBeFocused();
  });

  test('글 목록: 첫 쪽으로 돌아오면(이전이 잠기면) 다음으로 간다', async ({ page }) => {
    await page.goto('/admin/posts?page=2');
    await expect(page.getByRole('navigation', { name: '페이지' })).toContainText('2 / 2');
    await delayRequests(page, (url) => url.pathname === '/api/admin/posts', ['GET']);

    await pressOn(page.getByRole('button', { name: '이전', exact: true }));

    await expect(page.getByRole('navigation', { name: '페이지' })).toContainText('1 / 2');
    await expect(page.getByRole('button', { name: '다음', exact: true })).toBeFocused();
  });

  test('미디어: 중간 쪽으로 가면 누른 버튼에, 마지막 쪽에 닿으면 반대 버튼에 포커스가 있다', async ({
    page,
  }) => {
    await mockMediaApi(page, makeMediaItems(45));
    await page.goto('/admin/media');
    const pager = page.getByRole('navigation', { name: '페이지' });
    await expect(pager).toContainText('1 / 3');
    await delayRequests(page, (url) => url.pathname === '/api/admin/media', ['GET']);
    const next = page.getByRole('button', { name: '다음', exact: true });

    await pressOn(next);
    await expect(pager).toContainText('2 / 3');
    await expect(next).toBeEnabled();
    await expect(next).toBeFocused();

    await pressOn(next);
    await expect(pager).toContainText('3 / 3');
    await expect(next).toBeDisabled();
    await expect(page.getByRole('button', { name: '이전', exact: true })).toBeFocused();
  });

  test('미디어: 쪽을 넘기는 동안 사용자가 다른 곳으로 옮겼으면 빼앗지 않는다', async ({ page }) => {
    await mockMediaApi(page, makeMediaItems(45));
    await page.goto('/admin/media');
    const pager = page.getByRole('navigation', { name: '페이지' });
    await expect(pager).toContainText('1 / 3');
    await delayRequests(page, (url) => url.pathname === '/api/admin/media', ['GET']);
    const elsewhere = page.getByRole('tab', { name: '문서', exact: true });

    await pressOn(page.getByRole('button', { name: '다음', exact: true }));
    await elsewhere.focus();

    await expect(pager).toContainText('2 / 3');
    await afterPaint(page);
    await expect(elsewhere).toBeFocused();
  });

  async function openPickerUploaded(page: Page) {
    await mockExperienceApi(page, [makeExperience(1, ['Alpha Labs', 'Backend Developer'])]);
    await mockMediaApi(page, makeMediaItems(50));
    await page.goto('/admin/experiences');
    await page.getByRole('button', { name: '새 경력' }).click();
    await page
      .getByRole('group', { name: '로고' })
      .getByRole('button', { name: '이미지 선택', exact: true })
      .click();
    const picker = dialogNamed(page, '이미지 선택');
    await picker.getByRole('tab', { name: '업로드한 이미지' }).click();
    await expect(picker.getByText('1 / 3')).toBeVisible();
    await delayRequests(page, (url) => url.pathname === '/api/admin/media', ['GET']);
    return picker;
  }

  test('이미지 선택 창: 불러오는 동안 잠겼다 풀리면 누른 버튼으로, 마지막 쪽에서는 이전으로 간다', async ({
    page,
  }) => {
    const picker = await openPickerUploaded(page);
    const next = picker.getByRole('button', { name: '다음', exact: true });

    await pressOn(next);
    await expect(next).toBeDisabled();
    await expect(picker.getByText('2 / 3')).toBeVisible();
    await expect(next).toBeEnabled();
    await expect(next).toBeFocused();

    await pressOn(next);
    await expect(picker.getByText('3 / 3')).toBeVisible();
    await expect(next).toBeDisabled();
    await expect(picker.getByRole('button', { name: '이전', exact: true })).toBeFocused();
  });
});

// =====================================================================
// 규약 13: 글 편집
// =====================================================================

test.describe('글 편집 버튼 (규약 13)', () => {
  test('비공개로 바꿔 ⋯ 버튼이 사라지면 "발행" 버튼으로 간다', async ({ page, request }) => {
    const seeded = await seedPost(request, 'PUBLISHED');
    await openEditor(page, seeded.post.id);
    await delayRequests(page, '**/api/admin/posts/*/unpublish', ['POST']);

    await chooseEditorAction(page, '비공개로 전환');
    await confirmIn(page).click();

    await expect(editorMenuButton(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: '발행', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: '발행', exact: true })).toBeFocused();
  });

  test('발행해 "수정사항 발행"(잠김)이 되면 ⋯ 버튼으로 간다', async ({ page, request }) => {
    const seeded = await seedPost(request, 'DRAFT');
    await openEditor(page, seeded.post.id);
    await delayRequests(page, '**/api/admin/posts/*/publish', ['POST']);

    await page.getByRole('button', { name: '발행', exact: true }).click();
    await confirmIn(page).click();

    await expect(page.getByRole('button', { name: '수정사항 발행' })).toBeDisabled();
    await expect(editorMenuButton(page)).toBeFocused();
  });

  test('작업본을 폐기한 뒤에는 ⋯ 버튼에 남는다', async ({ page, request }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
    await openEditor(page, seeded.post.id);
    await delayRequests(page, '**/api/admin/posts/*/draft', ['DELETE']);

    await chooseEditorAction(page, '작업본 폐기');
    await confirmIn(page).click();

    await expect(page.getByRole('button', { name: '수정사항 발행' })).toBeDisabled();
    await expect(editorMenuButton(page)).toBeFocused();
  });

  test('새 글이 처음 저장되어도(단축키) 비어 있던 포커스를 "발행"으로 옮기지 않는다', async ({
    page,
  }) => {
    await page.goto('/admin/posts/new');
    const title = page.getByRole('textbox', { name: '제목', exact: true });
    await title.fill('자동저장 포커스 시험');
    await title.blur();
    expect(await focusIsLost(page)).toBe(true);
    await page.keyboard.press('ControlOrMeta+s');

    await expect(page.getByText(/저장됨 · \d{2}:\d{2}/)).toBeVisible();
    await expect(page.getByRole('button', { name: '발행', exact: true })).toBeEnabled();
    await afterPaint(page);
    expect(await focusIsLost(page)).toBe(true);
  });

  test('먼저 누른 "임시저장"이 나중에 누른 "수정사항 발행"의 포커스를 가져가지 않는다', async ({
    page,
    request,
  }) => {
    const seeded = await seedPost(request, 'PUBLISHED', { withDraft: true });
    await openEditor(page, seeded.post.id);
    await page.getByRole('textbox', { name: '제목', exact: true }).fill('오래된 기억 시험');
    await pressOn(page.getByRole('button', { name: '임시저장', exact: true }));
    await expect(page.getByText(/저장됨 · \d{2}:\d{2}/)).toBeVisible();
    await failRequests(page, '**/api/admin/posts/*/draft/publish', { methods: ['POST'] });
    const publish = page.getByRole('button', { name: '수정사항 발행' });

    await pressOn(publish);
    await confirmIn(page).click();
    await expect(publish).toBeDisabled();

    await expect(publish).toBeEnabled();
    await expect(publish).toBeFocused();
  });

  test('비공개 확인창을 취소하면 연 ⋯ 버튼으로 돌아온다(규약 15)', async ({ page, request }) => {
    const seeded = await seedPost(request, 'PUBLISHED');
    await openEditor(page, seeded.post.id);

    await chooseEditorAction(page, '비공개로 전환');
    await page.getByRole('dialog').getByRole('button', { name: '취소', exact: true }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(editorMenuButton(page)).toBeFocused();
  });
});

// =====================================================================
// 규약 10(재시도)·14: 캐시 갱신 실패 배너
// =====================================================================

interface BannerCtx {
  page: Page;
  context: BrowserContext;
  request: APIRequestContext;
  baseURL: string;
}

test.describe('캐시 갱신 실패 배너 재시도 (규약 10·14)', () => {
  async function openWithFailedEvents(
    { page, context, request, baseURL }: BannerCtx,
    retry: Array<'ok' | 'error' | 'gone'>,
  ) {
    const sid = randomUUID();
    const token = signAccessJwt(accessClaims({ sid }), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
    await context.addCookies([
      { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
    ]);
    const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_REVALIDATE_SEED_PATH}`, {
      data: { sid, count: retry.length, retry },
    });
    expect(response.status(), '시험 실패 이벤트 만들기').toBe(201);
    await page.goto('/admin/posts');
    const banner = page.getByRole('status').filter({ hasText: '캐시 갱신 실패' });
    await expect(banner).toBeVisible();
    await delayRequests(page, /\/api\/admin\/revalidate\/events\/\d+\/retry/, ['POST']);
    return { sid, banner };
  }

  test('재시도가 모두 성공해 배너가 사라지면 main에 포커스를 둔다(tabindex=-1)', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const { sid, banner } = await openWithFailedEvents(
      { page, context, request, baseURL: baseURL! },
      ['ok'],
    );

    await pressOn(page.getByRole('button', { name: '재시도', exact: true }));

    await expect(banner).toHaveCount(0);
    const main = page.getByRole('main');
    await expect(main).toBeFocused();
    await expect(main).toHaveAttribute('tabindex', '-1');
    await request.delete(`${FIXTURE_API_ORIGIN}${ADMIN_REVALIDATE_SEED_PATH}?sid=${sid}`);
  });

  test('재시도가 실패해 배너가 남으면 "재시도" 버튼으로 돌아온다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const { sid } = await openWithFailedEvents({ page, context, request, baseURL: baseURL! }, [
      'error',
    ]);
    const retry = page.getByRole('button', { name: '재시도', exact: true });

    await pressOn(retry);
    await expect(page.getByRole('button', { name: '재시도 중…' })).toBeDisabled();

    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toContainText(
      '재시도하지 못한 이벤트가 있습니다',
    );
    await expect(retry).toBeEnabled();
    await expect(retry).toBeFocused();
    await request.delete(`${FIXTURE_API_ORIGIN}${ADMIN_REVALIDATE_SEED_PATH}?sid=${sid}`);
  });
});

// =====================================================================
// 관리자 전 화면 키보드 Tab 순회
// =====================================================================

const MAX_TAB_STEPS = 160;
const MIN_TAB_STOPS = 1;

interface TabStop {
  label: string;
  tabindex: string | null;
  visible: boolean;
  inViewport: boolean;
  hasName: boolean;
  hasRing: boolean;
  repeated: boolean;
  trapped: boolean;
  /** 글자를 입력하는 영역(코드 편집기). Tab이 들여쓰기라 같은 자리에 머무는 것은 갇힘으로 보지 않는다. */
  editable: boolean;
  /** 날짜·시각 칸은 연·월·일 칸마다 Tab을 받아 같은 요소에 여러 번 머문다. 갇힘이 아니다. */
  segmented: boolean;
}

/** 지금 포커스가 있는 요소를 읽고 "이미 지난 요소인지·바로 앞 요소와 같은지"를 기록한다. 문서 밖(body)이면 null. */
function readFocusedStop(page: Page): Promise<TabStop | null> {
  return page.evaluate<TabStop | null>(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element || element === document.body) return null;
    const hasRing = (target: Element) => {
      const look = getComputedStyle(target);
      const outlined = look.outlineStyle !== 'none' && parseFloat(look.outlineWidth) > 0;
      return outlined || look.boxShadow !== 'none';
    };
    const ringOnSelfOrNear = () => {
      const near: Element[] = [];
      for (let node: Element | null = element; node && near.length < 4; node = node.parentElement) {
        near.push(node);
      }
      return near.some(hasRing);
    };
    const nameOf = () => {
      const input = element as HTMLInputElement;
      const direct = [
        element.getAttribute('aria-label'),
        element.getAttribute('aria-labelledby'),
        element.getAttribute('title'),
        (element.textContent ?? '').trim(),
        input.labels?.[0]?.textContent?.trim(),
        input.placeholder,
      ];
      return direct.some(Boolean);
    };
    const isVisible = () => {
      const box = element.getBoundingClientRect();
      const shown = box.width > 0 && box.height > 0;
      return shown && getComputedStyle(element).visibility !== 'hidden';
    };
    const isInViewport = () => {
      const box = element.getBoundingClientRect();
      const vertical = box.bottom > 0 && box.top < window.innerHeight;
      return vertical && box.right > 0 && box.left < window.innerWidth;
    };
    const visits = () => {
      const previous = document.body.dataset.lastTabStop ?? '';
      const mark = element.dataset.tabStopMark;
      const count = Number(document.body.dataset.tabStopCount ?? '0');
      if (mark === undefined) {
        element.dataset.tabStopMark = String(count);
        document.body.dataset.tabStopCount = String(count + 1);
      }
      document.body.dataset.lastTabStop = element.dataset.tabStopMark ?? '';
      return { trapped: mark !== undefined && mark === previous, repeated: mark !== undefined };
    };
    const { trapped, repeated } = visits();
    const caption = element.getAttribute('aria-label') ?? (element.textContent ?? '').trim();
    return {
      label: `${element.tagName.toLowerCase()} ${caption.slice(0, 30)}`,
      tabindex: element.getAttribute('tabindex'),
      visible: isVisible(),
      inViewport: isInViewport(),
      hasName: nameOf(),
      hasRing: ringOnSelfOrNear(),
      repeated: repeated && !trapped,
      trapped,
      editable: element.isContentEditable,
      segmented: element.matches('input[type="date"], input[type="datetime-local"]'),
    };
  });
}

/** 코드 편집기에서는 Tab이 들여쓰기라 빠져나올 수 없으므로, 편집기 바로 다음에 Tab으로 닿을 요소에 포커스를 둔다. */
function focusAfterEditor(page: Page): Promise<void> {
  return page.evaluate(() => {
    const editor = document.activeElement as HTMLElement;
    const tabbable = [
      ...document.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ];
    const following = tabbable.find(
      (candidate) =>
        !editor.contains(candidate) &&
        Boolean(editor.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        candidate.getBoundingClientRect().width > 0,
    );
    following?.focus();
  });
}

/** CodeMirror는 포커스 표시(cm-focused)를 조금 늦게 붙인다. 붙기 전에 읽어 표시가 없다고 보지 않게 기다린다. */
async function waitForEditorRing(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const editor = document.activeElement?.closest('.cm-editor');
        return !editor || editor.classList.contains('cm-focused');
      }),
    )
    .toBe(true);
}

/** Tab을 눌러 가며 한 바퀴 돈다. 포커스가 문서 밖으로 나가거나 이미 지난 요소가 다시 나오면 멈춘다. */
async function walkTabOrder(page: Page): Promise<TabStop[]> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
  });
  const stops: TabStop[] = [];
  for (let step = 0; step < MAX_TAB_STEPS; step += 1) {
    await page.keyboard.press('Tab');
    await waitForEditorRing(page);
    const stop = await readFocusedStop(page);
    if (stop === null) break;
    if (stop.trapped && stop.segmented) continue;
    if (stop.trapped && stop.editable) {
      await focusAfterEditor(page);
      const next = await readFocusedStop(page);
      if (next === null) break;
      stops.push(next);
      continue;
    }
    stops.push(stop);
    if (stop.repeated || stop.trapped) break;
  }
  return stops;
}

test.describe('관리자 전 화면: 키보드 Tab 순회 (필수 검증 "Tab 순서")', () => {
  for (const screen of adminScreens('rules')) {
    test(`${screen.name}: Tab으로 한 바퀴 돌 때 갇히거나 안 보이는 곳이 없고, 양수 tabindex가 없으며, 포커스 표시가 있다`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await pinTheme(page, 'light');
      await freezeColorTransitions(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await screen.open({ page, context, request, baseURL: baseURL! });

      const stops = await walkTabOrder(page);

      expect(stops.length, '키보드로 닿는 요소가 있다').toBeGreaterThanOrEqual(MIN_TAB_STOPS);
      expect(
        stops.filter((stop) => stop.trapped).map((stop) => stop.label),
        '같은 요소에 갇히지 않는다',
      ).toEqual([]);
      expect(
        stops
          .filter((stop) => stop.tabindex !== null && Number(stop.tabindex) > 0)
          .map((stop) => stop.label),
        '양수 tabindex는 화면 순서를 깨므로 쓰지 않는다',
      ).toEqual([]);
      expect(
        stops.filter((stop) => !stop.visible || !stop.inViewport).map((stop) => stop.label),
        '포커스를 받은 요소는 화면에 보인다',
      ).toEqual([]);
      expect(
        stops.filter((stop) => !stop.hasRing).map((stop) => stop.label),
        '포커스를 받은 요소에 포커스 표시(outline·그림자)가 있다',
      ).toEqual([]);
      expect(
        stops.filter((stop) => !stop.hasName).map((stop) => stop.label),
        '포커스를 받은 요소에 이름이 있다',
      ).toEqual([]);
    });
  }
});
