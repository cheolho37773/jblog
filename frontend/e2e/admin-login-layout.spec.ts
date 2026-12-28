import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { collectFindings, fontTokenDeclarations, paletteOf } from './helpers/rules';
import {
  freezeColorTransitions,
  pinTheme,
  THEMES,
  waitForFonts,
  type Theme,
} from './helpers/theme';

// M4-U2 ① 선작성: 관리자 로그인 화면 좌우 분할의 배치 (지시서 "배치 규약" 1·2·3·5·7·8·9). prod 프로젝트, 픽스처 API.
// 인증 흐름은 admin-auth.spec.ts, 색·폰트 규칙과 기본 axe는 admin-rule-compliance·admin-axe가 이미 본다(버튼 상태).
// 여기서는 새 배치와 그 상태별 자리, 두 테마에서 왼쪽 면이 같은 모양인지, 오류 상태의 규칙·axe를 본다.
// 스크린샷 비교는 하지 않는다(시각 회귀는 CI 기준 이미지가 맡는다).

const LOGIN_PATH = '/admin/login';
const REFRESH_URL = '**/api/auth/refresh';
const GITHUB_URL = '**/api/auth/github';
const ADMIN_ROOT_PATH = '/admin';
const GITHUB_LINK_NAME = 'GitHub로 로그인';
const CHECKING_TEXT = '로그인 상태를 확인하고 있습니다…';
const REDIRECTING_TEXT = '로그인되어 있습니다. 이동하고 있습니다…';
const NO_CONTENT = 204;

const TABLET_WIDTH = 768;
const BRAND_WIDTH_RATIO = 0.46;
const BRAND_WIDTH_TOLERANCE = 0.01;
const STACKED_BRAND_HEIGHT = 260;
const WIDE_BRAND_PADDING = 44;
const NARROW_BRAND_PADDING = 24;
const LOGO_SIZE = 40;
const FORM_CONTENT_MAX_WIDTH = 380;
const BUTTON_HEIGHT = 54;
const BUTTON_RADIUS = '12px';
const ALERT_RADIUS = '8px';
const TITLE_FONT_SIZE = '30px';
const LOGO_TEXT_FONT_SIZE = '28px';
const TAGLINE_FONT_SIZE = '32px';
const TAGLINE_LINE_HEIGHT = 42;
const TAGLINE_LINES = 2;
const DECORATION_WIDTH_RATIO = 0.78;
const DECORATION_RIGHT_OVERHANG_RATIO = 0.04;
const DECORATION_BOTTOM_OVERHANG_RATIO = 0.08;
const DECORATION_RATIO_TOLERANCE = 0.015;
// 반올림·서브픽셀 차이를 받아들이는 픽셀 오차.
const PX = 1.5;

// 토큰 값(globals.css): login-panel #181a2a, login-mark #2a2d45, on-primary(라이트·다크 모두 #fff), 오류 토큰.
const LOGIN_PANEL_RGB = 'rgb(24, 26, 42)';
const DARK_ADMIN_CANVAS_RGB = 'rgb(18, 20, 31)'; // --admin-canvas 다크 값
const LOGIN_MARK_RGB = 'rgb(42, 45, 69)';
const ON_PRIMARY_RGB = 'rgb(255, 255, 255)';
const ERROR_COLORS: Record<Theme, { background: string; text: string }> = {
  light: { background: 'rgb(253, 232, 232)', text: 'rgb(163, 22, 22)' },
  dark: { background: 'rgb(64, 34, 42)', text: 'rgb(255, 170, 170)' },
};

const WIDE_VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: TABLET_WIDTH, height: 1024 },
] as const;
const NARROW_VIEWPORTS = [
  { width: 375, height: 800 },
  { width: 320, height: 640 },
] as const;
const ALL_VIEWPORTS = [...WIDE_VIEWPORTS, ...NARROW_VIEWPORTS];
const SHORT_VIEWPORTS = [
  { width: 1024, height: 500 },
  { width: 320, height: 480 },
] as const;
const AXE_SIZES = [
  { width: 1440, height: 900 },
  { width: 375, height: 800 },
] as const;
const BLOCKING_IMPACTS = ['serious', 'critical'];

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const right = (rect: Rect) => rect.x + rect.width;
const bottom = (rect: Rect) => rect.y + rect.height;
const sizeLabel = (size: { width: number; height: number }) => `${size.width}×${size.height}`;

