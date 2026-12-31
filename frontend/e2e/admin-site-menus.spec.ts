import AxeBuilder from '@axe-core/playwright';
import { ADMIN_MENU_LINK_LABELS, clickMenu } from './helpers/admin-nav';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import {
  ALL_ON_SITE_MENUS,
  errorBody,
  FIXED_SITE_MENUS,
  mockSiteMenuApi,
  SITE_MENUS_API,
  type MockSiteMenu,
} from './helpers/site-menus-mock';
import { FIXTURE_API_ORIGIN } from './helpers/post';
import { mockSiteSettingsApi } from './helpers/site-settings-mock';

// M3-20 ① 선작성: 관리자 메뉴 설정 화면 /admin/settings/menus (prod 프로젝트, 픽스처 API) + 공개 픽스처 기본(모두 켜짐).
// 모든 관리자 테스트는 page.route(helpers/site-menus-mock.ts)로 /api/admin/site-menus**를 흉내 내므로 서버 메모리를 공유하지 않고 병렬로 돌려도 안전하다.
// 공개 화면은 서버가 조회해 page.route가 닿지 않는다. 숨김·실패는 단위 테스트와 풀스택 E2E가 맡고, 여기서는 "모두 켜짐"만 본다.

const MENUS_UI_PATH = '/admin/settings/menus';
const CSRF_VALUE = 'jblog';
const BLOCKING_IMPACTS = ['serious', 'critical'];
const PUBLIC_LABELS = ['Home', 'Blog', 'Projects', 'About', 'Contact'];

const TEXT = {
  loadFailed: '메뉴 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  changeFailed: '메뉴 설정을 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  homeHelp: 'Home을 꺼도 로고를 누르면 홈으로 갑니다.',
  description:
    '끈 메뉴는 공개 사이트의 상단 메뉴·모바일 메뉴·Footer Quick Link에서만 빠집니다. 페이지는 주소로 계속 열립니다.',
  shown: (label: string) => `${label} 메뉴를 공개 메뉴에 표시합니다.`,
  hidden: (label: string) => `${label} 메뉴를 공개 메뉴에서 숨겼습니다.`,
} as const;

test.beforeEach(async ({ context, baseURL, page }) => {
  await signIn(context, baseURL!);
  // M4-T3: 같은 화면의 공개 화면 테마 칸은 이 파일의 관심 밖이다. 조회가 픽스처 서버로 가 실패 안내(alert)를 만들지 않게 고정한다.
  await mockSiteSettingsApi(page, 'SYSTEM');
});

const toggle = (page: Page, label: string) => page.getByRole('switch', { name: `${label} 표시` });
const polite = (page: Page) => page.locator('[aria-live="polite"]');

