import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { bottom, middleY, PX, rectOf, right } from './helpers/admin-table-layout';
import { openTechPicker } from './helpers/project-editor';
import {
  FIXED_PROJECT_DETAIL,
  FIXED_THUMBNAIL_URL,
  makeProject,
  mockProjectApi,
  type MockProject,
} from './helpers/projects-mock';
import { FIXED_PROJECT_TECH_STACKS, mockTechStackApi } from './helpers/tech-stacks-mock';

// M4-U7 ③ 독립 검증: 선작성 테스트가 놓친 배치·포커스 조합만 더한다(모든 폭 × 테마를 곱하지 않는다).
// - 목록: 카드 5개(3열에서 줄이 바뀐다)에서 순서 바꾼 뒤 포커스, 깨진 썸네일 주소·긴 제목이 배치를 무너뜨리지 않음
// - 편집: 고른 기술 줄(1440 한 줄·좁은 폭 버튼만 아래로·긴 이름 넘침 없음), 작업 줄 "저장"이 320·375에서도 오른쪽

const LIST_PATH = '/admin/projects';
const EDIT_PATH = `${LIST_PATH}/${FIXED_PROJECT_DETAIL.id}`;
const MEDIA_PATH = '/api/admin/media';
const BROKEN_THUMBNAIL = '/uploads/m4u7-broken-thumbnail.png';
const RATIO_16_9 = 16 / 9;
const ROW_PADDING = 16;
const ROW_BORDER = 1;
const COVER_PNG = fs.readFileSync(path.join(__dirname, 'fixtures', 'assets', 'cover-indigo.png'));
const UNBROKEN_LONG = `끊어지지않는아주긴제목${'가'.repeat(80)}`;
const LONG_TECH = FIXED_PROJECT_TECH_STACKS.find((tech) => tech.id === 105)!;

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

const projectList = (page: Page) => page.getByRole('list', { name: '프로젝트 목록' });
const titles = (page: Page) =>
  projectList(page).getByRole('heading', { level: 2 }).getByRole('link').allTextContents();

const FIVE_CARDS: readonly MockProject[] = [
  makeProject(1, 'Alpha', { thumbnailUrl: FIXED_THUMBNAIL_URL, isPublished: true }),
  makeProject(2, UNBROKEN_LONG, { thumbnailUrl: BROKEN_THUMBNAIL, summary: UNBROKEN_LONG }),
  makeProject(3, 'Gamma', { thumbnailUrl: BROKEN_THUMBNAIL }),
  makeProject(4, 'Delta'),
  makeProject(5, 'Epsilon', { thumbnailUrl: FIXED_THUMBNAIL_URL }),
];