async function rectOf(locator: Locator): Promise<Rect> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('요소가 화면에 그려지지 않았다');
  return box;
}

function styleOf(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
}

/** 색 전환(200ms) 중간값을 읽지 않게 전환을 끄고, 글꼴이 로드된 뒤의 배치를 읽는다. */
async function openLogin(page: Page, size: { width: number; height: number }, query = '') {
  await freezeColorTransitions(page);
  await page.setViewportSize(size);
  await page.goto(`${LOGIN_PATH}${query}`);
  await expect(page.getByRole('heading', { level: 1, name: '관리자 로그인' })).toBeVisible();
  await waitForFonts(page);
}

async function openSignedOutLogin(page: Page, size: { width: number; height: number }) {
  await openLogin(page, size);
  await expect(page.getByRole('link', { name: GITHUB_LINK_NAME })).toBeVisible();
}

const brandOf = (page: Page) => page.getByTestId('login-brand');
const formOf = (page: Page) => page.getByTestId('login-form');
const buttonOf = (page: Page) => page.getByRole('link', { name: GITHUB_LINK_NAME });
const liveOf = (page: Page) => page.locator('[aria-live="polite"]');

/** 로그인 칸 안에서 로그인 상태 확인이 끝난 뒤의 오류 상자 */
const alertOf = (page: Page) => formOf(page).getByRole('alert');

interface Appearance {
  brand: string;
  logoFill: string;
  form: string;
  logoText: string;
}

/** 새 컨텍스트로 테마를 고정해 연다. 같은 테스트에서 두 테마를 비교할 때 쓴다. */
async function openInTheme(browser: Browser, baseURL: string, theme: Theme) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await pinTheme(page, theme);
  await openSignedOutLogin(page, WIDE_VIEWPORTS[0]);
  return { page, close: () => context.close() };
}

test.describe('규약 1: 768 이상은 좌우로 나란하다', () => {
  for (const size of WIDE_VIEWPORTS) {
    test(`${sizeLabel(size)}: 왼쪽 면은 전체 폭의 46%이고 두 면이 화면 높이 이상으로 나란하다`, async ({
      page,
    }) => {
      await openSignedOutLogin(page, size);

      const brand = await rectOf(brandOf(page));
      const form = await rectOf(formOf(page));
      expect(brand.x).toBeLessThanOrEqual(PX);
      expect(brand.width / size.width).toBeGreaterThan(BRAND_WIDTH_RATIO - BRAND_WIDTH_TOLERANCE);
      expect(brand.width / size.width).toBeLessThan(BRAND_WIDTH_RATIO + BRAND_WIDTH_TOLERANCE);
      expect(form.x).toBeGreaterThanOrEqual(right(brand) - PX);
      expect(right(form)).toBeGreaterThanOrEqual(size.width - PX);
      expect(Math.abs(brand.y - form.y)).toBeLessThanOrEqual(PX);
      expect(brand.height).toBeGreaterThanOrEqual(size.height - PX);
      expect(form.height).toBeGreaterThanOrEqual(size.height - PX);
    });

    test(`${sizeLabel(size)}: 장식과 로그인 칸이 페이지 가로·세로 스크롤을 만들지 않는다`, async ({
      page,
    }) => {
      await openSignedOutLogin(page, size);

      const scroll = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      }));
      expect(scroll.width).toBeLessThanOrEqual(size.width);
      expect(scroll.height).toBeLessThanOrEqual(size.height);
    });
  }
});

