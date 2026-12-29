import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { makeCategory, mockCategoryApi } from './helpers/categories-mock';
import { makeExperience, mockExperienceApi } from './helpers/experiences-mock';
import { makeTechStack, mockTechStackApi } from './helpers/tech-stacks-mock';
import {
  PINNED_FROM_WIDTH,
  PX,
  SIZES,
  TRANSPARENT,
  cellOf,
  openAdminScreen,
  rectOf,
  right,
  rowByName,
  sizeLabel,
  tableOf,
  tableWrapperOf,
} from './helpers/admin-table-layout';
import { waitForFonts } from './helpers/theme';

// M4-U5 ③ 독립 검증: 기존 검사가 보지 않던 틈. 끊을 곳 없는 100자 이름·slug·회사·직함, 10행 이상의 번호 폭과 버튼 줄맞춤,
// 깨진 로고 이미지, 행이 하나뿐일 때의 순서 버튼, 순서 이동 뒤 번호 갱신, 편집·삭제 창을 닫은 뒤 포커스 복귀(네 화면), Tab 순서.
// 목록은 모두 page.route 흉내로 준다(요청 본문·409·오류는 admin-{categories,tech-stacks,tech-stacks-project,experiences}가 본다).

// 한글은 글자 사이에서 줄이 바뀌므로 끊을 곳이 없는 글자는 공백 없는 영문·숫자로 만든다.
const unbroken = (label: string) => `${label}${'0123456789abcdef'.repeat(7)}`.slice(0, 100);
const LONG_NAME = unbroken('LongName');
const LONG_SLUG = unbroken('long-slug-');
const LONG_COMPANY = unbroken('LongCompany');
const LONG_ROLE = unbroken('LongRole');
const BROKEN_LOGO_URL = '/uploads/fixtures/does-not-exist-logo.png';
const MANY_ROWS = 12;
const TECH_LOGO_BOX = 44;
const EXPERIENCE_LOGO = 48;

type ScreenKey = 'categories' | 'tech-stacks' | 'project-tech-stacks' | 'experiences';

interface Screen {
  key: ScreenKey;
  name: string;
  path: string;
  h1: string;
  /** 줄 이름("<이름>" 또는 "<회사> <직함>")과 그 줄을 만드는 방법. count개, 첫 줄은 긴 글자. */
  open: (page: Page, count: number, options?: { longFirst?: boolean }) => Promise<string[]>;
  /** 순서 칸 뒤, 작업 칸 앞에 있는 Tab 정지점(스위치) 이름. */
  switches: (rowName: string) => string[];
  /** 이름 칸 번호와 작업 칸 번호(칸 수가 화면마다 다르다). */
  nameCell: number;
  actionsCell: number;
}

async function ready(page: Page) {
  await expect(tableOf(page)).toBeVisible();
  await waitForFonts(page);
}

const categoryScreen: Screen = {
  key: 'categories',
  name: '카테고리',
  path: '/admin/categories',
  h1: '카테고리',
  open: async (page, count, { longFirst = false } = {}) => {
    const items = Array.from({ length: count }, (_, index) =>
      index === 0 && longFirst
        ? makeCategory(1, [LONG_NAME, LONG_SLUG], { postCount: 3, draftOnlyCount: 1 })
        : makeCategory(index + 1, [`분류 ${index + 1}`, `category-${index + 1}`], {
            postCount: index,
          }),
    );
    await mockCategoryApi(page, items);
    await page.goto('/admin/categories');
    await ready(page);
    return items.map((item) => item.name);
  },
  switches: (rowName) => [`${rowName} 활성`],
  nameCell: 1,
  actionsCell: 4,
};

const techOpen =
  (scope: 'ABOUT' | 'PROJECT', path: string): Screen['open'] =>
  async (page, count, { longFirst = false } = {}) => {
    const items = Array.from({ length: count }, (_, index) =>
      index === 0 && longFirst
        ? makeTechStack(1, [LONG_NAME, LONG_SLUG, 'typescript'])
        : makeTechStack(index + 1, [`기술 ${index + 1}`, `tech-${index + 1}`, 'react']),
    );
    await mockTechStackApi(page, scope === 'ABOUT' ? { ABOUT: items } : { PROJECT: items });
    await page.goto(path);
    await ready(page);
    return items.map((item) => item.name);
  };