for (const width of [375, 1440]) {
  test.describe(`목록 ${width}px`, () => {
    test('썸네일 주소가 깨지고 제목이 끊기지 않아도 카드 배치가 무너지지 않는다', async ({
      page,
    }) => {
      await page.route(`**${BROKEN_THUMBNAIL}`, (route) => route.fulfill({ status: 404 }));
      await mockTechStackApi(page, { PROJECT: FIXED_PROJECT_TECH_STACKS });
      await mockProjectApi(page, FIVE_CARDS);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(LIST_PATH);
      await expect(projectList(page)).toBeVisible();

      const cards = projectList(page).getByRole('listitem');
      await expect(cards).toHaveCount(5);
      await expectNoHorizontalOverflow(page, '깨진 썸네일·긴 제목');
      const listRect = await rectOf(projectList(page));
      const rects = [];
      for (let index = 0; index < 5; index += 1) {
        const card = cards.nth(index);
        const rect = await rectOf(card);
        rects.push(rect);
        expect(right(rect), `카드 ${index + 1} 오른쪽`).toBeLessThanOrEqual(right(listRect) + PX);
        const image = card.locator('img');
        if ((await image.count()) === 0) continue;
        const box = await rectOf(image);
        expect(box.width, `카드 ${index + 1} 썸네일 폭은 카드 폭 전체`).toBeGreaterThan(
          rect.width - 3,
        );
        expect(Math.abs(box.width / box.height - RATIO_16_9), '16:9').toBeLessThan(0.05);
        // 작업 줄의 편집·삭제가 카드 안에 남는다.
        const remove = await rectOf(card.getByRole('button', { name: /삭제$/ }));
        expect(right(remove), '삭제 버튼이 카드 안').toBeLessThanOrEqual(right(rect) + PX);
        expect(bottom(remove), '삭제 버튼이 카드 안').toBeLessThanOrEqual(bottom(rect) + PX);
      }
      // 같은 줄의 카드 높이는 같다(1440은 3열이라 1~3, 4~5가 줄이다).
      if (width === 1440) {
        expect(Math.abs(rects[0]!.height - rects[1]!.height)).toBeLessThanOrEqual(PX);
        expect(Math.abs(rects[1]!.height - rects[2]!.height)).toBeLessThanOrEqual(PX);
        expect(rects[3]!.y, '4번째 카드는 다음 줄').toBeGreaterThan(bottom(rects[0]!) - PX);
      }
    });

    test('4번째 카드를 위로·아래로 옮겨도 요청 한 번씩, 순서가 바뀌고 포커스가 그 버튼에 남는다', async ({
      page,
    }) => {
      await page.route(`**${BROKEN_THUMBNAIL}`, (route) => route.fulfill({ status: 404 }));
      const api = await mockProjectApi(page, FIVE_CARDS);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(LIST_PATH);
      await expect(projectList(page)).toBeVisible();
      const up = page.getByRole('button', { name: 'Delta 위로 이동' });

      await up.focus();
      await page.keyboard.press('Enter');

      await expect(async () => {
        expect((await titles(page)).indexOf('Delta')).toBe(2);
      }).toPass();
      await expect(up).toBeFocused();
      const down = page.getByRole('button', { name: 'Delta 아래로 이동' });
      await down.focus();
      await page.keyboard.press('Enter');
      await expect(async () => {
        expect((await titles(page)).indexOf('Delta')).toBe(3);
      }).toPass();
      await expect(down).toBeFocused();
      expect(api.changes()).toHaveLength(2);
    });
  });
}

// ───────────────────────── 편집 ─────────────────────────

const detailWithLongTech = (): MockProject =>
  makeProject(1, 'Alpha 플랫폼', {
    slug: 'alpha-platform',
    summary: '요약',
    thumbnailUrl: FIXED_THUMBNAIL_URL,
    isPublished: true,
    contentMd: '## 개요',
    techStacks: [105, 102].map((id) => {
      const tech = FIXED_PROJECT_TECH_STACKS.find((item) => item.id === id)!;
      return { id: tech.id, name: tech.name, slug: tech.slug, iconKey: tech.iconKey };
    }),
  });

async function openEditorAt(page: Page, width: number) {
  await mockTechStackApi(page, { PROJECT: FIXED_PROJECT_TECH_STACKS });
  const api = await mockProjectApi(page, [detailWithLongTech()]);
  await page.setViewportSize({ width, height: 900 });
  await page.goto(EDIT_PATH);
  await expect(page.locator('.cm-content')).toBeVisible();
  return api;
}

const chosenRows = (page: Page) =>
  page.getByRole('group', { name: '기술스택' }).getByRole('list', { name: '고른 기술' });

async function rowParts(row: Locator, name: string | RegExp) {
  return {
    row: await rectOf(row),
    name: await rectOf(row.getByText(name, { exact: typeof name === 'string' })),
    up: await rectOf(row.getByRole('button', { name: / 위로 이동$/ })),
    remove: await rectOf(row.getByRole('button', { name: / 빼기$/ })),
  };
}

