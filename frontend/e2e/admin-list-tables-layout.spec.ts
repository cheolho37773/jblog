import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { FIXED_CATEGORIES } from './helpers/categories-mock';
import { FIXED_EXPERIENCES } from './helpers/experiences-mock';
import { FIXED_PROJECT_TECH_STACKS, FIXED_TECH_STACKS } from './helpers/tech-stacks-mock';
import {
  BLOCKING_IMPACTS,
  CONTROL_SIZE,
  PINNED_FROM_WIDTH,
  PX,
  SIZES,
  TRANSPARENT,
  bottom,
  cellOf,
  color,
  escapeRegExp,
  expectStyles,
  findSquareIn,
  lineCountOf,
  middleY,
  openAdminScreen,
  rectOf,
  right,
  rowByName,
  sizeLabel,
  status,
  tableOf,
  tableWrapperOf,
  textRectOf,
  type Fixtures,
  type OpenOptions,
  type Size,
} from './helpers/admin-table-layout';
import { THEMES, type Theme } from './helpers/theme';

// M4-U5 ① 선작성: 관리자 카테고리·기술스택(About·프로젝트)·경력 표의 모양 (지시서 동작 규약 1~9). prod 프로젝트, page.route 고정 목록.
// 요청 본문·재조회·오류·포커스 흐름은 기존 admin-{categories,tech-stacks,tech-stacks-project,experiences} 검사가 본다.
// 여기서는 두 테마 × 폭 5개(1440·1024·768·375·320) × 화면 4개의 계산된 색·크기·위치, 작업 칸 고정(768 이상만), 가로 넘침, axe를 본다.
// 색은 전환 중간값을 읽지 않도록 전환을 끈 채(freezeColorTransitions) 잰다. 스크린샷 비교는 하지 않는다(시각 회귀는 CI 기준 이미지).
// 화면마다 다른 점(머리글·안내·행 이름·칸 번호)은 아래 SCREENS 표에 모으고, 검사 본문은 화면을 가리지 않는다.

const BORDERLESS = {
  'border-top-width': '0px',
  'border-right-width': '0px',
  'border-bottom-width': '0px',
  'border-left-width': '0px',
};
const TABLE_MIN_WIDTH = 640;
const ICON_SIZE = 19;
const PRIMARY_ICON_SIZE = 18;
const TECH_LOGO_BOX = 44;
const TECH_LOGO_SIZE = 24;
const EXPERIENCE_LOGO_SIZE = 48;
const TAG_HEIGHT = 26;
const DOT_SIZE = 7;
const CELL_PADDING_X = 16;
const FORCED_TABLE_WIDTH = '1600px';
const NO_LOGO_TEXT = '로고 없음';
const LONG_TEXT_SLACK_PX = 2;
const SAME_LINE_TOLERANCE_PX = 3;

type ScreenKey = 'categories' | 'tech-stacks' | 'project-tech-stacks' | 'experiences';

interface ScreenCase {
  key: ScreenKey;
  name: string;
  h1: string;
  newButton: string;
  /** 제목 아래 안내 문장을 가리키는 locator. */
  guide: (page: Page) => Locator;
  headers: string[];
  /** 줄 이름("<이름>" 또는 "<회사> <직함>") — 서버 순서대로. */
  rows: string[];
  /** 이름 칸의 (위 글자, 아래 보조 글자). 줄 이름 순서와 같다. */
  titles: Array<{ title: string; sub: string }>;
  nameCell: number;
  actionsCell: number;
}

