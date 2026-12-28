import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADMIN_CATEGORIES, ADMIN_LIST_IDS, ADMIN_LIST_ROWS } from './fixtures/server';
import { adminScreens } from './helpers/admin';
import {
  editLinks,
  menuItem,
  openRowMenu,
  postRow,
  rowEditLink,
  rowMenu,
  rowMenuButton,
  rowMenuLabel,
} from './helpers/post-list-menu';
import {
  freezeColorTransitions,
  pinTheme,
  THEMES,
  waitForFonts,
  type Theme,
} from './helpers/theme';

// M4-U4 ① 선작성: 관리자 글 목록의 모양과 ⋯ 메뉴 (지시서 동작 규약 1~9). prod 프로젝트, 픽스처 API.
// 요청 본문·재조회·오류 흐름은 admin-posts·admin-post-instant가, 색 규칙·기본 axe는 admin-rule-compliance·admin-axe가 본다.
// 여기서는 새 배치의 계산된 색·크기·위치(두 테마, 1440·1024·768·375·320)와 메뉴가 화면 안에 보이는지, 포커스 복귀,
// 메뉴가 열린 상태의 axe를 본다. 색은 전환(200ms) 중간값을 읽지 않도록 전환을 끈 채(freezeColorTransitions) 잰다.
// 스크린샷 비교는 하지 않는다(시각 회귀는 CI 기준 이미지가 맡는다).

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 375, height: 800 },
  { width: 320, height: 640 },
] as const;
type Size = (typeof SIZES)[number];
const WIDE_ENOUGH_FOR_ONE_LINE = 1024;
const NARROWEST_WIDTH = 320;
const TAB_NAMES = ['전체', '발행', '초안', '예약', '편집 중'];
const TABLE_MIN_WIDTH = 720;
const CONTROL_SIZE = 44;
const PINNED_FROM_WIDTH = 768;
const SEARCH_HEIGHT = 46;
const TAG_HEIGHT = 26;
const DOT_SIZE = 7;
const ICON_SIZE = 19;
const PRIMARY_ICON_SIZE = 18;
const CELL_PADDING_X = 16;
const PX = 1.5;
const ONE_LINE_TOLERANCE_PX = 2;
const BLOCKING_IMPACTS = ['serious', 'critical'];
const DATE_PATTERN = /^\d{4}\.\s\d{1,2}\.\s\d{1,2}\.\s(오전|오후)\s\d{1,2}:\d{2}$/;
const UNPUBLISH_TITLE = '글을 비공개로 바꿀까요?';

// 토큰 값(globals.css, §3.3·§3.3-a). 계산값은 rgb()로 나오므로 hex를 바꿔 비교한다.
const COLORS = {
  strong: { light: '#181a2a', dark: '#ffffff' },
  muted: { light: '#696a75', dark: '#97989f' },
  surface: { light: '#ffffff', dark: '#181a2a' },
  borderStrong: { light: '#dcdddf', dark: '#3b3c4a' },
  adminLine: { light: '#ebeae8', dark: '#242535' },
  primaryStrong: { light: '#4361ee', dark: '#4361ee' },
  onPrimary: { light: '#ffffff', dark: '#ffffff' },
  primaryText: { light: '#4361ee', dark: '#7b93ff' },
} satisfies Record<string, Record<Theme, string>>;
const STATUS_COLORS = {
  success: { light: ['#e4f5ea', '#17633a'], dark: ['#17362a', '#8fe0b0'] },
  warning: { light: ['#fdf0d5', '#7d4a00'], dark: ['#3b2e14', '#f7cf82'] },
  neutral: { light: ['#eeedeb', '#4a4b59'], dark: ['#2d3043', '#c5c7d3'] },
  draft: { light: ['#efeafd', '#5636b8'], dark: ['#2f2850', '#c7b6ff'] },
  danger: { light: ['#fde8e8', '#a31616'], dark: ['#40222a', '#ffaaaa'] },
} satisfies Record<string, Record<Theme, [string, string]>>;
const TRANSPARENT = 'rgba(0, 0, 0, 0)';

const rgb = (hex: string) => {
  const value = parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
};
const color = (token: keyof typeof COLORS, theme: Theme) => rgb(COLORS[token][theme]);
const status = (tone: keyof typeof STATUS_COLORS, theme: Theme) => {
  const [background, text] = STATUS_COLORS[tone][theme];
  return { background: rgb(background), text: rgb(text) };
};

const rowById = (id: number) => ADMIN_LIST_ROWS.find((row) => row.id === id)!;
const DRAFT = rowById(ADMIN_LIST_IDS.draft);
const PUBLISHED = rowById(ADMIN_LIST_IDS.published);
const EDITING = rowById(ADMIN_LIST_IDS.editing);
const SCHEDULED = rowById(ADMIN_LIST_IDS.scheduled);
const LAST_ROW_OF_FIRST_PAGE = ADMIN_LIST_ROWS[19]!;
const categoryNameOf = (row: { categoryIndex: number | null }) =>
  row.categoryIndex === null ? null : ADMIN_CATEGORIES[row.categoryIndex]!.name;

