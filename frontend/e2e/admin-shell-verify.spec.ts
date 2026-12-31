import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { ADMIN_REVALIDATE_SEED_PATH } from './fixtures/server';
import { signIn } from './helpers/admin';
import {
  ADMIN_MENU_GROUP_NAMES,
  ADMIN_MENU_LINK_HREFS,
  SIDEBAR_CLOSED_WIDTH,
  adminLocation,
  adminNav,
  adminSidebar,
  collapsedMenuLink,
  presetSidebar,
  sidebarToggle,
  waitForShell,
  type SidebarState,
} from './helpers/admin-nav';
import { FIXTURE_API_ORIGIN } from './helpers/post';
import { makeProfile, mockProfileApi } from './helpers/profile-mock';

// M4-U3 ③ 독립 검증: 기존 admin-shell.spec.ts가 보지 않는 틈.
// 저장 안 한 변경 이탈 보호와 여닫기, 767↔768 포커스, 짧은 화면, 긴 이름·로그아웃 실패, 캐시 갱신 실패 배너, 닫힘 상태의 건너뛰기, 640 폭.

const STATES: readonly SidebarState[] = ['expanded', 'collapsed'];
const header = (page: Page) => page.getByRole('banner');
const main = (page: Page) => page.getByRole('main');
// GitHub 로그인 최대 길이(39)를 끊을 곳 없이 이은 값.
const LONG_LOGIN = 'w'.repeat(39);

async function open(
  page: Page,
  view: { width: number; height: number },
  options: { state?: SidebarState; path?: string } = {},
) {
  const { state, path = '/admin/posts' } = options;
  if (state) await presetSidebar(page, state);
  await page.setViewportSize(view);
  await page.goto(path);
  await waitForShell(page);
}

const noHorizontalOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe('여닫기와 저장 안 한 변경 이탈 보호', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  test('프로필에서 입력을 바꾼 채 여닫아도 이탈 보호가 그대로이고 값이 유지된다', async ({
    page,
  }) => {
    await mockProfileApi(page, makeProfile());
    await open(page, { width: 1280, height: 900 }, { path: '/admin/profile' });
    const bio = page.getByRole('textbox', { name: 'Bio', exact: true });
    await bio.fill('저장하지 않은 Bio');

    await sidebarToggle(page).click();
    await sidebarToggle(page, false).click();

    await expect(bio).toHaveValue('저장하지 않은 Bio');
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });
    await page.close({ runBeforeUnload: true });
    await expect.poll(() => dialogs).toEqual(['beforeunload']);
  });

  test('바뀐 것이 없으면 여닫아도 이탈 확인이 새로 생기지 않는다', async ({ page }) => {
    await mockProfileApi(page, makeProfile());
    await open(page, { width: 1280, height: 900 }, { path: '/admin/profile' });
    await expect(page.getByRole('textbox', { name: 'Bio', exact: true })).toBeVisible();
    await sidebarToggle(page).click();
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });

    await page.close({ runBeforeUnload: true });

    await expect.poll(() => page.isClosed()).toBe(true);
    expect(dialogs).toEqual([]);
  });
});

test.describe('767↔768을 오갈 때', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  for (const state of STATES) {
    test(`${state} 저장: 넓은 화면에서 여닫기 버튼에 있던 포커스는 767로 줄여 버튼이 사라져도 페이지가 깨지지 않고, 다시 768이면 현재 메뉴가 그대로다`, async ({
      page,
    }) => {
      await open(page, { width: 768, height: 800 }, { state: state, path: '/admin/categories' });
      await sidebarToggle(page, state === 'expanded').focus();

      await page.setViewportSize({ width: 767, height: 800 });
      await expect(page.getByRole('button', { name: /관리자 메뉴/ })).toHaveCount(0);
      await page.setViewportSize({ width: 768, height: 800 });

      const current = adminNav(page).locator('[aria-current="page"]');
      await expect(current).toHaveCount(1);
      await expect(current).toHaveAttribute('href', '/admin/categories');
      await expect(adminLocation(page)).toHaveText('블로그 / 카테고리');
      const stillOnPage = await page.evaluate(() => document.body.contains(document.activeElement));
      expect(stillOnPage).toBe(true);
    });
  }

  test('767에서 현재 메뉴(보안 설정)는 가로 메뉴 안에서 보이는 위치에 있다', async ({ page }) => {
    await open(
      page,
      { width: 767, height: 800 },
      { state: 'collapsed', path: '/admin/settings/security' },
    );
    const current = adminNav(page).locator('[aria-current="page"]');

    await expect(current).toBeInViewport();
  });
});

test.describe('세로가 짧은 화면', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  for (const state of STATES) {
    test(`1024x500 ${state}: 스크롤하면 메뉴 10개 모두에 닿고 마지막 링크를 눌러 이동할 수 있다`, async ({
      page,
    }) => {
      await open(page, { width: 1024, height: 500 }, { state: state });
      const links = adminSidebar(page).getByRole('link');
      // 로고 링크 하나 + 메뉴 10개.
      await expect(links).toHaveCount(ADMIN_MENU_LINK_HREFS.length + 1);

      const last =
        state === 'collapsed'
          ? collapsedMenuLink(page, '설정', '보안 설정')
          : adminNav(page).getByRole('link', { name: '보안 설정', exact: true });
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      await last.click();

      await expect(page).toHaveURL(/\/admin\/settings\/security$/);
    });
  }
});

