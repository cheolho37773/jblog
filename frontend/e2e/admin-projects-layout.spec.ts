import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  BLOCKING_IMPACTS,
  bottom,
  color,
  CONTROL_SIZE,
  expectStyles,
  type Fixtures,
  lineCountOf,
  middleY,
  openAdminScreen,
  PX,
  type Rect,
  rectOf,
  right,
  sizeLabel,
  SIZES,
  type Size,
  status,
  TRANSPARENT,
} from './helpers/admin-table-layout';
import { openTechPicker, switchOf, techToggle } from './helpers/project-editor';
import { type Theme, THEMES } from './helpers/theme';

// M4-U7 ① 선작성: 관리자 프로젝트 목록(카드)·편집 화면의 배치 (지시서 동작 규약 1~12). prod 프로젝트, 픽스처 API.
// 모든 폭 × 테마를 곱하지 않는다: 배치는 폭 5개 × Light 한 테마, 색·상태는 1440 두 테마다. 스크린샷 비교는 CI 기준 이미지가 맡는다.
// 요청·순서·저장·포커스는 admin-projects.spec.ts가, 단위 구조는 컴포넌트 시험이 본다.

const LAPTOP = 1024;
const TABLET = 768;
const CARD_MIN_WIDTH = 330;
const CARD_GAP = 20;
const CARD_RADIUS = '12px';
const CARD_PADDING = 20;
const BORDER = 1;
const SIDE_MIN_WIDTH = 288;
const SIDE_RATIO = 0.28;
const COLUMN_GAP = 24;
const COLUMN_PX = 3;
const FIELD_HEIGHT = 46;
const TAG_HEIGHT = 26;
const TAG_DOT = 7;
const LOGO_SIZE = 20;
const RATIO_16_9 = 16 / 9;
const DANGER = { light: '#c81e1e', dark: '#f87171' } satisfies Record<Theme, string>;
const LIGHT: Theme = 'light';
const DESKTOP = SIZES[0];

const hex = (value: string) => {
  const n = parseInt(value.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

const open = (
  key: 'projects' | 'project-editor',
  fixtures: Fixtures,
  view: { size: Size; theme?: Theme },
) => openAdminScreen(key, fixtures, { size: view.size, theme: view.theme ?? LIGHT });

type TestFixtures = Omit<Fixtures, 'baseURL'> & { baseURL: string | undefined };
const fixturesOf = ({ page, context, request, baseURL }: TestFixtures): Fixtures => ({
  page,
  context,
  request,
  baseURL: baseURL!,
});

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `${label}: 가로로 넘치지 않는다`).toBeLessThanOrEqual(innerWidth);
}

async function expectMinSize(locator: Locator, min: number, label: string) {
  const rect = await rectOf(locator);
  expect(rect.height, `${label} 높이`).toBeGreaterThanOrEqual(min - 0.5);
  expect(rect.width, `${label} 폭`).toBeGreaterThanOrEqual(min - 0.5);
}

// ───────────────────────── 목록 ─────────────────────────

const list = (page: Page) => page.getByRole('list', { name: '프로젝트 목록', exact: true });
const cards = (page: Page) => list(page).getByRole('listitem');
const cardByTitle = (page: Page, title: string) =>
  cards(page).filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) });
const LONG_TITLE_START = '아주 긴 프로젝트 제목';

/** 카드 안에서 1px 선(admin-line)을 가진 가로 구분선 요소의 위치. 없으면 null. */
async function dividerOf(card: Locator, theme: Theme): Promise<Rect | null> {
  return card.evaluate(
    (element, line) => {
      for (const node of element.querySelectorAll<HTMLElement>('*')) {
        const style = getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        const topLine = style.borderTopWidth === '1px' && style.borderTopColor === line;
        const bottomLine = style.borderBottomWidth === '1px' && style.borderBottomColor === line;
        if ((topLine || bottomLine) && rect.width > element.getBoundingClientRect().width / 2) {
          const y = topLine ? rect.top : rect.bottom - 1;
          return { x: rect.left, y, width: rect.width, height: 1 };
        }
      }
      return null;
    },
    color('adminLine', theme),
  );
}