test.describe('규약 2: 768 미만은 왼쪽 면이 위, 로그인 칸이 아래다', () => {
  for (const size of NARROW_VIEWPORTS) {
    test(`${sizeLabel(size)}: 왼쪽 면 높이 260이 위에 있고 로그인 칸이 그 아래이며 가로로 넘치지 않는다`, async ({
      page,
    }) => {
      await openSignedOutLogin(page, size);

      const brand = await rectOf(brandOf(page));
      const form = await rectOf(formOf(page));
      expect(brand.y).toBeLessThanOrEqual(PX);
      expect(brand.x).toBeLessThanOrEqual(PX);
      expect(Math.abs(brand.width - size.width)).toBeLessThanOrEqual(PX);
      expect(Math.abs(brand.height - STACKED_BRAND_HEIGHT)).toBeLessThanOrEqual(PX);
      expect(form.y).toBeGreaterThanOrEqual(bottom(brand) - PX);
      expect(Math.abs(form.width - size.width)).toBeLessThanOrEqual(PX);
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(size.width);
    });

    test(`${sizeLabel(size)}: 장식 때문에 가로 스크롤이 생기지 않는다`, async ({ page }) => {
      await openSignedOutLogin(page, size);

      const overflow = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth - window.innerWidth,
        body: document.body.scrollWidth - window.innerWidth,
      }));
      expect(overflow.page).toBeLessThanOrEqual(0);
      expect(overflow.body).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('규약 3: 왼쪽 면의 안쪽 여백·로고·문구', () => {
  for (const size of ALL_VIEWPORTS) {
    const padding = size.width >= TABLET_WIDTH ? WIDE_BRAND_PADDING : NARROW_BRAND_PADDING;

    test(`${sizeLabel(size)}: 안쪽 여백 ${padding}, 로고는 위·문구는 아래, 문구는 두 줄이다`, async ({
      page,
    }) => {
      await openSignedOutLogin(page, size);

      const brand = await rectOf(brandOf(page));
      const logo = await rectOf(brandOf(page).getByTestId('logo-mark'));
      const logoText = await rectOf(brandOf(page).getByText('jblog', { exact: true }));
      const tagline = await rectOf(brandOf(page).getByText(/기술\s*블로그/));
      expect(Math.abs(logo.x - brand.x - padding)).toBeLessThanOrEqual(PX);
      expect(Math.abs(logo.y - brand.y - padding)).toBeLessThanOrEqual(PX);
      expect(Math.abs(logo.width - LOGO_SIZE)).toBeLessThanOrEqual(PX);
      expect(Math.abs(bottom(tagline) - (bottom(brand) - padding))).toBeLessThanOrEqual(PX);
      expect(Math.abs(tagline.x - brand.x - padding)).toBeLessThanOrEqual(PX);
      expect(Math.abs(tagline.height - TAGLINE_LINE_HEIGHT * TAGLINE_LINES)).toBeLessThanOrEqual(
        PX,
      );
      // 로고 글자는 로고 마크 오른쪽에 같은 줄로 놓이고, 문구와 겹치지 않는다.
      expect(logoText.x).toBeGreaterThanOrEqual(right(logo) - PX);
      expect(bottom(logoText)).toBeLessThanOrEqual(tagline.y + PX);
      expect(right(tagline)).toBeLessThanOrEqual(right(brand) - padding + PX);
    });
  }

  test('왼쪽 면 배경은 login-panel, 글자는 on-primary이고 로고 글자·문구의 크기와 글꼴이 규약대로다', async ({
    page,
  }) => {
    await openSignedOutLogin(page, WIDE_VIEWPORTS[0]);

    const logoText = brandOf(page).getByText('jblog', { exact: true });
    const tagline = brandOf(page).getByText(/기술\s*블로그/);
    expect(await styleOf(brandOf(page), 'background-color')).toBe(LOGIN_PANEL_RGB);
    expect(await styleOf(logoText, 'color')).toBe(ON_PRIMARY_RGB);
    expect(await styleOf(tagline, 'color')).toBe(ON_PRIMARY_RGB);
    expect(await styleOf(logoText, 'font-size')).toBe(LOGO_TEXT_FONT_SIZE);
    expect(await styleOf(logoText, 'font-family')).toMatch(/jakarta/i);
    expect(await styleOf(tagline, 'font-size')).toBe(TAGLINE_FONT_SIZE);
  });
});

test.describe('규약 5: 배경 장식 j', () => {
  for (const size of ALL_VIEWPORTS) {
    test(`${sizeLabel(size)}: 폭은 왼쪽 면의 78%, 오른쪽·아래로 면 밖에서 잘리고 글자·로고가 위에 있다`, async ({
      page,
    }) => {
      await openSignedOutLogin(page, size);

      const brand = await rectOf(brandOf(page));
      const decoration = await rectOf(page.getByTestId('login-brand-mark'));
      expect(Math.abs(decoration.width / brand.width - DECORATION_WIDTH_RATIO)).toBeLessThan(
        DECORATION_RATIO_TOLERANCE,
      );
      const rightOverhang = right(decoration) - right(brand);
      const bottomOverhang = bottom(decoration) - bottom(brand);
      expect(Math.abs(rightOverhang / brand.width - DECORATION_RIGHT_OVERHANG_RATIO)).toBeLessThan(
        DECORATION_RATIO_TOLERANCE,
      );
      expect(bottomOverhang).toBeGreaterThan(0);
      expect(
        Math.abs(bottomOverhang / brand.height - DECORATION_BOTTOM_OVERHANG_RATIO),
      ).toBeLessThan(DECORATION_RATIO_TOLERANCE * 2);
    });

    test(`${sizeLabel(size)}: 로고 마크와 문구의 중심에서 가장 위에 보이는 것은 장식이 아니다`, async ({
      page,
    }) => {
      await openSignedOutLogin(page, size);

      const topmostIsDecoration = async (target: Locator) =>
        target.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return hit?.closest('[data-testid="login-brand-mark"]') !== null;
        });
      expect(await topmostIsDecoration(brandOf(page).getByTestId('logo-mark'))).toBe(false);
      expect(await topmostIsDecoration(brandOf(page).getByText(/기술\s*블로그/))).toBe(false);
    });
  }

  test('j는 login-mark 색이고 커서만 primary-strong 색이다', async ({ page }) => {
    await openSignedOutLogin(page, WIDE_VIEWPORTS[0]);

    const paints = await page.getByTestId('login-brand-mark').evaluate((svg) =>
      Array.from(svg.querySelectorAll('*'))
        .map((node) => getComputedStyle(node))
        .flatMap((style) => [style.fill, style.stroke])
        .filter((paint) => paint.startsWith('rgb')),
    );
    expect(paints).toContain(LOGIN_MARK_RGB);
    const others = new Set(paints.filter((paint) => paint !== LOGIN_MARK_RGB));
    expect(others.size).toBe(1);
  });
});

