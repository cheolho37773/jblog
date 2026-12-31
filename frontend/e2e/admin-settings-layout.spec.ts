import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { rectOf, right, bottom, rgb, status, type Rect } from './helpers/admin-table-layout';
import { FIXED_SITE_MENUS, mockSiteMenuApi } from './helpers/site-menus-mock';
import {
  mockSiteSettingsApiWith,
  type PublicThemeValue,
  type SiteSettingsResponder,
} from './helpers/site-settings-mock';
import { freezeColorTransitions, pinTheme, THEMES, type Theme } from './helpers/theme';

// M4-U9a ① 선작성: 관리자 메뉴 설정·보안 설정 화면의 새 배치와 스위치 색 (지시서 규약 1~13). prod 프로젝트, API는 page.route 흉내.
// 배치·크기는 폭 5개 × Light, 색은 두 테마. 스크린샷 비교는 CI 기준 이미지(admin-menus·admin-security 등)가 맡는다.
// 요청·잠금·안내·늦은 응답·401은 단위 시험과 admin-site-menus·admin-home-sections·admin-public-theme.spec.ts가 본다.
// 가정(지시서에 숫자가 없어 정한 것): 두 위치를 비교할 때는 같은 스크롤 상태에서 한꺼번에 잰다(요소마다 스크롤하지 않는다).
// 가정: 고른 테마 상자의 "2px primary-strong 테두리"는 border·outline·box-shadow 어느 것으로 그려도 인정한다.
// 가정: 테마 그림의 색은 가장자리 4px 안쪽 한 점의 칠한 색으로 읽는다(글 두 줄 막대와 겹치지 않는 자리).

const MENUS_PATH = '/admin/settings/menus';
const SECURITY_PATH = '/admin/settings/security';
const SECURITY_API = '/api/admin/security';
const SESSIONS_API = '/api/admin/security/sessions/';
const WIDTHS = [375, 768, 1024, 1440, 1920];
const TWO_COLUMN_FROM = 1024;
const COLUMN_GAP = 24;
const SECTION_GAP = 24;
const THEME_THREE_COLUMN_FROM = 420;
const ICON_SIZE = 20;
const SQUARE_SIZE = 44;
const SQUARE_RADIUS = '8px';
const BOX_RADIUS = '8px';
const CONTROL_SIZE = 44;
const SWITCH_WIDTH = 48;
const SWITCH_HEIGHT = 28;
const PX = 1.5;
const TOLERANCE = 3;
const BLOCKING_IMPACTS = ['serious', 'critical'];
const LIGHT: Theme = 'light';
const TRANSPARENT = 'rgba(0, 0, 0, 0)';
/** 켜짐·꺼짐 색의 RGB 거리 하한. 옛 Dark 색(#4b6bfb ↔ #4361ee)은 약 18이라 걸린다. */
const MIN_SWITCH_COLOR_DISTANCE = 60;

const TOKENS = {
  switchOff: { light: '#cfcdca', dark: '#696a75' },
  toggleTrack: { light: '#e8e8ea', dark: '#4b6bfb' },
  primaryStrong: { light: '#4361ee', dark: '#4361ee' },
  adminLine: { light: '#ebeae8', dark: '#242535' },
  borderStrong: { light: '#dcdddf', dark: '#3b3c4a' },
  muted: { light: '#696a75', dark: '#97989f' },
  strong: { light: '#181a2a', dark: '#ffffff' },
  surface: { light: '#ffffff', dark: '#181a2a' },
  infoBg: { light: '#e5ecff', dark: '#262f58' },
  infoText: { light: '#2c47c4', dark: '#adbcff' },
  neutralBg: { light: '#eeedeb', dark: '#2d3043' },
} satisfies Record<string, Record<Theme, string>>;
const token = (name: keyof typeof TOKENS, theme: Theme) => rgb(TOKENS[name][theme]);

const SUBTITLE = '바꾸면 공개 사이트에 바로 반영됩니다.';
const SYSTEM_HELP = '기기 설정은 방문자 기기의 라이트·다크 설정을 따릅니다.';
const MENU_LABELS = ['Home', 'Blog', 'Projects', 'About', 'Contact'];
const MENU_ICONS: Record<string, string> = {
  Home: 'lucide-house',
  Blog: 'lucide-book-open',
  Projects: 'lucide-briefcase',
  About: 'lucide-user',
  Contact: 'lucide-mail',
};
const SECTIONS = [
  { label: '프로필 소개', name: '프로필 소개 표시', icon: 'lucide-user' },
  { label: '기술 로고', name: '기술 로고 표시', icon: 'lucide-cpu' },
  { label: '대표 프로젝트', name: '대표 프로젝트 표시', icon: 'lucide-layout-grid' },
];
const THEME_OPTIONS = [
  { name: '라이트', value: 'LIGHT', testId: 'theme-thumbnail-light' },
  { name: '다크', value: 'DARK', testId: 'theme-thumbnail-dark' },
  { name: '기기 설정', value: 'SYSTEM', testId: 'theme-thumbnail-system' },
] as const;

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `${label}: 가로로 넘치지 않는다`).toBeLessThanOrEqual(innerWidth);
}

const cardHeading = (page: Page, name: string) =>
  page.getByRole('heading', { level: 2, name, exact: true });

/** 제목(h2)을 담은 1px 테두리·radius 12 상자. 구조에 기대지 않고 모양으로 찾는다. */
async function cardOf(page: Page, name: string): Promise<Locator> {
  const mark = await cardHeading(page, name).evaluate((element) => {
    for (let box = element.parentElement; box; box = box.parentElement) {
      const style = getComputedStyle(box);
      const bordered = ['top', 'right', 'bottom', 'left'].every(
        (side) => style.getPropertyValue(`border-${side}-width`) === '1px',
      );
      if (!bordered || style.borderTopLeftRadius !== '12px') continue;
      box.dataset.testBox ??= Math.random().toString(36).slice(2);
      return box.dataset.testBox;
    }
    return null;
  });
  expect(mark, `"${name}" 카드(1px 테두리·radius 12)`).not.toBeNull();
  return page.locator(`[data-test-box="${mark}"]`);
}

/** 카드 안쪽 폭(테두리·안쪽 여백을 뺀 값). 컨테이너 쿼리 기준이다. */
async function innerWidthOf(card: Locator): Promise<number> {
  return card.evaluate((element) => {
    const style = getComputedStyle(element);
    const edge = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
    return (
      element.getBoundingClientRect().width -
      edge('padding-left') -
      edge('padding-right') -
      edge('border-left-width') -
      edge('border-right-width')
    );
  });
}

/** 카드 안 가장 아래 글자·상자의 아래쪽 + 안쪽 여백이 카드 아래와 같은지: 늘어나지 않은 자연 높이인지 본다. */
async function naturalHeightGap(card: Locator): Promise<number> {
  return card.evaluate((element) => {
    const style = getComputedStyle(element);
    const edge = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
    const outer = element.getBoundingClientRect();
    const lowest = Math.max(
      ...Array.from(element.querySelectorAll('*')).map(
        (node) => node.getBoundingClientRect().bottom,
      ),
    );
    return outer.bottom - (lowest + edge('padding-bottom') + edge('border-bottom-width'));
  });
}

// ---------- 메뉴 설정 ----------

interface MenusOptions {
  theme?: Theme;
  publicTheme?: PublicThemeValue;
  responder?: SiteSettingsResponder;
  failMenus?: boolean;
  failSettings?: boolean;
}