const postsScreen = adminScreens('visual').find((screen) => screen.key === 'posts')!;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
const right = (rect: Rect) => rect.x + rect.width;
const bottom = (rect: Rect) => rect.y + rect.height;
const sizeLabel = (size: Size) => `${size.width}px`;

async function rectOf(locator: Locator): Promise<Rect> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('요소가 화면에 그려지지 않았다');
  return box;
}

/** 계산된 스타일이 기대와 같은지 한 번에 본다(어긋난 속성을 모두 보이려고 객체로 비교). */
async function expectStyles(locator: Locator, expected: Record<string, string>, label: string) {
  const actual = await locator.evaluate(
    (element, properties) =>
      Object.fromEntries(
        properties.map((name) => [name, getComputedStyle(element).getPropertyValue(name)]),
      ),
    Object.keys(expected),
  );
  expect(actual, label).toEqual(expected);
}

interface OpenOptions {
  size: Size;
  theme: Theme;
}

type Fixtures = Parameters<typeof postsScreen.open>[0];

async function openList(
  page: Page,
  fixtures: Omit<Fixtures, 'page'>,
  { size, theme }: OpenOptions,
) {
  await pinTheme(page, theme);
  await freezeColorTransitions(page);
  await page.setViewportSize({ width: size.width, height: size.height });
  await postsScreen.open({ page, ...fixtures });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await waitForFonts(page);
}

const tablistOf = (page: Page) => page.getByRole('tablist', { name: '글 상태', exact: true });
const searchBoxOf = (page: Page) => page.getByLabel('제목 검색', { exact: true });
const tableOf = (page: Page) => page.getByRole('table');
const tableWrapperOf = (page: Page) => tableOf(page).locator('xpath=..');
const cellsOf = (row: Locator) => row.getByRole('cell');
const [TITLE_CELL, STATUS_CELL, PUBLISHED_CELL, UPDATED_CELL, ACTIONS_CELL] = [0, 1, 2, 3, 4];

/** 페이지가 보낸 글 변경 요청(GET이 아닌 것)을 모은다. */
function recordMutations(page: Page): string[] {
  const calls: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() !== 'GET' && pathname.startsWith('/api/admin/posts')) {
      calls.push(`${request.method()} ${pathname}`);
    }
  });
  return calls;
}