test.describe('관리자 프로젝트 목록 카드', () => {
  for (const size of SIZES) {
    test.describe(`${sizeLabel(size)} ${LIGHT}`, () => {
      test('제목 줄(규약 1): h1 text-admin-title과 안내 한 줄, 주 버튼 링크 "새 프로젝트"(Plus)가 같은 줄 오른쪽에 있고 줄을 바꾸지 않는다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('projects', fixturesOf({ page, context, request, baseURL }), { size });

        const heading = page.getByRole('heading', { level: 1, name: '프로젝트', exact: true });
        await expectStyles(
          heading,
          {
            'font-size': '26px',
            'font-weight': '700',
            'line-height': '34px',
            color: color('strong', LIGHT),
          },
          'h1',
        );
        const guide = page.getByText('공개한 프로젝트가 Projects 페이지에 이 순서대로 보입니다.');
        const link = page.getByRole('link', { name: '새 프로젝트', exact: true });
        await expectStyles(
          link,
          {
            'background-color': color('primaryStrong', LIGHT),
            color: color('onPrimary', LIGHT),
            'border-top-left-radius': '8px',
          },
          '새 프로젝트(주 버튼 링크)',
        );
        await expect(link.locator('svg[aria-hidden="true"]')).toHaveCount(1);
        const [h1, hint, button] = [await rectOf(heading), await rectOf(guide), await rectOf(link)];

        expect(hint.y, '안내는 h1 아래').toBeGreaterThanOrEqual(bottom(h1) - PX);
        expect(Math.abs(hint.x - h1.x), '왼쪽 맞춤').toBeLessThanOrEqual(PX);
        expect(button.height, '버튼 높이').toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
        expect(button.x, '버튼은 h1 오른쪽').toBeGreaterThanOrEqual(right(h1) - PX);
        expect(button.y, '버튼은 안내 줄 아래로 내려가지 않는다').toBeLessThan(bottom(h1));
        expect(Math.abs(middleY(button) - middleY(h1)), '같은 줄').toBeLessThanOrEqual(
          CONTROL_SIZE,
        );
        await expectNoHorizontalOverflow(page, '목록');
      });

      test('열 배치(규약 2): 열 최소 폭 330·간격 20, 330이 안 되는 폭은 한 열이고 넘치지 않는다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('projects', fixturesOf({ page, context, request, baseURL }), { size });

        const grid = await rectOf(list(page));
        const rects = await Promise.all((await cards(page).all()).map((card) => rectOf(card)));
        const columns = new Set(rects.map((rect) => Math.round(rect.x)));
        const expectedColumns = Math.max(
          1,
          Math.floor((grid.width + CARD_GAP) / (CARD_MIN_WIDTH + CARD_GAP)),
        );

        expect(rects).toHaveLength(4);
        expect(columns.size, '열 수').toBe(Math.min(expectedColumns, rects.length));
        if (size.width === 1440) expect(columns.size, '1440(메뉴 펼침)은 3열').toBe(3);
        for (const rect of rects) {
          if (grid.width >= CARD_MIN_WIDTH) {
            expect(rect.width, '카드 최소 폭').toBeGreaterThanOrEqual(CARD_MIN_WIDTH - PX);
          }
          expect(rect.x, '카드가 목록 왼쪽 안').toBeGreaterThanOrEqual(grid.x - PX);
          expect(right(rect), '카드가 목록 오른쪽 안').toBeLessThanOrEqual(right(grid) + PX);
        }
        const [first, second] = rects as [Rect, Rect];
        if (Math.round(first.x) !== Math.round(second.x)) {
          expect(Math.abs(second.x - right(first) - CARD_GAP), '가로 간격').toBeLessThanOrEqual(PX);
        } else {
          expect(Math.abs(second.y - bottom(first) - CARD_GAP), '세로 간격').toBeLessThanOrEqual(
            PX,
          );
        }
        await expectNoHorizontalOverflow(page, '목록');
      });

      test('카드(규약 3): 1px admin-line·radius 12·그림자 없음, 위 16:9 썸네일은 카드 폭 전체, 아래 여백 20에 상태 → 제목 → 요약 → 선 → 작업 줄', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('projects', fixturesOf({ page, context, request, baseURL }), { size });
        const card = cardByTitle(page, 'Alpha 플랫폼');

        await expectStyles(
          card,
          {
            'border-top-width': '1px',
            'border-top-color': color('adminLine', LIGHT),
            'border-top-left-radius': CARD_RADIUS,
            'box-shadow': 'none',
            'background-color': color('surface', LIGHT),
          },
          '카드',
        );
        const box = await rectOf(card);
        const image = card.locator('img');
        await expectStyles(image, { 'object-fit': 'cover' }, '썸네일');
        await expect(image).toHaveAttribute('alt', '');
        const thumb = await rectOf(image);
        expect(
          Math.abs(thumb.width - (box.width - BORDER * 2)),
          '카드 폭 전체',
        ).toBeLessThanOrEqual(PX);
        expect(thumb.width / thumb.height, '16:9').toBeCloseTo(RATIO_16_9, 1);
        expect(thumb.y - box.y, '썸네일은 카드 맨 위').toBeLessThanOrEqual(BORDER + PX);

        const published = card.getByText('공개', { exact: true });
        const heading = card.getByRole('heading', { level: 2 });
        const summary = card.getByText('고정된 한 줄 요약입니다.');
        const edit = card.getByRole('link', { name: 'Alpha 플랫폼 편집', exact: true });
        const [tag, title, text, editBox] = [
          await rectOf(published),
          await rectOf(heading),
          await rectOf(summary),
          await rectOf(edit),
        ];
        expect(
          Math.abs(tag.x - (box.x + BORDER + CARD_PADDING)),
          '안쪽 여백 20',
        ).toBeLessThanOrEqual(PX);
        expect(tag.y, '상태가 썸네일 아래').toBeGreaterThanOrEqual(bottom(thumb) - PX);
        expect(title.y, '제목이 상태 아래').toBeGreaterThanOrEqual(bottom(tag) - PX);
        expect(text.y, '요약이 제목 아래').toBeGreaterThanOrEqual(bottom(title) - PX);
        const divider = await dividerOf(card, LIGHT);
        expect(divider, '1px 선').not.toBeNull();
        expect(divider!.y, '선이 요약 아래').toBeGreaterThanOrEqual(bottom(text) - PX);
        expect(editBox.y, '작업 줄이 선 아래').toBeGreaterThanOrEqual(divider!.y - PX);
        expect(right(editBox), '편집이 오른쪽').toBeGreaterThan(box.x + box.width / 2);
        const order = await rectOf(card.getByRole('button', { name: 'Alpha 플랫폼 위로 이동' }));
        expect(order.x, '순서 버튼은 왼쪽').toBeLessThan(editBox.x);
        await expect(card.getByText('1', { exact: true })).toBeVisible();
      });

      test('같은 줄의 카드는 높이가 같고 작업 줄은 카드 바닥에 맞는다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('projects', fixturesOf({ page, context, request, baseURL }), { size });

        const all = await cards(page).all();
        const measured = await Promise.all(
          all.map(async (card) => {
            const rect = await rectOf(card);
            const trash = await rectOf(card.getByRole('button', { name: /삭제$/ }));
            return { rect, gapToBottom: bottom(rect) - bottom(trash) };
          }),
        );
        const rows = new Map<number, typeof measured>();
        for (const item of measured) {
          const key = Math.round(item.rect.y);
          rows.set(key, [...(rows.get(key) ?? []), item]);
        }
        for (const [, row] of rows) {
          for (const item of row) {
            expect(
              Math.abs(item.rect.height - row[0]!.rect.height),
              '같은 줄 높이',
            ).toBeLessThanOrEqual(PX);
            expect(
              Math.abs(item.gapToBottom - row[0]!.gapToBottom),
              '작업 줄은 바닥에 맞춘다',
            ).toBeLessThanOrEqual(PX);
          }
        }
        for (const item of measured) {
          expect(item.gapToBottom, '바닥 여백 20 안팎').toBeLessThanOrEqual(
            CARD_PADDING + BORDER + 4,
          );
        }
      });

      test('썸네일이 없으면 같은 크기의 점선 상자에 ImageOff 아이콘이 있고, 긴 제목·요약은 줄을 바꾸며 넘치지 않는다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('projects', fixturesOf({ page, context, request, baseURL }), { size });
        const withImage = await rectOf(cardByTitle(page, 'Alpha 플랫폼').locator('img'));
        const card = cardByTitle(page, 'Beta 도구');
        const box = card.locator('[class*="border-dashed"]');

        await expect(box).toHaveCount(1);
        await expectStyles(box, { 'border-top-style': 'dashed' }, '점선 상자');
        const empty = await rectOf(box);
        expect(Math.abs(empty.width - withImage.width), '썸네일과 같은 폭').toBeLessThanOrEqual(PX);
        expect(Math.abs(empty.height - withImage.height), '썸네일과 같은 높이').toBeLessThanOrEqual(
          PX,
        );
        await expect(box.locator('svg[aria-hidden="true"]')).toHaveCount(1);
        await expect(box.locator('svg.lucide-image-off')).toHaveCount(1);
        await expect(card.getByText('썸네일 없음')).toHaveCount(1);
        expect(
          (await rectOf(card.getByText('썸네일 없음'))).width,
          '스크린리더 전용',
        ).toBeLessThanOrEqual(1);

        const long = cards(page).filter({ hasText: LONG_TITLE_START });
        const longBox = await rectOf(long);
        const titleBox = await rectOf(long.getByRole('heading', { level: 2 }));
        expect(right(titleBox), '긴 제목이 카드 안').toBeLessThanOrEqual(right(longBox) + PX);
        const overflow = await long.evaluate((element) =>
          [...element.querySelectorAll<HTMLElement>('h2, h2 a, p')].map(
            (node) => node.scrollWidth - node.clientWidth,
          ),
        );
        expect(Math.max(...overflow), '글자가 상자를 넘지 않는다').toBeLessThanOrEqual(1);
        if (size.width <= TABLET) {
          expect(
            await lineCountOf(long.getByRole('heading', { level: 2 })),
            '긴 제목은 줄을 바꾼다',
          ).toBeGreaterThan(1);
        }
      });

      test('작업 줄의 순서·편집·삭제는 모두 44px 이상의 누르는 영역이고 수정일은 없다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('projects', fixturesOf({ page, context, request, baseURL }), { size });
        const card = cardByTitle(page, 'Beta 도구');

        for (const name of ['Beta 도구 위로 이동', 'Beta 도구 아래로 이동', 'Beta 도구 삭제']) {
          await expectMinSize(card.getByRole('button', { name, exact: true }), CONTROL_SIZE, name);
        }
        await expectMinSize(
          card.getByRole('link', { name: 'Beta 도구 편집', exact: true }),
          CONTROL_SIZE,
          '편집 링크',
        );
        await expect(list(page).locator('time')).toHaveCount(0);
        expect(await list(page).innerText()).not.toMatch(/\d{4}[.\-/]\s?\d{1,2}[.\-/]\s?\d{1,2}/);
        await expectNoHorizontalOverflow(page, '목록');
      });
    });
  }

  for (const theme of THEMES) {
    test(`상태 표시(규약 3) 1440px ${theme}: 공개 success(점 7)·비공개 neutral·Featured warning(점 없음), 높이 26`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await open('projects', fixturesOf({ page, context, request, baseURL }), {
        size: DESKTOP,
        theme,
      });
      const tagIn = (title: string, text: string) =>
        cardByTitle(page, title).getByText(text, { exact: true });
      const expectTag = async (
        tag: Locator,
        tone: 'success' | 'neutral' | 'warning',
        label: string,
      ) => {
        const expected = status(tone, theme);
        await expectStyles(
          tag,
          {
            'background-color': expected.background,
            color: expected.text,
            height: `${TAG_HEIGHT}px`,
          },
          label,
        );
      };

      await expectTag(tagIn('Alpha 플랫폼', '공개'), 'success', '공개');
      await expectTag(tagIn('Beta 도구', '비공개'), 'neutral', '비공개');
      await expectTag(tagIn('Alpha 플랫폼', 'Featured'), 'warning', 'Featured');
      const dot = await tagIn('Alpha 플랫폼', '공개')
        .locator('[aria-hidden="true"]')
        .evaluate((node) => node.getBoundingClientRect().width);
      expect(dot, '공개 점').toBeCloseTo(TAG_DOT, 0);
      await expect(tagIn('Alpha 플랫폼', 'Featured').locator('[aria-hidden="true"]')).toHaveCount(
        0,
      );
      await expectStyles(
        cardByTitle(page, 'Alpha 플랫폼'),
        {
          'border-top-color': color('adminLine', theme),
          'background-color': color('surface', theme),
        },
        '카드 색',
      );
      const title = cardByTitle(page, 'Alpha 플랫폼').getByRole('heading', { level: 2 });
      await expectStyles(title, { color: color('strong', theme) }, '제목 색');
      await expectStyles(
        cardByTitle(page, 'Alpha 플랫폼').getByText('고정된 한 줄 요약입니다.'),
        { color: color('muted', theme) },
        '요약 색',
      );
    });
  }
});