async function openMenus(page: Page, width: number, options: MenusOptions = {}) {
  const { theme = LIGHT, publicTheme = 'LIGHT', responder } = options;
  await pinTheme(page, theme);
  await freezeColorTransitions(page);
  await page.setViewportSize({ width, height: 900 });
  await mockSiteMenuApi(page, FIXED_SITE_MENUS, (call) =>
    options.failMenus && call.method === 'GET' ? { status: 500, body: { code: 'X' } } : undefined,
  );
  const api = await mockSiteSettingsApiWith(page, {
    publicTheme,
    sections: { showHomeProfile: true },
    responder: (call) =>
      options.failSettings && call.method === 'GET'
        ? { status: 500, body: { code: 'X' } }
        : responder?.(call),
  });
  await page.goto(MENUS_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '메뉴 설정' })).toBeVisible();
  if (!options.failMenus) {
    await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(5);
  }
  if (!options.failSettings) {
    await expect(page.getByRole('radiogroup', { name: '공개 화면 테마' })).toBeVisible();
  }
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  return api;
}

const menuSwitch = (page: Page, label: string) =>
  page.getByRole('switch', { name: `${label} 표시`, exact: true });
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });
/** 스위치에서 바깥으로 올라가며 처음 만나는, 아이콘(svg)을 담은 상자 = 그 줄. */
const rowOf = (sw: Locator) => sw.locator('xpath=ancestor::*[.//*[local-name()="svg"]][1]');
const boxOfRadio = (page: Page, name: string) =>
  radio(page, name).locator('xpath=ancestor::label[1]');

test.describe('메뉴 설정: 제목 줄 (규약 2)', () => {
  for (const width of WIDTHS) {
    test(`${width}px: h1(text-admin-title)과 안내(text-b5·muted)가 카드 위에 있고 가로로 넘치지 않는다`, async ({
      page,
    }) => {
      await openMenus(page, width);
      const heading = page.getByRole('heading', { level: 1, name: '메뉴 설정' });
      const subtitle = page.getByText(SUBTITLE, { exact: true });

      await expect(heading).toHaveClass(/text-admin-title/);
      await expect(subtitle).toHaveClass(/text-b5/);
      await expect(subtitle).toHaveClass(/text-muted/);
      const [h, s, firstCard] = [
        await rectOf(heading),
        await rectOf(subtitle),
        await rectOf(await cardOf(page, '공개 메뉴')),
      ];
      expect(s.y, '안내는 제목 아래').toBeGreaterThanOrEqual(h.y + h.height - PX);
      expect(Math.abs(s.x - h.x), '왼쪽 맞춤').toBeLessThanOrEqual(PX);
      expect(firstCard.y, '카드는 제목 줄 아래').toBeGreaterThanOrEqual(bottom(s) - PX);
      await expectNoHorizontalOverflow(page, '메뉴 설정');
    });
  }

  test('불러오지 못해도 제목 줄이 있고 한 카드의 실패가 다른 카드를 막지 않는다 (규약 7)', async ({
    page,
  }) => {
    await openMenus(page, 1440, { failMenus: true });

    await expect(page.getByText(SUBTITLE, { exact: true })).toBeVisible();
    const menuCard = await cardOf(page, '공개 메뉴');
    await expect(
      menuCard.getByRole('alert').filter({ hasText: '메뉴 설정을 불러오지 못했습니다' }),
    ).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: '공개 화면 테마' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Home 포트폴리오 섹션' })).toBeVisible();
  });

  test('설정 조회가 실패해도 공개 메뉴 카드는 정상이고 실패 문구는 각자의 카드 안에 있다 (규약 7)', async ({
    page,
  }) => {
    await openMenus(page, 1440, { failSettings: true });

    await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(5);
    const home = await cardOf(page, 'Home 포트폴리오 섹션');
    const themeCard = await cardOf(page, '공개 화면 테마');
    await expect(home.getByRole('alert')).toContainText('Home 섹션 설정을 불러오지 못했습니다');
    await expect(themeCard.getByRole('alert')).toContainText(
      '공개 화면 테마를 불러오지 못했습니다',
    );
  });
});

test.describe('메뉴 설정: 두 열 배치 (규약 3)', () => {
  for (const width of WIDTHS) {
    const twoColumns = width >= TWO_COLUMN_FROM;
    test(`${width}px: ${twoColumns ? '같은 폭 두 열(간격 24, 위쪽 맞춤), 왼쪽 공개 메뉴·오른쪽 Home 섹션 아래 테마' : '한 열이고 공개 메뉴 → Home 섹션 → 테마 순서'}`, async ({
      page,
    }) => {
      await openMenus(page, width);
      const menu = await rectOf(await cardOf(page, '공개 메뉴'));
      const home = await rectOf(await cardOf(page, 'Home 포트폴리오 섹션'));
      const theme = await rectOf(await cardOf(page, '공개 화면 테마'));

      if (twoColumns) {
        expect(Math.abs(menu.width - home.width), '같은 폭').toBeLessThanOrEqual(TOLERANCE);
        expect(Math.abs(home.x - right(menu) - COLUMN_GAP), '간격 24').toBeLessThanOrEqual(PX);
        expect(Math.abs(menu.y - home.y), '위쪽 맞춤').toBeLessThanOrEqual(PX);
        expect(Math.abs(theme.x - home.x), '테마는 오른쪽 열').toBeLessThanOrEqual(PX);
        expect(Math.abs(theme.width - home.width), '오른쪽 열 폭').toBeLessThanOrEqual(PX);
        expect(theme.y, '테마는 Home 섹션 아래').toBeGreaterThanOrEqual(bottom(home) - PX);
        expect(right(home), '오른쪽 열은 화면 안').toBeLessThanOrEqual(width + PX);
        await expect(
          page.getByRole('main').locator('.max-w-2xl'),
          '옛 max-w-2xl은 없다',
        ).toHaveCount(0);
        expect(
          await naturalHeightGap(await cardOf(page, '공개 메뉴')),
          '왼쪽 카드는 오른쪽 열 높이에 맞춰 늘어나지 않는다',
        ).toBeLessThanOrEqual(PX + 1);
      } else {
        for (const card of [home, theme]) {
          expect(Math.abs(card.x - menu.x), '왼쪽 맞춤').toBeLessThanOrEqual(PX);
          expect(Math.abs(card.width - menu.width), '같은 폭').toBeLessThanOrEqual(PX);
        }
        expect(home.y, 'Home 섹션은 공개 메뉴 아래').toBeGreaterThanOrEqual(bottom(menu) - PX);
        expect(theme.y, '테마는 Home 섹션 아래').toBeGreaterThanOrEqual(bottom(home) - PX);
      }
      await expectNoHorizontalOverflow(page, '메뉴 설정');
    });
  }

  test('카드 안 순서는 h2 → 설명 → 내용이고 설명은 text-b5·muted, h2는 text-b4-medium·strong이다 (규약 4)', async ({
    page,
  }) => {
    await openMenus(page, 1440);

    const cases = [
      {
        title: '공개 메뉴',
        description: /끈 메뉴는 공개 사이트/,
        content: page.getByRole('main').getByRole('list'),
      },
      {
        title: 'Home 포트폴리오 섹션',
        description: /켠 섹션만 Home에 나옵니다/,
        content: page.getByRole('group', { name: 'Home 포트폴리오 섹션' }),
      },
      {
        title: '공개 화면 테마',
        description: /공개 사이트에만 적용됩니다/,
        content: page.getByRole('radiogroup', { name: '공개 화면 테마' }),
      },
    ];
    for (const { title, description, content } of cases) {
      const heading = cardHeading(page, title);
      const text = (await cardOf(page, title)).getByText(description);
      await expect(heading).toHaveClass(/text-b4-medium/);
      await expect(heading).toHaveClass(/text-strong/);
      await expect(text).toHaveClass(/text-b5/);
      await expect(text).toHaveClass(/text-muted/);
      const [h, d, c] = [await rectOf(heading), await rectOf(text), await rectOf(content)];
      expect(d.y, `${title}: 설명은 제목 아래`).toBeGreaterThanOrEqual(bottom(h) - PX);
      expect(c.y, `${title}: 내용은 설명 아래`).toBeGreaterThanOrEqual(bottom(d) - PX);
    }
  });
});