const categoryScreen: ScreenCase = {
  key: 'categories',
  name: '카테고리',
  h1: '카테고리',
  newButton: '새 카테고리',
  guide: (page) => page.getByText('공개 사이트에 이 순서대로 보입니다.', { exact: true }),
  headers: ['순서', '이름', '글', '활성', '작업'],
  rows: FIXED_CATEGORIES.map((category) => category.name),
  titles: FIXED_CATEGORIES.map((category) => ({ title: category.name, sub: category.slug })),
  nameCell: 1,
  actionsCell: 4,
};
const aboutScreen: ScreenCase = {
  key: 'tech-stacks',
  name: 'About 기술스택',
  h1: 'About 기술스택',
  newButton: '새 기술',
  guide: (page) => page.locator('p', { hasText: 'Home의 기술 로고 섹션은' }),
  headers: ['순서', '기술', 'Home 노출', '작업'],
  rows: FIXED_TECH_STACKS.map((stack) => stack.name),
  titles: FIXED_TECH_STACKS.map((stack) => ({ title: stack.name, sub: stack.slug })),
  nameCell: 1,
  actionsCell: 3,
};
const projectScreen: ScreenCase = {
  key: 'project-tech-stacks',
  name: '프로젝트 기술스택',
  h1: '프로젝트 기술스택',
  newButton: '새 기술',
  guide: (page) =>
    page.getByText(
      '프로젝트에서 고르는 기술입니다. 카드·상세의 기술 표시와 목록 필터에 쓰입니다.',
      { exact: true },
    ),
  headers: ['순서', '기술', '프로젝트', '작업'],
  rows: FIXED_PROJECT_TECH_STACKS.map((stack) => stack.name),
  titles: FIXED_PROJECT_TECH_STACKS.map((stack) => ({ title: stack.name, sub: stack.slug })),
  nameCell: 1,
  actionsCell: 3,
};
const experienceScreen: ScreenCase = {
  key: 'experiences',
  name: '경력',
  h1: '경력',
  newButton: '새 경력',
  guide: (page) => page.getByText('About의 경력 섹션에 이 순서대로 보입니다.', { exact: true }),
  headers: ['순서', '회사와 직함', '기간', '작업'],
  rows: FIXED_EXPERIENCES.map((experience) => `${experience.company} ${experience.role}`),
  titles: FIXED_EXPERIENCES.map((experience) => ({
    title: experience.company,
    sub: experience.role,
  })),
  nameCell: 1,
  actionsCell: 3,
};
const SCREENS = [categoryScreen, aboutScreen, projectScreen, experienceScreen];
const TECH_SCREENS = [aboutScreen, projectScreen];

const lastIndexOf = (screen: ScreenCase) => screen.rows.length - 1;

/** 화면마다 한 번 여는 흔한 준비. */
async function open(fixtures: Fixtures, screen: ScreenCase, view: OpenOptions) {
  await openAdminScreen(screen.key, fixtures, view);
}

const caseTitle = (screen: ScreenCase, size: Size, theme: Theme) =>
  `${screen.name} ${sizeLabel(size)} ${theme}`;

