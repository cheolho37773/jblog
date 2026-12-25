import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M3-20 ① 선작성: 메뉴 설정 화면과 공개 메뉴 반영을 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다 (지시서 HTTP(풀스택 E2E) ①②).
// ① 관리자 화면에서 Home·Blog·Contact를 끄면 공개 `/`의 데스크톱 Navbar·모바일 메뉴(375px)·Footer Quick Link에서 빠지고
//    (Projects·About·RSS는 남고, 로고는 `/` 링크), 끈 메뉴의 페이지(/blog)는 그대로 열리며 그 페이지의 메뉴에도 없다. 다시 켜면 돌아온다.
// ② 다섯 개를 모두 끄면 Navbar·모바일 메뉴에 메뉴 링크가 없고(로고는 남음) Footer Quick Link에는 RSS만 남으며 페이지는 정상이다. 모두 다시 켠다.
//
// 메뉴 상태는 백엔드 전역이다. 이 파일은 serial이고(fullstack 프로젝트도 worker 1개·직렬이라 다른 파일과 겹치지 않는다),
// 다른 풀스택 파일에는 공개 메뉴 목록을 단언하는 테스트가 없다(Navbar 링크는 관리자 메뉴 "글"만 본다). 그래도 모든 테스트는
// 끝에(실패해도 afterEach) 다섯 개를 모두 켠 상태로 되돌리고 캐시 갱신까지 처리한다. 시작에는 reset(site_menus도 비운다 → 모두 켜짐)을 한다.
// 공개 확인은 jobs/run으로 캐시 갱신 이벤트를 처리한 뒤 폴링한다(M3-11·13a·18과 같은 방식).
// /about은 아직 페이지가 없어(M4) 404일 수 있다. "끈 메뉴의 페이지를 막지 않는다"는 켜져 있을 때와 같은 상태 코드인지로 확인한다.

test.describe.configure({ mode: 'serial' });

const MENUS_UI_PATH = '/admin/settings/menus';
const API_ADMIN_SITE_MENUS = '/api/admin/site-menus';
const OK = 200;
const FLOW_TIMEOUT_MS = 15_000;
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 375, height: 800 };
const KEYS = ['HOME', 'BLOG', 'PROJECTS', 'ABOUT', 'CONTACT'] as const;
const ALL_LABELS = ['Home', 'Blog', 'Projects', 'About', 'Contact'];

interface PublicMenus {
  desktop: string[];
  mobile: string[];
  footer: string[];
  logoHref: string | null;
}

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

// 메뉴 상태는 전역이라 어떤 결과로 끝나든 모두 켠 상태로 되돌린다.
test.afterEach(async ({ request, context }) => {
  for (const key of KEYS) {
    const response = await context.request.patch(`${API_ADMIN_SITE_MENUS}/${key}`, {
      headers: CSRF_HEADERS,
      data: { isActive: true },
    });
    expect(response.status(), `${key} 다시 켜기`).toBe(OK);
  }
  await runBackendJobs(request);
});

// ---------- 화면 도구 ----------

const toggle = (page: Page, label: string) => page.getByRole('switch', { name: `${label} 표시` });