test.describe('규약 6·7: 오른쪽 면과 로그인 버튼', () => {
  for (const size of ALL_VIEWPORTS) {
    test(`${sizeLabel(size)}: 내용은 최대 380 폭으로 면의 가운데에 있고 버튼은 높이 54, 폭 100%이다`, async ({
      page,
    }) => {
      await openSignedOutLogin(page, size);

      const form = await rectOf(formOf(page));
      const title = await rectOf(page.getByRole('heading', { level: 1 }));
      const button = await rectOf(buttonOf(page));
      const column = await buttonOf(page).evaluate(
        (element) => element.parentElement?.getBoundingClientRect().width ?? 0,
      );
      expect(Math.abs(button.height - BUTTON_HEIGHT)).toBeLessThanOrEqual(PX);
      expect(button.width).toBeLessThanOrEqual(FORM_CONTENT_MAX_WIDTH + PX);
      expect(Math.abs(button.width - column)).toBeLessThanOrEqual(PX);
      expect(Math.abs(title.x - button.x)).toBeLessThanOrEqual(PX);
      const centerGap = button.x - form.x - (right(form) - right(button));
      expect(Math.abs(centerGap)).toBeLessThanOrEqual(PX * 2);
      // 내용이 한 덩어리로 면의 세로 가운데에 놓인다(짧은 화면은 아래 별도 검사).
      if (form.height >= size.height) {
        const topGap = title.y - form.y;
        const bottomGap = bottom(form) - bottom(button);
        expect(Math.abs(topGap - bottomGap)).toBeLessThanOrEqual(PX * 2);
      }
    });
  }

  test('1440: 버튼 폭은 380이다', async ({ page }) => {
    await openSignedOutLogin(page, WIDE_VIEWPORTS[0]);

    const button = await rectOf(buttonOf(page));
    expect(Math.abs(button.width - FORM_CONTENT_MAX_WIDTH)).toBeLessThanOrEqual(PX);
  });

  test('버튼은 rounded-lg(12), strong 바탕·bg 글자이고 제목은 30px이다', async ({ page }) => {
    await openSignedOutLogin(page, WIDE_VIEWPORTS[0]);

    expect(await styleOf(buttonOf(page), 'border-top-left-radius')).toBe(BUTTON_RADIUS);
    expect(await styleOf(buttonOf(page), 'border-bottom-right-radius')).toBe(BUTTON_RADIUS);
    const heading = page.getByRole('heading', { level: 1 });
    expect(await styleOf(buttonOf(page), 'background-color')).toBe(await styleOf(heading, 'color'));
    expect(await styleOf(heading, 'font-size')).toBe(TITLE_FONT_SIZE);
    expect(await styleOf(buttonOf(page), 'background-color')).not.toBe(
      await styleOf(buttonOf(page), 'color'),
    );
  });

  test('라이트에서 오른쪽 면은 surface 배경이고 왼쪽 면 배경과 다르다', async ({ page }) => {
    await openSignedOutLogin(page, WIDE_VIEWPORTS[0]);

    const surface = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.className = 'bg-surface';
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    });
    expect(await styleOf(formOf(page), 'background-color')).toBe(surface);
    expect(surface).not.toBe(LOGIN_PANEL_RGB);
  });
});