for (const theme of THEMES) {
  for (const size of SIZES) {
    for (const screen of SCREENS) {
      test.describe(`관리자 표 화면 ${caseTitle(screen, size, theme)}`, () => {
        const fixturesOf = ({
          page,
          context,
          request,
          baseURL,
        }: Omit<Fixtures, 'baseURL'> & { baseURL: string | undefined }): Fixtures => ({
          page,
          context,
          request,
          baseURL: baseURL!,
        });

        test('제목 줄(규약 1): 왼쪽에 h1과 그 아래 안내, 오른쪽에 주 버튼(Plus 아이콘)', async ({
          page,
          context,
          request,
          baseURL,
        }) => {
          await open(fixturesOf({ page, context, request, baseURL }), screen, { size, theme });

          const heading = page.getByRole('heading', { level: 1, name: screen.h1, exact: true });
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
          const guide = screen.guide(page);
          await expect(guide).toBeVisible();
          await expectStyles(
            guide,
            {
              'font-size': '14px',
              'line-height': '20px',
              'font-weight': '400',
              color: color('muted', theme),
            },
            '안내 글자',
          );
          const headingBox = await rectOf(heading);
          const guideBox = await rectOf(guide);
          expect(guideBox.y, '안내는 h1 아래').toBeGreaterThanOrEqual(bottom(headingBox) - PX);
          expect(Math.abs(guideBox.x - headingBox.x), '왼쪽 맞춤').toBeLessThanOrEqual(PX);

          const newButton = page.getByRole('button', { name: screen.newButton, exact: true });
          await expectStyles(
            newButton,
            {
              'background-color': color('primaryStrong', theme),
              color: color('onPrimary', theme),
              'border-top-left-radius': '8px',
            },
            `${screen.newButton} 버튼`,
          );
          const buttonBox = await rectOf(newButton);
          expect(buttonBox.height, '주 버튼 높이').toBeGreaterThanOrEqual(CONTROL_SIZE);
          const icon = await rectOf(newButton.locator('svg[aria-hidden="true"]'));
          expect(icon.width, '주 버튼 아이콘(Plus) 크기').toBe(PRIMARY_ICON_SIZE);
          expect(icon.x, '아이콘은 글자 왼쪽').toBeLessThan(right(buttonBox) - icon.width - 1);

          const wrapperBox = await rectOf(tableWrapperOf(page));
          expect(right(buttonBox), '주 버튼은 오른쪽 맞춤').toBeGreaterThan(right(wrapperBox) - PX);
          expect(right(buttonBox)).toBeLessThanOrEqual(right(wrapperBox) + PX);
          if (size.width >= PINNED_FROM_WIDTH) {
            expect(buttonBox.x, '제목 오른쪽에 버튼').toBeGreaterThan(right(headingBox));
          }
        });

        test('표(규약 2): 바깥 테두리·머리글 배경 없이 줄 사이 1px admin-line(마지막 줄 아래 없음), 머리글 13px muted, 칸은 세로 가운데, 최소 폭 640', async ({
          page,
          context,
          request,
          baseURL,
        }) => {
          await open(fixturesOf({ page, context, request, baseURL }), screen, { size, theme });

          const table = tableOf(page);
          const wrapper = tableWrapperOf(page);
          await expectStyles(wrapper, BORDERLESS, '표 래퍼 바깥 테두리');
          await expectStyles(table, BORDERLESS, '표 바깥 테두리');
          await expectStyles(
            table.locator('thead'),
            { 'background-color': TRANSPARENT },
            '머리글 배경',
          );
          await expect(table.getByRole('columnheader')).toHaveText(screen.headers);
          for (const name of screen.headers.filter((header) => header !== '작업')) {
            await expectStyles(
              table.getByRole('columnheader', { name, exact: true }),
              {
                'font-size': '13px',
                'font-weight': '500',
                color: color('muted', theme),
                'background-color': TRANSPARENT,
              },
              `머리글 ${name}`,
            );
          }
          const hiddenBox = await table
            .getByRole('columnheader', { name: '작업', exact: true })
            .evaluate((header) => {
              const holder =
                Array.from(header.querySelectorAll('*')).find((element) =>
                  Array.from(element.childNodes).some(
                    (node) =>
                      node.nodeType === Node.TEXT_NODE && node.textContent?.trim() === '작업',
                  ),
                ) ?? header;
              const rect = holder.getBoundingClientRect();
              return { width: rect.width, height: rect.height };
            });
          expect(hiddenBox.width, '"작업" 글자 상자 폭(sr-only)').toBeLessThanOrEqual(1);
          expect(hiddenBox.height, '"작업" 글자 상자 높이(sr-only)').toBeLessThanOrEqual(1);

          // 줄: 행 사이에 1px admin-line이 있고(tr·td의 아래·위 어느 쪽이든), 마지막 줄 아래에는 없다.
          const lines = await table.evaluate((element) => {
            const rows = Array.from(element.querySelectorAll('tbody tr'));
            const edge = (target: Element, side: 'top' | 'bottom') => {
              const style = getComputedStyle(target);
              return {
                width: style.getPropertyValue(`border-${side}-width`),
                color: style.getPropertyValue(`border-${side}-color`),
              };
            };
            const first = rows[0]!;
            const second = rows[1]!;
            const last = rows[rows.length - 1]!;
            return {
              between: [
                edge(first, 'bottom'),
                edge(first.firstElementChild!, 'bottom'),
                edge(second, 'top'),
                edge(second.firstElementChild!, 'top'),
              ],
              belowLast: [
                edge(last, 'bottom').width,
                ...Array.from(last.children).map((cell) => edge(cell, 'bottom').width),
              ],
            };
          });
          const drawn = lines.between.filter((line) => line.width !== '0px');
          expect(drawn.length, '행 사이에 그려진 줄').toBeGreaterThan(0);
          for (const line of drawn) {
            expect(line, '행 사이 줄은 1px admin-line').toEqual({
              width: '1px',
              color: color('adminLine', theme),
            });
          }
          expect(
            lines.belowLast.every((width) => width === '0px'),
            `마지막 줄 아래에는 줄이 없다: ${lines.belowLast.join(',')}`,
          ).toBe(true);

          await expectStyles(
            cellOf(rowByName(page, screen.rows[0]!), 0),
            { 'vertical-align': 'middle' },
            '칸 세로 맞춤',
          );
          expect((await rectOf(table)).width, '표 최소 폭').toBeGreaterThanOrEqual(
            TABLE_MIN_WIDTH - 1,
          );
          const scroll = await wrapper.evaluate((element) => ({
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
            overflowX: getComputedStyle(element).overflowX,
            pageScrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          }));
          expect(['auto', 'scroll'], '표 래퍼가 가로 스크롤을 맡는다').toContain(scroll.overflowX);
          expect(scroll.pageScrollWidth, '페이지가 가로로 넘치지 않는다').toBeLessThanOrEqual(
            scroll.innerWidth,
          );
          if (size.width <= TABLE_MIN_WIDTH - 1) {
            expect(scroll.scrollWidth, '좁은 폭에서는 표 래퍼 안에서 스크롤된다').toBeGreaterThan(
              scroll.clientWidth,
            );
          }
        });

        test('순서 칸(규약 3): 번호(14px muted)가 1부터, 위·아래 아이콘 버튼 44×44(ChevronUp·ChevronDown), 첫 줄의 위·마지막 줄의 아래는 꺼짐', async ({
          page,
          context,
          request,
          baseURL,
        }) => {
          await open(fixturesOf({ page, context, request, baseURL }), screen, { size, theme });

          for (const [index, name] of screen.rows.entries()) {
            const cell = cellOf(rowByName(page, name), 0);
            const number = cell.getByText(String(index + 1), { exact: true });
            await expectStyles(
              number,
              { 'font-size': '14px', 'font-weight': '400', color: color('muted', theme) },
              `${name} 순서 번호`,
            );
            const up = cell.getByRole('button', { name: `${name} 위로 이동`, exact: true });
            const down = cell.getByRole('button', { name: `${name} 아래로 이동`, exact: true });
            const [numberBox, upBox, downBox] = await Promise.all([
              rectOf(number),
              rectOf(up),
              rectOf(down),
            ]);
            expect(right(numberBox), '번호는 버튼 앞(왼쪽)').toBeLessThanOrEqual(upBox.x + PX);
            expect([upBox.width, upBox.height], '위로 버튼 크기').toEqual([
              CONTROL_SIZE,
              CONTROL_SIZE,
            ]);
            expect([downBox.width, downBox.height], '아래로 버튼 크기').toEqual([
              CONTROL_SIZE,
              CONTROL_SIZE,
            ]);
            expect(Math.abs(upBox.y - downBox.y), '버튼은 한 줄').toBeLessThanOrEqual(1);
            expect(downBox.x, '위 버튼 오른쪽에 아래 버튼').toBeGreaterThanOrEqual(
              right(upBox) - 1,
            );
            await expect(up.locator('svg.lucide-chevron-up')).toHaveCount(1);
            await expect(down.locator('svg.lucide-chevron-down')).toHaveCount(1);
            expect((await rectOf(up.locator('svg'))).width, '아이콘 크기').toBe(ICON_SIZE);
            await expectStyles(up, { color: color('muted', theme) }, '아이콘 색');
            await expect(up).toHaveAttribute('title', `${name} 위로 이동`);
            if (index === 0) await expect(up).toBeDisabled();
            else await expect(up).toBeEnabled();
            if (index === lastIndexOf(screen)) await expect(down).toBeDisabled();
            else await expect(down).toBeEnabled();
            await expect(cell.getByText(/[↑↓]/)).toHaveCount(0);
          }
        });

        test('이름 칸(규약 4): 위 글자 16px 500 strong, 아래 보조 글자 13px 500 muted, 왼쪽 맞춤이고 긴 글자는 칸 안에서 줄이 바뀐다', async ({
          page,
          context,
          request,
          baseURL,
        }) => {
          await open(fixturesOf({ page, context, request, baseURL }), screen, { size, theme });

          const wrapperBox = await rectOf(tableWrapperOf(page));
          for (const [index, name] of screen.rows.entries()) {
            const { title, sub } = screen.titles[index]!;
            const cell = cellOf(rowByName(page, name), screen.nameCell);
            const top = cell.getByText(title, { exact: true });
            const below = cell.getByText(new RegExp(`^${escapeRegExp(sub)}`));
            await expectStyles(
              top,
              { 'font-size': '16px', 'font-weight': '500', color: color('strong', theme) },
              `${name} 위 글자`,
            );
            await expectStyles(
              below,
              { 'font-size': '13px', 'font-weight': '500', color: color('muted', theme) },
              `${name} 보조 글자`,
            );
            const [topBox, belowBox, cellBox] = await Promise.all([
              rectOf(top),
              rectOf(below),
              rectOf(cell),
            ]);
            expect(belowBox.y, `${sub}는 ${title} 아래`).toBeGreaterThanOrEqual(
              bottom(topBox) - PX,
            );
            expect(Math.abs(belowBox.x - topBox.x), '왼쪽 맞춤').toBeLessThanOrEqual(PX);
            // 긴 글자는 자기 칸을 넘지 않고 줄이 바뀐다.
            expect(right(topBox), `${title}이 칸 밖으로 나가지 않는다`).toBeLessThanOrEqual(
              right(cellBox) + LONG_TEXT_SLACK_PX,
            );
            expect(right(belowBox), `${sub}가 칸 밖으로 나가지 않는다`).toBeLessThanOrEqual(
              right(cellBox) + LONG_TEXT_SLACK_PX,
            );
            expect(cellBox.x + cellBox.width, '칸은 표 래퍼 폭 안이 아니라 표 안').toBeGreaterThan(
              wrapperBox.x,
            );
          }
        });

        test('행 작업(규약 9): 편집(Pencil)·삭제(Trash2) 아이콘 버튼 44×44, 아이콘 19, 둘 다 회색(위험색 아님), 오른쪽 맞춤, 이름 "<이름> 편집·삭제"', async ({
          page,
          context,
          request,
          baseURL,
        }) => {
          await open(fixturesOf({ page, context, request, baseURL }), screen, { size, theme });

          for (const name of screen.rows) {
            const row = rowByName(page, name);
            const cell = cellOf(row, screen.actionsCell);
            const edit = cell.getByRole('button', { name: `${name} 편집`, exact: true });
            const remove = cell.getByRole('button', { name: `${name} 삭제`, exact: true });
            await expect(edit.locator('svg.lucide-pencil')).toHaveCount(1);
            await expect(remove.locator('svg.lucide-trash-2')).toHaveCount(1);
            await expect(edit).toHaveAttribute('title', `${name} 편집`);
            await expect(remove).toHaveAttribute('title', `${name} 삭제`);
            for (const control of [edit, remove]) {
              const box = await rectOf(control);
              expect([box.width, box.height], '터치 타겟').toEqual([CONTROL_SIZE, CONTROL_SIZE]);
              expect((await rectOf(control.locator('svg'))).width, '아이콘 크기').toBe(ICON_SIZE);
              await expectStyles(control, { color: color('muted', theme) }, '아이콘 색(회색)');
            }
            const [editBox, removeBox, cellBox] = await Promise.all([
              rectOf(edit),
              rectOf(remove),
              rectOf(cell),
            ]);
            expect(removeBox.x, '편집 오른쪽에 삭제').toBeGreaterThanOrEqual(right(editBox) - 1);
            expect(Math.abs(removeBox.y - editBox.y), '같은 줄').toBeLessThanOrEqual(1);
            expect(right(cellBox) - right(removeBox), '작업 칸 오른쪽 맞춤').toBeLessThanOrEqual(
              CELL_PADDING_X,
            );
            expect(right(cellBox) - right(removeBox)).toBeGreaterThanOrEqual(-1);
            await expect(row.getByRole('button', { name: /편집$/ })).toHaveCount(1);
          }
        });
      });
    }
  }
}