// ───────────────────────── 편집 ─────────────────────────

const workRow = (page: Page) => page.getByRole('group', { name: '프로젝트 작업', exact: true });
const side = (page: Page) =>
  page.getByRole('complementary', { name: '프로젝트 설정', exact: true });
const source = (page: Page) => page.locator('.cm-content');
const cardHeading = (page: Page, name: string) =>
  page.getByRole('heading', { level: 2, name, exact: true });
const input = (page: Page, name: string) => page.getByLabel(name, { exact: true });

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

const FIELD_NAMES = [
  '제목',
  '한 줄 요약',
  '주소',
  '썸네일 URL',
  '시작일',
  '종료일',
  '역할',
  'GitHub 주소',
  '데모 주소',
];

test.describe('관리자 프로젝트 편집 화면', () => {
  for (const size of SIZES) {
    const twoColumns = size.width >= LAPTOP;
    test.describe(`${sizeLabel(size)} ${LIGHT}`, () => {
      test('작업 줄(규약 5): 1px admin-line·radius 12·안쪽 12·16, 목록 링크(ArrowLeft)·h1(text-h4)·상태, 오른쪽 "저장"(primary·Check), 안쪽을 넘치지 않는다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('project-editor', fixturesOf({ page, context, request, baseURL }), { size });
        const row = workRow(page);

        await expectStyles(
          row,
          {
            'border-top-width': '1px',
            'border-top-color': color('adminLine', LIGHT),
            'border-top-left-radius': '12px',
            'padding-top': '12px',
            'padding-bottom': '12px',
            'padding-left': '16px',
            'padding-right': '16px',
          },
          '작업 줄',
        );
        const back = row.getByRole('link', { name: '프로젝트 목록으로', exact: true });
        const heading = row.getByRole('heading', { level: 1, name: '프로젝트 편집', exact: true });
        const save = row.getByRole('button', { name: '저장', exact: true });
        await expect(back).toHaveAttribute('href', '/admin/projects');
        await expect(back.locator('svg.lucide-arrow-left')).toHaveCount(1);
        await expect(save.locator('svg.lucide-check')).toHaveCount(1);
        await expectStyles(
          heading,
          {
            'font-size': '20px',
            'font-weight': '600',
            'line-height': '24px',
            color: color('strong', LIGHT),
          },
          'h1',
        );
        await expectStyles(
          save,
          { 'background-color': color('primaryStrong', LIGHT), color: color('onPrimary', LIGHT) },
          '저장(primary)',
        );
        const state = row.getByText('공개', { exact: true }).first();
        const expected = status('success', LIGHT);
        await expectStyles(
          state,
          { 'background-color': expected.background, color: expected.text },
          '저장된 값 기준 상태',
        );

        const [rowRect, backRect, headRect, saveRect, stateRect] = [
          await rectOf(row),
          await rectOf(back),
          await rectOf(heading),
          await rectOf(save),
          await rectOf(state),
        ];
        for (const [name, rect] of [
          ['목록 링크', backRect],
          ['h1', headRect],
          ['상태', stateRect],
          ['저장', saveRect],
        ] as const) {
          expect(rect.x, `${name} 왼쪽`).toBeGreaterThanOrEqual(rowRect.x - PX);
          expect(right(rect), `${name} 오른쪽`).toBeLessThanOrEqual(right(rowRect) + PX);
        }
        expect(saveRect.height, '저장 높이').toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
        expect(backRect.width, '목록 링크 폭').toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
        if (size.width >= 1440) {
          expect(backRect.x, '링크 → h1').toBeLessThanOrEqual(headRect.x);
          expect(right(headRect), 'h1 → 상태').toBeLessThanOrEqual(stateRect.x + PX);
          expect(
            Math.abs(right(rowRect) - 17 - right(saveRect)),
            '저장은 오른쪽 끝',
          ).toBeLessThanOrEqual(12);
          expect(Math.abs(middleY(saveRect) - middleY(headRect)), '한 줄').toBeLessThanOrEqual(
            PX * 2,
          );
        }
        await expectNoHorizontalOverflow(page, '편집');
      });

      test('두 열(규약 6~7): 1024 이상은 오른쪽 28%(최소 288)·간격 24, 미만은 한 열이고 본문이 먼저다. 기본 정보 → 편집기', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('project-editor', fixturesOf({ page, context, request, baseURL }), { size });
        const row = await rectOf(workRow(page));
        const basics = await rectOf(await cardOf(page, '기본 정보'));
        const editor = await rectOf(page.locator('.cm-editor'));
        const aside = await rectOf(side(page));

        expect(bottom(row), '작업 줄이 맨 위').toBeLessThanOrEqual(basics.y + PX);
        expect(bottom(basics), '기본 정보가 편집기 위').toBeLessThanOrEqual(editor.y + PX);
        await expect(
          (await cardOf(page, '기본 정보')).getByLabel('제목', { exact: true }),
        ).toBeVisible();
        if (twoColumns) {
          const expected = Math.max(SIDE_MIN_WIDTH, row.width * SIDE_RATIO);
          expect(Math.abs(aside.width - expected), '오른쪽 열 폭').toBeLessThanOrEqual(COLUMN_PX);
          expect(Math.abs(aside.x - right(basics) - COLUMN_GAP), '열 간격 24').toBeLessThanOrEqual(
            COLUMN_PX,
          );
          expect(Math.abs(right(aside) - right(row)), '오른쪽 끝 맞춤').toBeLessThanOrEqual(PX);
          expect(aside.y, '카드가 나란히').toBeLessThan(editor.y + PX);
          expect(bottom(editor) + PX, '편집기는 오른쪽 열 끝까지 늘어난다').toBeGreaterThanOrEqual(
            bottom(aside),
          );
        } else {
          expect(aside.y, '본문 다음에 카드').toBeGreaterThanOrEqual(bottom(editor) - PX);
          expect(Math.abs(aside.width - row.width), '카드 열 폭').toBeLessThanOrEqual(PX);
        }
      });

      test('카드(규약 8~11): 오른쪽 카드 4개(공개 설정·썸네일·기간과 링크·기술스택)가 1px admin-line·radius 12·그림자 없음으로 위에서 아래로 놓인다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('project-editor', fixturesOf({ page, context, request, baseURL }), { size });
        const aside = await rectOf(side(page));

        let previousBottom = -Infinity;
        for (const name of ['공개 설정', '썸네일', '기간과 링크', '기술스택']) {
          const card = await cardOf(page, name);
          await expectStyles(
            card,
            {
              'background-color': color('surface', LIGHT),
              'border-top-color': color('adminLine', LIGHT),
              'box-shadow': 'none',
            },
            `카드 "${name}"`,
          );
          const rect = await rectOf(card);
          expect(Math.abs(rect.width - aside.width), `카드 "${name}" 폭`).toBeLessThanOrEqual(PX);
          expect(rect.y, `카드 "${name}" 순서`).toBeGreaterThan(previousBottom - PX);
          previousBottom = bottom(rect);
        }
        const basics = await cardOf(page, '기본 정보');
        await expectStyles(
          basics,
          { 'border-top-color': color('adminLine', LIGHT) },
          '기본 정보 카드',
        );
        await expectNoHorizontalOverflow(page, '편집');
      });

      test('입력칸(규약 12): surface 배경·1px border-strong·radius 8·높이 46 이상, 이름은 입력 위, 카드를 벗어나지 않는다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('project-editor', fixturesOf({ page, context, request, baseURL }), { size });

        for (const name of FIELD_NAMES) {
          const field = input(page, name);
          await expectStyles(
            field,
            {
              'background-color': color('surface', LIGHT),
              'border-top-width': '1px',
              'border-top-color': color('borderStrong', LIGHT),
              'border-top-left-radius': '8px',
            },
            `입력칸 "${name}"`,
          );
          const rect = await rectOf(field);
          expect(rect.height, `"${name}" 높이`).toBeGreaterThanOrEqual(FIELD_HEIGHT - 0.5);
          const label = await rectOf(page.locator('label').getByText(name, { exact: true }));
          expect(bottom(label), `"${name}" 이름이 위`).toBeLessThanOrEqual(rect.y + PX);
          expect(right(rect), `"${name}" 화면 안`).toBeLessThanOrEqual(size.width + PX);
        }
        await expectNoHorizontalOverflow(page, '입력칸');
      });

      test('날짜 두 칸은 768~1023에서 나란히, 그 밖은 위아래다 (규약 10)', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('project-editor', fixturesOf({ page, context, request, baseURL }), { size });

        const start = await rectOf(input(page, '시작일'));
        const end = await rectOf(input(page, '종료일'));
        const sideBySide = Math.abs(start.y - end.y) <= PX;
        const inTabletBand = size.width >= TABLET && size.width < LAPTOP;
        expect(sideBySide, `${size.width}px에서 나란히 여부`).toBe(inTabletBand);
        if (sideBySide) expect(end.x, '종료일이 오른쪽').toBeGreaterThan(right(start) - PX);
        else expect(end.y, '종료일이 아래').toBeGreaterThanOrEqual(bottom(start) - PX);
      });

      test('썸네일 카드(규약 9): 16:9 미리보기 → 이미지 선택(보조·Image)·지우기(글자) 버튼 → 주소 입력 순서이고 버튼은 44px 이상이다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('project-editor', fixturesOf({ page, context, request, baseURL }), { size });
        const group = page.getByRole('group', { name: '썸네일', exact: true });
        const preview = group.getByRole('img', { name: '썸네일 미리보기', exact: true });
        const pick = group.getByRole('button', { name: '이미지 선택', exact: true });
        const clear = group.getByRole('button', { name: '썸네일 지우기', exact: true });

        await expectStyles(preview, { 'object-fit': 'cover' }, '미리보기');
        const [previewBox, pickBox, clearBox, urlBox] = [
          await rectOf(preview),
          await rectOf(pick),
          await rectOf(clear),
          await rectOf(input(page, '썸네일 URL')),
        ];
        expect(previewBox.width / previewBox.height, '16:9').toBeCloseTo(RATIO_16_9, 1);
        expect(pickBox.y, '버튼은 미리보기 아래').toBeGreaterThanOrEqual(bottom(previewBox) - PX);
        expect(urlBox.y, '입력은 버튼 아래').toBeGreaterThanOrEqual(bottom(pickBox) - PX);
        expect(clearBox.x, '지우기는 이미지 선택 뒤').toBeGreaterThan(pickBox.x);
        for (const rect of [pickBox, clearBox]) {
          expect(rect.height, '버튼 높이').toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
        }
        await expectStyles(
          pick,
          {
            'background-color': color('surface', LIGHT),
            'border-top-color': color('borderStrong', LIGHT),
            'border-top-left-radius': '8px',
          },
          '이미지 선택(보조)',
        );
        await expect(pick.locator('svg')).toHaveCount(1);
        await expect(clear).toHaveText('지우기');
        await expectStyles(clear, { 'background-color': TRANSPARENT }, '지우기(글자)');

        await clear.click();

        await expect(pick).toBeFocused();
        const empty = (await cardOf(page, '썸네일')).locator('[class*="border-dashed"]');
        await expect(empty).toHaveCount(1);
        await expect(empty.locator('svg.lucide-image-plus')).toHaveCount(1);
        const emptyBox = await rectOf(empty);
        expect(
          Math.abs(emptyBox.width - previewBox.width),
          '미리보기와 같은 폭',
        ).toBeLessThanOrEqual(PX);
        expect(
          Math.abs(emptyBox.height - previewBox.height),
          '미리보기와 같은 높이',
        ).toBeLessThanOrEqual(PX);
      });

      test('기술스택 카드(규약 11): 고른 기술 줄(1px 상자·로고 20·이름·위·아래·빼기), 폭 전체의 "기술 추가"(보조·Plus), 접힘 → 펼침', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open('project-editor', fixturesOf({ page, context, request, baseURL }), { size });
        const group = page.getByRole('group', { name: '기술스택', exact: true });
        const rows = group
          .getByRole('list', { name: '고른 기술', exact: true })
          .getByRole('listitem');
        const groupBox = await rectOf(await cardOf(page, '기술스택'));

        await expect(rows).toHaveCount(4);
        const first = rows.first();
        await expectStyles(
          first,
          {
            'border-top-width': '1px',
            'border-top-color': color('adminLine', LIGHT),
          },
          '고른 기술 줄',
        );
        const firstBox = await rectOf(first);
        expect(right(firstBox), '줄이 카드 안').toBeLessThanOrEqual(right(groupBox) + PX);
        const logo = first.locator('svg[aria-hidden="true"]').first();
        await expect(logo).toBeVisible();
        const logoBox = await rectOf(logo);
        expect(Math.abs(logoBox.width - LOGO_SIZE), '로고 20').toBeLessThanOrEqual(1);
        expect(Math.abs(logoBox.height - LOGO_SIZE), '로고 20').toBeLessThanOrEqual(1);
        for (const [index, name] of ['위로 이동', '아래로 이동', '빼기'].entries()) {
          const rect = await rectOf(first.getByRole('button', { name: new RegExp(` ${name}$`) }));
          expect(rect.height, `${name} 높이`).toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
          expect(right(rect), `${name}이 줄 안`).toBeLessThanOrEqual(right(firstBox) + PX);
          if (index === 2)
            expect(right(rect), '빼기는 줄 오른쪽').toBeGreaterThan(right(firstBox) - 60);
        }
        await expect(
          first.getByRole('button', { name: / 빼기$/ }).locator('svg.lucide-x'),
        ).toHaveCount(1);

        const toggle = techToggle(page);
        await expect(toggle.locator('svg.lucide-plus')).toHaveCount(1);
        await expectStyles(
          toggle,
          {
            'background-color': color('surface', LIGHT),
            'border-top-color': color('borderStrong', LIGHT),
          },
          '기술 추가(보조)',
        );
        const toggleBox = await rectOf(toggle);
        expect(toggleBox.height, '기술 추가 높이').toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
        expect(toggleBox.width, '카드 폭 전체').toBeGreaterThan(
          groupBox.width - 2 * (CARD_PADDING + BORDER) - 2 * PX,
        );
        expect(toggleBox.y, '고른 기술 아래').toBeGreaterThanOrEqual(
          bottom(await rectOf(rows.last())) - PX,
        );
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(group.getByRole('checkbox')).toHaveCount(0);

        await openTechPicker(page);

        const boxes = group.getByRole('checkbox');
        await expect(boxes).toHaveCount(5);
        // 누르면 스크롤될 수 있어 뷰포트 좌표가 달라지므로, 누른 뒤의 버튼 자리와 비교한다.
        expect((await rectOf(boxes.first())).y, '펼친 목록은 버튼 아래').toBeGreaterThanOrEqual(
          bottom(await rectOf(toggle)) - PX,
        );
        await expectNoHorizontalOverflow(page, '기술 추가를 연 화면');
      });
    });
  }

  for (const theme of THEMES) {
    test(`색·스위치·오류(규약 8·12) 1440px ${theme}: 공개·Featured 스위치, 입력칸 오류 테두리 danger`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await open('project-editor', fixturesOf({ page, context, request, baseURL }), {
        size: DESKTOP,
        theme,
      });

      await expect(switchOf(page, '공개')).toHaveAttribute('aria-checked', 'true');
      await expect(switchOf(page, 'Featured')).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByRole('checkbox', { name: '공개', exact: true })).toHaveCount(0);
      for (const name of ['공개', 'Featured'] as const) {
        await expectMinSize(switchOf(page, name), 28, `${name} 스위치`);
      }
      const settings = await cardOf(page, '공개 설정');
      const [published, featured, slug] = [
        await rectOf(switchOf(page, '공개')),
        await rectOf(switchOf(page, 'Featured')),
        await rectOf(input(page, '주소')),
      ];
      expect(featured.y, 'Featured가 공개 아래').toBeGreaterThan(published.y);
      expect(slug.y, '주소가 Featured 아래').toBeGreaterThan(featured.y);
      await expect(settings.getByText('/projects/ 뒤에 붙습니다.')).toBeVisible();
      await expect(settings.getByText('/projects/', { exact: true })).toHaveCount(0);

      await input(page, '제목').fill('');
      await page.getByRole('button', { name: '저장', exact: true }).click();

      await expect(page.getByText('제목은 1~200자로 입력해 주세요.')).toBeVisible();
      await expectStyles(
        input(page, '제목'),
        { 'border-top-color': hex(DANGER[theme]), 'border-top-width': '1px' },
        '오류 입력칸 테두리',
      );
      await expectStyles(
        input(page, '한 줄 요약'),
        { 'border-top-color': color('borderStrong', theme) },
        '오류 없는 입력칸 테두리',
      );
    });
  }

  test('새 프로젝트: 상태 표시가 없고 주소 안내에 "비우면 제목으로 만듭니다."가 붙는다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const fixtures = fixturesOf({ page, context, request, baseURL });
    await open('project-editor', fixtures, { size: DESKTOP });
    await page.goto('/admin/projects/new');
    await expect(source(page)).toBeVisible();

    const row = workRow(page);
    await expect(row.getByRole('heading', { level: 1, name: '새 프로젝트' })).toBeVisible();
    await expect(row.getByText('공개', { exact: true })).toHaveCount(0);
    await expect(row.getByText('비공개', { exact: true })).toHaveCount(0);
    await expect(
      page.getByText('/projects/ 뒤에 붙습니다. 비우면 제목으로 만듭니다.'),
    ).toBeVisible();
  });
});

