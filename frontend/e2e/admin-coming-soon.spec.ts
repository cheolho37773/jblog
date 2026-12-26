import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { freezeColorTransitions, pinTheme, THEMES } from './helpers/theme';

// M4-08a ① 선작성: 준비 중 화면 3개 /admin/projects·/admin/experiences·/admin/profile (지시서 동작 규약 3, prod 프로젝트, 픽스처 API).
// h1(프로젝트·경력·프로필) + "준비 중입니다."가 보호 레이아웃(관리자 메뉴·머리글) 안에 있고, 이 화면만의 API 요청은 없다.
// 로그인하지 않으면 로그인 화면으로 간다. axe serious·critical 0(Light·Dark), 375~1920에서 가로 넘침 없음.

const BLOCKING_IMPACTS = ['serious', 'critical'];
const WIDTHS = [375, 768, 1024, 1440, 1920];
const SCREENS = [
  { path: '/admin/projects', title: '프로젝트', api: '/api/admin/projects' },
  { path: '/admin/experiences', title: '경력', api: '/api/admin/experiences' },
  { path: '/admin/profile', title: '프로필', api: '/api/admin/profile' },
] as const;
const COMING_SOON = '준비 중입니다.';

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

/** 이 화면만의 API(해당 경로 + 기술스택)를 부르면 기록한다. 보호 레이아웃이 부르는 공통 요청은 세지 않는다. */
function watchOwnApi(page: Page, ownPaths: string[]) {
  const seen: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (ownPaths.some((own) => pathname.startsWith(own)))
      seen.push(`${request.method()} ${pathname}`);
  });
  return seen;
}

for (const screen of SCREENS) {
  test.describe(`${screen.title} 준비 중 화면`, () => {
    test(`h1 "${screen.title}"와 "${COMING_SOON}"가 관리자 메뉴·머리글과 함께 보이고 현재 메뉴가 표시된다`, async ({
      page,
    }) => {
      await page.goto(screen.path);

      await expect(page.getByRole('heading', { level: 1, name: screen.title })).toBeVisible();
      await expect(page.getByRole('main').getByText(COMING_SOON)).toBeVisible();
      const menu = page.getByRole('navigation', { name: '관리자 메뉴' });
      await expect(menu.getByRole('link', { name: screen.title, exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(
        page.getByRole('banner').getByRole('button', { name: '로그아웃' }),
      ).toBeVisible();
    });

    test('이 화면만의 관리자 API 요청이 나가지 않는다', async ({ page }) => {
      const seen = watchOwnApi(page, [screen.api, '/api/admin/tech-stacks']);

      await page.goto(screen.path);
      await expect(page.getByText(COMING_SOON)).toBeVisible();
      await page.waitForLoadState('networkidle');

      expect(seen).toEqual([]);
    });

    test('로그인하지 않으면 로그인 화면으로 간다', async ({ browser }) => {
      const anonymous = await browser.newContext();
      const page = await anonymous.newPage();

      await page.goto(screen.path);

      await page.waitForURL((url) => url.pathname === '/admin/login');
      await expect(page.getByRole('heading', { level: 1, name: '관리자 로그인' })).toBeVisible();
      await anonymous.close();
    });

    for (const theme of THEMES) {
      test(`axe(${theme}): serious·critical 위반 0`, async ({ page }) => {
        await pinTheme(page, theme);
        await freezeColorTransitions(page);
        await page.goto(screen.path);
        await expect(page.getByText(COMING_SOON)).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

        const { violations } = await new AxeBuilder({ page }).analyze();

        expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
      });
    }

    for (const width of WIDTHS) {
      test(`${width}px: 페이지가 가로로 넘치지 않는다`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(screen.path);
        await expect(page.getByText(COMING_SOON)).toBeVisible();

        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));

        expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
      });
    }
  });
}