interface LineEdges {
  topWidth: string;
  topColor: string;
  bottomWidth: string;
  bottomColor: string;
}

async function edgesOf(row: Locator): Promise<LineEdges> {
  return row.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      topWidth: style.borderTopWidth,
      topColor: style.borderTopColor,
      bottomWidth: style.borderBottomWidth,
      bottomColor: style.borderBottomColor,
    };
  });
}

/** 줄 사이에만 1px admin-line이 있고 첫 줄 위·마지막 줄 아래에는 없다. 위 줄의 아래선이든 아래 줄의 윗선이든 인정한다. */
async function expectSeparatorsBetweenOnly(rows: Locator[], theme: Theme, label: string) {
  const line = token('adminLine', theme);
  const edges = await Promise.all(rows.map(edgesOf));
  edges.forEach((edge, index) => {
    const hasBelow = index < edges.length - 1;
    const drawnBelow = edge.bottomWidth === '1px' && edge.bottomColor === line;
    const drawnAbove =
      hasBelow && edges[index + 1]!.topWidth === '1px' && edges[index + 1]!.topColor === line;
    if (hasBelow) {
      expect(drawnBelow !== drawnAbove, `${label} ${index + 1}번째와 다음 줄 사이에 선 하나`).toBe(
        true,
      );
    } else {
      expect(edge.bottomWidth, `${label} 마지막 줄 아래는 선이 없다`).toBe('0px');
    }
  });
  expect(edges[0]!.topWidth, `${label} 첫 줄 위는 선이 없다`).toBe('0px');
}

test.describe('메뉴 설정: 스위치 줄 (규약 5)', () => {
  test('공개 메뉴 5줄: 왼쪽 장식 아이콘 20(muted), 이름(text-b4-medium)과 그 아래 주소(text-b5·muted), 오른쪽 스위치', async ({
    page,
  }) => {
    await openMenus(page, 1440);

    for (const label of MENU_LABELS) {
      const row = rowOf(menuSwitch(page, label));
      const icon = row.locator('svg').first();
      const name = row.getByText(label, { exact: true });
      await expect(icon, `${label} 아이콘`).toHaveClass(new RegExp(MENU_ICONS[label]!));
      await expect(icon).toHaveAttribute('aria-hidden', 'true');
      await expect(name).toHaveClass(/text-b4-medium/);
      const [i, n, s] = [
        await rectOf(icon),
        await rectOf(name),
        await rectOf(menuSwitch(page, label)),
      ];
      expect(Math.abs(i.width - ICON_SIZE), `${label} 아이콘 폭`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(i.height - ICON_SIZE), `${label} 아이콘 높이`).toBeLessThanOrEqual(0.5);
      expect(i.x, `${label}: 아이콘은 이름 왼쪽`).toBeLessThan(n.x);
      expect(s.x, `${label}: 스위치는 이름 오른쪽`).toBeGreaterThan(right(n));
      expect(
        await icon.evaluate((element) => getComputedStyle(element).color),
        `${label} 아이콘 색은 muted`,
      ).toBe(token('muted', LIGHT));
    }
    for (const [label, href] of [
      ['Home', '/'],
      ['Blog', '/blog'],
      ['Projects', '/projects'],
      ['About', '/about'],
      ['Contact', '/about#contact'],
    ] as const) {
      const row = rowOf(menuSwitch(page, label));
      const address = row.getByText(href, { exact: true });
      await expect(address, `${label} 주소`).toHaveClass(/text-b5/);
      await expect(address).toHaveClass(/text-muted/);
      const [n, a] = [await rectOf(row.getByText(label, { exact: true })), await rectOf(address)];
      expect(a.y, `${label}: 주소는 이름 아래`).toBeGreaterThanOrEqual(bottom(n) - PX);
      expect(Math.abs(a.x - n.x), `${label}: 주소는 이름과 왼쪽 맞춤`).toBeLessThanOrEqual(PX);
    }
  });

  for (const theme of THEMES) {
    test(`공개 메뉴·Home 섹션: 줄 사이에만 1px admin-line이 있고 목록 자체의 테두리는 없다 (${theme})`, async ({
      page,
    }) => {
      await openMenus(page, 1440, { theme });

      const menuRows = MENU_LABELS.map((label) => rowOf(menuSwitch(page, label)));
      await expectSeparatorsBetweenOnly(menuRows, theme, '공개 메뉴');
      const sectionRows = SECTIONS.map(({ name }) => rowOf(page.getByRole('switch', { name })));
      await expectSeparatorsBetweenOnly(sectionRows, theme, 'Home 섹션');
      const list = await edgesOf(page.getByRole('main').getByRole('list'));
      expect([list.topWidth, list.bottomWidth], '목록 테두리 없음').toEqual(['0px', '0px']);
      const group = await edgesOf(page.getByRole('group', { name: 'Home 포트폴리오 섹션' }));
      expect([group.topWidth, group.bottomWidth], '묶음 테두리 없음').toEqual(['0px', '0px']);
    });
  }

  test('Home 섹션 3줄: 아이콘(User·Cpu·LayoutGrid) 20, 이름 text-b4-medium, 오른쪽 스위치', async ({
    page,
  }) => {
    await openMenus(page, 1440);

    for (const { label, name, icon } of SECTIONS) {
      const sw = page.getByRole('switch', { name });
      const row = rowOf(sw);
      const svg = row.locator('svg').first();
      await expect(svg, `${label} 아이콘`).toHaveClass(new RegExp(icon));
      await expect(svg).toHaveAttribute('aria-hidden', 'true');
      const text = row.getByText(label, { exact: true });
      await expect(text).toHaveClass(/text-b4-medium/);
      const [i, n, s] = [await rectOf(svg), await rectOf(text), await rectOf(sw)];
      expect(Math.abs(i.width - ICON_SIZE)).toBeLessThanOrEqual(0.5);
      expect(i.x).toBeLessThan(n.x);
      expect(s.x).toBeGreaterThan(right(n));
    }
  });

  test('Home 줄의 도움말과 aria-describedby는 그대로이고 목록(list)은 공개 메뉴 하나뿐이다', async ({
    page,
  }) => {
    await openMenus(page, 1440);

    await expect(menuSwitch(page, 'Home')).toHaveAccessibleDescription(
      'Home을 꺼도 로고를 누르면 홈으로 갑니다.',
    );
    await expect(page.getByRole('main').getByRole('list')).toHaveCount(1);
  });
});