async function openMenus(page: Page, initial: readonly MockSiteMenu[] = FIXED_SITE_MENUS) {
  const api = await mockSiteMenuApi(page, initial);
  await page.goto(MENUS_UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '메뉴 설정' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(5);
  return api;
}

test.describe('관리자 메뉴·화면 구성', () => {
  test('관리자 메뉴는 그룹 5개·링크 10개(글 → 카테고리 → 프로젝트 → 기술스택 → 프로필 → 경력 → 기술스택 → 미디어 → 메뉴 설정 → 보안 설정)이고 "메뉴 설정"(설정 그룹)으로 /admin/settings/menus에 간다', async ({
    page,
  }) => {
    await mockSiteMenuApi(page, FIXED_SITE_MENUS);
    await page.goto('/admin/posts');
    const menu = page.getByRole('navigation', { name: '관리자 메뉴' });
    await expect(menu.getByRole('link', { includeHidden: true })).toHaveText([
      ...ADMIN_MENU_LINK_LABELS,
    ]);

    await clickMenu(page, '설정', '메뉴 설정');

    await page.waitForURL((url) => url.pathname === MENUS_UI_PATH);
    await expect(page.getByRole('heading', { level: 1, name: '메뉴 설정' })).toBeVisible();
    await expect(menu.getByRole('link', { name: '메뉴 설정' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(menu.getByRole('link', { name: '보안 설정' })).not.toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('h1·설명 문단·5행(Home·Blog·Projects·About·Contact)과 주소가 보이고 스위치 5개가 서버 값대로다', async ({
    page,
  }) => {
    await openMenus(page);

    await expect(page.getByText(TEXT.description)).toBeVisible();
    // M4-U9a 규약 2·4: h1과 안내는 페이지가, "공개 메뉴"는 카드 제목 h2다.
    await expect(page.getByText('바꾸면 공개 사이트에 바로 반영됩니다.')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: '공개 메뉴' })).toBeVisible();
    const rows = page.getByRole('main').getByRole('list').getByRole('listitem');
    await expect(rows).toHaveCount(5);
    const hrefs = ['/', '/blog', '/projects', '/about', '/about#contact'];
    for (const [index, label] of PUBLIC_LABELS.entries()) {
      await expect(rows.nth(index)).toContainText(label);
      await expect(rows.nth(index).getByText(hrefs[index]!, { exact: true })).toBeVisible();
    }
    const expected = {
      Home: 'true',
      Blog: 'true',
      Projects: 'false',
      About: 'true',
      Contact: 'false',
    };
    for (const [label, value] of Object.entries(expected)) {
      await expect(toggle(page, label)).toHaveAttribute('aria-checked', value);
    }
  });

  test('Home 행에 도움말이 보이고 Home 스위치의 aria-describedby로 이어진다', async ({ page }) => {
    await openMenus(page);

    await expect(page.getByText(TEXT.homeHelp)).toBeVisible();
    const describedBy = await toggle(page, 'Home').getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    await expect(page.locator(`[id="${describedBy!.split(' ')[0]!}"]`)).toHaveText(TEXT.homeHelp);
  });

  test('목록 조회 실패는 role="alert" 문구를 보이고 목록은 그리지 않는다', async ({ page }) => {
    await mockSiteMenuApi(page, FIXED_SITE_MENUS, (call) =>
      call.method === 'GET' ? { status: 500, body: errorBody(500, 'INTERNAL_ERROR') } : undefined,
    );
    await page.goto(MENUS_UI_PATH);

    await expect(page.getByRole('alert').filter({ hasText: TEXT.loadFailed })).toBeVisible();
    await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(0);
  });
});

test.describe('스위치 변경', () => {
  test('Blog 끄기: 확인창 없이 PATCH /BLOG {isActive:false}가 CSRF 헤더와 함께 나가고 안내와 스위치가 바뀐다', async ({
    page,
  }) => {
    const api = await openMenus(page);

    await toggle(page, 'Blog').click();

    await expect(toggle(page, 'Blog')).toHaveAttribute('aria-checked', 'false');
    await expect(polite(page).filter({ hasText: TEXT.hidden('Blog') })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(api.changes()).toHaveLength(1);
    const [call] = api.changes();
    expect(call).toMatchObject({
      method: 'PATCH',
      path: `${SITE_MENUS_API}/BLOG`,
      body: { isActive: false },
    });
    expect(call!.headers['x-requested-with']).toBe(CSRF_VALUE);
  });

  test('Home 끄기·켜기: PATCH /HOME으로 반대 값을 보내고 안내가 따라 바뀐다', async ({ page }) => {
    const api = await openMenus(page);

    await toggle(page, 'Home').click();
    await expect(toggle(page, 'Home')).toHaveAttribute('aria-checked', 'false');
    await expect(polite(page).filter({ hasText: TEXT.hidden('Home') })).toBeVisible();
    await toggle(page, 'Home').click();
    await expect(toggle(page, 'Home')).toHaveAttribute('aria-checked', 'true');
    await expect(polite(page).filter({ hasText: TEXT.shown('Home') })).toBeVisible();

    expect(api.changes().map((call) => [call.path, call.body])).toEqual([
      [`${SITE_MENUS_API}/HOME`, { isActive: false }],
      [`${SITE_MENUS_API}/HOME`, { isActive: true }],
    ]);
  });

  test('Projects 켜기: {isActive:true}를 보내고 "표시합니다" 안내를 보인다', async ({ page }) => {
    const api = await openMenus(page);

    await toggle(page, 'Projects').click();

    await expect(toggle(page, 'Projects')).toHaveAttribute('aria-checked', 'true');
    await expect(polite(page).filter({ hasText: TEXT.shown('Projects') })).toBeVisible();
    expect(api.changes()[0]).toMatchObject({
      path: `${SITE_MENUS_API}/PROJECTS`,
      body: { isActive: true },
    });
  });

  test('다음 스위치를 누르면 이전 안내는 지워지고 새 안내로 바뀐다', async ({ page }) => {
    await openMenus(page);

    await toggle(page, 'Blog').click();
    await expect(polite(page).filter({ hasText: TEXT.hidden('Blog') })).toBeVisible();
    await toggle(page, 'About').click();

    await expect(polite(page).filter({ hasText: TEXT.hidden('About') })).toBeVisible();
    await expect(polite(page).filter({ hasText: TEXT.hidden('Blog') })).toHaveCount(0);
  });

  test('요청 중에는 그 스위치만 disabled이고 응답 뒤에 값이 바뀐다(낙관적 반영 없음)', async ({
    page,
  }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockSiteMenuApi(page, FIXED_SITE_MENUS);
    // 흉내 서버보다 나중에 등록한 route가 먼저 불리므로, PATCH만 붙잡았다가 fallback으로 넘긴다.
    await page.route(`**${SITE_MENUS_API}/BLOG`, async (route) => {
      await gate;
      await route.fallback();
    });
    await page.goto(MENUS_UI_PATH);
    await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(5);

    await toggle(page, 'Blog').click();

    await expect(toggle(page, 'Blog')).toBeDisabled();
    await expect(toggle(page, 'Blog')).toHaveAttribute('aria-checked', 'true');
    await expect(toggle(page, 'About')).toBeEnabled();
    release();
    await expect(toggle(page, 'Blog')).toHaveAttribute('aria-checked', 'false');
    await expect(toggle(page, 'Blog')).toBeEnabled();
  });

  for (const [status, code] of [
    [404, 'SITE_MENU_NOT_FOUND'],
    [400, 'VALIDATION_FAILED'],
    [500, 'INTERNAL_ERROR'],
  ] as const) {
    test(`변경이 ${status}로 실패하면 스위치는 원래 값이고 role="alert" 안내를 보인다`, async ({
      page,
    }) => {
      await mockSiteMenuApi(page, FIXED_SITE_MENUS, (call) =>
        call.method === 'PATCH' ? { status, body: errorBody(status, code) } : undefined,
      );
      await page.goto(MENUS_UI_PATH);
      await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(5);

      await toggle(page, 'Blog').click();

      await expect(page.getByRole('alert').filter({ hasText: TEXT.changeFailed })).toBeVisible();
      await expect(toggle(page, 'Blog')).toHaveAttribute('aria-checked', 'true');
      await expect(toggle(page, 'Blog')).toBeEnabled();
    });
  }
});

test.describe('접근성', () => {
  test('메뉴 설정 화면(스위치 켜짐·꺼짐 섞임)에서 serious·critical 위반이 없다', async ({
    page,
  }) => {
    await openMenus(page);

    const { violations } = await new AxeBuilder({ page }).analyze();

    expect(
      violations.filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? '')),
    ).toEqual([]);
  });
});

test.describe('공개 픽스처 기본(모두 켜짐, 규약 14)', () => {
  test('픽스처 서버의 GET /api/site-menus는 5개를 이 순서로 모두 켜서 준다', async ({
    request,
  }) => {
    const response = await request.get(`${FIXTURE_API_ORIGIN}/api/site-menus`);

    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual(
      ALL_ON_SITE_MENUS.map(({ key }) => ({ key, isActive: true })),
    );
  });

  test('공개 홈의 상단 메뉴·Footer Quick Link는 5개 메뉴와 RSS를 모두 보인다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    const nav = page.getByRole('navigation', { name: '주요 메뉴' });
    await expect(nav.getByRole('link')).toHaveText(PUBLIC_LABELS);
    const quick = page
      .getByRole('contentinfo')
      .getByRole('heading', { name: 'Quick Link' })
      .locator('..');
    await expect(quick.getByRole('link')).toHaveText([...PUBLIC_LABELS, 'RSS']);
    await expect(page.getByRole('banner').getByRole('link', { name: 'jblog 홈' })).toHaveAttribute(
      'href',
      '/',
    );
  });
});