for (const theme of THEMES) {
  for (const size of SIZES) {
    const where = `${sizeLabel(size)} ${theme}`;

    test.describe(`관리자 글 목록 ${where}`, () => {
      test('제목 줄(규약 1): h1 "글"과 오른쪽의 주 버튼 "새 글", 안내 문장은 없다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openList(page, { context, request, baseURL: baseURL! }, { size, theme });

        const heading = page.getByRole('heading', { level: 1, name: '글', exact: true });
        await expectStyles(
          heading,
          {
            'font-size': '26px',
            'font-weight': '700',
            'line-height': '34px',
            color: color('strong', theme),
          },
          'h1 글자',
        );
        const newPost = page.getByRole('link', { name: '새 글', exact: true });
        await expect(newPost).toHaveAttribute('href', '/admin/posts/new');
        await expectStyles(
          newPost,
          {
            'background-color': color('primaryStrong', theme),
            color: color('onPrimary', theme),
            'border-top-left-radius': '8px',
          },
          '새 글 버튼',
        );
        const buttonBox = await rectOf(newPost);
        expect(buttonBox.height, '새 글 버튼 높이').toBeGreaterThanOrEqual(CONTROL_SIZE);
        const icon = await rectOf(newPost.locator('svg[aria-hidden="true"]'));
        expect(icon.width, '새 글 아이콘(Plus) 크기').toBe(PRIMARY_ICON_SIZE);
        expect(icon.x, '아이콘은 글자 왼쪽').toBeLessThan(right(buttonBox) - icon.width - 1);

        const headingBox = await rectOf(heading);
        const wrapperBox = await rectOf(tableWrapperOf(page));
        expect(right(buttonBox), '주 버튼은 오른쪽 맞춤').toBeGreaterThan(right(wrapperBox) - PX);
        expect(right(buttonBox)).toBeLessThanOrEqual(right(wrapperBox) + PX);
        expect(buttonBox.x, '제목 오른쪽에 버튼').toBeGreaterThan(right(headingBox));
        expect(
          Math.abs(buttonBox.y + buttonBox.height / 2 - (headingBox.y + headingBox.height / 2)),
          '제목과 버튼은 한 줄 가운데',
        ).toBeLessThanOrEqual(ONE_LINE_TOLERANCE_PX * 2);

        // 제목 줄에는 안내 문장(p)이 없다: h1과 버튼을 함께 담은 가장 가까운 묶음 안에 문단이 없다.
        const paragraphs = await heading.evaluate((element, buttonName) => {
          const button = Array.from(document.querySelectorAll('a')).find(
            (anchor) => anchor.textContent?.trim() === buttonName,
          )!;
          let row: HTMLElement = element.parentElement!;
          while (!row.contains(button)) row = row.parentElement!;
          return row.querySelectorAll('p').length;
        }, '새 글');
        expect(paragraphs, '제목 줄 안의 안내 문장').toBe(0);
      });

      test('탭(규약 2): AdminTabs 모양, 375 이상에서는 다섯 탭이 모두 보이고 320에서는 탭 줄 안에서만 스크롤한다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openList(page, { context, request, baseURL: baseURL! }, { size, theme });

        const tablist = tablistOf(page);
        await expect(tablist.getByRole('tab')).toHaveText(TAB_NAMES);
        await expectStyles(
          tablist,
          { 'border-bottom-width': '1px', 'border-bottom-color': color('adminLine', theme) },
          '탭 줄 아래 선',
        );
        const selected = tablist.getByRole('tab', { name: '전체', exact: true });
        await expect(selected).toHaveAttribute('aria-selected', 'true');
        await expectStyles(
          selected,
          {
            color: color('primaryText', theme),
            'border-bottom-width': '2px',
            'border-bottom-color': color('primaryText', theme),
          },
          '선택된 탭',
        );
        await expectStyles(
          tablist.getByRole('tab', { name: '초안', exact: true }),
          { color: color('muted', theme), 'border-bottom-color': TRANSPARENT },
          '선택되지 않은 탭',
        );

        const metrics = await tablist.evaluate((element) => ({
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          scrollHeight: element.scrollHeight,
          clientHeight: element.clientHeight,
          overflowX: getComputedStyle(element).overflowX,
          pageScrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(metrics.pageScrollWidth, '페이지는 가로로 넘치지 않는다').toBeLessThanOrEqual(
          metrics.innerWidth,
        );
        expect(metrics.scrollHeight, '탭 줄에 세로 스크롤이 없다').toBeLessThanOrEqual(
          metrics.clientHeight,
        );
        // 탭 글자는 줄바꿈하지 않는다: 모든 탭이 한 줄 높이(44)다.
        for (const tab of await tablist.getByRole('tab').all()) {
          expect((await rectOf(tab)).height, '탭 높이(글자가 줄바꿈되지 않음)').toBe(CONTROL_SIZE);
        }

        if (size.width > NARROWEST_WIDTH) {
          expect(metrics.scrollWidth, '다섯 탭이 모두 보인다').toBeLessThanOrEqual(
            metrics.clientWidth,
          );
          return;
        }
        expect(metrics.scrollWidth, '320에서는 탭 줄 안에서 가로로 스크롤된다').toBeGreaterThan(
          metrics.clientWidth,
        );
        expect(['auto', 'scroll']).toContain(metrics.overflowX);
        await tablist.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
        const last = tablist.getByRole('tab', { name: '편집 중', exact: true });
        const listBox = await rectOf(tablist);
        const lastBox = await rectOf(last);
        expect(
          right(lastBox),
          '끝까지 스크롤하면 마지막 탭이 탭 줄 안에 온전히 보인다',
        ).toBeLessThanOrEqual(right(listBox) + PX);
      });

      test('검색칸(규약 2): surface 배경, 1px border-strong, 높이 46, 둥근 8, 안쪽 왼쪽 장식 아이콘, 1024 이상에서만 탭과 한 줄', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openList(page, { context, request, baseURL: baseURL! }, { size, theme });

        const input = searchBoxOf(page);
        await expectStyles(
          input,
          {
            'background-color': color('surface', theme),
            'border-top-width': '1px',
            'border-top-color': color('borderStrong', theme),
            'border-bottom-color': color('borderStrong', theme),
            'border-top-left-radius': '8px',
          },
          '검색칸 모양',
        );
        const inputBox = await rectOf(input);
        expect(inputBox.height, '검색칸 높이').toBe(SEARCH_HEIGHT);

        const icon = page.getByRole('search').locator('svg[aria-hidden="true"]');
        await expect(icon).toHaveCount(1);
        const iconBox = await rectOf(icon);
        expect(iconBox.x, '아이콘은 검색칸 안쪽').toBeGreaterThanOrEqual(inputBox.x);
        expect(right(iconBox)).toBeLessThanOrEqual(right(inputBox));
        expect(iconBox.x - inputBox.x, '아이콘은 왼쪽').toBeLessThan(inputBox.width / 4);
        const paddingLeft = await input.evaluate((element) =>
          parseFloat(getComputedStyle(element).paddingLeft),
        );
        expect(
          inputBox.x + paddingLeft,
          '입력 글자는 아이콘 오른쪽에서 시작한다',
        ).toBeGreaterThanOrEqual(right(iconBox) - 1);

        const tabsBox = await rectOf(tablistOf(page));
        if (size.width >= WIDE_ENOUGH_FOR_ONE_LINE) {
          expect(inputBox.y, '탭과 한 줄(검색칸이 탭 줄과 겹친다)').toBeLessThan(bottom(tabsBox));
          expect(inputBox.x).toBeGreaterThan(right(tabsBox) - PX);
        } else {
          expect(inputBox.y, '좁은 폭에서는 탭 줄 아래').toBeGreaterThanOrEqual(
            bottom(tabsBox) - PX,
          );
        }
        expect(right(inputBox), '검색칸이 화면 밖으로 나가지 않는다').toBeLessThanOrEqual(
          size.width,
        );
      });

      test('표(규약 3): 바깥 테두리·머리글 배경 없이 줄 사이 1px admin-line, 머리글 13px muted, 칸은 세로 가운데, 최소 폭 720', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openList(page, { context, request, baseURL: baseURL! }, { size, theme });

        const table = tableOf(page);
        const wrapper = tableWrapperOf(page);
        const noBorder = {
          'border-top-width': '0px',
          'border-right-width': '0px',
          'border-bottom-width': '0px',
          'border-left-width': '0px',
        };
        await expectStyles(wrapper, noBorder, '표 래퍼 바깥 테두리');
        await expectStyles(table, noBorder, '표 바깥 테두리');
        await expectStyles(
          table.locator('thead'),
          { 'background-color': TRANSPARENT },
          '머리글 배경',
        );
        const headers = table.getByRole('columnheader');
        await expect(headers).toHaveCount(5);
        for (const name of ['제목', '상태', '발행일', '수정일']) {
          const header = table.getByRole('columnheader', { name, exact: true });
          await expectStyles(
            header,
            {
              'font-size': '13px',
              'font-weight': '500',
              color: color('muted', theme),
              'background-color': TRANSPARENT,
            },
            `머리글 ${name}`,
          );
        }
        await expect(table.getByRole('columnheader', { name: '카테고리' })).toHaveCount(0);

        // "작업" 머리글은 스크린리더만 읽는다: 글자를 가진 요소가 1×1 안에 숨는다.
        const actionsHeader = table.getByRole('columnheader', { name: '작업', exact: true });
        const hiddenBox = await actionsHeader.evaluate((header) => {
          const holder =
            Array.from(header.querySelectorAll('*')).find((element) =>
              Array.from(element.childNodes).some(
                (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() === '작업',
              ),
            ) ?? header;
          const rect = holder.getBoundingClientRect();
          return { width: rect.width, height: rect.height };
        });
        expect(hiddenBox.width, '"작업" 글자 상자 폭(sr-only)').toBeLessThanOrEqual(1);
        expect(hiddenBox.height, '"작업" 글자 상자 높이(sr-only)').toBeLessThanOrEqual(1);

        // 줄: 첫 행과 둘째 행 사이에 1px admin-line이 하나 있다(tr·td의 아래·위 어느 쪽에 그려도 된다).
        const lines = await table.evaluate((element) => {
          const [first, second] = Array.from(element.querySelectorAll('tbody tr'));
          const sides = [
            [first!, 'bottom'],
            [first!.firstElementChild!, 'bottom'],
            [second!, 'top'],
            [second!.firstElementChild!, 'top'],
          ] as const;
          return sides.map(([target, side]) => {
            const style = getComputedStyle(target);
            return {
              width: style.getPropertyValue(`border-${side}-width`),
              color: style.getPropertyValue(`border-${side}-color`),
            };
          });
        });
        const drawn = lines.filter((line) => line.width !== '0px');
        expect(drawn.length, '행 사이에 그려진 줄').toBeGreaterThan(0);
        for (const line of drawn) {
          expect(line, '행 사이 줄은 1px admin-line').toEqual({
            width: '1px',
            color: color('adminLine', theme),
          });
        }

        const cell = cellsOf(postRow(page, DRAFT.title)).nth(STATUS_CELL);
        await expectStyles(cell, { 'vertical-align': 'middle' }, '칸 세로 맞춤');

        const tableBox = await rectOf(table);
        expect(tableBox.width, '표 최소 폭').toBeGreaterThanOrEqual(TABLE_MIN_WIDTH - 1);
        const scroll = await wrapper.evaluate((element) => ({
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          overflowX: getComputedStyle(element).overflowX,
          pageScrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(['auto', 'scroll'], '표 래퍼가 가로 스크롤을 맡는다').toContain(scroll.overflowX);
        expect(
          scroll.pageScrollWidth,
          '페이지가 아니라 표 래퍼 안에서만 스크롤',
        ).toBeLessThanOrEqual(scroll.innerWidth);
        if (size.width <= NARROWEST_WIDTH + 55) {
          expect(scroll.scrollWidth, '좁은 폭에서는 표가 래퍼 안에서 스크롤된다').toBeGreaterThan(
            scroll.clientWidth,
          );
        }
      });

      test('제목 칸(규약 4)과 발행일·수정일(규약 6): 제목 링크 아래 카테고리, 없으면 "카테고리 없음", 제목 칸이 가장 넓고 날짜는 한 줄', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openList(page, { context, request, baseURL: baseURL! }, { size, theme });

        for (const row of [DRAFT, PUBLISHED, SCHEDULED]) {
          const category = categoryNameOf(row)!;
          const cell = cellsOf(postRow(page, row.title)).nth(TITLE_CELL);
          const link = cell.getByRole('link', { name: row.title, exact: true });
          const label = cell.getByText(category, { exact: true });
          await expectStyles(
            link,
            { 'font-size': '16px', 'font-weight': '500', color: color('strong', theme) },
            `${row.title} 제목 링크`,
          );
          await expectStyles(
            label,
            { 'font-size': '13px', 'font-weight': '500', color: color('muted', theme) },
            `${row.title} 카테고리`,
          );
          const linkBox = await rectOf(link);
          const labelBox = await rectOf(label);
          expect(labelBox.y, `${category}는 제목 링크 아래`).toBeGreaterThanOrEqual(
            bottom(linkBox) - PX,
          );
          expect(Math.abs(labelBox.x - linkBox.x), '왼쪽 맞춤').toBeLessThanOrEqual(PX);
        }
        const editingCell = cellsOf(postRow(page, EDITING.title)).nth(TITLE_CELL);
        await expect(editingCell.getByText('카테고리 없음', { exact: true })).toBeVisible();
        await expectStyles(
          editingCell.getByText('카테고리 없음', { exact: true }),
          { 'font-size': '13px', color: color('muted', theme) },
          '카테고리 없음',
        );

        // 제목 칸은 남는 폭을 쓴다: 가장 넓은 열이다.
        const widths = await Promise.all(
          [TITLE_CELL, STATUS_CELL, PUBLISHED_CELL, UPDATED_CELL, ACTIONS_CELL].map(
            async (index) =>
              (await rectOf(cellsOf(postRow(page, PUBLISHED.title)).nth(index))).width,
          ),
        );
        expect(widths[0], `제목 칸 폭 ${widths.join('/')}`).toBe(Math.max(...widths));

        // 발행일: 초안은 "-", 발행·예약 글은 날짜 형식. 수정일은 모두 날짜. 모두 한 줄(칸 높이가 줄 높이 안).
        await expect(cellsOf(postRow(page, DRAFT.title)).nth(PUBLISHED_CELL)).toHaveText('-');
        for (const row of [PUBLISHED, SCHEDULED]) {
          await expect(cellsOf(postRow(page, row.title)).nth(PUBLISHED_CELL)).toHaveText(
            DATE_PATTERN,
          );
        }
        for (const row of [DRAFT, PUBLISHED, EDITING, SCHEDULED]) {
          const updated = cellsOf(postRow(page, row.title)).nth(UPDATED_CELL);
          await expect(updated).toHaveText(DATE_PATTERN);
          await expectStyles(updated, { 'white-space': 'nowrap' }, `${row.title} 수정일 한 줄`);
          await expectStyles(
            cellsOf(postRow(page, row.title)).nth(PUBLISHED_CELL),
            { 'white-space': 'nowrap' },
            `${row.title} 발행일 한 줄`,
          );
        }
      });

      test('상태(규약 5): StatusTag 톤(발행 success·초안 neutral·예약 warning·편집 중 draft), 높이 26, 앞의 점 7, 한 줄', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openList(page, { context, request, baseURL: baseURL! }, { size, theme });

        const expectations = [
          [PUBLISHED, '발행', 'success'],
          [DRAFT, '초안', 'neutral'],
          [SCHEDULED, '예약', 'warning'],
          [EDITING, '편집 중', 'draft'],
        ] as const;
        for (const [row, label, tone] of expectations) {
          const tag = cellsOf(postRow(page, row.title))
            .nth(STATUS_CELL)
            .getByText(label, { exact: true });
          const expected = status(tone, theme);
          await expectStyles(
            tag,
            {
              'background-color': expected.background,
              color: expected.text,
              'border-top-left-radius': '6px',
              'white-space': 'nowrap',
            },
            `${label} 표시`,
          );
          const box = await rectOf(tag);
          expect(box.height, `${label} 표시 높이(글자가 줄바꿈되지 않음)`).toBe(TAG_HEIGHT);

          const dot = tag.locator('span[aria-hidden="true"]').first();
          const dotBox = await rectOf(dot);
          expect([dotBox.width, dotBox.height], `${label} 점 크기`).toEqual([DOT_SIZE, DOT_SIZE]);
          await expectStyles(dot, { 'background-color': expected.text }, `${label} 점 색`);
          expect(dotBox.x, '점은 글자 앞').toBeLessThan(box.x + box.width / 2);
        }

        // 두 표시는 옆으로 놓인다: 발행 뒤에 편집 중이 같은 줄에 온다(1024 이상, 표 칸 폭이 넉넉한 때).
        if (size.width >= WIDE_ENOUGH_FOR_ONE_LINE) {
          const statusCell = cellsOf(postRow(page, EDITING.title)).nth(STATUS_CELL);
          const state = await rectOf(statusCell.getByText('발행', { exact: true }));
          const editing = await rectOf(statusCell.getByText('편집 중', { exact: true }));
          expect(Math.abs(state.y - editing.y), '같은 줄').toBeLessThanOrEqual(1);
          expect(editing.x, '발행 오른쪽').toBeGreaterThan(right(state));
        }
      });

      test('행 작업(규약 7): 편집 아이콘 링크 + ⋯ 버튼이 오른쪽 맞춤으로 44×44에 아이콘 19, 이름은 "<제목> 편집"·"<제목> 작업 더 보기"', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openList(page, { context, request, baseURL: baseURL! }, { size, theme });

        const row = postRow(page, DRAFT.title);
        const edit = rowEditLink(page, DRAFT.title);
        const more = rowMenuButton(page, DRAFT.title);
        await expect(edit).toHaveAttribute('href', `/admin/posts/${DRAFT.id}`);
        await expect(edit).toHaveAttribute('title', `${DRAFT.title} 편집`);
        await expect(more).toHaveAttribute('title', rowMenuLabel(DRAFT.title));
        await expect(more).toHaveAttribute('aria-haspopup', 'menu');
        await expect(more).toHaveAttribute('aria-expanded', 'false');
        for (const control of [edit, more]) {
          const box = await rectOf(control);
          expect([box.width, box.height], '터치 타겟').toEqual([CONTROL_SIZE, CONTROL_SIZE]);
          expect((await rectOf(control.locator('svg'))).width, '아이콘 크기').toBe(ICON_SIZE);
          await expectStyles(control, { color: color('muted', theme) }, '아이콘 색');
        }

        const editBox = await rectOf(edit);
        const moreBox = await rectOf(more);
        const cellBox = await rectOf(cellsOf(row).nth(ACTIONS_CELL));
        expect(moreBox.x, '편집 링크 오른쪽에 ⋯ 버튼').toBeGreaterThanOrEqual(right(editBox) - 1);
        expect(Math.abs(moreBox.y - editBox.y), '같은 줄').toBeLessThanOrEqual(1);
        expect(right(cellBox) - right(moreBox), '작업 칸 오른쪽 맞춤').toBeLessThanOrEqual(
          CELL_PADDING_X,
        );
        expect(right(cellBox) - right(moreBox)).toBeGreaterThanOrEqual(-1);

        // 옛 글자 버튼은 없다: 행의 버튼은 ⋯ 하나뿐이다.
        await expect(row.getByRole('button')).toHaveCount(1);
      });

      test('쪽 이동(규약 9): 버튼은 secondary 모양(surface·1px border-strong·둥근 8)이다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openList(page, { context, request, baseURL: baseURL! }, { size, theme });

        const pager = page.getByRole('navigation', { name: '페이지', exact: true });
        for (const [name, disabled] of [
          ['이전', true],
          ['다음', false],
        ] as const) {
          const button = pager.getByRole('button', { name, exact: true });
          await expectStyles(
            button,
            {
              'background-color': color('surface', theme),
              'border-top-width': '1px',
              'border-top-color': color('borderStrong', theme),
              'border-top-left-radius': '8px',
            },
            `${name} 버튼 모양`,
          );
          expect((await rectOf(button)).height, `${name} 높이`).toBeGreaterThanOrEqual(
            CONTROL_SIZE,
          );
          if (disabled) await expect(button).toBeDisabled();
          else await expect(button).toBeEnabled();
        }
      });
    });
  }
}