async function openMenuSettings(page: Page) {
  await page.setViewportSize(DESKTOP);
  await page.goto(MENUS_UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '메뉴 설정' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(5, {
    timeout: FLOW_TIMEOUT_MS,
  });
}

async function setMenusOnScreen(page: Page, labels: string[], active: boolean) {
  await openMenuSettings(page);
  for (const label of labels) {
    await expect(toggle(page, label)).toHaveAttribute('aria-checked', String(!active));
    await toggle(page, label).click();
    await expect(toggle(page, label)).toHaveAttribute('aria-checked', String(active), {
      timeout: FLOW_TIMEOUT_MS,
    });
    await expect(toggle(page, label)).toBeEnabled();
  }
}

async function adminStates(api: APIRequestContext): Promise<Record<string, boolean>> {
  const response = await api.get(API_ADMIN_SITE_MENUS);
  expect(response.status(), '관리자 메뉴 목록').toBe(OK);
  const items = (await response.json()) as { key: string; isActive: boolean }[];
  return Object.fromEntries(items.map((item) => [item.key, item.isActive]));
}

// ---------- 공개 화면 ----------

const quickLinks = (page: Page) =>
  page.getByRole('contentinfo').getByRole('heading', { name: 'Quick Link' }).locator('..');

async function readPublicMenus(page: Page, path = '/'): Promise<PublicMenus> {
  await page.setViewportSize(DESKTOP);
  await page.goto(path);
  const desktop = await page
    .getByRole('navigation', { name: '주요 메뉴' })
    .getByRole('link')
    .allTextContents();
  const footer = await quickLinks(page).getByRole('link').allTextContents();
  const logoHref = await page
    .getByRole('banner')
    .getByRole('link', { name: 'jblog 홈' })
    .getAttribute('href');

  await page.setViewportSize(MOBILE);
  await page.getByRole('banner').getByRole('button', { name: '메뉴 열기' }).click();
  const dialog = page.getByRole('dialog', { name: '메뉴' });
  await expect(dialog).toBeVisible();
  const mobile = await dialog.getByRole('link').allTextContents();
  return { desktop, mobile, footer, logoHref };
}

const expectedPublic = (labels: string[]): PublicMenus => ({
  desktop: labels,
  mobile: labels,
  footer: [...labels, 'RSS'],
  logoHref: '/',
});

async function expectPublicMenus(
  { page, request }: { page: Page; request: APIRequestContext },
  labels: string[],
  path = '/',
) {
  await runBackendJobs(request);
  await expect
    .poll(() => readPublicMenus(page, path), {
      timeout: REFLECT_TIMEOUT_MS,
      intervals: POLL_INTERVALS_MS,
      message: `공개 ${path} 메뉴 = ${labels.join('·') || '(없음)'}`,
    })
    .toEqual(expectedPublic(labels));
}

// 데스크톱 Navbar 안 조작 요소(검색·테마)의 오른쪽 끝. 메뉴 개수와 상관없이 컨테이너 오른쪽 끝에 붙어 있어야 한다(Codex r1).
const NAVBAR_RIGHT_TOLERANCE_PX = 2;
const LAPTOP = { width: 1280, height: 800 };

async function navbarRightEdges(page: Page) {
  await page.setViewportSize(LAPTOP);
  await page.goto('/');
  const header = page.getByRole('banner');
  const container = await header.locator('> div').first().boundingBox();
  const boxes = await Promise.all(
    (await header.locator('input, button').all()).map((control) => control.boundingBox()),
  );
  const rights = boxes.flatMap((box) => (box ? [box.x + box.width] : []));
  expect(container, 'Navbar 컨테이너').not.toBeNull();
  expect(rights.length, '보이는 검색·테마 요소').toBeGreaterThan(0);
  return { container: container!.x + container!.width, controls: Math.max(...rights) };
}

const statusOf = async (request: APIRequestContext, path: string) =>
  (await request.get(path)).status();

// ---------- 시나리오 ----------

test('① Home·Blog·Contact를 끄면 공개 Navbar·모바일 메뉴·Footer에서 빠지고 로고·페이지는 그대로이며, 다시 켜면 돌아온다', async ({
  page,
  request,
  context,
}) => {
  const initialAbout = await statusOf(request, '/about');
  await expectPublicMenus({ page, request }, ALL_LABELS);

  await setMenusOnScreen(page, ['Home', 'Blog', 'Contact'], false);

  expect(await adminStates(context.request)).toEqual({
    HOME: false,
    BLOG: false,
    PROJECTS: true,
    ABOUT: true,
    CONTACT: false,
  });
  await expectPublicMenus({ page, request }, ['Projects', 'About']);
  // 끈 메뉴의 페이지는 그대로 열리고, 그 페이지의 메뉴에도 나타나지 않는다.
  expect(await statusOf(request, '/blog')).toBe(OK);
  expect(await statusOf(request, '/about')).toBe(initialAbout);
  await expectPublicMenus({ page, request }, ['Projects', 'About'], '/blog');
  await expectPublicMenus({ page, request }, ['Projects', 'About'], '/about');

  await setMenusOnScreen(page, ['Home', 'Blog', 'Contact'], true);

  await expectPublicMenus({ page, request }, ALL_LABELS);
});

test('② 다섯 개를 모두 끄면 Navbar·모바일 메뉴에 메뉴 링크가 없고 Footer에는 RSS만 남으며, 로고·페이지는 정상이다', async ({
  page,
  request,
  context,
}) => {
  const withMenus = await navbarRightEdges(page);
  await setMenusOnScreen(page, ALL_LABELS, false);

  expect(Object.values(await adminStates(context.request))).toEqual([
    false,
    false,
    false,
    false,
    false,
  ]);
  await expectPublicMenus({ page, request }, []);
  // 메뉴가 빈 공개 화면(빈 nav·빈 목록이 없어야 한다)도 접근성 위반이 없다.
  await page.setViewportSize(DESKTOP);
  await page.goto('/');
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.map((violation) => violation.id)).toEqual([]);
  expect(await statusOf(request, '/')).toBe(OK);
  expect(await statusOf(request, '/blog')).toBe(OK);
  // 메뉴가 없어도 검색·테마 묶음은 메뉴가 있을 때와 같은 오른쪽 끝에 있다(가운데 열로 밀리지 않는다).
  const withoutMenus = await navbarRightEdges(page);
  expect(withoutMenus.controls).toBeGreaterThan(
    withoutMenus.container / 2 + NAVBAR_RIGHT_TOLERANCE_PX,
  );
  expect(Math.abs(withoutMenus.controls - withMenus.controls)).toBeLessThanOrEqual(
    NAVBAR_RIGHT_TOLERANCE_PX,
  );
  // 로고는 메뉴와 상관없이 홈 링크이고, 눌러 홈으로 간다.
  await page.setViewportSize(DESKTOP);
  await page.goto('/blog');
  await page.getByRole('banner').getByRole('link', { name: 'jblog 홈' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  await setMenusOnScreen(page, ALL_LABELS, true);

  await expectPublicMenus({ page, request }, ALL_LABELS);
});
