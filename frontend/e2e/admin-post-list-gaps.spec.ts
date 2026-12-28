import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { openRowMenu, rowEditLink, rowMenuButton } from './helpers/post-list-menu';
import { waitForFonts } from './helpers/theme';

// M4-U4 ③ 독립 검증: 기존 검사가 보지 않던 틈. 끊을 곳 없는 아주 긴 제목, 행이 하나뿐인 목록의 메뉴 위치,
// Tab 순서(제목 → 편집 → ⋯)와 고정된 작업 칸 때문에 가려지는 포커스.
// 목록 응답만 바꿔 끼운다(첫 행의 제목을 길게, 행은 하나만). 요청 본문·확인창 흐름은 admin-posts가 본다.

// 한글은 글자 사이에서 줄이 바뀌므로 끊을 곳이 없는 제목은 공백 없는 영문·숫자로 만든다.
const LONG_TITLE = `Unbroken${'0123456789abcdef'.repeat(14)}`;
const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 375, height: 800 },
  { width: 320, height: 640 },
] as const;
const PINNED_FROM_WIDTH = 768;
const PX = 1.5;

type ListBody = { items: Array<Record<string, unknown>>; [key: string]: unknown };

/** 목록 조회 응답을 "긴 제목의 행 하나"로 바꾼다. */
async function mockSingleLongRow(page: Page) {
  await page.route(/\/api\/admin\/posts(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const body = (await response.json()) as ListBody;
    const first = { ...body.items[0]!, title: LONG_TITLE };
    await route.fulfill({
      response,
      json: { ...body, items: [first], totalItems: 1, totalPages: 1, page: 1 },
    });
  });
}

async function openSingleRowList(
  page: Page,
  context: Parameters<typeof signIn>[0],
  baseURL: string,
) {
  await signIn(context, baseURL);
  await mockSingleLongRow(page);
  await page.goto('/admin/posts');
  await expect(page.getByRole('link', { name: LONG_TITLE, exact: true })).toBeVisible();
  await waitForFonts(page);
}

for (const size of SIZES) {
  test.describe(`관리자 글 목록 틈 ${size.width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(size);
    });

    test('끊을 곳 없는 아주 긴 제목: 페이지가 가로로 넘치지 않고 제목은 줄바꿈되며 고정 칸이 제목을 가리지 않는다', async ({
      page,
      context,
      baseURL,
    }) => {
      await openSingleRowList(page, context, baseURL!);

      const overflow = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        viewport: document.documentElement.clientWidth,
      }));
      expect(overflow.page, '페이지가 가로로 넘치지 않는다').toBeLessThanOrEqual(overflow.viewport);

      const link = page.getByRole('link', { name: LONG_TITLE, exact: true });
      const wrapper = page.locator('div:has(> table)');
      const wrapperBox = (await wrapper.boundingBox())!;
      const linkBox = (await link.boundingBox())!;
      // 제목 링크는 표 래퍼 폭 안에서 줄바꿈된다(한 줄로 늘어나 칸을 밀지 않는다).
      expect(linkBox.x + linkBox.width, '제목이 래퍼 오른쪽을 넘지 않는다').toBeLessThanOrEqual(
        wrapperBox.x + wrapperBox.width + PX,
      );
      expect(linkBox.height, '여러 줄로 감긴다').toBeGreaterThan(40);

      // 제목 한가운데를 실제로 누를 수 있다: 같은 점에서 가장 위에 있는 요소가 제목 링크다(고정 칸이 덮지 않는다).
      const topmostIsLink = await link.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + 8, rect.y + rect.height / 2);
        return hit === element || element.contains(hit);
      });
      expect(topmostIsLink, '제목 왼쪽이 다른 칸에 덮이지 않는다').toBe(true);
    });

    test('행이 하나뿐일 때 ⋯ 메뉴는 화면 안에서 열리고 버튼을 가리지 않으며 항목을 누를 수 있다', async ({
      page,
      context,
      baseURL,
    }) => {
      await openSingleRowList(page, context, baseURL!);
      const menu = await openRowMenu(page, LONG_TITLE);
      await page.waitForTimeout(300);
      await expect(menu).toBeVisible();

      const box = (await menu.boundingBox())!;
      const button = (await rowMenuButton(page, LONG_TITLE).boundingBox())!;
      const viewport = page.viewportSize()!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      const overlaps =
        box.x < button.x + button.width &&
        button.x < box.x + box.width &&
        box.y < button.y + button.height &&
        button.y < box.y + box.height;
      expect(overlaps, '메뉴가 ⋯ 버튼을 가리지 않는다').toBe(false);

      for (const item of await menu.getByRole('menuitem').all()) {
        const itemBox = (await item.boundingBox())!;
        const topmost = await item.evaluate(
          (element, point) => {
            const hit = document.elementFromPoint(point.x, point.y);
            return hit === element || element.contains(hit);
          },
          { x: itemBox.x + itemBox.width / 2, y: itemBox.y + itemBox.height / 2 },
        );
        expect(topmost, '항목의 가운데는 메뉴 자신이다').toBe(true);
      }
    });

    test('Tab 순서는 제목 링크 → 편집 → ⋯ 이고, 포커스된 편집·⋯ 버튼은 표 래퍼 안에서 보인다', async ({
      page,
      context,
      baseURL,
    }) => {
      await openSingleRowList(page, context, baseURL!);
      await page.getByRole('link', { name: LONG_TITLE, exact: true }).focus();

      await page.keyboard.press('Tab');
      await expect(rowEditLink(page, LONG_TITLE)).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(rowMenuButton(page, LONG_TITLE)).toBeFocused();

      // 고정되지 않는 폭(768 미만)에서는 브라우저가 포커스를 보이게 표를 밀어 준다. 어느 쪽이든 버튼이 래퍼 안에 있다.
      const wrapperBox = (await page.locator('div:has(> table)').boundingBox())!;
      const buttonBox = (await rowMenuButton(page, LONG_TITLE).boundingBox())!;
      expect(
        buttonBox.x,
        `${size.width >= PINNED_FROM_WIDTH ? '고정' : '비고정'}: 왼쪽`,
      ).toBeGreaterThanOrEqual(wrapperBox.x - PX);
      expect(buttonBox.x + buttonBox.width, '오른쪽').toBeLessThanOrEqual(
        wrapperBox.x + wrapperBox.width + PX,
      );
    });
  });
}