test.describe('두 테마에서 왼쪽 면은 같고 오른쪽 면은 테마를 따른다', () => {
  test('왼쪽 면 배경·로고 바탕(rect fill)이 라이트와 다크에서 같고 오른쪽 면 배경은 다르다', async ({
    browser,
    baseURL,
  }) => {
    const seen = {} as Record<Theme, Appearance>;
    for (const theme of THEMES) {
      const { page, close } = await openInTheme(browser, baseURL!, theme);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      seen[theme] = {
        brand: await styleOf(brandOf(page), 'background-color'),
        logoFill: await styleOf(
          brandOf(page).getByTestId('logo-mark').locator('rect').first(),
          'fill',
        ),
        form: await styleOf(formOf(page), 'background-color'),
        logoText: await styleOf(brandOf(page).getByText('jblog', { exact: true }), 'color'),
      };
      await close();
    }

    expect(seen.light.brand).toBe(LOGIN_PANEL_RGB);
    expect(seen.dark.brand).toBe(LOGIN_PANEL_RGB);
    expect(seen.light.logoFill).toBe(seen.dark.logoFill);
    expect(seen.light.logoText).toBe(seen.dark.logoText);
    expect(seen.light.form).not.toBe(seen.dark.form);
    // 다크 surface는 왼쪽 면과 같은 색이라 두 면이 구분되지 않는다. 그래서 admin-canvas를 쓴다 (UI §7.9).
    expect(seen.dark.form).toBe(DARK_ADMIN_CANVAS_RGB);
    expect(seen.dark.form).not.toBe(seen.dark.brand);
  });

  for (const theme of THEMES) {
    test(`${theme}: 왼쪽 면 로고 바탕은 다크 모양(surface-2)으로 고정된다`, async ({
      browser,
      baseURL,
    }) => {
      const { page, close } = await openInTheme(browser, baseURL!, theme);
      const darkFill = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.setAttribute('data-theme', 'dark');
        probe.className = 'bg-surface-2';
        document.body.appendChild(probe);
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      });

      const logoFill = await styleOf(
        brandOf(page).getByTestId('logo-mark').locator('rect').first(),
        'fill',
      );
      await close();
      expect(logoFill).toBe(darkFill);
    });
  }
});

test.describe('규약 8: 오류 상태', () => {
  for (const theme of THEMES) {
    test(`${theme}: ?error=not_allowed 오류 상자가 버튼 위에 있고 오류 토큰 색·둥근 모서리 8이다`, async ({
      page,
    }) => {
      await pinTheme(page, theme);
      await openLogin(page, WIDE_VIEWPORTS[0], '?error=not_allowed');
      await expect(buttonOf(page)).toBeVisible();

      const alert = alertOf(page);
      await expect(alert).toHaveText('허용되지 않은 계정입니다.');
      const alertRect = await rectOf(alert);
      const button = await rectOf(buttonOf(page));
      expect(bottom(alertRect)).toBeLessThanOrEqual(button.y + PX);
      expect(Math.abs(alertRect.width - button.width)).toBeLessThanOrEqual(PX);
      expect(await styleOf(alert, 'background-color')).toBe(ERROR_COLORS[theme].background);
      expect(await styleOf(alert, 'color')).toBe(ERROR_COLORS[theme].text);
      expect(await styleOf(alert, 'border-top-left-radius')).toBe(ALERT_RADIUS);
    });
  }

  for (const size of ALL_VIEWPORTS) {
    test(`${sizeLabel(size)}: 오류 상태에서도 버튼까지 같은 칸에 들어가고 가로로 넘치지 않는다`, async ({
      page,
    }) => {
      await openLogin(page, size, '?error=failed');
      await expect(buttonOf(page)).toBeVisible();

      const form = await rectOf(formOf(page));
      const alert = await rectOf(alertOf(page));
      const button = await rectOf(buttonOf(page));
      expect(alert.x).toBeGreaterThanOrEqual(form.x - PX);
      expect(right(alert)).toBeLessThanOrEqual(right(form) + PX);
      expect(Math.abs(button.height - BUTTON_HEIGHT)).toBeLessThanOrEqual(PX);
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(size.width);
    });
  }
});