// 규약 7 (2026-12-29 G2): 표가 넘칠 때 작업 칸은 768 이상에서만 오른쪽에 고정한다.
test.describe('관리자 글 목록 작업 칸 고정', () => {
  for (const size of SIZES.filter(({ width }) => width < 1440)) {
    const pinned = size.width >= PINNED_FROM_WIDTH;
    test(`${sizeLabel(size)}: 표를 밀지 않아도 편집·⋯ 버튼이 ${pinned ? '보인다' : '고정되지 않아 상태를 가리지 않는다'}`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await openList(page, { context, request, baseURL: baseURL! }, { size, theme: 'light' });
      const title = EDITING.title;
      const wrapper = page.locator('div:has(> table)');
      const wrapperRect = await rectOf(wrapper);
      const overflows = await wrapper.evaluate((node) => node.scrollWidth > node.clientWidth);
      expect(overflows, '시험 전제: 표가 래퍼보다 넓다').toBe(true);

      const edit = await rectOf(rowEditLink(page, title));
      const menuButton = await rectOf(rowMenuButton(page, title));

      if (pinned) {
        expect(edit.x).toBeGreaterThanOrEqual(wrapperRect.x);
        expect(right(menuButton)).toBeLessThanOrEqual(right(wrapperRect) + PX);
        // 끝까지 밀면 고정된 칸이 아무 칸도 가리지 않는다: 수정일이 편집 버튼 왼쪽에서 끝난다.
        await wrapper.evaluate((node) => node.scrollTo({ left: node.scrollWidth }));
        const updatedAt = await rectOf(postRow(page, title).getByRole('cell').nth(3));
        const editAtEnd = await rectOf(rowEditLink(page, title));
        expect(right(updatedAt)).toBeLessThanOrEqual(editAtEnd.x + PX);
        return;
      }
      expect(edit.x, '작업 칸은 표의 오른쪽 끝에 그대로 있다').toBeGreaterThan(right(wrapperRect));
    });
  }
});