// 화면별 칸: 카테고리(글·활성), About(Home 노출), 프로젝트(프로젝트 수), 경력(로고·기간).
for (const theme of THEMES) {
  for (const size of SIZES) {
    test.describe(`관리자 표 화면별 칸 ${sizeLabel(size)} ${theme}`, () => {
      test('카테고리 글 칸(규약 7): "12개"·"7개 · 작업본만 2개"·"0개"가 한 줄이고, 활성 스위치가 있다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open({ page, context, request, baseURL: baseURL! }, categoryScreen, { size, theme });

        const expected: Array<[string, string]> = [
          ['백엔드', '12개'],
          ['프론트엔드', '7개 · 작업본만 2개'],
          ['일상', '3개'],
          ['빈 분류', '0개'],
        ];
        for (const [name, text] of expected) {
          const cell = cellOf(rowByName(page, name), 2);
          await expect(cell).toHaveText(text);
          expect(await lineCountOf(cell), `${name} 글 칸은 한 줄`).toBe(1);
        }
        await expect(page.getByRole('switch', { name: '일상 활성' })).toHaveAttribute(
          'aria-checked',
          'false',
        );
        await expect(page.getByRole('switch', { name: '백엔드 활성' })).toHaveAttribute(
          'aria-checked',
          'true',
        );
        await expect(cellOf(rowByName(page, '백엔드'), 3).getByRole('switch')).toHaveCount(1);
      });

      test('About 표: Home 노출 스위치가 3번째 칸에 있고 메뉴 설정 링크가 안내 안에 있다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open({ page, context, request, baseURL: baseURL! }, aboutScreen, { size, theme });

        await expect(
          cellOf(rowByName(page, 'Docker'), 2).getByRole('switch', { name: 'Docker Home 노출' }),
        ).toHaveAttribute('aria-checked', 'false');
        await expect(
          cellOf(rowByName(page, 'TypeScript'), 2).getByRole('switch', {
            name: 'TypeScript Home 노출',
          }),
        ).toHaveAttribute('aria-checked', 'true');
        await expect(
          aboutScreen.guide(page).getByRole('link', { name: '메뉴 설정' }),
        ).toHaveAttribute('href', '/admin/settings/menus');
      });

      test('프로젝트 표: 프로젝트 칸에 "4개"·"0개"가 한 줄로 보이고 Home 노출 스위치는 없다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open({ page, context, request, baseURL: baseURL! }, projectScreen, { size, theme });

        for (const [name, text] of [
          ['Spring Boot', '4개'],
          ['Docker', '0개'],
        ] as const) {
          const cell = cellOf(rowByName(page, name), 2);
          await expect(cell).toHaveText(text);
          expect(await lineCountOf(cell), `${name} 프로젝트 칸은 한 줄`).toBe(1);
        }
        await expect(tableOf(page).getByRole('switch')).toHaveCount(0);
      });

      for (const screen of TECH_SCREENS) {
        test(`${screen.name} 로고 상자(규약 5): 44×44·bg-subtle·1px admin-line·둥근 8, 안에 로고 24 가운데. 로고가 없으면 Box 아이콘과 slug 뒤 " · 로고 없음"`, async ({
          page,
          context,
          request,
          baseURL,
        }) => {
          await open({ page, context, request, baseURL: baseURL! }, screen, { size, theme });

          const withLogo = screen.rows[0]!;
          const withoutLogo = 'Java';
          const logoCell = cellOf(rowByName(page, withLogo), screen.nameCell);
          const box = await findSquareIn(logoCell, TECH_LOGO_BOX);
          expect(box, `${withLogo} 로고 상자(44×44)`).not.toBeNull();
          expect(
            {
              backgroundColor: box!.backgroundColor,
              borderWidth: box!.borderWidth,
              borderColor: box!.borderColor,
              radius: box!.radius,
            },
            '로고 상자 모양',
          ).toEqual({
            backgroundColor: color('bgSubtle', theme),
            borderWidth: '1px',
            borderColor: color('adminLine', theme),
            radius: '8px',
          });
          const logo = box!.icon!;
          expect(logo.ariaHidden, '로고는 장식').toBe('true');
          expect([logo.rect.width, logo.rect.height], '로고 크기').toEqual([
            TECH_LOGO_SIZE,
            TECH_LOGO_SIZE,
          ]);
          expect(
            Math.abs(logo.rect.x + logo.rect.width / 2 - (box!.rect.x + box!.rect.width / 2)),
            '로고는 가운데(가로)',
          ).toBeLessThanOrEqual(1);
          expect(
            Math.abs(logo.rect.y + logo.rect.height / 2 - (box!.rect.y + box!.rect.height / 2)),
            '로고는 가운데(세로)',
          ).toBeLessThanOrEqual(1);
          await expect(logoCell).not.toContainText(NO_LOGO_TEXT);
          const nameBox = await rectOf(logoCell.getByText(withLogo, { exact: true }));
          expect(right(box!.rect), '상자는 이름 왼쪽').toBeLessThanOrEqual(nameBox.x + PX);

          const emptyCell = cellOf(rowByName(page, withoutLogo), screen.nameCell);
          const emptyBox = await findSquareIn(emptyCell, TECH_LOGO_BOX);
          expect(emptyBox, '로고가 없어도 같은 상자').not.toBeNull();
          expect(emptyBox!.icon?.className, 'Box 아이콘').toContain('lucide-box');
          expect(emptyBox!.icon?.ariaHidden, 'Box 아이콘은 장식').toBe('true');
          expect(emptyBox!.backgroundColor).toBe(color('bgSubtle', theme));
          expect(emptyBox!.borderColor).toBe(color('adminLine', theme));
          const slug = screen.titles[screen.rows.indexOf(withoutLogo)]!.sub;
          await expect(
            emptyCell.getByText(`${slug} · ${NO_LOGO_TEXT}`, { exact: true }),
          ).toBeVisible();
        });
      }

      test('경력 로고(규약 6): 48×48 둥근 12, 이미지는 alt="" object-contain, 없으면 neutral 배경에 Building2(장식)와 sr-only "로고 없음"', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open({ page, context, request, baseURL: baseURL! }, experienceScreen, {
          size,
          theme,
        });

        const withLogo = cellOf(rowByName(page, experienceScreen.rows[0]!), 1);
        const image = withLogo.locator('img');
        await expect(image).toHaveCount(1);
        await expect(image).toHaveAttribute('alt', '');
        await expectStyles(image, { 'object-fit': 'contain' }, '이미지 object-fit');
        const box = await findSquareIn(withLogo, EXPERIENCE_LOGO_SIZE);
        expect(box, '경력 로고 상자(48×48)').not.toBeNull();
        expect(box!.radius, '로고 상자 둥근 모서리').toBe('12px');
        await expect(withLogo).not.toContainText(NO_LOGO_TEXT);
        const nameBox = await rectOf(withLogo.getByText('Alpha Labs', { exact: true }));
        expect(right(box!.rect), '로고는 회사 이름 왼쪽').toBeLessThanOrEqual(nameBox.x + PX);

        const empty = cellOf(rowByName(page, 'Beta Works Developer'), 1);
        await expect(empty.locator('img')).toHaveCount(0);
        const emptyBox = await findSquareIn(empty, EXPERIENCE_LOGO_SIZE);
        expect(emptyBox, '로고가 없어도 같은 크기의 상자').not.toBeNull();
        expect(emptyBox!.backgroundColor, 'status-neutral 배경').toBe(
          status('neutral', theme).background,
        );
        expect(emptyBox!.radius).toBe('12px');
        expect(emptyBox!.icon?.className, 'Building2 아이콘').toContain('lucide-building-2');
        expect(emptyBox!.icon?.ariaHidden, '아이콘은 장식').toBe('true');
        const hidden = await empty.getByText(NO_LOGO_TEXT, { exact: true }).evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return { width: rect.width, height: rect.height };
        });
        expect(hidden.width, '"로고 없음"은 스크린리더만 읽는다(sr-only)').toBeLessThanOrEqual(1);
        expect(hidden.height).toBeLessThanOrEqual(1);
      });

      test('경력 기간(규약 8): 끝난 경력은 "2021.09 – 2023.02", 진행 중은 "2023.03 –" 뒤에 success "진행 중"(높이 26·점 7)이 같은 줄에 있다', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open({ page, context, request, baseURL: baseURL! }, experienceScreen, {
          size,
          theme,
        });

        const ended = cellOf(rowByName(page, 'Beta Works Developer'), 2);
        await expect(ended).toHaveText('2021.09 \u2013 2023.02');
        expect(await lineCountOf(ended), '끝난 경력 기간은 한 줄').toBe(1);

        const ongoing = cellOf(rowByName(page, 'Alpha Labs Backend Developer'), 2);
        await expect(ongoing).toHaveText('2023.03 \u2013 진행 중');
        const tag = ongoing.getByText('진행 중', { exact: true });
        const expected = status('success', theme);
        await expectStyles(
          tag,
          {
            'background-color': expected.background,
            color: expected.text,
            'border-top-left-radius': '6px',
            'white-space': 'nowrap',
          },
          '진행 중 표시',
        );
        const tagBox = await rectOf(tag);
        expect(tagBox.height, '진행 중 표시 높이').toBe(TAG_HEIGHT);
        const dotBox = await rectOf(tag.locator('span[aria-hidden="true"]').first());
        expect([dotBox.width, dotBox.height], '점 크기').toEqual([DOT_SIZE, DOT_SIZE]);
        // 표시 상자(26)와 앞 글자는 높이가 달라 위쪽 위치로는 한 줄인지 알 수 없다. 앞 글자의 상자와 세로 가운데를 비교한다.
        const startBox = await textRectOf(ongoing, '2023.03');
        expect(tagBox.x, '"2023.03 –" 뒤(오른쪽)').toBeGreaterThanOrEqual(right(startBox));
        expect(
          Math.abs(middleY(tagBox) - middleY(startBox)),
          '진행 중 표시는 앞 글자와 같은 줄',
        ).toBeLessThanOrEqual(SAME_LINE_TOLERANCE_PX);
        await expect(
          tableOf(page).getByText('진행 중', { exact: true }),
          '끝난 경력에는 진행 중 표시가 없다',
        ).toHaveCount(1);
      });
    });
  }
}