const aboutScreen: Screen = {
  key: 'tech-stacks',
  name: 'About 기술스택',
  path: '/admin/tech-stacks/about',
  h1: 'About 기술스택',
  open: techOpen('ABOUT', '/admin/tech-stacks/about'),
  switches: (rowName) => [`${rowName} Home 노출`],
  nameCell: 1,
  actionsCell: 3,
};
const projectScreen: Screen = {
  key: 'project-tech-stacks',
  name: '프로젝트 기술스택',
  path: '/admin/tech-stacks/project',
  h1: '프로젝트 기술스택',
  open: techOpen('PROJECT', '/admin/tech-stacks/project'),
  switches: () => [],
  nameCell: 1,
  actionsCell: 3,
};
const experienceScreen: Screen = {
  key: 'experiences',
  name: '경력',
  path: '/admin/experiences',
  h1: '경력',
  open: async (page, count, { longFirst = false } = {}) => {
    const items = Array.from({ length: count }, (_, index) =>
      index === 0 && longFirst
        ? makeExperience(1, [LONG_COMPANY, LONG_ROLE], { logoUrl: BROKEN_LOGO_URL })
        : makeExperience(index + 1, [`회사${index + 1}`, `직함${index + 1}`]),
    );
    await mockExperienceApi(page, items);
    await page.goto('/admin/experiences');
    await ready(page);
    return items.map((item) => `${item.company} ${item.role}`);
  },
  switches: () => [],
  nameCell: 1,
  actionsCell: 3,
};
const SCREENS = [categoryScreen, aboutScreen, projectScreen, experienceScreen];

const dialogOf = (page: Page) => page.getByRole('dialog');
const buttonIn = (row: Locator, label: string) =>
  row.getByRole('button', { name: label, exact: true });

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