test.describe('스위치 색 (규약 1)', () => {
  for (const theme of THEMES) {
    test(`${theme}: 꺼진 스위치는 switch-off, 켜진 스위치는 primary-strong, 크기 48×28·터치 영역 44는 그대로다`, async ({
      page,
    }) => {
      await openMenus(page, 1440, { theme });
      const off = menuSwitch(page, 'Projects');
      const on = menuSwitch(page, 'Blog');
      await expect(off).toHaveAttribute('aria-checked', 'false');
      await expect(on).toHaveAttribute('aria-checked', 'true');

      const background = (locator: Locator) =>
        locator.evaluate((element) => getComputedStyle(element).backgroundColor);
      expect(await background(off), '꺼짐').toBe(token('switchOff', theme));
      expect(await background(on), '켜짐').toBe(token('primaryStrong', theme));
      const box = await rectOf(off);
      expect(Math.abs(box.width - SWITCH_WIDTH)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(box.height - SWITCH_HEIGHT)).toBeLessThanOrEqual(0.5);
      // 터치 영역: 보이는 크기 밖(위·아래 8px)에서도 이 스위치가 눌린다.
      const hit = await off.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const centerX = x + width / 2;
        return [y - 7, y + height + 7].map(
          (pointY) => document.elementFromPoint(centerX, pointY) === element,
        );
      });
      expect(hit, '위·아래 터치 영역').toEqual([true, true]);
    });
  }

  test('Dark에서 꺼진 스위치와 켜진 스위치는 뚜렷이 다른 색이다(옛 문제: 거의 같은 파랑)', async ({
    page,
  }) => {
    await openMenus(page, 1440, { theme: 'dark' });

    const [off, on] = await Promise.all(
      [menuSwitch(page, 'Projects'), menuSwitch(page, 'Blog')].map((locator) =>
        locator.evaluate((element) => getComputedStyle(element).backgroundColor),
      ),
    );
    expect(off).not.toBe(TRANSPARENT);
    const channels = (color: string) => (color.match(/\d+/g) ?? []).slice(0, 3).map(Number);
    const onChannels = channels(on!);
    const distance = Math.hypot(
      ...channels(off!).map((value, index) => value - onChannels[index]!),
    );
    expect(distance).toBeGreaterThanOrEqual(MIN_SWITCH_COLOR_DISTANCE);
  });

  for (const theme of THEMES) {
    test(`${theme}: 관리자 테마 전환 버튼(ThemeToggle)의 트랙은 그대로 toggle-track이다 (회귀)`, async ({
      page,
    }) => {
      await openMenus(page, 1440, { theme });

      const toggle = page.getByRole('switch', { name: '다크 모드' });
      expect(await toggle.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
        token('toggleTrack', theme),
      );
    });
  }
});

// ---------- 공개 화면 테마 선택 ----------

interface BoxEdge {
  radius: string;
  borderWidth: string;
  borderColor: string;
  outlineWidth: string;
  outlineColor: string;
  boxShadow: string;
}

async function edgeOfBox(box: Locator): Promise<BoxEdge> {
  return box.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      radius: style.borderTopLeftRadius,
      borderWidth: style.borderTopWidth,
      borderColor: style.borderTopColor,
      outlineWidth: style.outlineStyle === 'none' ? '0px' : style.outlineWidth,
      outlineColor: style.outlineColor,
      boxShadow: style.boxShadow,
    };
  });
}

function drawsPrimaryTwoPx(edge: BoxEdge, theme: Theme): boolean {
  const primary = token('primaryStrong', theme);
  return (
    (edge.borderWidth === '2px' && edge.borderColor === primary) ||
    (edge.outlineWidth === '2px' && edge.outlineColor === primary) ||
    edge.boxShadow.includes(primary)
  );
}

