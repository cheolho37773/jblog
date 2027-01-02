import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import {
  ADMIN_MENU_GROUP_NAMES,
  ADMIN_MENU_LINK_LABELS,
  SIDEBAR_CLOSED_WIDTH,
  SIDEBAR_OPEN_WIDTH,
  SIDEBAR_STORAGE_KEY,
  TABLET_MIN_WIDTH,
  adminLocation,
  adminNav,
  adminSidebar,
  collapsedMenuLink,
  groupList,
  menuLink,
  presetSidebar,
  savedSidebar,
  sidebarToggle,
  waitForShell,
  type AdminMenuGroup,
  type SidebarState,
} from './helpers/admin-nav';
import { mockCategoryApi } from './helpers/categories-mock';
import {
  collectFindings,
  fontTokenDeclarations,
  paletteOf,
  withoutShikiTokenColors,
} from './helpers/rules';
import { freezeColorTransitions, pinTheme, THEMES, type Theme } from './helpers/theme';

// M4-U3 ① 선작성: 관리자 공통 틀(UI §7.8·§3.3-a, 지시서 동작 규약 1~9).
// - 768 이상: 사이드바 240(닫으면 68) + 오른쪽 한 판(위쪽 줄 + 본문, 10 띄움·테두리 1·모서리 14·구분선 없음), 색은 토큰 계산값.
// - 여닫기(마우스·키보드·포커스 유지·애니메이션 없음), 저장·복원, 새로고침 깜빡임 없음, 저장값 없음·모르는 값·읽기/쓰기 예외.
// - 768 미만은 가로 메뉴 그대로(닫힘이 저장돼 있어도), 767/768 경계, 창 폭을 오가도 맞는 모양, 가로 넘침 없음, axe·규칙 준수.
// 같은 것을 단위(AdminShell.spec.tsx·AdminNav.spec.tsx)와 길게 겹쳐 쓰지 않는다: 여기는 CSS·배치·브라우저 저장이 필요한 것만 본다.
// 가정(지시서에 숫자가 없는 부분): 오른쪽 판의 왼쪽 끝은 사이드바의 오른쪽 끝과 같다(한 판이 사이드바 바로 옆에서 시작).

const TOLERANCE = 1;
const PANEL_GAP = 10;
const PANEL_RADIUS = '14px';
const TOUCH_SIZE = 44;
const BLOCKING_IMPACTS = ['serious', 'critical'];
const WIDE_VIEWS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 800 },
  { width: 768, height: 800 },
] as const;
const STATES: readonly SidebarState[] = ['expanded', 'collapsed'];
const widthOf = (state: SidebarState) =>
  state === 'collapsed' ? SIDEBAR_CLOSED_WIDTH : SIDEBAR_OPEN_WIDTH;
const toggleNameOf = (state: SidebarState) =>
  state === 'collapsed' ? '관리자 메뉴 펼치기' : '관리자 메뉴 접기';

const header = (page: Page) => page.getByRole('banner');
const main = (page: Page) => page.getByRole('main');
/** 그룹 이름 글자(링크 안의 같은 이름 메뉴 글자는 뺀다). */
const groupLabel = (page: Page, group: AdminMenuGroup) =>
  adminNav(page).locator(
    `xpath=.//*[not(ancestor-or-self::a) and normalize-space(text())="${group}"]`,
  );
const brandLink = (page: Page) => page.getByRole('link', { name: 'jblog 관리자', exact: true });

const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  expect(box, '요소가 그려져 있어야 한다').not.toBeNull();
  return box!;
};
const styleOf = (locator: Locator, property: string) =>
  locator.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);