/** 흐름 안의 자리를 차지하는 높이(자기 높이 + 부모 gap). 비어 있을 때 0이어야 한다. */
function occupiedHeight(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element);
    if (style.display === 'none' || style.position === 'absolute') return 0;
    const parent = getComputedStyle(element.parentElement as Element);
    const parentIsFlow = parent.display.includes('flex') || parent.display.includes('grid');
    const gap = parentIsFlow ? parseFloat(parent.rowGap) || 0 : 0;
    const margins = (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
    return element.getBoundingClientRect().height + gap + margins;
  });
}

test.describe('규약 9: 확인 중·이동 중 자리', () => {
  test('refresh 응답을 기다리는 동안 버튼 자리에 안내 글자가 왼쪽 맞춤·최소 높이 54로 보이고 버튼은 없다', async ({
    page,
  }) => {
    const held: Array<() => Promise<void>> = [];
    await page.route(REFRESH_URL, (route) => {
      held.push(() => route.abort());
      // 응답을 주지 않고 붙들어 둔다.
    });

    await openLogin(page, WIDE_VIEWPORTS[0]);

    const status = page.getByText(CHECKING_TEXT);
    await expect(status).toBeVisible();
    await expect(buttonOf(page)).toHaveCount(0);
    const live = status.locator('xpath=ancestor-or-self::*[@aria-live="polite"]');
    await expect(live).toHaveCount(1);
    const liveRect = await rectOf(live);
    const title = await rectOf(page.getByRole('heading', { level: 1 }));
    expect(liveRect.height).toBeGreaterThanOrEqual(BUTTON_HEIGHT - PX);
    expect(Math.abs(liveRect.x - title.x)).toBeLessThanOrEqual(PX);
    expect(['left', 'start']).toContain(await styleOf(live, 'text-align'));
    await Promise.all(held.map((release) => release()));
  });

  test('refresh가 204면 같은 자리에 이동 안내가 보이고 이동이 끝나기 전에는 로그인 칸이 유지된다', async ({
    page,
  }) => {
    const heldNavigations: Array<() => Promise<void>> = [];
    await page.route(REFRESH_URL, (route) => route.fulfill({ status: NO_CONTENT }));
    // 이동 목적지를 붙들어 "이동 중" 상태를 안정적으로 본다(쿠키가 없어 실제로는 다시 로그인으로 돌아온다).
    await page.route(
      (url) => url.pathname === ADMIN_ROOT_PATH,
      (route) => {
        heldNavigations.push(() => route.abort());
      },
    );

    await openLogin(page, WIDE_VIEWPORTS[0], '?next=%2Fadmin');

    const status = page.getByText(REDIRECTING_TEXT);
    await expect(status).toBeVisible();
    await expect(buttonOf(page)).toHaveCount(0);
    await expect(liveOf(page)).toHaveCount(1);
    const form = await rectOf(formOf(page));
    const statusRect = await rectOf(status);
    expect(statusRect.x).toBeGreaterThanOrEqual(form.x - PX);
    expect(right(statusRect)).toBeLessThanOrEqual(right(form) + PX);
    await Promise.all(heldNavigations.map((release) => release()));
  });

  test('refresh가 401이면 안내 글자 대신 버튼이 같은 자리에 오고 aria-live 영역은 남되 자리를 차지하지 않는다', async ({
    page,
  }) => {
    await page.route(REFRESH_URL, (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'UNAUTHORIZED', message: 'dummy' }),
      }),
    );

    await openLogin(page, WIDE_VIEWPORTS[0]);

    await expect(buttonOf(page)).toBeVisible();
    await expect(page.getByText(CHECKING_TEXT)).toHaveCount(0);
    await expect(liveOf(page)).toHaveCount(1);
    expect(await occupiedHeight(liveOf(page))).toBe(0);
  });

  test('처음 열린 확인 중 화면과 버튼 화면에서 제목의 위치는 변하지 않는다', async ({ page }) => {
    let answer: () => Promise<void> = async () => undefined;
    await page.route(REFRESH_URL, (route) => {
      answer = () =>
        route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'UNAUTHORIZED', message: 'dummy' }),
        });
    });
    await openLogin(page, WIDE_VIEWPORTS[0]);
    await expect(page.getByText(CHECKING_TEXT)).toBeVisible();
    const before = await rectOf(page.getByRole('heading', { level: 1 }));

    await answer();
    await expect(buttonOf(page)).toBeVisible();

    const after = await rectOf(page.getByRole('heading', { level: 1 }));
    // 내용 높이가 같은 54짜리 자리라 세로 가운데 배치에서 제목이 움직이지 않는다.
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(PX);
  });
});

