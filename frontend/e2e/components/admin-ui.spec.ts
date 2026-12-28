import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { freezeColorTransitions, pinTheme, THEMES, waitForFonts } from '../helpers/theme';

// M4-U1: 관리자 공통 부품 미리보기(/dev/admin-ui, components 빌드 전용)의 브라우저 검증.
// 기준: M4-U1 지시서 "개발용 페이지"·"ActionMenu 동작 4·5·7"·"필수 검증". 스크린샷 비교는 하지 않는다.

const PAGE_PATH = '/dev/admin-ui';
const PREVIEW = 'admin-ui-preview';
const LAST_ACTION = 'admin-ui-last-action';
const MIN_TARGET = 44;
const SUBPIXEL = 0.01; // 소수 좌표 반올림 오차
const BLOCKING_IMPACTS = ['serious', 'critical'];
const OPEN_SETTLE_MS = 300; // 여는 동작이 스스로 닫힘을 일으키지 않는지 볼 때 기다리는 시간

const MENU_LABELS = {
  normal: '예제 작업 더 보기',
  inTable: '표 안 작업 더 보기',
  atCorner: '끝 작업 더 보기',
} as const;

const VIEWPORTS = [
  { label: '데스크톱', width: 1280, height: 720 },
  { label: '모바일 375', width: 375, height: 667 },
];

async function openPreview(page: Page) {
  await page.goto(PAGE_PATH);
  await expect(page.getByTestId(PREVIEW)).toBeVisible();
  await waitForFonts(page);
}

const triggerOf = (page: Page, label: string) => page.getByRole('button', { name: label });

async function openMenu(page: Page, label: string): Promise<Locator> {
  const trigger = triggerOf(page, label);
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  const menu = page.getByRole('menu', { name: label });
  await expect(menu).toBeVisible();
  return menu;
}

async function expectMinSize(target: Locator, description: string) {
  const box = await target.boundingBox();
  expect(box, `${description} 크기`).not.toBeNull();
  expect(box!.height, `${description} 높이`).toBeGreaterThanOrEqual(MIN_TARGET - SUBPIXEL);
}

async function blockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? ''))
    .map((violation) => ({
      rule: violation.id,
      impact: violation.impact,
      targets: violation.nodes.map((node) => node.target.join(' ')),
    }));
}

const STATUS_DOT_SIZE = 7;