test.describe('고른 기술 줄 (규약 11)', () => {
  test('1440: 이름이 들어가는 줄은 이름과 버튼이 한 줄이다', async ({ page }) => {
    await openEditorAt(page, 1440);
    const row = chosenRows(page).getByRole('listitem').nth(1);

    const parts = await rowParts(row, 'PostgreSQL');

    expect(Math.abs(middleY(parts.name) - middleY(parts.up)), '이름과 버튼은 같은 줄').toBeLessThan(
      parts.up.height / 2,
    );
    expect(right(parts.remove)).toBeLessThanOrEqual(right(parts.row) + PX);
  });

  for (const width of [320, 375]) {
    test(`${width}: 카드보다 긴 이름은 줄을 바꾸고 넘치지 않으며 버튼만 아래 줄로 내려간다`, async ({
      page,
    }) => {
      await openEditorAt(page, width);
      const row = chosenRows(page).getByRole('listitem').first();

      const parts = await rowParts(row, LONG_TECH.name);

      expect(parts.name.x).toBeGreaterThanOrEqual(parts.row.x - PX);
      expect(right(parts.name), '이름이 줄 안').toBeLessThanOrEqual(right(parts.row) + PX);
      expect(right(parts.remove), '버튼이 줄 안').toBeLessThanOrEqual(right(parts.row) + PX);
      expect(parts.up.y, '버튼은 이름 아래 줄').toBeGreaterThanOrEqual(bottom(parts.name) - PX);
      expect(parts.up.height).toBeGreaterThanOrEqual(43.5);
      await expectNoHorizontalOverflow(page, `고른 기술 ${width}`);
    });
  }

  test('로고 조회가 실패하거나 접힌 채여도 줄의 이름과 버튼이 쓰이고, 펼쳐도 넘치지 않는다 (375)', async ({
    page,
  }) => {
    await openEditorAt(page, 375);

    await openTechPicker(page);

    await expect(page.getByRole('button', { name: `${LONG_TECH.name} 빼기` })).toBeVisible();
    await expectNoHorizontalOverflow(page, '기술 추가를 연 375');
  });
});

test.describe('작업 줄의 "저장"은 좁은 폭에서도 오른쪽에 있다 (규약 5)', () => {
  for (const width of [320, 375]) {
    const expectSaveAtRight = async (page: Page, label: string) => {
      const row = page.getByRole('group', { name: '프로젝트 작업' });
      const rowRect = await rectOf(row);
      const save = await rectOf(row.getByRole('button', { name: '저장', exact: true }));
      expect(
        right(rowRect) - ROW_BORDER - ROW_PADDING - right(save),
        `${label}: 저장은 오른쪽 안쪽 여백에 붙는다`,
      ).toBeLessThanOrEqual(PX * 2);
      expect(right(save), `${label}: 저장이 줄 안`).toBeLessThanOrEqual(right(rowRect));
      await expectNoHorizontalOverflow(page, label);
    };

    test(`${width}: 기본·저장되지 않은 변경 안내가 보일 때`, async ({ page }) => {
      await openEditorAt(page, width);
      await expectSaveAtRight(page, `${width} 기본`);

      await page.getByLabel('제목', { exact: true }).fill('아주 길게 고쳐 쓴 프로젝트 제목입니다');

      await expect(page.getByText('저장되지 않은 변경이 있습니다')).toBeVisible();
      await expectSaveAtRight(page, `${width} 저장 안내`);
    });

    test(`${width}: 이미지 업로드 안내가 보일 때`, async ({ page }) => {
      await openEditorAt(page, width);
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      await page.route(`**${MEDIA_PATH}`, async (route) => {
        if (route.request().method() === 'POST') await gate;
        await route.continue();
      });
      await page.locator('.cm-content').evaluate(
        (element, { png }) => {
          const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
          const transfer = new DataTransfer();
          transfer.items.add(new File([bytes], 'm4u7.png', { type: 'image/png' }));
          element.dispatchEvent(
            new ClipboardEvent('paste', {
              clipboardData: transfer,
              bubbles: true,
              cancelable: true,
            }),
          );
        },
        { png: COVER_PNG.toString('base64') },
      );

      await expect(page.getByText('이미지 업로드가 끝나면 저장할 수 있습니다.')).toBeVisible();
      await expectSaveAtRight(page, `${width} 업로드 안내`);
      release();
    });
  }
});