for (const size of SIZES) {
  test.describe(`관리자 표 틈 ${sizeLabel(size)}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(size);
    });

    for (const screen of SCREENS) {
      test(`${screen.name}: 끊을 곳 없는 100자 글자가 있어도 페이지가 가로로 넘치지 않고 이름 칸 밖으로 나가지 않으며 고정 작업 칸 배경이 있다`, async ({
        page,
      }) => {
        const names = await screen.open(page, 3, { longFirst: true });
        const row = rowByName(page, names[0]!);
        await expect(row).toBeVisible();

        const overflow = await page.evaluate(() => ({
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          body: document.body.scrollWidth - document.body.clientWidth,
        }));
        expect(overflow.page, '페이지 가로 넘침').toBeLessThanOrEqual(0);
        expect(overflow.body, '본문 가로 넘침').toBeLessThanOrEqual(0);

        // 긴 글자는 이름 칸 안에서 줄이 바뀌어 칸을 밀어내지 않는다.
        const nameCell = cellOf(row, screen.nameCell);
        const cellBox = await rectOf(nameCell);
        const overshoot = await nameCell.evaluate((cell) => {
          const limit = cell.getBoundingClientRect().right;
          return Math.max(
            0,
            ...Array.from(cell.querySelectorAll('span')).map(
              (span) => span.getBoundingClientRect().right - limit,
            ),
          );
        });
        expect(overshoot, '글자가 이름 칸 오른쪽 밖으로 나가지 않는다').toBeLessThanOrEqual(PX);
        expect(cellBox.width).toBeGreaterThan(0);

        // 표가 래퍼보다 넓어져도 래퍼 안에서만 스크롤된다.
        const wrapper = tableWrapperOf(page);
        const wrapperBox = await rectOf(wrapper);
        expect(right(wrapperBox)).toBeLessThanOrEqual(size.width + PX);

        // 작업 칸 배경: 768 이상은 고정(sticky)이라 불투명해야 뒤 칸이 비치지 않는다.
        const actions = cellOf(row, screen.actionsCell);
        const style = await actions.evaluate((cell) => {
          const computed = getComputedStyle(cell);
          return { position: computed.position, background: computed.backgroundColor };
        });
        if (size.width >= PINNED_FROM_WIDTH) {
          expect(style.position).toBe('sticky');
          expect(style.background).not.toBe(TRANSPARENT);
        } else {
          expect(style.position).not.toBe('sticky');
        }
      });
    }

    test('기술스택: 긴 이름·slug의 로고 상자는 44×44 정사각형을 지킨다(찌그러지지 않는다)', async ({
      page,
    }) => {
      for (const screen of [aboutScreen, projectScreen]) {
        const names = await screen.open(page, 3, { longFirst: true });
        const box = await rowByName(page, names[0]!)
          .getByRole('cell')
          .nth(1)
          .locator('span.size-11')
          .first();
        const rect = await rectOf(box);
        expect(rect.width, `${screen.name} 로고 상자 너비`).toBeCloseTo(TECH_LOGO_BOX, 0);
        expect(rect.height, `${screen.name} 로고 상자 높이`).toBeCloseTo(TECH_LOGO_BOX, 0);
      }
    });

    test('경력: 긴 회사·직함과 깨진 로고 이미지여도 로고 상자는 48×48을 지키고 페이지가 넘치지 않는다', async ({
      page,
    }) => {
      const names = await experienceScreen.open(page, 3, { longFirst: true });
      const row = rowByName(page, names[0]!);
      const logo = cellOf(row, 1).locator('img');
      await expect(logo).toHaveCount(1);
      await expect
        .poll(() => logo.evaluate((image) => (image as HTMLImageElement).complete))
        .toBe(true);
      const rect = await rectOf(logo);
      expect(rect.width).toBeCloseTo(EXPERIENCE_LOGO, 0);
      expect(rect.height).toBeCloseTo(EXPERIENCE_LOGO, 0);
      // 깨진 이미지는 alt가 비어 있어 스크린리더가 파일 이름을 읽지 않는다.
      await expect(logo).toHaveAttribute('alt', '');
    });

    for (const screen of SCREENS) {
      test(`${screen.name}: 12행이면 두 자리 번호여도 순서 버튼·작업 버튼의 가로 위치가 모든 줄에서 같다`, async ({
        page,
      }) => {
        const names = await screen.open(page, MANY_ROWS);
        const ups: number[] = [];
        const downs: number[] = [];
        const edits: number[] = [];
        const removes: number[] = [];
        for (const name of names) {
          const row = rowByName(page, name);
          ups.push((await rectOf(buttonIn(row, `${name} 위로 이동`))).x);
          downs.push((await rectOf(buttonIn(row, `${name} 아래로 이동`))).x);
          edits.push((await rectOf(buttonIn(row, `${name} 편집`))).x);
          removes.push(right(await rectOf(buttonIn(row, `${name} 삭제`))));
        }
        const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
        expect(spread(ups), '위로 버튼 x').toBeLessThanOrEqual(PX);
        expect(spread(downs), '아래로 버튼 x').toBeLessThanOrEqual(PX);
        expect(spread(edits), '편집 버튼 x').toBeLessThanOrEqual(PX);
        expect(spread(removes), '삭제 버튼 오른쪽 끝').toBeLessThanOrEqual(PX);
      });
    }
  });
}

test.describe('관리자 표 순서 칸 틈', () => {
  for (const screen of SCREENS) {
    test(`${screen.name}: 행이 하나뿐이면 번호 1과 위·아래 버튼이 모두 꺼진다`, async ({
      page,
    }) => {
      const names = await screen.open(page, 1);
      const row = rowByName(page, names[0]!);
      await expect(cellOf(row, 0)).toHaveText('1');
      await expect(buttonIn(row, `${names[0]} 위로 이동`)).toBeDisabled();
      await expect(buttonIn(row, `${names[0]} 아래로 이동`)).toBeDisabled();
    });

    test(`${screen.name}: 순서를 옮기면 번호가 줄 위치대로 1부터 다시 매겨지고 포커스는 같은 방향 버튼에 남는다`, async ({
      page,
    }) => {
      const names = await screen.open(page, 4);
      const moved = names[2]!;
      await buttonIn(rowByName(page, moved), `${moved} 위로 이동`).click();

      const expected = [names[0]!, names[2]!, names[1]!, names[3]!];
      await expect
        .poll(() =>
          tableOf(page)
            .getByRole('row')
            .evaluateAll((rows) =>
              rows.slice(1).map((row) => {
                const label = row
                  .querySelector('button[aria-label$=" 편집"]')
                  ?.getAttribute('aria-label');
                return `${row.querySelector('td')?.textContent?.trim()}:${label?.replace(/ 편집$/, '')}`;
              }),
            ),
        )
        .toEqual(expected.map((name, index) => `${index + 1}:${name}`));
      await expect(buttonIn(rowByName(page, moved), `${moved} 위로 이동`)).toBeFocused();
    });

    test(`${screen.name}: 편집·삭제 창을 취소하거나 Esc로 닫으면 포커스가 누른 아이콘 버튼으로 돌아온다`, async ({
      page,
    }) => {
      const names = await screen.open(page, 3);
      const name = names[1]!;
      for (const action of ['편집', '삭제'] as const) {
        for (const close of ['취소', 'Escape'] as const) {
          const opener = buttonIn(rowByName(page, name), `${name} ${action}`);
          await opener.focus();
          await page.keyboard.press('Enter');
          await expect(dialogOf(page)).toBeVisible();
          if (close === '취소') {
            await dialogOf(page).getByRole('button', { name: '취소' }).click();
          } else {
            await page.keyboard.press('Escape');
          }
          // 브라우저가 닫으며 포커스를 먼저 돌려주고, 앱(useFocusReturn)이 창이 DOM에서 빠진 뒤 한 번 더 돌려준다(약 20ms 뒤).
          // 두 번째가 끝나기 전에 다음 버튼으로 옮기면 그 포커스를 되가져가므로, 창이 사라지고 프레임이 지난 뒤에 확인한다.
          await expect(dialogOf(page)).toHaveCount(0);
          await page.evaluate(
            () =>
              new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
          );
          await expect(opener, `${action}을 ${close}로 닫은 뒤`).toBeFocused();
        }
      }
    });

    test(`${screen.name}: Tab 순서는 순서 위 → 아래 → (스위치) → 편집 → 삭제 → 다음 줄 위로이고 포커스 링이 가려지지 않는다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1024, height: 768 });
      const names = await screen.open(page, 3);
      const [, second, third] = names as [string, string, string];
      await buttonIn(rowByName(page, second), `${second} 위로 이동`).focus();
      const expected = [
        `${second} 아래로 이동`,
        ...screen.switches(second),
        `${second} 편집`,
        `${second} 삭제`,
        `${third} 위로 이동`,
      ];
      for (const label of expected) {
        await page.keyboard.press('Tab');
        const active = page.locator(':focus');
        await expect(active).toHaveAccessibleName(label);
        // 고정 작업 칸이나 다른 칸이 포커스 중인 버튼 위를 덮지 않는다: 그 자리의 맨 위 요소가 버튼 자신(또는 안쪽)이다.
        const covered = await active.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return !(top && (top === element || element.contains(top)));
        });
        expect(covered, `${label}이 다른 요소에 가려졌다`).toBe(false);
      }
    });
  }
});