test.describe('공용 입력칸 모양이 프로필·경력에도 적용된다 (규약 12)', () => {
  for (const key of ['profile'] as const) {
    test(`${key} 화면의 입력칸도 surface 배경·border-strong 1px·radius 8·높이 46 이상이다 (1440 Light)`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await openAdminScreen(key, fixturesOf({ page, context, request, baseURL }), {
        size: DESKTOP,
        theme: LIGHT,
      });

      for (const name of ['이름', '직함', '이메일']) {
        const field = page.getByLabel(name, { exact: true });
        await expectStyles(
          field,
          {
            'background-color': color('surface', LIGHT),
            'border-top-width': '1px',
            'border-top-color': color('borderStrong', LIGHT),
            'border-top-left-radius': '8px',
          },
          `프로필 "${name}"`,
        );
        expect((await rectOf(field)).height).toBeGreaterThanOrEqual(FIELD_HEIGHT - 0.5);
      }
      await expectNoHorizontalOverflow(page, '프로필');
    });
  }
});

test.describe('프로젝트 화면 접근성(axe)', () => {
  for (const theme of THEMES) {
    test(`카드 목록과 "기술 추가"를 편 편집 화면에 serious·critical 위반이 없다 1440px ${theme}`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      const AxeBuilder = (await import('@axe-core/playwright')).default;
      const fixtures = fixturesOf({ page, context, request, baseURL });
      const blocking = async () =>
        (await new AxeBuilder({ page }).analyze()).violations
          .filter(({ impact }) => BLOCKING_IMPACTS.includes(impact ?? ''))
          .map(({ id }) => id);

      await open('projects', fixtures, { size: DESKTOP, theme });
      expect(await blocking(), '카드 목록').toEqual([]);
      await open('project-editor', fixtures, { size: DESKTOP, theme });
      await openTechPicker(page);
      expect(await blocking(), '기술 추가를 편 편집 화면').toEqual([]);
    });
  }
});