test.describe('긴 이름·로그아웃 실패 안내', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  for (const [width, state] of [
    [1024, 'expanded'],
    [1024, 'collapsed'],
    [768, 'expanded'],
    [375, 'expanded'],
    [320, 'expanded'],
  ] as const) {
    test(`${width}px ${state}: 39자 GitHub 이름과 로그아웃 실패 안내가 함께 있어도 위쪽 줄·판이 넘치지 않고 로그아웃 버튼이 화면 안이다`, async ({
      page,
    }) => {
      await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 500, body: '{}' }));
      await open(page, { width: width, height: 800 }, { state: state });
      // 서버에서 그려진 이름 글자를 가장 긴 이름으로 바꿔 배치만 본다.
      await header(page)
        .locator('span.text-b5-medium')
        .evaluate((element, value) => {
          element.textContent = value;
        }, LONG_LOGIN);
      const logout = header(page).getByRole('button', { name: '로그아웃', exact: true });

      await logout.click();
      await expect(header(page).getByRole('alert')).toBeVisible();

      expect(await noHorizontalOverflow(page)).toBe(true);
      const box = (await logout.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      const panel = (await header(page).boundingBox())!;
      const body = (await main(page).boundingBox())!;
      // 위쪽 줄이 길어져도 본문 판은 그 바로 아래에서 이어진다(겹치지 않는다).
      expect(body.y).toBeGreaterThanOrEqual(panel.y + panel.height - 1);
      if (width >= 768) {
        expect(Math.abs(body.x - panel.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(body.width - panel.width)).toBeLessThanOrEqual(1);
      }
    });
  }
});

test.describe('캐시 갱신 실패 배너', () => {
  let sid = '';
  test.beforeEach(async ({ context, baseURL }) => {
    sid = randomUUID();
    const token = signAccessJwt(accessClaims({ sid }), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
    await context.addCookies([
      { name: ACCESS_COOKIE, value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
    ]);
  });
  test.afterEach(async ({ request }) => {
    await request.delete(`${FIXTURE_API_ORIGIN}${ADMIN_REVALIDATE_SEED_PATH}?sid=${sid}`);
  });

  for (const [width, state] of [
    [1280, 'expanded'],
    [1280, 'collapsed'],
    [375, 'expanded'],
  ] as const) {
    test(`${width}px ${state}: 배너가 본문 판 안에 보이고 판 밖으로 넘치지 않는다`, async ({
      page,
      request,
    }) => {
      const seeded = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_REVALIDATE_SEED_PATH}`, {
        data: { sid, count: 2 },
      });
      expect(seeded.status()).toBe(201);

      await open(page, { width: width, height: 800 }, { state: state });

      const banner = main(page).getByRole('status').filter({ hasText: '캐시 갱신 실패 2건' });
      await expect(banner).toBeVisible();
      const box = (await banner.boundingBox())!;
      const panel = (await main(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(panel.x);
      expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width + 1);
      expect(await noHorizontalOverflow(page)).toBe(true);
    });
  }
});

test.describe('건너뛰기 링크와 확대', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signIn(context, baseURL!);
  });

  for (const state of STATES) {
    test(`${state} 저장: 건너뛰기 링크가 Tab으로 보이고 Enter로 본문으로 이동한다`, async ({
      page,
    }) => {
      await open(page, { width: 1280, height: 900 }, { state: state });

      await page.keyboard.press('Tab');
      const skip = page.getByRole('link', { name: '본문으로 건너뛰기' });
      await expect(skip).toBeFocused();
      await expect(skip).toBeInViewport();
      await page.keyboard.press('Enter');

      await expect(page).toHaveURL(/#main$/);
    });

    test(`640px(200% 확대 폭) ${state}: 넘침이 없고 메뉴 10개·현재 위치 글자 규칙이 가로 메뉴 그대로다`, async ({
      page,
    }) => {
      await open(page, { width: 640, height: 800 }, { state: state });

      expect(await noHorizontalOverflow(page)).toBe(true);
      await expect(sidebarToggle(page, true)).toHaveCount(0);
      await expect(sidebarToggle(page, false)).toHaveCount(0);
      for (const group of ADMIN_MENU_GROUP_NAMES) {
        await expect(adminNav(page).getByRole('list', { name: group, exact: true })).toHaveCount(1);
      }
    });
  }

  test('닫힘의 너비 68은 640 폭에서 적용되지 않는다(가로 메뉴는 전체 폭)', async ({ page }) => {
    await open(page, { width: 640, height: 800 }, { state: 'collapsed' });

    const width = (await adminSidebar(page).boundingBox())!.width;

    expect(width).toBeGreaterThan(SIDEBAR_CLOSED_WIDTH);
    expect(Math.round(width)).toBe(640);
  });
});