test.describe('프로젝트 편집 "고른 기술" 좁은 폭', () => {
  for (const size of [SIZES[3], SIZES[4]]) {
    test(`${size.width}px: 순서·빼기 버튼이 목록 상자 안에 있고 페이지가 넘치지 않는다`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await openAdminScreen(
        'project-editor',
        { page, context, request, baseURL: baseURL! },
        { size, theme: 'light' },
      );
      const list = page.getByRole('list', { name: '고른 기술' });
      const listBox = await rectOf(list);
      const items = list.getByRole('listitem');
      const count = await items.count();
      expect(count).toBeGreaterThan(0);
      for (let index = 0; index < count; index += 1) {
        const buttons = items.nth(index).getByRole('button');
        for (let b = 0; b < (await buttons.count()); b += 1) {
          const box = await rectOf(buttons.nth(b));
          expect(box.x).toBeGreaterThanOrEqual(listBox.x - PX);
          expect(right(box)).toBeLessThanOrEqual(right(listBox) + PX);
        }
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});

// 표 공용 칸 여백(admin-table.ts)은 글 목록과 세 표가 함께 쓴다. 한쪽 검사가 가로만 보면 세로 여백이 바뀌어도 모르므로 계산된 값으로 다섯 화면을 모두 본다.
test.describe('관리자 표 칸 여백(글 목록 포함)', () => {
  const CELL_PADDING = { top: '12px', right: '16px', bottom: '12px', left: '16px' };
  for (const key of [
    'posts',
    'categories',
    'tech-stacks',
    'project-tech-stacks',
    'experiences',
  ] as const) {
    test(`${key}: 머리글·본문 칸 여백이 위아래 12px·좌우 16px이다`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await openAdminScreen(
        key,
        { page, context, request, baseURL: baseURL! },
        {
          size: SIZES[0],
          theme: 'light',
        },
      );
      const paddings = await tableOf(page).evaluate((table) =>
        Array.from(table.querySelectorAll('th, td')).map((cell) => {
          const style = getComputedStyle(cell);
          return {
            top: style.paddingTop,
            right: style.paddingRight,
            bottom: style.paddingBottom,
            left: style.paddingLeft,
          };
        }),
      );
      expect(paddings.length).toBeGreaterThan(0);
      for (const padding of paddings) expect(padding).toEqual(CELL_PADDING);
    });
  }
});