/** 상자 왼쪽 위 기준의 안쪽 요소 위치. 스크롤 상태와 상관없이 "상자 안에서 움직였는지"만 본다. */
async function offsetsInBox(box: Locator): Promise<Rect[]> {
  return box.evaluate((element) => {
    const origin = element.getBoundingClientRect();
    return Array.from(element.querySelectorAll('input, svg, span, div, p'))
      .map((node) => node.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .map((rect) => ({
        x: Math.round((rect.x - origin.x) * 10) / 10,
        y: Math.round((rect.y - origin.y) * 10) / 10,
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
      }));
  });
}

/** 그림의 가장자리 4px 안쪽 한 점에 실제로 칠해진 배경색(투명이면 부모 쪽으로 올라간다). 가로 비율은 0~1. */
async function paintedColorAt(thumbnail: Locator, fraction: 'left' | 'right'): Promise<string> {
  await thumbnail.scrollIntoViewIfNeeded();
  return thumbnail.evaluate((element, side) => {
    const rect = element.getBoundingClientRect();
    const inset = 4;
    const pointX = side === 'left' ? rect.left + inset : rect.right - inset;
    let node: Element | null = document.elementFromPoint(pointX, rect.top + inset);
    while (node) {
      const background = getComputedStyle(node).backgroundColor;
      if (background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent') return background;
      node = node.parentElement;
    }
    return 'none';
  }, fraction);
}

test.describe('공개 화면 테마 선택 상자 (규약 6)', () => {
  for (const width of WIDTHS) {
    test(`${width}px: 카드 안쪽 폭 420 이상이면 세 열, 아니면 한 열이고 그림이 왼쪽에 온다`, async ({
      page,
    }) => {
      await openMenus(page, width);
      const inner = await innerWidthOf(await cardOf(page, '공개 화면 테마'));
      const boxes = await Promise.all(
        THEME_OPTIONS.map(({ name }) => rectOf(boxOfRadio(page, name))),
      );

      if (inner >= THEME_THREE_COLUMN_FROM) {
        for (const box of boxes)
          expect(Math.abs(box.y - boxes[0]!.y), '같은 줄').toBeLessThanOrEqual(PX);
        expect(boxes[1]!.x).toBeGreaterThan(right(boxes[0]!) - PX);
        expect(boxes[2]!.x).toBeGreaterThan(right(boxes[1]!) - PX);
        for (const box of boxes) {
          expect(Math.abs(box.width - boxes[0]!.width), '같은 폭').toBeLessThanOrEqual(TOLERANCE);
        }
        // 세 열: 그림은 위, 라디오와 이름은 아래.
        for (const { name, testId } of THEME_OPTIONS) {
          const [thumb, input] = [
            await rectOf(page.getByTestId(testId)),
            await rectOf(radio(page, name)),
          ];
          expect(input.y, `${name}: 라디오는 그림 아래`).toBeGreaterThanOrEqual(bottom(thumb) - PX);
        }
      } else {
        for (let index = 1; index < boxes.length; index += 1) {
          expect(boxes[index]!.y, '아래로 쌓인다').toBeGreaterThanOrEqual(
            bottom(boxes[index - 1]!) - PX,
          );
          expect(Math.abs(boxes[index]!.x - boxes[0]!.x)).toBeLessThanOrEqual(PX);
        }
        for (const { name, testId } of THEME_OPTIONS) {
          const [thumb, input] = [
            await rectOf(page.getByTestId(testId)),
            await rectOf(radio(page, name)),
          ];
          expect(thumb.x, `${name}: 그림은 라디오 왼쪽`).toBeLessThan(input.x);
        }
      }
      await expectNoHorizontalOverflow(page, '메뉴 설정');
    });
  }

  for (const theme of THEMES) {
    test(`${theme}: 상자는 radius 8, 고른 상자만 2px primary-strong 테두리이고 나머지는 1px border-strong이다`, async ({
      page,
    }) => {
      await openMenus(page, 1440, { theme, publicTheme: 'DARK' });

      for (const { name, value } of THEME_OPTIONS) {
        const edge = await edgeOfBox(boxOfRadio(page, name));
        expect(edge.radius, `${name} radius`).toBe(BOX_RADIUS);
        if (value === 'DARK') {
          expect(drawsPrimaryTwoPx(edge, theme), `${name}: 고른 상자는 2px primary-strong`).toBe(
            true,
          );
        } else {
          expect(edge.borderWidth, `${name}: 나머지는 1px`).toBe('1px');
          expect(edge.borderColor, `${name}: border-strong`).toBe(token('borderStrong', theme));
        }
      }
    });
  }

  test('다른 상자를 골라도 상자 크기와 안의 요소 위치가 움직이지 않는다', async ({ page }) => {
    await openMenus(page, 1440, { publicTheme: 'LIGHT' });
    const snapshot = async () =>
      Promise.all(
        THEME_OPTIONS.map(async ({ name }) => {
          const box = boxOfRadio(page, name);
          const { width, height } = await rectOf(box);
          return { size: [Math.round(width), Math.round(height)], inside: await offsetsInBox(box) };
        }),
      );
    const before = await snapshot();

    await radio(page, '다크').click();
    await expect(radio(page, '다크')).toBeChecked();
    await expect(
      page.locator('[aria-live="polite"]').filter({ hasText: '다크로 바꿨습니다' }),
    ).toBeVisible();

    expect(await snapshot()).toEqual(before);
    expect(drawsPrimaryTwoPx(await edgeOfBox(boxOfRadio(page, '다크')), LIGHT)).toBe(true);
    expect(drawsPrimaryTwoPx(await edgeOfBox(boxOfRadio(page, '라이트')), LIGHT)).toBe(false);
  });

  test('상자의 그림 자리를 눌러도 그 라디오가 골라지고 PATCH가 한 번 나간다(label 전체가 누르는 영역)', async ({
    page,
  }) => {
    const api = await openMenus(page, 1440, { publicTheme: 'LIGHT' });

    await page.getByTestId('theme-thumbnail-dark').click();

    await expect(radio(page, '다크')).toBeChecked();
    expect(api.changes()).toHaveLength(1);
    expect(api.changes()[0]!.body).toEqual({ publicTheme: 'DARK' });
  });

  test('그림 세 개는 장식(aria-hidden)이고 1px border 테두리가 있다', async ({ page }) => {
    await openMenus(page, 1440);

    for (const { testId } of THEME_OPTIONS) {
      const thumbnail = page.getByTestId(testId);
      await expect(thumbnail).toHaveAttribute('aria-hidden', 'true');
      const width = await thumbnail.evaluate((element) => {
        const own = getComputedStyle(element).borderTopWidth;
        if (own !== '0px') return own;
        const inner = element.firstElementChild;
        return inner ? getComputedStyle(inner).borderTopWidth : own;
      });
      expect(width, `${testId} 테두리`).toBe('1px');
    }
  });

  for (const adminTheme of THEMES) {
    test(`관리자가 ${adminTheme}여도 라이트 그림은 늘 라이트 색, 다크 그림은 늘 다크 색이고 기기 설정은 왼쪽 라이트·오른쪽 다크다`, async ({
      page,
    }) => {
      await openMenus(page, 1440, { theme: adminTheme });

      expect(await paintedColorAt(page.getByTestId('theme-thumbnail-light'), 'left')).toBe(
        token('surface', 'light'),
      );
      expect(await paintedColorAt(page.getByTestId('theme-thumbnail-dark'), 'left')).toBe(
        token('surface', 'dark'),
      );
      const system = page.getByTestId('theme-thumbnail-system');
      expect(await paintedColorAt(system, 'left'), '기기 설정 왼쪽 반').toBe(
        token('surface', 'light'),
      );
      expect(await paintedColorAt(system, 'right'), '기기 설정 오른쪽 반').toBe(
        token('surface', 'dark'),
      );
    });
  }

  test('"기기 설정" 도움말은 상자들 아래 한 줄이고 그 라디오의 설명으로 이어지며 이름에는 섞이지 않는다', async ({
    page,
  }) => {
    await openMenus(page, 1440);

    const help = page.getByText(SYSTEM_HELP, { exact: true });
    await expect(help).toBeVisible();
    await expect(radio(page, '기기 설정')).toHaveAccessibleDescription(SYSTEM_HELP);
    await expect(radio(page, '기기 설정')).toHaveAccessibleName('기기 설정');
    const [h, ...boxes] = [
      await rectOf(help),
      ...(await Promise.all(THEME_OPTIONS.map(({ name }) => rectOf(boxOfRadio(page, name))))),
    ];
    for (const box of boxes)
      expect(h.y, '도움말은 상자들 아래').toBeGreaterThanOrEqual(bottom(box) - PX);
    await expect(page.getByText(SYSTEM_HELP)).toHaveCount(1);
  });

  test('저장 중에는 세 상자가 모두 잠기고 흐려진다', async ({ page }) => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    await openMenus(page, 1440, {
      publicTheme: 'LIGHT',
      responder: async (call) => {
        if (call.method === 'PATCH') await gate;
        return undefined;
      },
    });

    await radio(page, '다크').click();

    for (const { name } of THEME_OPTIONS) {
      await expect(radio(page, name)).toBeDisabled();
      const opacity = await boxOfRadio(page, name).evaluate(
        (element) => getComputedStyle(element).opacity,
      );
      expect(Number(opacity), `${name} 상자는 흐려진다`).toBeLessThan(1);
    }
    release();
    for (const { name } of THEME_OPTIONS) await expect(radio(page, name)).toBeEnabled();
    for (const { name } of THEME_OPTIONS) {
      const opacity = await boxOfRadio(page, name).evaluate(
        (element) => getComputedStyle(element).opacity,
      );
      expect(Number(opacity), `${name}: 풀리면 선명하다`).toBe(1);
    }
  });
});

test.describe('메뉴 설정: 키보드 (접근성)', () => {
  test('Tab 순서는 공개 메뉴 5개 → Home 섹션 3개 → 고른 테마 라디오이다', async ({ page }) => {
    await openMenus(page, 1440, { publicTheme: 'DARK' });
    await menuSwitch(page, 'Home').focus();

    const names: string[] = [];
    for (let step = 0; step < 8; step += 1) {
      await page.keyboard.press('Tab');
      names.push(
        await page.evaluate(() => {
          const active = document.activeElement as HTMLElement | null;
          return (
            active?.getAttribute('aria-label') ??
            active?.closest('label')?.textContent?.trim() ??
            ''
          );
        }),
      );
    }

    expect(names.slice(0, 7)).toEqual([
      'Blog 표시',
      'Projects 표시',
      'About 표시',
      'Contact 표시',
      '프로필 소개 표시',
      '기술 로고 표시',
      '대표 프로젝트 표시',
    ]);
    expect(names[7]).toContain('다크');
  });

  test('라디오에 키보드로 닿으면 포커스 표시가 보이고 화살표로 옮기면 그 값을 저장한다', async ({
    page,
  }) => {
    const api = await openMenus(page, 1440, { publicTheme: 'LIGHT' });
    await page.getByRole('switch', { name: '대표 프로젝트 표시' }).focus();

    await page.keyboard.press('Tab');
    await expect(radio(page, '라이트')).toBeFocused();
    const visible = await Promise.all(
      [radio(page, '라이트'), boxOfRadio(page, '라이트')].map((locator) =>
        locator.evaluate((element) => {
          const style = getComputedStyle(element);
          return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
        }),
      ),
    );
    expect(visible.some(Boolean), '라디오 또는 그 상자에 포커스 표시').toBe(true);

    await page.keyboard.press('ArrowRight');

    // 저장 중에는 셋 다 잠겨 포커스를 잃을 수 있으므로(규약 6) 포커스는 보지 않는다.
    await expect(radio(page, '다크')).toBeChecked();
    expect(api.changes().map((call) => call.body)).toEqual([{ publicTheme: 'DARK' }]);
  });
});

test.describe('메뉴 설정: 접근성·가로 넘침 (필수 검증)', () => {
  for (const theme of THEMES) {
    test(`메뉴 설정(${theme})에서 serious·critical 위반이 없다`, async ({ page }) => {
      await openMenus(page, 1440, { theme });

      const { violations } = await new AxeBuilder({ page }).analyze();

      expect(
        violations.filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? '')),
      ).toEqual([]);
    });
  }

  test('375px에서 스위치·상자의 눌리는 영역이 44 이상이다', async ({ page }) => {
    await openMenus(page, 375);

    for (const sw of await page.getByRole('main').getByRole('switch').all()) {
      const box = await rectOf(sw);
      // 보이는 크기 48×28에 터치 영역(after:-inset-2)을 더하면 64×44다.
      expect(box.height + 16, '스위치 터치 높이').toBeGreaterThanOrEqual(CONTROL_SIZE);
    }
    for (const { name } of THEME_OPTIONS) {
      expect(
        (await rectOf(boxOfRadio(page, name))).height,
        `${name} 상자 높이`,
      ).toBeGreaterThanOrEqual(CONTROL_SIZE);
    }
  });
});