// 규약 2: 표가 넘칠 때 작업 칸은 768 이상에서만 오른쪽에 고정한다(2026-12-29 G2).
// 폭에 따라 표가 넘치지 않을 수도 있어, 표를 1600px로 늘려 언제나 넘치게 한 뒤 고정 여부만 본다.
test.describe('관리자 표 작업 칸 고정(넘칠 때만)', () => {
  for (const size of SIZES) {
    for (const screen of SCREENS) {
      const pinned = size.width >= PINNED_FROM_WIDTH;
      test(`${screen.name} ${sizeLabel(size)}: 표를 밀지 않아도 편집·삭제가 ${pinned ? '오른쪽에 고정되어 보인다' : '고정되지 않고 표 오른쪽 끝에 있다'}`, async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open({ page, context, request, baseURL: baseURL! }, screen, { size, theme: 'light' });
        const wrapper = tableWrapperOf(page);
        await tableOf(page).evaluate((element, width) => {
          element.style.minWidth = width;
        }, FORCED_TABLE_WIDTH);
        await wrapper.evaluate((element) => element.scrollTo({ left: 0 }));
        const overflows = await wrapper.evaluate((node) => node.scrollWidth > node.clientWidth);
        expect(overflows, '시험 전제: 표가 래퍼보다 넓다').toBe(true);

        const name = screen.rows[0]!;
        const row = rowByName(page, name);
        const actions = cellOf(row, screen.actionsCell);
        const wrapperBox = await rectOf(wrapper);
        const position = await actions.evaluate((cell) => getComputedStyle(cell).position);

        if (!pinned) {
          expect(position, '768 미만은 고정하지 않는다').not.toBe('sticky');
          const remove = await rectOf(
            row.getByRole('button', { name: `${name} 삭제`, exact: true }),
          );
          expect(remove.x, '작업 칸은 표의 오른쪽 끝에 그대로 있다').toBeGreaterThan(
            right(wrapperBox),
          );
          return;
        }
        expect(position, '768 이상은 작업 칸을 고정한다').toBe('sticky');
        const edit = await rectOf(row.getByRole('button', { name: `${name} 편집`, exact: true }));
        const remove = await rectOf(row.getByRole('button', { name: `${name} 삭제`, exact: true }));
        expect(edit.x, '편집 버튼이 래퍼 안').toBeGreaterThanOrEqual(wrapperBox.x);
        expect(right(remove), '삭제 버튼이 래퍼 안').toBeLessThanOrEqual(right(wrapperBox) + PX);
        expect(
          await actions.evaluate((cell) => getComputedStyle(cell).backgroundColor),
          '고정한 칸은 뒤 칸이 비치지 않게 배경이 있다',
        ).not.toBe(TRANSPARENT);
        // 끝까지 밀어도 고정한 칸이 앞 칸을 가리지 않는다: 앞 칸이 작업 칸 왼쪽에서 끝난다.
        await wrapper.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
        const before = await rectOf(cellOf(row, screen.actionsCell - 1));
        const actionsBox = await rectOf(actions);
        expect(right(before)).toBeLessThanOrEqual(actionsBox.x + PX);
      });
    }
  }
});