test.describe('관리자 글 목록 ⋯ 메뉴', () => {
  const open = (
    page: Page,
    fixtures: Omit<Fixtures, 'page'>,
    view: { size: Size; theme?: Theme },
  ) => openList(page, fixtures, { size: view.size, theme: view.theme ?? 'light' });

  test('메뉴 모양과 항목: 초안은 미리보기·발행·삭제, 발행·예약(작업본 있어도)은 미리보기·비공개로 전환·삭제, 삭제는 danger 색', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    for (const theme of THEMES) {
      await open(page, { context, request, baseURL: baseURL! }, { size: SIZES[0], theme });
      const cases = [
        [DRAFT, ['미리보기', '발행', '삭제']],
        [PUBLISHED, ['미리보기', '비공개로 전환', '삭제']],
        [EDITING, ['미리보기', '비공개로 전환', '삭제']],
        [SCHEDULED, ['미리보기', '비공개로 전환', '삭제']],
      ] as const;
      for (const [row, items] of cases) {
        const menu = await openRowMenu(page, row.title);
        await expect(menu.getByRole('menuitem')).toHaveText([...items]);
        await expect(menu.getByRole('menuitem').first()).toBeFocused();
        if (row === DRAFT) {
          await expectStyles(
            menu,
            {
              'background-color': color('surface', theme),
              'border-top-width': '1px',
              'border-top-color': color('adminLine', theme),
              'border-top-left-radius': '8px',
            },
            `메뉴 모양 ${theme}`,
          );
          await expectStyles(
            menuItem(menu, '삭제'),
            { color: status('danger', theme).text },
            `삭제 항목 색 ${theme}`,
          );
        }
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
      }
    }
  });

  test('"미리보기"는 새 탭으로 /admin/preview/{id}를 열고 목록 탭은 그대로다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await open(page, { context, request, baseURL: baseURL! }, { size: SIZES[0] });
    const mutations = recordMutations(page);
    const listUrl = page.url();

    const menu = await openRowMenu(page, PUBLISHED.title);
    const preview = menuItem(menu, '미리보기');
    await expect(preview).toHaveAttribute('href', `/admin/preview/${PUBLISHED.id}`);
    await expect(preview).toHaveAttribute('target', '_blank');
    const [popup] = await Promise.all([context.waitForEvent('page'), preview.click()]);

    await expect(popup).toHaveURL(new RegExp(`/admin/preview/${PUBLISHED.id}$`));
    expect(page.url(), '목록 탭은 그대로').toBe(listUrl);
    expect(mutations, '미리보기는 요청을 바꾸지 않는다').toEqual([]);
    await popup.close();
  });

  test('키보드: ⋯ 버튼에서 Enter로 열고 방향키로 "발행"을 골라 Enter로 누르면 확인창이 열리고 요청은 없다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await open(page, { context, request, baseURL: baseURL! }, { size: SIZES[0] });
    const mutations = recordMutations(page);

    await rowMenuButton(page, DRAFT.title).focus();
    await page.keyboard.press('Enter');
    const menu = rowMenu(page, DRAFT.title);
    await expect(menuItem(menu, '미리보기')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menuItem(menu, '발행')).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page.getByRole('dialog')).toContainText(DRAFT.title);
    await page.getByRole('dialog').getByRole('button', { name: '취소' }).click();
    expect(mutations).toEqual([]);
  });

  test('포커스(규약 8): Esc로 닫으면 그 행의 ⋯ 버튼으로 돌아온다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await open(page, { context, request, baseURL: baseURL! }, { size: SIZES[0] });

    const menu = await openRowMenu(page, PUBLISHED.title);
    await page.keyboard.press('Escape');

    await expect(menu).toBeHidden();
    await expect(rowMenuButton(page, PUBLISHED.title)).toBeFocused();
  });

  test('포커스(규약 8): 메뉴에서 고른 작업의 확인창을 취소하면 요청 없이 그 행의 ⋯ 버튼으로 돌아온다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await open(page, { context, request, baseURL: baseURL! }, { size: SIZES[0] });
    const mutations = recordMutations(page);

    const menu = await openRowMenu(page, DRAFT.title);
    await menuItem(menu, '삭제').click();
    await page.getByRole('dialog').getByRole('button', { name: '취소' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rowMenuButton(page, DRAFT.title)).toBeFocused();
    expect(mutations).toEqual([]);
  });

  test('포커스(규약 8): 작업본이 있는 글의 비공개(상세 조회 뒤 확인창)도 취소하면 ⋯ 버튼으로 돌아온다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await open(page, { context, request, baseURL: baseURL! }, { size: SIZES[0] });
    const mutations = recordMutations(page);

    const menu = await openRowMenu(page, EDITING.title);
    await menuItem(menu, '비공개로 전환').click();
    const dialog = page.getByRole('dialog', { name: UNPUBLISH_TITLE });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: '취소' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rowMenuButton(page, EDITING.title)).toBeFocused();
    expect(mutations).toEqual([]);
  });

  for (const size of SIZES) {
    test(`마지막 행의 메뉴가 화면 밖으로 나가거나 가려지지 않고 ⋯ 버튼 옆에 열린다 ${sizeLabel(size)}`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await open(page, { context, request, baseURL: baseURL! }, { size: size });
      const title = LAST_ROW_OF_FIRST_PAGE.title;
      await postRow(page, title).scrollIntoViewIfNeeded();
      await expect(editLinks(page)).toHaveCount(20);

      const menu = await openRowMenu(page, title);
      // 스크롤은 메뉴를 닫으므로 열린 뒤 잠시 기다려도 열려 있어야 한다.
      await page.waitForTimeout(300);
      await expect(menu).toBeVisible();

      const box = await rectOf(menu);
      const viewport = page.viewportSize()!;
      expect(box.x, '왼쪽이 화면 안').toBeGreaterThanOrEqual(0);
      expect(box.y, '위쪽이 화면 안').toBeGreaterThanOrEqual(0);
      expect(right(box), '오른쪽이 화면 안').toBeLessThanOrEqual(viewport.width);
      expect(bottom(box), '아래쪽이 화면 안').toBeLessThanOrEqual(viewport.height);

      const trigger = await rectOf(rowMenuButton(page, title));
      expect(
        box.y >= bottom(trigger) - 1 || bottom(box) <= trigger.y + 1,
        '메뉴가 ⋯ 버튼을 가리지 않고 위나 아래에 놓인다',
      ).toBe(true);

      // 표 래퍼의 스크롤·overflow에 잘리거나 다른 요소에 가려지지 않는다: 모든 항목의 가운데 점이 메뉴 자신이다.
      for (const item of await menu.getByRole('menuitem').all()) {
        const itemBox = await rectOf(item);
        const covered = await page.evaluate(
          ([x, y, label]) => {
            const hit = document.elementFromPoint(x as number, y as number);
            const menuElement = Array.from(document.querySelectorAll('[role="menu"]')).find(
              (candidate) => candidate.getAttribute('aria-label') === label,
            );
            return !(hit && menuElement?.contains(hit));
          },
          [itemBox.x + itemBox.width / 2, itemBox.y + itemBox.height / 2, rowMenuLabel(title)],
        );
        expect(covered, '항목이 다른 요소에 가려졌다').toBe(false);
      }
    });
  }

  test('표를 가로로 스크롤한 상태(375)에서도 메뉴가 열리고 ⋯ 버튼 옆, 화면 안에 보인다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const size = SIZES[3];
    await open(page, { context, request, baseURL: baseURL! }, { size: size });
    const wrapper = tableWrapperOf(page);
    await wrapper.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
    const scrolledTo = await wrapper.evaluate((element) => element.scrollLeft);
    expect(scrolledTo, '표가 실제로 가로 스크롤된다').toBeGreaterThan(0);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

    const menu = await openRowMenu(page, PUBLISHED.title);
    await page.waitForTimeout(300);
    await expect(menu).toBeVisible();

    const box = await rectOf(menu);
    const trigger = await rectOf(rowMenuButton(page, PUBLISHED.title));
    expect(box.x, '왼쪽이 화면 안').toBeGreaterThanOrEqual(0);
    expect(right(box), '오른쪽이 화면 안').toBeLessThanOrEqual(size.width);
    expect(
      Math.abs(right(box) - right(trigger)),
      '⋯ 버튼 오른쪽에 맞춰 열린다',
    ).toBeLessThanOrEqual(PX + 8);
    expect(
      await wrapper.evaluate((element) => element.scrollLeft),
      '열어도 스크롤 위치가 그대로',
    ).toBe(scrolledTo);
    await menuItem(menu, '삭제').click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  for (const theme of THEMES) {
    for (const size of [SIZES[0], SIZES[3]]) {
      test(`메뉴가 열린 상태의 axe ${sizeLabel(size)} ${theme}: serious·critical 위반 0`, async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open(page, { context, request, baseURL: baseURL! }, { size: size, theme });
        await openRowMenu(page, PUBLISHED.title);

        const { violations } = await new AxeBuilder({ page }).analyze();
        const blocking = violations
          .filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? ''))
          .map((violation) => ({
            rule: violation.id,
            impact: violation.impact,
            targets: violation.nodes.map((node) => node.target.join(' ')),
          }));
        expect(blocking).toEqual([]);
      });
    }
  }
});