// ---------- 보안 설정 ----------

interface MockSession {
  id: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}
interface MockAudit {
  id: string;
  createdAt: string;
  result: 'SUCCESS' | 'DENIED' | 'ERROR';
  githubLogin: string | null;
  userAgent: string | null;
}

const SESSION_CURRENT = '11111111-1111-4111-8111-111111111111';
const SESSION_LAPTOP = '22222222-2222-4222-8222-222222222222';
const SESSION_PHONE = '33333333-3333-4333-8333-333333333333';
const FIXED_SESSIONS: MockSession[] = [
  {
    id: SESSION_CURRENT,
    createdAt: '2026-12-01T01:00:00.000Z',
    expiresAt: '2026-12-08T01:00:00.000Z',
    current: true,
  },
  {
    id: SESSION_LAPTOP,
    createdAt: '2026-11-29T01:00:00.000Z',
    expiresAt: '2026-12-06T01:00:00.000Z',
    current: false,
  },
  {
    id: SESSION_PHONE,
    createdAt: '2026-11-28T01:00:00.000Z',
    expiresAt: '2026-12-05T01:00:00.000Z',
    current: false,
  },
];
const FIXED_AUDITS: MockAudit[] = [
  {
    id: '3',
    createdAt: '2026-12-01T01:00:00.000Z',
    result: 'SUCCESS',
    githubLogin: 'dummy-admin-login',
    userAgent:
      'Mozilla/5.0 (dummy-ua-success) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  },
  {
    id: '2',
    createdAt: '2026-11-29T01:00:00.000Z',
    result: 'DENIED',
    githubLogin: 'dummy-intruder-login',
    userAgent: 'dummy-ua-denied',
  },
  {
    id: '1',
    createdAt: '2026-11-28T01:00:00.000Z',
    result: 'ERROR',
    githubLogin: null,
    userAgent: null,
  },
];

interface SecurityMock {
  deletes: string[];
}

/** 보안 설정 API 흉내. DELETE(204)는 그 세션을 목록에서 뺀다. failRevoke면 404로 답하고 목록은 그대로다. */
async function mockSecurityApi(
  page: Page,
  options: { sessions?: MockSession[]; audits?: MockAudit[]; failRevoke?: boolean } = {},
): Promise<SecurityMock> {
  let sessions = (options.sessions ?? FIXED_SESSIONS).map((session) => ({ ...session }));
  const deletes: string[] = [];
  await page.route(`**${SECURITY_API}**`, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (request.method() === 'DELETE' && pathname.startsWith(SESSIONS_API)) {
      deletes.push(pathname);
      if (options.failRevoke) {
        await route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'SESSION_NOT_FOUND' }),
        });
        return;
      }
      sessions = sessions.filter((session) => session.id !== pathname.slice(SESSIONS_API.length));
      await route.fulfill({ status: 204 });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ loginAudits: options.audits ?? FIXED_AUDITS, sessions }),
    });
  });
  return { deletes };
}

interface SecurityOpenOptions {
  theme?: Theme;
  sessions?: MockSession[];
  audits?: MockAudit[];
  failRevoke?: boolean;
}

async function openSecurity(page: Page, width: number, options: SecurityOpenOptions = {}) {
  const { theme = LIGHT } = options;
  await pinTheme(page, theme);
  await freezeColorTransitions(page);
  await page.setViewportSize({ width, height: 900 });
  const api = await mockSecurityApi(page, options);
  await page.goto(SECURITY_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '보안 설정' })).toBeVisible();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  return api;
}

const sessionsCard = (page: Page) => cardOf(page, '활성 세션');
const logoutCard = (page: Page) => cardOf(page, '모든 기기에서 로그아웃');
const auditRegion = (page: Page) =>
  page
    .getByRole('region', { name: '로그인 기록', exact: true })
    .and(page.locator('[tabindex="0"]'));
const sessionRows = async (page: Page) => (await sessionsCard(page)).getByRole('listitem');
const revokeButton = (page: Page) => page.getByRole('button', { name: '폐기', exact: true });