// 화면 4개 × 두 테마 × 큰 폭(1440)·작은 폭(375): serious·critical 위반 0.
test.describe('관리자 표 화면 axe', () => {
  for (const theme of THEMES) {
    for (const size of [SIZES[0], SIZES[3]]) {
      for (const screen of SCREENS) {
        test(`axe ${caseTitle(screen, size, theme)}: serious·critical 위반 0`, async ({
          page,
          context,
          request,
          baseURL,
        }) => {
          await open({ page, context, request, baseURL: baseURL! }, screen, { size, theme });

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
  }
});

test.describe('관리자 표 화면 가로 넘침', () => {
  for (const size of SIZES) {
    for (const screen of SCREENS) {
      test(`${screen.name} ${sizeLabel(size)}: 페이지가 가로로 넘치지 않고 스크롤은 표 래퍼 안에서만 생긴다`, async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await open({ page, context, request, baseURL: baseURL! }, screen, { size, theme: 'light' });

        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(metrics.scrollWidth, '페이지 가로 넘침 없음').toBeLessThanOrEqual(
          metrics.innerWidth,
        );
        const wrapperBox = await rectOf(tableWrapperOf(page));
        expect(right(wrapperBox), '표 래퍼가 화면 안').toBeLessThanOrEqual(size.width);
      });
    }
  }
});