/** 토큰(CSS 변수)이 이 테마에서 실제로 그려지는 색(rgb 문자열). 값은 기획서가 아니라 구현의 토큰에서 읽는다. */
const tokenColor = (page: Page, variable: string) =>
  page.evaluate((name) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${name})`;
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, variable);

/** 요소 자신이나 가장 가까운 조상의 배경색(투명이 아닌 첫 값). 바탕이 어느 요소의 것이든 "화면에 보이는 바탕"을 잰다. */
const visibleBackground = (page: Page, selector: string | { x: number; y: number }) =>
  page.evaluate((target) => {
    let element: Element | null =
      typeof target === 'string'
        ? document.querySelector(target)
        : document.elementFromPoint(target.x, target.y);
    while (element) {
      const color = getComputedStyle(element).backgroundColor;
      if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') return color;
      element = element.parentElement;
    }
    return null;
  }, selector);

async function openShell(
  page: Page,
  view: { width: number; height: number },
  options: { path?: string; saved?: SidebarState; theme?: Theme } = {},
) {
  const { path = '/admin/posts', saved, theme } = options;
  if (theme) {
    await pinTheme(page, theme);
    await freezeColorTransitions(page);
  }
  if (saved) await presetSidebar(page, saved);
  await page.setViewportSize(view);
  await page.goto(path);
  await waitForShell(page);
}

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

test.describe('틀의 배치 (규약 1·2, 768 이상)', () => {
  for (const view of WIDE_VIEWS) {
    for (const state of STATES) {
      test(`${view.width}px ${state}: 사이드바 ${widthOf(state)}, 오른쪽은 위·오른쪽·아래에서 10 띄운 한 판이다`, async ({
        page,
      }) => {
        await mockCategoryApi(page, []); // 본문이 짧아도 판이 창 아래까지 닿는지 보려고 빈 목록을 쓴다.
        await openShell(page, view, { path: '/admin/categories', saved: state });

        const sidebar = await boxOf(adminSidebar(page));
        const top = await boxOf(header(page));
        const body = await boxOf(main(page));
        expect(sidebar.x).toBeCloseTo(0, 0);
        expect(sidebar.y).toBeCloseTo(0, 0);
        expect(Math.abs(sidebar.width - widthOf(state))).toBeLessThanOrEqual(TOLERANCE);
        expect(sidebar.height).toBeGreaterThanOrEqual(view.height - TOLERANCE);
        // 위쪽 줄과 본문이 한 판: 같은 왼쪽·오른쪽 끝, 사이에 틈이 없다.
        expect(Math.abs(top.x - (sidebar.x + sidebar.width))).toBeLessThanOrEqual(TOLERANCE);
        expect(Math.abs(body.x - top.x)).toBeLessThanOrEqual(TOLERANCE);
        expect(Math.abs(body.x + body.width - (top.x + top.width))).toBeLessThanOrEqual(TOLERANCE);
        expect(Math.abs(body.y - (top.y + top.height))).toBeLessThanOrEqual(TOLERANCE);
        // 창의 위·오른쪽·아래에서 10 띄움. 본문이 짧아도 아래까지 닿는다.
        expect(Math.abs(top.y - PANEL_GAP)).toBeLessThanOrEqual(TOLERANCE);
        expect(Math.abs(view.width - (top.x + top.width) - PANEL_GAP)).toBeLessThanOrEqual(
          TOLERANCE,
        );
        expect(Math.abs(view.height - (body.y + body.height) - PANEL_GAP)).toBeLessThanOrEqual(
          TOLERANCE,
        );
      });

      test(`${view.width}px ${state}: 판의 테두리 1px·모서리 14는 바깥쪽만이고 사이드바·위쪽 줄 아래에는 구분선이 없다`, async ({
        page,
      }) => {
        await openShell(page, view, { saved: state, theme: 'light' });

        const top = header(page);
        const body = main(page);
        expect(await styleOf(top, 'border-top-width')).toBe('1px');
        expect(await styleOf(top, 'border-left-width')).toBe('1px');
        expect(await styleOf(top, 'border-right-width')).toBe('1px');
        expect(await styleOf(top, 'border-bottom-width'), '위쪽 줄과 본문 사이 구분선').toBe('0px');
        expect(await styleOf(top, 'border-top-left-radius')).toBe(PANEL_RADIUS);
        expect(await styleOf(top, 'border-top-right-radius')).toBe(PANEL_RADIUS);
        expect(await styleOf(top, 'border-bottom-left-radius')).toBe('0px');
        expect(await styleOf(top, 'border-bottom-right-radius')).toBe('0px');
        expect(await styleOf(body, 'border-top-width'), '본문 위 구분선').toBe('0px');
        expect(await styleOf(body, 'border-left-width')).toBe('1px');
        expect(await styleOf(body, 'border-right-width')).toBe('1px');
        expect(await styleOf(body, 'border-bottom-width')).toBe('1px');
        expect(await styleOf(body, 'border-bottom-left-radius')).toBe(PANEL_RADIUS);
        expect(await styleOf(body, 'border-bottom-right-radius')).toBe(PANEL_RADIUS);
        expect(await styleOf(body, 'border-top-left-radius')).toBe('0px');
        expect(await styleOf(body, 'border-top-right-radius')).toBe('0px');
        // 사이드바와 판 사이에 구분선이 없다.
        expect(await styleOf(adminSidebar(page), 'border-right-width')).toBe('0px');
        expect(await styleOf(adminNav(page), 'border-right-width')).toBe('0px');
      });
    }
  }

  test('본문이 길어도 넓은 표는 자기 래퍼 안에서만 스크롤하고 판은 오른쪽 10 띄움을 지킨다', async ({
    page,
  }) => {
    await openShell(page, { width: 768, height: 800 }, { saved: 'expanded' });

    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    const body = await boxOf(main(page));
    expect(body.x + body.width).toBeLessThanOrEqual(768 - PANEL_GAP + TOLERANCE);
  });
});

test.describe('색 (규약 1·2, 두 테마)', () => {
  for (const theme of THEMES) {
    for (const state of STATES) {
      test(`${theme} ${state}: 바탕은 admin-canvas, 판은 surface + admin-line 테두리다`, async ({
        page,
      }) => {
        await openShell(page, { width: 1280, height: 900 }, { saved: state, theme });

        const canvas = await tokenColor(page, '--color-admin-canvas');
        const surface = await tokenColor(page, '--color-surface');
        const line = await tokenColor(page, '--color-admin-line');
        expect(await visibleBackground(page, '[data-testid="admin-sidebar"]')).toBe(canvas);
        // 판 오른쪽의 10px 바깥 틈도 같은 바탕이다.
        expect(await visibleBackground(page, { x: 1280 - PANEL_GAP / 2, y: 400 })).toBe(canvas);
        for (const part of [header(page), main(page)]) {
          expect(await styleOf(part, 'background-color')).toBe(surface);
          expect(await styleOf(part, 'border-left-color')).toBe(line);
          expect(await styleOf(part, 'border-right-color')).toBe(line);
        }
        expect(await styleOf(header(page), 'border-top-color')).toBe(line);
        expect(await styleOf(main(page), 'border-bottom-color')).toBe(line);
      });
    }

    test(`${theme}: 메뉴 글자색 — 지금 화면은 admin-active 배경 + strong, 나머지는 muted이고 마우스를 올리면 strong, 그룹 이름은 muted 13px`, async ({
      page,
    }) => {
      await openShell(page, { width: 1280, height: 900 }, { saved: 'expanded', theme });

      const [active, strong, muted] = await Promise.all([
        tokenColor(page, '--color-admin-active'),
        tokenColor(page, '--color-strong'),
        tokenColor(page, '--color-muted'),
      ]);
      const current = menuLink(page, '블로그', '글');
      const other = menuLink(page, '블로그', '카테고리');
      await expect(current).toHaveAttribute('aria-current', 'page');
      expect(await styleOf(current, 'background-color')).toBe(active);
      expect(await styleOf(current, 'color')).toBe(strong);
      expect(await styleOf(other, 'color')).toBe(muted);
      expect(await styleOf(other, 'background-color')).not.toBe(active);
      await other.hover();
      expect(await styleOf(other, 'color')).toBe(strong);
      for (const group of ADMIN_MENU_GROUP_NAMES) {
        const label = groupLabel(page, group);
        expect(await styleOf(label, 'color'), `${group} 그룹 이름 색`).toBe(muted);
        expect(await styleOf(label, 'font-size'), `${group} 그룹 이름 크기`).toBe('13px');
      }
    });
  }
});

test.describe('사이드바 위와 메뉴 모양 (규약 2~4)', () => {
  test('열림: 위에 로고 마크 32 + "jblog 관리자" 링크(/admin), 메뉴는 아이콘 17 + 이름이고 높이 44 이상이다', async ({
    page,
  }) => {
    await openShell(page, { width: 1280, height: 900 }, { saved: 'expanded' });

    const brand = brandLink(page);
    await expect(adminSidebar(page).getByRole('link', { name: 'jblog 관리자' })).toHaveAttribute(
      'href',
      '/admin',
    );
    await expect(brand).toHaveCount(1);
    await expect(brand).toContainText('jblog 관리자');
    const mark = await boxOf(brand.locator('svg, img').first());
    expect(Math.abs(mark.width - 32)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(mark.height - 32)).toBeLessThanOrEqual(TOLERANCE);
    const links = adminNav(page).getByRole('link');
    await expect(links).toHaveText([...ADMIN_MENU_LINK_LABELS]);
    for (const link of await links.all()) {
      const box = await boxOf(link);
      expect(box.height).toBeGreaterThanOrEqual(TOUCH_SIZE - TOLERANCE);
      const icon = await boxOf(link.locator('svg').first());
      expect(Math.abs(icon.width - 17)).toBeLessThanOrEqual(TOLERANCE);
      await expect(link.locator('svg').first()).toHaveAttribute('aria-hidden', 'true');
    }
  });

  test('닫힘: 로고 마크만 남고 링크 이름은 "jblog 관리자"를 유지하며, 메뉴는 44×44 아이콘(19)이고 이름·title이 "대시보드"와 "그룹 메뉴" 10개다', async ({
    page,
  }) => {
    await openShell(page, { width: 1280, height: 900 }, { saved: 'collapsed' });

    const brand = adminSidebar(page).getByRole('link', { name: 'jblog 관리자', exact: true });
    await expect(brand).toHaveAttribute('href', '/admin');
    expect(((await brand.innerText()) ?? '').trim(), '닫힌 로고 링크의 보이는 글자').toBe('');
    const sidebar = await boxOf(adminSidebar(page));
    const mark = await boxOf(brand.locator('svg, img').first());
    expect(mark.x + mark.width).toBeLessThanOrEqual(sidebar.x + sidebar.width + TOLERANCE);

    const expectedNames: [AdminMenuGroup, string][] = [
      ['블로그', '글'],
      ['블로그', '카테고리'],
      ['프로젝트', '프로젝트'],
      ['프로젝트', '기술스택'],
      ['About', '프로필'],
      ['About', '경력'],
      ['About', '기술스택'],
      ['공통', '미디어'],
      ['설정', '메뉴 설정'],
      ['설정', '보안 설정'],
    ];
    expect(expectedNames).toHaveLength(10);
    const dashboard = adminNav(page).getByRole('link', { name: '대시보드', exact: true });
    await expect(dashboard).toHaveAttribute('title', '대시보드');
    await expect(adminNav(page).getByRole('link')).toHaveCount(11);
    for (const [group, name] of expectedNames) {
      const link = collapsedMenuLink(page, group, name);
      await expect(link, `${group} ${name}`).toHaveCount(1);
      await expect(link).toHaveAttribute('aria-label', `${group} ${name}`);
      await expect(link).toHaveAttribute('title', `${group} ${name}`);
      const box = await boxOf(link);
      expect(Math.abs(box.width - TOUCH_SIZE)).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs(box.height - TOUCH_SIZE)).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs((await boxOf(link.locator('svg').first())).width - 19)).toBeLessThanOrEqual(
        TOLERANCE,
      );
      expect(((await link.innerText()) ?? '').trim()).toBe('');
    }
    // 하위 목록의 접근성 이름(그룹 이름)은 닫혀 있어도 유지한다.
    for (const group of ADMIN_MENU_GROUP_NAMES) await expect(groupList(page, group)).toHaveCount(1);
  });

  test('닫힘: 그룹 이름 글자는 없고 둘째 그룹부터 위에 구분선이 있다', async ({ page }) => {
    await openShell(page, { width: 1280, height: 900 }, { saved: 'collapsed' });

    for (const group of ADMIN_MENU_GROUP_NAMES) {
      const visibleLabels = await adminNav(page)
        .getByText(group, { exact: true })
        .evaluateAll(
          (elements) =>
            elements.filter((element) => {
              const box = element.getBoundingClientRect();
              return element.closest('a') === null && box.width > 0 && box.height > 0;
            }).length,
        );
      expect(visibleLabels, `${group} 그룹 이름 글자`).toBe(0);
    }
    const separators = await Promise.all(
      ADMIN_MENU_GROUP_NAMES.map((group) =>
        groupList(page, group)
          .locator('xpath=ancestor::li[1]')
          .evaluate((groupItem) => {
            const style = getComputedStyle(groupItem);
            const before = getComputedStyle(groupItem, '::before');
            const previous = groupItem.previousElementSibling;
            const hasBorder = parseFloat(style.borderTopWidth) > 0;
            const hasPseudoLine =
              before.content !== 'none' &&
              before.content !== 'normal' &&
              (parseFloat(before.height) > 0 || parseFloat(before.borderTopWidth) > 0);
            const hasElement =
              groupItem.querySelector(':scope > hr, :scope > [role="separator"]') !== null ||
              previous?.matches('hr, [role="separator"]') === true;
            return hasBorder || hasPseudoLine || hasElement;
          }),
      ),
    );
    expect(separators.slice(1), '둘째 그룹부터 위 구분선').toEqual([true, true, true, true]);
  });
});

test.describe('위쪽 줄 (규약 5·7)', () => {
  test('왼쪽부터 여닫기 버튼, 현재 위치, 테마 전환, 계정, 로그아웃이 한 줄에 있고 버튼은 44×44다', async ({
    page,
  }) => {
    await openShell(page, { width: 1280, height: 900 }, { saved: 'expanded', theme: 'light' });

    const toggle = await boxOf(sidebarToggle(page));
    const place = await boxOf(adminLocation(page));
    const logout = await boxOf(header(page).getByRole('button', { name: '로그아웃', exact: true }));
    const theme = await boxOf(header(page).getByRole('switch', { name: '다크 모드' }));
    const account = await boxOf(header(page).getByText('fixture-admin', { exact: true }));
    const buttons = header(page).getByRole('button');
    expect(await buttons.first().getAttribute('aria-label')).toBe('관리자 메뉴 접기');
    const order = [toggle, place, theme, account, logout].map((box) => box.x);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(place.x + place.width).toBeLessThanOrEqual(theme.x + TOLERANCE);
    expect(account.x + account.width).toBeLessThanOrEqual(logout.x + TOLERANCE);
    for (const box of [toggle, logout]) {
      expect(Math.abs(box.width - TOUCH_SIZE)).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs(box.height - TOUCH_SIZE)).toBeLessThanOrEqual(TOLERANCE);
    }
    expect(Math.abs(toggle.y - logout.y)).toBeLessThanOrEqual(TOLERANCE);
    // 로그아웃은 위쪽 줄의 맨 오른쪽이다.
    const headerBox = await boxOf(header(page));
    expect(logout.x + logout.width).toBeLessThanOrEqual(headerBox.x + headerBox.width);
    expect(headerBox.x + headerBox.width - (logout.x + logout.width)).toBeLessThan(40);
  });

  test('현재 위치 글자는 muted 14px이고 화면을 옮기면 바뀐다(하위 화면도 같은 메뉴 이름)', async ({
    page,
  }) => {
    await openShell(page, { width: 1280, height: 900 }, { theme: 'light' });

    await expect(adminLocation(page)).toHaveText('블로그 / 글');
    expect(await styleOf(adminLocation(page), 'color')).toBe(
      await tokenColor(page, '--color-muted'),
    );
    expect(await styleOf(adminLocation(page), 'font-size')).toBe('14px');
    await page.goto('/admin/posts/new');
    await expect(adminLocation(page)).toHaveText('블로그 / 글');
    await menuLink(page, '설정', '보안 설정').click();
    await page.waitForURL((url) => url.pathname === '/admin/settings/security');
    await expect(adminLocation(page)).toHaveText('설정 / 보안 설정');
  });

  test('로그아웃이 실패하면 위쪽 줄에 role="alert" 안내가 나오고 버튼을 다시 쓸 수 있다', async ({
    page,
  }) => {
    await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 500, body: '{}' }));
    await openShell(page, { width: 1280, height: 900 });

    const logout = header(page).getByRole('button', { name: '로그아웃', exact: true });
    await logout.click();

    await expect(header(page).getByRole('alert')).toHaveText(
      '로그아웃하지 못했습니다. 다시 시도해 주세요.',
    );
    await expect(logout).toBeEnabled();
    await expect(page).toHaveURL(/\/admin\/posts$/);
  });

  test('건너뛰기 링크 다음 Tab은 위쪽 줄의 여닫기 버튼이다(DOM 순서: 건너뛰기 → 위쪽 줄 → 사이드바 → 본문)', async ({
    page,
  }) => {
    await openShell(page, { width: 1280, height: 900 });
    await page.getByRole('link', { name: '본문으로 건너뛰기' }).focus();

    await page.keyboard.press('Tab');

    await expect(sidebarToggle(page)).toBeFocused();
  });
});

test.describe('여닫기 (규약 5·6)', () => {
  test('마우스: 누르면 닫혀 폭 68·이름 "펼치기"·저장 collapsed, 다시 누르면 240·"접기"·expanded이고 포커스는 버튼에 남는다', async ({
    page,
  }) => {
    await openShell(page, { width: 1280, height: 900 });
    expect(await savedSidebar(page)).toBeNull();

    await sidebarToggle(page).click();

    await expect(sidebarToggle(page, false)).toHaveAttribute('title', '관리자 메뉴 펼치기');
    await expect(sidebarToggle(page, false)).toBeFocused();
    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_CLOSED_WIDTH}px`);
    expect(await savedSidebar(page)).toBe('collapsed');
    await expect(collapsedMenuLink(page, '블로그', '글')).toBeVisible();

    await sidebarToggle(page, false).click();

    await expect(sidebarToggle(page)).toHaveAttribute('title', '관리자 메뉴 접기');
    await expect(sidebarToggle(page)).toBeFocused();
    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_OPEN_WIDTH}px`);
    expect(await savedSidebar(page)).toBe('expanded');
  });

  test('키보드: Enter로 닫고 Space로 열며 포커스가 버튼에 남는다', async ({ page }) => {
    await openShell(page, { width: 1280, height: 900 });
    await sidebarToggle(page).focus();

    await page.keyboard.press('Enter');
    await expect(sidebarToggle(page, false)).toBeFocused();
    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_CLOSED_WIDTH}px`);

    await page.keyboard.press('Space');
    await expect(sidebarToggle(page)).toBeFocused();
    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_OPEN_WIDTH}px`);
  });

  test('폭이 바뀌는 애니메이션이 없다: 누른 다음 프레임에 바로 68이다', async ({ page }) => {
    await openShell(page, { width: 1280, height: 900 });

    const widths = await page.evaluate(async () => {
      const sidebar = document.querySelector('[data-testid="admin-sidebar"]')!;
      const button = document.querySelector<HTMLButtonElement>(
        'button[aria-label="관리자 메뉴 접기"]',
      )!;
      button.click();
      const samples: number[] = [];
      for (let frame = 0; frame < 3; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        samples.push(Math.round(sidebar.getBoundingClientRect().width));
      }
      const animated = [sidebar, sidebar.parentElement!].flatMap((element) =>
        getComputedStyle(element).transitionProperty.split(', '),
      );
      return { samples, animated };
    });

    expect(widths.samples).toEqual([68, 68, 68]);
    // 전역 테마 전환(색만)은 걸려 있어도 된다. 폭을 움직이는 전환만 없어야 한다.
    for (const property of ['all', 'width', 'grid-template-columns']) {
      expect(widths.animated).not.toContain(property);
    }
  });

  test('닫은 상태는 화면을 옮기거나 새로고침해도 유지되고, 다시 열면 그것도 유지된다', async ({
    page,
  }) => {
    await openShell(page, { width: 1280, height: 900 });
    await sidebarToggle(page).click();
    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_CLOSED_WIDTH}px`);

    await collapsedMenuLink(page, '설정', '보안 설정').click();
    await page.waitForURL((url) => url.pathname === '/admin/settings/security');
    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_CLOSED_WIDTH}px`);
    await expect(sidebarToggle(page, false)).toBeVisible();

    await page.reload();
    await waitForShell(page);
    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_CLOSED_WIDTH}px`);

    await sidebarToggle(page, false).click();
    await page.reload();
    await waitForShell(page);
    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_OPEN_WIDTH}px`);
    await expect(sidebarToggle(page)).toBeVisible();
  });

  test('다른 탭의 변경을 실시간으로 따라가지 않는다(새로 열 때만 반영)', async ({
    page,
    context,
  }) => {
    await openShell(page, { width: 1280, height: 900 });
    const other = await context.newPage();
    await other.goto('/admin/posts');
    await waitForShell(other);

    await sidebarToggle(other).click();
    await expect.poll(() => savedSidebar(other)).toBe('collapsed');
    await page.waitForTimeout(400);

    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_OPEN_WIDTH}px`);
    await other.close();
  });

  test('열린 상태로 입력 중이던 값은 여닫아도 그대로다(같은 입력 요소)', async ({ page }) => {
    await openShell(page, { width: 1280, height: 900 }, { path: '/admin/posts/new' });
    const title = page.getByRole('textbox', { name: '제목', exact: true });
    await title.fill('쓰던 제목');
    await title.evaluate((element) => element.setAttribute('data-keep', 'same'));

    await sidebarToggle(page).click();
    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_CLOSED_WIDTH}px`);
    await sidebarToggle(page, false).click();

    await expect(title).toHaveValue('쓰던 제목');
    await expect(title).toHaveAttribute('data-keep', 'same');
  });
});

test.describe('저장값이 없거나 읽고 쓰지 못할 때 (규약 6)', () => {
  test('저장값이 없으면 열림이다', async ({ page }) => {
    await openShell(page, { width: 1280, height: 900 });

    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_OPEN_WIDTH}px`);
    await expect(sidebarToggle(page)).toBeVisible();
  });

  for (const value of ['bogus', '', 'true', 'COLLAPSED']) {
    test(`모르는 저장값 "${value}"이면 열림이다`, async ({ page }) => {
      await page.addInitScript(
        ({ key, saved }) => {
          if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, saved);
        },
        { key: SIDEBAR_STORAGE_KEY, saved: value },
      );
      await openShell(page, { width: 1280, height: 900 });

      await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_OPEN_WIDTH}px`);
      await expect(sidebarToggle(page)).toBeVisible();
    });
  }

  test('localStorage 읽기가 예외를 던져도 틀이 열림으로 그려진다(화면 오류 없음)', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript((key) => {
      const original = Storage.prototype.getItem;
      Storage.prototype.getItem = function (name: string) {
        if (name === key) throw new DOMException('denied', 'SecurityError');
        return original.call(this, name);
      };
    }, SIDEBAR_STORAGE_KEY);
    await openShell(page, { width: 1280, height: 900 });

    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_OPEN_WIDTH}px`);
    await expect(main(page)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('localStorage 쓰기가 예외를 던져도 그 화면에서는 여닫기가 된다', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript((key) => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name: string, value: string) {
        if (name === key) throw new DOMException('quota', 'QuotaExceededError');
        return original.call(this, name, value);
      };
    }, SIDEBAR_STORAGE_KEY);
    await openShell(page, { width: 1280, height: 900 });

    await sidebarToggle(page).click();
    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_CLOSED_WIDTH}px`);
    await sidebarToggle(page, false).click();
    await expect(adminSidebar(page)).toHaveCSS('width', `${SIDEBAR_OPEN_WIDTH}px`);
    expect(errors).toEqual([]);
  });
});

test.describe('새로고침 깜빡임 없음 (규약 6)', () => {
  /**
   * 사이드바가 DOM에 붙는 순간부터 폭과 여닫기 버튼 이름을 기록한다(붙을 때와 그 뒤 모든 DOM 변화·프레임마다).
   * 틀이 처음 그려지는 순간부터 저장된 상태여야 하므로, 기록의 첫 값부터 끝 값까지 하나여야 한다.
   */
  async function recordSidebar(page: Page) {
    await page.addInitScript(() => {
      type Sample = { width: number; label: string | null };
      const samples: Sample[] = [];
      (window as unknown as { __sidebarSamples: Sample[] }).__sidebarSamples = samples;
      let attached = false;
      const sample = () => {
        const sidebar = document.querySelector('[data-testid="admin-sidebar"]');
        if (!sidebar) return;
        attached = true;
        const toggle = document.querySelector('button[aria-label^="관리자 메뉴 "]');
        samples.push({
          width: Math.round(sidebar.getBoundingClientRect().width),
          label: toggle?.getAttribute('aria-label') ?? null,
        });
      };
      new MutationObserver(sample).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
      });
      const frame = () => {
        if (attached) sample();
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  }
  const samplesOf = (page: Page) =>
    page.evaluate(
      () =>
        (window as unknown as { __sidebarSamples: { width: number; label: string | null }[] })
          .__sidebarSamples,
    );

  for (const state of STATES) {
    test(`저장이 ${state}이면 처음 열 때도 새로고침해도 틀이 붙는 순간부터 폭 ${widthOf(state)}·"${toggleNameOf(state)}"이고 한 번도 바뀌지 않는다`, async ({
      page,
    }) => {
      await presetSidebar(page, state);
      await recordSidebar(page);
      await page.setViewportSize({ width: 1280, height: 900 });

      for (const load of [() => page.goto('/admin/posts'), () => page.reload()]) {
        await load();
        await waitForShell(page);
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(500);

        const samples = await samplesOf(page);
        expect(samples.length, '기록된 표본').toBeGreaterThan(0);
        expect(samples[0], '틀이 붙은 첫 순간').toEqual({
          width: widthOf(state),
          label: toggleNameOf(state),
        });
        expect(new Set(samples.map((sample) => JSON.stringify(sample))).size).toBe(1);
      }
    });
  }

  test('저장이 닫힘일 때 화면을 메뉴로 옮겨도 폭이 68에서 변하지 않는다', async ({ page }) => {
    await presetSidebar(page, 'collapsed');
    await recordSidebar(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/admin/posts');
    await waitForShell(page);

    await collapsedMenuLink(page, '설정', '보안 설정').click();
    await page.waitForURL((url) => url.pathname === '/admin/settings/security');
    await page.waitForTimeout(400);

    const samples = await samplesOf(page);
    expect(new Set(samples.map((sample) => sample.width))).toEqual(new Set([SIDEBAR_CLOSED_WIDTH]));
  });
});

test.describe('768 미만과 경계 (규약 8)', () => {
  test('767px: 위쪽 줄(왼쪽에 "jblog 관리자" 링크) → 가로 메뉴 → 본문이 위에서 아래로 쌓이고 판의 여백·테두리·모서리가 없다', async ({
    page,
  }) => {
    await openShell(page, { width: TABLET_MIN_WIDTH - 1, height: 800 });

    await expect(sidebarToggle(page)).toHaveCount(0);
    await expect(adminLocation(page)).toHaveCount(0);
    await expect(brandLink(page)).toHaveCount(1);
    await expect(
      header(page).getByRole('link', { name: 'jblog 관리자', exact: true }),
    ).toBeVisible();
    const top = await boxOf(header(page));
    const menu = await boxOf(adminNav(page));
    const body = await boxOf(main(page));
    expect(Math.abs(top.y)).toBeLessThanOrEqual(TOLERANCE);
    expect(menu.y).toBeGreaterThanOrEqual(top.y + top.height - TOLERANCE);
    expect(body.y).toBeGreaterThanOrEqual(menu.y + menu.height - TOLERANCE);
    expect(Math.abs(menu.width - (TABLET_MIN_WIDTH - 1))).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(body.x)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(body.width - (TABLET_MIN_WIDTH - 1))).toBeLessThanOrEqual(TOLERANCE);
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(await styleOf(main(page), `border-${side}-width`), `main 테두리 ${side}`).toBe('0px');
    }
    expect(await styleOf(main(page), 'border-top-left-radius')).toBe('0px');
    expect(await styleOf(main(page), 'border-bottom-left-radius')).toBe('0px');
    expect(await styleOf(main(page), 'margin-right')).toBe('0px');
    expect(await styleOf(main(page), 'margin-bottom')).toBe('0px');
  });

  test('767px 가로 메뉴의 구성: 그룹 이름 글자, 그룹 사이 구분선, 아이콘 없음, 닫힘이 저장돼 있어도 이름·모양이 그대로다', async ({
    page,
  }) => {
    await openShell(page, { width: 375, height: 800 }, { saved: 'collapsed' });

    const links = adminNav(page).getByRole('link');
    await expect(links).toHaveText([...ADMIN_MENU_LINK_LABELS]);
    await expect(links.locator('svg')).toHaveCount(0);
    await expect(
      adminNav(page).locator('[title*="그룹 메뉴"], [aria-label*="그룹 메뉴"]'),
    ).toHaveCount(0);
    for (const group of ADMIN_MENU_GROUP_NAMES) {
      await expect(groupLabel(page, group), `${group} 그룹 이름`).toBeVisible();
    }
    expect(await savedSidebar(page)).toBe('collapsed');
  });

  test('767px 가로 메뉴 글자 색은 규약 2와 같다: 현재는 admin-active 배경 + strong, 나머지는 muted', async ({
    page,
  }) => {
    await openShell(page, { width: 375, height: 800 }, { saved: 'expanded', theme: 'dark' });

    const current = menuLink(page, '블로그', '글');
    expect(await styleOf(current, 'background-color')).toBe(
      await tokenColor(page, '--color-admin-active'),
    );
    expect(await styleOf(current, 'color')).toBe(await tokenColor(page, '--color-strong'));
    expect(await styleOf(menuLink(page, '블로그', '카테고리'), 'color')).toBe(
      await tokenColor(page, '--color-muted'),
    );
  });

  for (const state of STATES) {
    test(`경계(${state} 저장): 767은 가로 메뉴, 768은 사이드바 ${widthOf(state)}이고 오가도 맞는 모양이다`, async ({
      page,
    }) => {
      await openShell(page, { width: TABLET_MIN_WIDTH - 1, height: 800 }, { saved: state });
      await expect(sidebarToggle(page, state === 'expanded')).toHaveCount(0);

      for (const width of [TABLET_MIN_WIDTH, TABLET_MIN_WIDTH - 1, 1280, 320, TABLET_MIN_WIDTH]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(brandLink(page), `${width}px "jblog 관리자" 링크는 한 곳`).toHaveCount(1);
        if (width >= TABLET_MIN_WIDTH) {
          await expect(sidebarToggle(page, state === 'expanded')).toBeVisible();
          await expect(adminLocation(page)).toHaveText('블로그 / 글');
          await expect(adminSidebar(page)).toHaveCSS('width', `${widthOf(state)}px`);
          await expect(adminSidebar(page).getByRole('link', { name: 'jblog 관리자' })).toHaveCount(
            1,
          );
        } else {
          await expect(sidebarToggle(page, state === 'expanded')).toHaveCount(0);
          await expect(adminLocation(page)).toHaveCount(0);
          await expect(header(page).getByRole('link', { name: 'jblog 관리자' })).toBeVisible();
          await expect(menuLink(page, '블로그', '글')).toBeVisible();
        }
      }
      expect(await savedSidebar(page)).toBe(state);
    });
  }

  test('창 폭을 오가도 본문의 입력값이 그대로다', async ({ page }) => {
    await openShell(page, { width: 1280, height: 900 }, { path: '/admin/posts/new' });
    const title = page.getByRole('textbox', { name: '제목', exact: true });
    await title.fill('쓰던 제목');

    await page.setViewportSize({ width: 375, height: 800 });
    await page.setViewportSize({ width: 1280, height: 900 });

    await expect(title).toHaveValue('쓰던 제목');
  });
});

test.describe('가로 넘침·접근성·규칙 준수', () => {
  for (const width of [320, 375, 767, 768, 1024, 1440]) {
    for (const state of STATES) {
      test(`${width}px ${state}: 페이지가 가로로 넘치지 않는다`, async ({ page }) => {
        await openShell(page, { width, height: 900 }, { saved: state });

        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
        const logout = await boxOf(
          header(page).getByRole('button', { name: '로그아웃', exact: true }),
        );
        expect(logout.x + logout.width).toBeLessThanOrEqual(width);
      });
    }
  }

  for (const theme of THEMES) {
    for (const state of STATES) {
      test(`axe(${theme}, ${state}): serious·critical 위반 0`, async ({ page }) => {
        await openShell(page, { width: 1280, height: 900 }, { saved: state, theme });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

        const { violations } = await new AxeBuilder({ page }).analyze();

        expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
      });
    }

    test(`B 규칙 준수(${theme}, 닫힘): 색·폰트가 모두 토큰이다 (열림은 admin-rule-compliance.spec.ts가 본다)`, async ({
      page,
    }) => {
      await openShell(page, { width: 1440, height: 900 }, { saved: 'collapsed', theme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      const findings = await collectFindings(page, [...paletteOf(theme)], fontTokenDeclarations());

      expect(withoutShikiTokenColors(findings)).toEqual([]);
    });
  }
});