test.describe('보안 설정: 제목 줄과 순서 (규약 8·9)', () => {
  for (const width of WIDTHS) {
    test(`${width}px: h1·안내 → 활성 세션 카드 → 로그인 기록 표 → 모든 기기에서 로그아웃 카드 순서이고 간격 24, 가로로 넘치지 않는다`, async ({
      page,
    }) => {
      await openSecurity(page, width);
      const heading = page.getByRole('heading', { level: 1, name: '보안 설정' });
      const subtitle = page.getByText('최근 로그인 기록과 로그인된 기기를 확인합니다.', {
        exact: true,
      });
      await expect(heading).toHaveClass(/text-admin-title/);
      await expect(subtitle).toHaveClass(/text-b5/);
      await expect(subtitle).toHaveClass(/text-muted/);

      const [s, sessions, auditTitle, audits, logout] = [
        await rectOf(subtitle),
        await rectOf(await sessionsCard(page)),
        await rectOf(cardHeading(page, '최근 로그인 기록')),
        await rectOf(auditRegion(page)),
        await rectOf(await logoutCard(page)),
      ];
      expect(sessions.y, '세션 카드는 제목 줄 아래').toBeGreaterThanOrEqual(bottom(s) - PX);
      expect(auditTitle.y, '표는 세션 카드 아래').toBeGreaterThanOrEqual(bottom(sessions) - PX);
      expect(
        Math.abs(auditTitle.y - bottom(sessions) - SECTION_GAP),
        '세션 카드와 표 사이 24',
      ).toBeLessThanOrEqual(TOLERANCE);
      expect(audits.y).toBeGreaterThanOrEqual(bottom(auditTitle) - PX);
      expect(logout.y, '로그아웃 카드는 표 아래').toBeGreaterThanOrEqual(bottom(audits) - PX);
      expect(
        Math.abs(logout.y - bottom(audits) - SECTION_GAP),
        '표와 로그아웃 카드 사이 24',
      ).toBeLessThanOrEqual(TOLERANCE);
      await expectNoHorizontalOverflow(page, '보안 설정');
    });
  }

  test('불러오지 못해도 제목 줄이 있고 "모든 기기에서 로그아웃" 카드는 그대로 보인다', async ({
    page,
  }) => {
    await pinTheme(page, LIGHT);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route(`**${SECURITY_API}**`, (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{"code":"X"}' }),
    );
    await page.goto(SECURITY_PATH);

    await expect(page.getByRole('heading', { level: 1, name: '보안 설정' })).toBeVisible();
    await expect(
      page.getByRole('alert').filter({ hasText: '보안 정보를 불러오지 못했습니다' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: '모두 로그아웃' })).toBeVisible();
    await expect(page.getByRole('button', { name: '모든 기기에서 로그아웃' })).toHaveCount(0);
  });
});

test.describe('보안 설정: 활성 세션 카드 (규약 10)', () => {
  for (const theme of THEMES) {
    test(`${theme}: 줄마다 44 정사각형(radius 8)에 KeyRound, 지금 세션은 info 네모와 "현재 세션" 표시, 다른 세션은 neutral 네모와 danger "폐기"`, async ({
      page,
    }) => {
      await openSecurity(page, 1440, { theme });
      const rows = await sessionRows(page);
      await expect(rows).toHaveCount(3);

      for (const [index, session] of FIXED_SESSIONS.entries()) {
        const row = rows.nth(index);
        const icon = row.locator('svg').first();
        await expect(icon, `${index + 1}번째 줄 아이콘`).toHaveClass(/lucide-key-round/);
        await expect(icon).toHaveAttribute('aria-hidden', 'true');
        const square = icon.locator('xpath=..');
        const [rect, background, radius] = await Promise.all([
          rectOf(square),
          square.evaluate((element) => getComputedStyle(element).backgroundColor),
          square.evaluate((element) => getComputedStyle(element).borderTopLeftRadius),
        ]);
        expect(Math.abs(rect.width - SQUARE_SIZE)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(rect.height - SQUARE_SIZE)).toBeLessThanOrEqual(0.5);
        expect(radius).toBe(SQUARE_RADIUS);
        expect(background).toBe(
          session.current ? token('infoBg', theme) : token('neutralBg', theme),
        );
        if (session.current) {
          const tag = row.getByText('현재 세션', { exact: true });
          await expect(tag).toBeVisible();
          expect(await tag.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
            token('infoBg', theme),
          );
          expect(await tag.evaluate((element) => getComputedStyle(element).color)).toBe(
            token('infoText', theme),
          );
          await expect(row.getByRole('button')).toHaveCount(0);
        } else {
          const button = row.getByRole('button', { name: '폐기', exact: true });
          const danger = status('danger', theme);
          expect(
            await button.evaluate((element) => getComputedStyle(element).backgroundColor),
          ).toBe(danger.background);
          expect(await button.evaluate((element) => getComputedStyle(element).color)).toBe(
            danger.text,
          );
          expect((await rectOf(button)).height).toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
        }
      }
    });
  }

  test('줄의 글: "<시각> 로그인"(text-b5-medium·strong)과 "<시각> 만료"(text-b5·muted)가 왼쪽, 표시·버튼이 오른쪽에 있다', async ({
    page,
  }) => {
    await openSecurity(page, 1440);
    const rows = await sessionRows(page);

    for (let index = 0; index < 3; index += 1) {
      const row = rows.nth(index);
      const login = row.getByText(/ 로그인$/);
      const expires = row.getByText(/ 만료$/);
      await expect(login).toHaveClass(/text-b5-medium/);
      await expect(login).toHaveClass(/text-strong/);
      await expect(expires).toHaveClass(/text-b5/);
      await expect(expires).toHaveClass(/text-muted/);
      expect(await login.evaluate((element) => getComputedStyle(element).color)).toBe(
        token('strong', LIGHT),
      );
      const [l, e, action] = [
        await rectOf(login),
        await rectOf(expires),
        await rectOf(
          index === 0 ? row.getByText('현재 세션', { exact: true }) : row.getByRole('button'),
        ),
      ];
      expect(e.y, '만료는 로그인 아래').toBeGreaterThanOrEqual(bottom(l) - PX);
      expect(action.x, '표시·버튼은 글 오른쪽').toBeGreaterThan(right(l) - PX);
    }
  });

  test('줄 사이에만 1px admin-line이 있다(마지막 줄 아래는 없음)', async ({ page }) => {
    await openSecurity(page, 1440);
    const rows = await sessionRows(page);

    await expectSeparatorsBetweenOnly([rows.nth(0), rows.nth(1), rows.nth(2)], LIGHT, '활성 세션');
  });

  test('"폐기" 버튼의 설명은 그 줄의 로그인 시각이고 이름은 "폐기" 그대로다', async ({ page }) => {
    await openSecurity(page, 1440);
    const rows = await sessionRows(page);

    for (const index of [1, 2]) {
      const row = rows.nth(index);
      const button = row.getByRole('button', { name: '폐기', exact: true });
      const loginText = (await row.getByText(/ 로그인$/).textContent())!.trim();
      await expect(button).toHaveAccessibleDescription(loginText);
    }
  });

  test('375px: 글은 줄을 바꾸어도 "폐기" 글자는 한 줄이고 버튼이 줄 안에 있다', async ({
    page,
  }) => {
    await openSecurity(page, 375);
    const rows = await sessionRows(page);

    const rowRect = await rectOf(rows.nth(1));
    const button = revokeButton(page).first();
    const rect = await rectOf(button);
    expect(right(rect), '버튼은 줄 안').toBeLessThanOrEqual(right(rowRect) + PX);
    expect(rect.height, '버튼이 두 줄로 깨지지 않는다').toBeLessThan(CONTROL_SIZE * 1.5);
    await expectNoHorizontalOverflow(page, '보안 설정');
  });
});

test.describe('보안 설정: 최근 로그인 기록 표 (규약 11)', () => {
  for (const theme of THEMES) {
    test(`${theme}: 카드·바깥 테두리·머리글 배경 없이 칸 아래 선만 있고, 결과는 success·danger 표시, GitHub 로그인은 strong이다`, async ({
      page,
    }) => {
      await openSecurity(page, 1440, { theme });
      const region = auditRegion(page);

      const regionEdges = await region.evaluate((element) => {
        const style = getComputedStyle(element);
        return [
          style.borderTopWidth,
          style.borderLeftWidth,
          style.borderBottomWidth,
          style.borderRightWidth,
        ];
      });
      expect(regionEdges, '스크롤 영역 바깥 테두리 없음').toEqual(['0px', '0px', '0px', '0px']);
      expect(
        await cardHeading(page, '최근 로그인 기록').evaluate((element) => {
          for (let box = element.parentElement; box; box = box.parentElement) {
            const style = getComputedStyle(box);
            if (style.borderTopWidth === '1px' && style.borderTopLeftRadius === '12px') return true;
          }
          return false;
        }),
        '표는 카드 안에 있지 않다',
      ).toBe(false);
      await expect(page.getByRole('columnheader')).toHaveText([
        '시각',
        '결과',
        'GitHub 로그인',
        'User-Agent',
      ]);
      for (const header of await page.getByRole('columnheader').all()) {
        expect(
          await header.evaluate((element) => getComputedStyle(element).backgroundColor),
          '머리글 배경 없음',
        ).toBe(TRANSPARENT);
      }
      const cells = page.getByRole('row').nth(1).getByRole('cell');
      expect(
        await cells.first().evaluate((element) => getComputedStyle(element).borderBottomColor),
      ).toBe(token('adminLine', theme));
      const lastRow = page.getByRole('row').last().getByRole('cell').first();
      expect(
        await lastRow.evaluate((element) => getComputedStyle(element).borderBottomWidth),
        '마지막 줄 아래 선 없음',
      ).toBe('0px');

      const tagColors = async (text: string) => {
        const tag = page.getByRole('table').getByText(text, { exact: true });
        return tag.evaluate((element) => {
          const style = getComputedStyle(element);
          return { background: style.backgroundColor, text: style.color };
        });
      };
      expect(await tagColors('성공')).toEqual(status('success', theme));
      expect(await tagColors('거부')).toEqual(status('danger', theme));
      expect(await tagColors('오류')).toEqual(status('danger', theme));
      const login = page.getByRole('table').getByText('dummy-admin-login', { exact: true });
      expect(await login.evaluate((element) => getComputedStyle(element).color)).toBe(
        token('strong', theme),
      );
    });
  }

  test('375px: 표만 가로로 스크롤하고 그 영역은 이름이 있고 키보드 포커스를 받으며 페이지는 넘치지 않는다', async ({
    page,
  }) => {
    await openSecurity(page, 375);
    const region = auditRegion(page);

    const { scrollWidth, clientWidth } = await region.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    expect(scrollWidth, '표가 영역보다 넓다').toBeGreaterThan(clientWidth);
    await region.focus();
    await expect(region).toBeFocused();
    await expectNoHorizontalOverflow(page, '보안 설정');
  });

  test('기록이 없으면 지금 문구를 보인다', async ({ page }) => {
    await pinTheme(page, LIGHT);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockSecurityApi(page, { audits: [] });
    await page.goto(SECURITY_PATH);

    await expect(page.getByText('로그인 기록이 없습니다.')).toBeVisible();
  });
});

test.describe('보안 설정: 모든 기기에서 로그아웃 카드 (규약 12)', () => {
  for (const theme of THEMES) {
    test(`${theme}: h2·설명이 왼쪽, danger "모두 로그아웃"(LogOut 아이콘)이 오른쪽, 버튼은 44 이상이다`, async ({
      page,
    }) => {
      await openSecurity(page, 1440, { theme });
      const card = await logoutCard(page);
      const button = card.getByRole('button', { name: '모두 로그아웃', exact: true });
      const description = card.getByText('이 기기를 포함한 모든 세션을 끝냅니다.', { exact: true });

      await expect(description).toHaveClass(/text-b5/);
      await expect(description).toHaveClass(/text-muted/);
      await expect(button.locator('svg')).toHaveClass(/lucide-log-out/);
      const danger = status('danger', theme);
      expect(await button.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
        danger.background,
      );
      expect(await button.evaluate((element) => getComputedStyle(element).color)).toBe(danger.text);
      const [h, d, b] = [
        await rectOf(cardHeading(page, '모든 기기에서 로그아웃')),
        await rectOf(description),
        await rectOf(button),
      ];
      expect(b.x, '버튼은 글 오른쪽').toBeGreaterThan(right(d) - PX);
      expect(b.height).toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
      expect(d.y, '설명은 제목 아래').toBeGreaterThanOrEqual(bottom(h) - PX);
    });
  }

  test('좁으면(375px) 버튼이 글 아랫줄로 내려가고 카드 안에 있다', async ({ page }) => {
    await openSecurity(page, 375);
    const card = await logoutCard(page);
    const button = card.getByRole('button', { name: '모두 로그아웃', exact: true });

    const [description, b, c] = [
      await rectOf(card.getByText('이 기기를 포함한 모든 세션을 끝냅니다.', { exact: true })),
      await rectOf(button),
      await rectOf(card),
    ];
    expect(b.y, '버튼은 아랫줄').toBeGreaterThanOrEqual(bottom(description) - PX);
    expect(right(b)).toBeLessThanOrEqual(right(c) + PX);
    await expectNoHorizontalOverflow(page, '보안 설정');
  });
});

test.describe('보안 설정: 폐기 뒤 포커스 (규약 13)', () => {
  test('폐기를 확인하면 목록에서 그 세션이 빠지고 포커스가 h2 "활성 세션"으로 간다', async ({
    page,
  }) => {
    const api = await openSecurity(page, 1440);

    await revokeButton(page).first().click();
    await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();

    await expect(revokeButton(page)).toHaveCount(1);
    const heading = cardHeading(page, '활성 세션');
    await expect(heading).toBeFocused();
    await expect(heading).toHaveAttribute('tabindex', '-1');
    expect(api.deletes).toEqual([`${SESSIONS_API}${SESSION_LAPTOP}`]);
  });

  test('폐기가 실패해 버튼이 남아 있으면 그 버튼에 포커스가 그대로 있고 안내가 보인다', async ({
    page,
  }) => {
    await openSecurity(page, 1440, { failRevoke: true });
    const button = revokeButton(page).first();

    await button.click();
    await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();

    await expect(
      page.getByRole('alert').filter({ hasText: '세션을 폐기하지 못했습니다' }),
    ).toBeVisible();
    await expect(revokeButton(page)).toHaveCount(2);
    await expect(button).toBeFocused();
  });

  test('확인창에서 취소하면 연 버튼으로 돌아가고 요청은 나가지 않는다', async ({ page }) => {
    const api = await openSecurity(page, 1440);
    const button = revokeButton(page).first();

    await button.click();
    await page.getByRole('dialog').getByRole('button', { name: '취소' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(button).toBeFocused();
    expect(api.deletes).toEqual([]);
  });
});

test.describe('보안 설정: 키보드·접근성 (필수 검증)', () => {
  test('Tab 순서는 폐기 버튼들 → 로그인 기록 표 영역 → 모두 로그아웃이다', async ({ page }) => {
    await openSecurity(page, 1440);
    await revokeButton(page).first().focus();

    await page.keyboard.press('Tab');
    await expect(revokeButton(page).nth(1)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(auditRegion(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: '모두 로그아웃' })).toBeFocused();
  });

  for (const theme of THEMES) {
    test(`보안 설정(${theme})에서 serious·critical 위반이 없다`, async ({ page }) => {
      await openSecurity(page, 1440, { theme });

      const { violations } = await new AxeBuilder({ page }).analyze();

      expect(
        violations.filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? '')),
      ).toEqual([]);
    });
  }
});

// ---------- 독립 검증 보완 (③): 두 열 경계와 아주 긴 값 ----------

test.describe('메뉴 설정: 두 열 경계 (규약 3, 1023·1024)', () => {
  test('1023px는 한 열이고 1024px는 두 열이다', async ({ page }) => {
    await openMenus(page, 1023);
    const narrowMenu = await rectOf(await cardOf(page, '공개 메뉴'));
    const narrowHome = await rectOf(await cardOf(page, 'Home 포트폴리오 섹션'));
    expect(Math.abs(narrowHome.x - narrowMenu.x), '1023: 왼쪽 맞춤').toBeLessThanOrEqual(PX);
    expect(narrowHome.y, '1023: 아래로 쌓인다').toBeGreaterThanOrEqual(bottom(narrowMenu) - PX);
    await expectNoHorizontalOverflow(page, '1023');

    await page.setViewportSize({ width: 1024, height: 900 });
    const wideMenu = await rectOf(await cardOf(page, '공개 메뉴'));
    const wideHome = await rectOf(await cardOf(page, 'Home 포트폴리오 섹션'));
    expect(wideHome.x, '1024: 오른쪽 열').toBeGreaterThan(right(wideMenu) - PX);
    expect(Math.abs(wideHome.y - wideMenu.y), '1024: 위쪽 맞춤').toBeLessThanOrEqual(PX);
    await expectNoHorizontalOverflow(page, '1024');
  });
});

test.describe('보안 설정: 아주 긴 값 (규약 10·11)', () => {
  test('아주 긴 GitHub 로그인과 User-Agent가 있어도 페이지가 가로로 넘치지 않고 표만 스크롤한다', async ({
    page,
  }) => {
    const longLogin = 'dummy-login-'.concat('x'.repeat(120));
    const longAgent = 'Mozilla/5.0 (dummy) '.concat('AppleWebKit/537.36 '.repeat(30));
    const audits: MockAudit[] = [
      {
        id: '9',
        createdAt: '2026-12-01T01:00:00.000Z',
        result: 'SUCCESS',
        githubLogin: longLogin,
        userAgent: longAgent,
      },
    ];
    for (const width of [375, 768, 1440]) {
      await openSecurity(page, width, { audits });
      await expectNoHorizontalOverflow(page, `긴 값 ${width}`);
      await expect(page.getByRole('table')).toBeVisible();
    }
  });
});