test.describe('/dev/admin-ui 크기·넘침', () => {
  test('StatusTag 점은 7px이고 글자색과 같은 색이다', async ({ page }) => {
    await openPreview(page);
    const tags = page.getByTestId(PREVIEW).locator('span:has(> span[aria-hidden="true"])', {
      hasText: /^(success|warning|neutral|draft|info|danger)$/,
    });
    expect(await tags.count(), '점이 있는 상태 표시').toBe(6);

    for (let index = 0; index < 6; index += 1) {
      const tag = tags.nth(index);
      const measured = await tag.evaluate((element) => {
        const dot = element.querySelector('[aria-hidden="true"]') as HTMLElement;
        const rect = dot.getBoundingClientRect();
        return {
          width: rect.width,
          height: rect.height,
          dotColor: getComputedStyle(dot).backgroundColor,
          textColor: getComputedStyle(element).color,
        };
      });
      expect(measured.width).toBeCloseTo(STATUS_DOT_SIZE, 1);
      expect(measured.height).toBeCloseTo(STATUS_DOT_SIZE, 1);
      expect(measured.dotColor).toBe(measured.textColor);
    }
  });

  test('버튼·탭·아이콘 링크는 모두 높이 44px 이상이다', async ({ page }) => {
    await openPreview(page);
    const targets = page
      .getByTestId(PREVIEW)
      .locator('button:visible, [role="tab"]:visible, a[title]:visible');
    const count = await targets.count();
    expect(count, '검사할 상호작용 요소').toBeGreaterThan(0);

    for (let index = 0; index < count; index += 1) {
      const target = targets.nth(index);
      const name = (await target.getAttribute('aria-label')) ?? (await target.innerText());
      await expectMinSize(target, `요소 ${index} (${name.trim()})`);
    }
  });

  test('아이콘 버튼과 ⋯ 버튼은 가로도 44px 이상이다', async ({ page }) => {
    await openPreview(page);
    const trigger = triggerOf(page, MENU_LABELS.normal);

    const box = await trigger.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(MIN_TARGET - SUBPIXEL);
    expect(box!.height).toBeGreaterThanOrEqual(MIN_TARGET - SUBPIXEL);
  });

  test('열린 메뉴의 항목은 높이 44px 이상이다', async ({ page }) => {
    await openPreview(page);
    const menu = await openMenu(page, MENU_LABELS.normal);
    const menuItems = menu.getByRole('menuitem');
    const count = await menuItems.count();
    expect(count).toBeGreaterThanOrEqual(4);

    for (let index = 0; index < count; index += 1) {
      await expectMinSize(menuItems.nth(index), `메뉴 항목 ${index}`);
    }
  });

  test('375px에서 페이지가 가로로 넘치지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await openPreview(page);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

for (const theme of THEMES) {
  test.describe(`/dev/admin-ui axe (${theme})`, () => {
    test.beforeEach(async ({ page }) => {
      await pinTheme(page, theme);
      await freezeColorTransitions(page);
    });

    test('메뉴가 닫혀 있을 때 serious·critical 위반 0', async ({ page }) => {
      await openPreview(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      expect(await blockingViolations(page)).toEqual([]);
    });

    // 포커스 배경(admin-active) 위 위험 항목 글자 대비가 미달했던 회귀(M4-U1 ②-a)
    test('삭제 항목에 포커스를 둔 메뉴(End)의 serious·critical 위반 0 (color-contrast 포함)', async ({
      page,
    }) => {
      await openPreview(page);
      const menu = await openMenu(page, MENU_LABELS.normal);
      await page.keyboard.press('End');
      await expect(menu.getByRole('menuitem', { name: /삭제/ })).toBeFocused();

      const violations = await blockingViolations(page);

      expect(violations.filter((violation) => violation.rule === 'color-contrast')).toEqual([]);
      expect(violations).toEqual([]);
    });

    test('메뉴가 열려 있을 때 serious·critical 위반 0', async ({ page }) => {
      await openPreview(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await openMenu(page, MENU_LABELS.normal);

      expect(await blockingViolations(page)).toEqual([]);
    });
  });
}

for (const viewport of VIEWPORTS) {
  test.describe(`ActionMenu 배치 (${viewport.label})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const [place, label] of [
      ['가로 스크롤 표 안', MENU_LABELS.inTable],
      ['화면 오른쪽 아래 끝', MENU_LABELS.atCorner],
    ] as const) {
      test(`${place}에서 열어도 메뉴가 뷰포트 안에 완전히 보이고 항목이 실제로 눌린다`, async ({
        page,
      }) => {
        await openPreview(page);
        const menu = await openMenu(page, label);

        const box = (await menu.boundingBox())!;
        expect(box.x, '왼쪽').toBeGreaterThanOrEqual(0);
        expect(box.y, '위쪽').toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, '오른쪽').toBeLessThanOrEqual(viewport.width + SUBPIXEL);
        expect(box.y + box.height, '아래쪽').toBeLessThanOrEqual(viewport.height + SUBPIXEL);

        // 다른 요소나 표의 overflow에 가려지지 않았는지: 모든 항목의 중심점에서 가장 위 요소가 그 항목이어야 한다.
        const menuItems = menu.getByRole('menuitem');
        const count = await menuItems.count();
        for (let index = 0; index < count; index += 1) {
          const item = menuItems.nth(index);
          const hit = await item.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            const top = document.elementFromPoint(
              rect.left + rect.width / 2,
              rect.top + rect.height / 2,
            );
            return top !== null && element.contains(top);
          });
          expect(hit, `${label} 항목 ${index}의 중심이 다른 요소에 가려짐`).toBe(true);
        }
      });

      test(`${place}의 항목을 마우스로 누르면 고른 항목이 기록되고 메뉴가 닫힌다`, async ({
        page,
      }) => {
        await openPreview(page);
        const menu = await openMenu(page, label);
        const runnable = menu
          .getByRole('menuitem')
          .and(page.locator(':not([aria-disabled="true"]):not([href])'))
          .first();
        const itemName = (await runnable.innerText()).trim();

        const box = (await runnable.boundingBox())!;
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

        await expect(page.getByRole('menu')).toHaveCount(0);
        await expect(page.getByTestId(LAST_ACTION)).toContainText(itemName);
      });
    }
  });
}

test.describe('ActionMenu 키보드·포커스 (브라우저)', () => {
  test('Enter로 열면 첫 항목, 위 화살표로 열면 마지막 항목에 포커스가 간다', async ({ page }) => {
    await openPreview(page);
    const trigger = triggerOf(page, MENU_LABELS.normal);

    await trigger.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: MENU_LABELS.normal });
    await expect(menu.getByRole('menuitem').first()).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await page.keyboard.press('ArrowUp');
    await expect(menu.getByRole('menuitem').last()).toBeFocused();
  });

  test('화살표는 끝에서 반대쪽으로 돌고 Home·End가 처음·끝으로 간다', async ({ page }) => {
    await openPreview(page);
    const trigger = triggerOf(page, MENU_LABELS.normal);
    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    const menuItems = page.getByRole('menu', { name: MENU_LABELS.normal }).getByRole('menuitem');
    await expect(menuItems.first()).toBeFocused();

    await page.keyboard.press('ArrowUp');
    await expect(menuItems.last()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menuItems.first()).toBeFocused();
    await page.keyboard.press('End');
    await expect(menuItems.last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(menuItems.first()).toBeFocused();
  });

  test('Tab은 메뉴를 닫고 ⋯ 버튼 다음 순서의 요소로 포커스가 간다', async ({ page }) => {
    await openPreview(page);
    const trigger = triggerOf(page, MENU_LABELS.normal);
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu', { name: MENU_LABELS.normal })).toBeVisible();

    await page.keyboard.press('Tab');

    await expect(page.getByRole('menu')).toHaveCount(0);
    const movedForward = await trigger.evaluate(
      (element) =>
        document.activeElement !== null &&
        document.activeElement !== element &&
        document.activeElement !== document.body &&
        Boolean(
          element.compareDocumentPosition(document.activeElement) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        ),
    );
    expect(movedForward, '⋯ 버튼 뒤의 요소로 이동').toBe(true);
  });

  test('바깥을 누르면 닫히고 포커스를 뺏지 않는다', async ({ page }) => {
    await openPreview(page);
    await openMenu(page, MENU_LABELS.normal);

    await page.getByTestId(PREVIEW).click({ position: { x: 2, y: 2 } });

    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(triggerOf(page, MENU_LABELS.normal)).not.toBeFocused();
  });

  test('포커스된 메뉴 항목의 테두리는 항목 안쪽에 그려져 메뉴에 잘리지 않는다', async ({
    page,
  }) => {
    await openPreview(page);
    const menu = await openMenu(page, MENU_LABELS.normal);
    await page.keyboard.press('ArrowDown'); // 키보드 포커스라야 :focus-visible 테두리가 생긴다
    const focused = menu.getByRole('menuitem').and(page.locator(':focus'));
    await expect(focused).toHaveCount(1);

    const style = await focused.evaluate((element) => {
      const computed = getComputedStyle(element);
      return {
        style: computed.outlineStyle,
        width: parseFloat(computed.outlineWidth),
        offset: parseFloat(computed.outlineOffset),
      };
    });

    expect(style.style, '포커스 테두리가 있어야 한다').not.toBe('none');
    expect(style.width + style.offset, '바깥으로 나가는 폭(0 이하여야 안쪽)').toBeLessThanOrEqual(
      0,
    );
  });

  test('비활성 링크 항목은 href가 없고 aria-disabled이다', async ({ page }) => {
    await openPreview(page);
    const menu = await openMenu(page, MENU_LABELS.normal);

    const disabledItems = menu.locator('[role="menuitem"][aria-disabled="true"]');
    expect(await disabledItems.count()).toBeGreaterThan(0);
    for (const item of await disabledItems.all()) {
      await expect(item).not.toHaveAttribute('href', /.*/);
    }
  });

  test('열린 메뉴는 여는 동작 직후 스스로 닫히지 않는다', async ({ page }) => {
    await openPreview(page);
    await openMenu(page, MENU_LABELS.normal);

    await page.waitForTimeout(OPEN_SETTLE_MS);

    await expect(page.getByRole('menu', { name: MENU_LABELS.normal })).toBeVisible();
  });

  test('열린 채 페이지를 스크롤하면 닫히고 포커스가 ⋯ 버튼으로 돌아온다', async ({ page }) => {
    await openPreview(page);
    await openMenu(page, MENU_LABELS.normal);
    await page.waitForTimeout(OPEN_SETTLE_MS);

    await page.evaluate(() => window.scrollBy(0, 40));

    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(triggerOf(page, MENU_LABELS.normal)).toBeFocused();
  });

  test('비활성 항목은 눌러도 실행되지 않고 메뉴가 열린 채 남는다', async ({ page }) => {
    await openPreview(page);
    const menu = await openMenu(page, MENU_LABELS.normal);
    const before = await page.getByTestId(LAST_ACTION).innerText();
    const disabledItem = menu.getByRole('menuitem', { name: /비활성/ });

    await disabledItem.click({ force: true });

    await expect(menu).toBeVisible();
    await expect(page.getByTestId(LAST_ACTION)).toHaveText(before);
  });

  test('삭제를 고르면 ConfirmDialog가 열리고, 취소하면 포커스가 ⋯ 버튼으로 돌아온다', async ({
    page,
  }) => {
    await openPreview(page);
    const trigger = triggerOf(page, MENU_LABELS.normal);
    const menu = await openMenu(page, MENU_LABELS.normal);

    await menu.getByRole('menuitem', { name: /삭제/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: '취소' }).click();

    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});