test.describe('세로가 짧은 화면', () => {
  for (const size of SHORT_VIEWPORTS) {
    test(`${sizeLabel(size)}: 버튼까지 스크롤해 눌러 GitHub 로그인으로 가고 글자가 겹치지 않는다`, async ({
      page,
    }) => {
      const githubRequests: string[] = [];
      await page.route(GITHUB_URL, (route) => {
        githubRequests.push(route.request().url());
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>dummy</p>' });
      });
      await openSignedOutLogin(page, size);

      const title = await rectOf(page.getByRole('heading', { level: 1 }));
      const guide = await rectOf(page.getByText('허용된 GitHub 계정으로만 로그인할 수 있습니다.'));
      const button = await rectOf(buttonOf(page));
      expect(bottom(title)).toBeLessThanOrEqual(guide.y + PX);
      expect(bottom(guide)).toBeLessThanOrEqual(button.y + PX);

      await buttonOf(page).scrollIntoViewIfNeeded();
      const visible = await buttonOf(page).evaluate((element) => {
        const box = element.getBoundingClientRect();
        return box.top >= 0 && box.bottom <= window.innerHeight;
      });
      expect(visible).toBe(true);
      await buttonOf(page).click();
      await expect.poll(() => githubRequests.length).toBe(1);
    });

    test(`${sizeLabel(size)}: 왼쪽 면의 로고 글자와 문구가 겹치지 않고 가로로 넘치지 않는다`, async ({
      page,
    }) => {
      await openSignedOutLogin(page, size);

      const logoText = await rectOf(brandOf(page).getByText('jblog', { exact: true }));
      const tagline = await rectOf(brandOf(page).getByText(/기술\s*블로그/));
      expect(bottom(logoText)).toBeLessThanOrEqual(tagline.y + PX);
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(size.width);
    });
  }
});

test.describe('접근성: 구조', () => {
  test('h1은 하나이고 장식·로고 svg는 aria-hidden이며 접근 가능한 이름이 없다', async ({
    page,
  }) => {
    await openSignedOutLogin(page, WIDE_VIEWPORTS[0]);

    await expect(page.getByRole('heading')).toHaveCount(1);
    for (const testId of ['login-brand-mark', 'logo-mark']) {
      const svg = brandOf(page).getByTestId(testId);
      await expect(svg).toHaveAttribute('aria-hidden', 'true');
      await expect(svg).not.toHaveAttribute('aria-label', /.+/);
      await expect(svg.locator('title')).toHaveCount(0);
    }
    await expect(page.locator('main#main')).toHaveCount(1);
  });
});

async function blockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? ''))
    .map((violation) => ({
      rule: violation.id,
      targets: violation.nodes.map((node) => node.target.join(' ')),
    }));
}

// 버튼 상태의 axe는 admin-axe.spec.ts가 이미 본다. 빠진 오류 상태만 더한다.
test.describe('axe·규칙 준수: 로그인 오류 상태', () => {
  for (const theme of THEMES) {
    for (const size of AXE_SIZES) {
      test(`${theme} ${sizeLabel(size)}: 오류 상태 serious·critical 위반 0, 색·폰트는 토큰뿐이다`, async ({
        page,
      }) => {
        await pinTheme(page, theme);
        await openLogin(page, size, '?error=not_allowed');
        await expect(alertOf(page)).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

        expect(await blockingViolations(page)).toEqual([]);
        expect(await collectFindings(page, [...paletteOf(theme)], fontTokenDeclarations())).toEqual(
          [],
        );
      });
    }
  }
});
