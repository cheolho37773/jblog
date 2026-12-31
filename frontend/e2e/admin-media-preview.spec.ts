import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  BLOCKING_IMPACTS,
  CONTROL_SIZE,
  PX,
  rectOf,
  right,
  bottom,
} from './helpers/admin-table-layout';
import {
  cardOf,
  expectImageLoaded,
  type MediaItem,
  MESSAGES,
  mockMediaList,
  ONE_PIXEL_PNG,
  openMedia,
  previewButton,
  signIn,
} from './helpers/media-library';

// M4-U8a ① 선작성: 크게 보기 창 (지시서 동작 규약 14~18, prod 프로젝트, 픽스처 API).
// 목록 요청(GET)을 정해 둔 목록으로 바꿔 한 화면을 정확히 시험한다(다른 시험이 올린 파일이 끼지 않는다). 다운로드·삭제는 픽스처가 그대로 받는다.
// 포커스·Esc·Tab 순환·실제 폭은 jsdom에서 볼 수 없어 여기서 본다. 창 안의 구조·문구는 단위 스펙(MediaPreviewDialog.spec.tsx)이 본다.

const COVER_INDIGO = '/uploads/fixtures/cover-indigo.png';
const COVER_EMERALD = '/uploads/fixtures/cover-emerald.png';
const COVER_AMBER = '/uploads/fixtures/cover-amber.png';
const TINY_URL = '/uploads/e2e/tiny.png';
const NATURAL = { width: 1200, height: 630 };
const SLOW_IMAGE_MS = 1_200;
const FILL_RATIO = 0.8;
const TAB_PRESSES = 14;
const RATIO_TOLERANCE = 0.01;
const STACKED_BELOW = 768;
const STACKED_IMAGE_RATIO = 0.8;
const LONG_NAME = `${'y'.repeat(120)}.png`;
const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 768, height: 1024 },
  phone: { width: 375, height: 800 },
  narrow: { width: 320, height: 640 },
} as const;

const ALPHA = { originalName: 'alpha.JPG', url: COVER_INDIGO };
const BETA = { originalName: 'beta.png', url: COVER_EMERALD };
const GAMMA = { originalName: 'gamma.png', url: COVER_AMBER };

const dialogOf = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const inDialog = (dialog: Locator) => ({
  previous: dialog.getByRole('button', { name: '이전 이미지', exact: true }),
  next: dialog.getByRole('button', { name: '다음 이미지', exact: true }),
  copy: dialog.getByRole('button', { name: '주소 복사', exact: true }),
  close: dialog.getByRole('button', { name: '닫기', exact: true }),
  download: dialog.getByRole('link', { name: '다운로드', exact: true }),
});

async function openPreview(
  page: Page,
  name: string,
  items: Partial<MediaItem>[] = [ALPHA, BETA, GAMMA],
) {
  await mockMediaList(page, items);
  await openMedia(page);
  await previewButton(page, name).click();
  const dialog = dialogOf(page, name);
  await expect(dialog).toBeVisible();
  return dialog;
}

const focusIsInside = (dialog: Locator) =>
  dialog.evaluate((element) => element.contains(document.activeElement));

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `${label}: 가로로 넘치지 않는다`).toBeLessThanOrEqual(innerWidth);
}

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

test.describe('열기와 구조 (규약 14)', () => {
  test('카드의 미리보기를 누르면 화면을 거의 채우는 창이 열리고 이름·"가로 × 세로 · 크기"·"n / 전체"·버튼이 있다', async ({
    page,
  }) => {
    await page.setViewportSize(VIEWPORTS.desktop);

    const dialog = await openPreview(page, 'beta.png');

    await expect(dialog).toContainText(`${NATURAL.width} × ${NATURAL.height} · 2.0 KB`);
    await expect(dialog.getByText('2 / 3', { exact: true })).toBeVisible();
    const { previous, next, copy, close, download } = inDialog(dialog);
    for (const control of [previous, next, copy, close, download]) {
      await expect(control).toBeVisible();
    }
    const box = await rectOf(dialog);
    expect(box.width / VIEWPORTS.desktop.width, '폭을 거의 채운다').toBeGreaterThanOrEqual(
      FILL_RATIO,
    );
    expect(box.height / VIEWPORTS.desktop.height, '높이를 거의 채운다').toBeGreaterThanOrEqual(
      FILL_RATIO,
    );
  });

  for (const [label, viewport] of Object.entries(VIEWPORTS)) {
    test(`${label}(${viewport.width}px): 이미지는 비율을 지켜 창 안에 다 보이고 원본보다 커지지 않는다`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const dialog = await openPreview(page, 'beta.png');
      const image = dialog.locator('img');
      await expectImageLoaded(image);

      const [box, shown] = [await rectOf(dialog), await rectOf(image)];

      expect(shown.x, '왼쪽 안').toBeGreaterThanOrEqual(box.x - PX);
      expect(right(shown), '오른쪽 안').toBeLessThanOrEqual(right(box) + PX);
      expect(shown.y, '위쪽 안').toBeGreaterThanOrEqual(box.y - PX);
      expect(bottom(shown), '아래쪽 안').toBeLessThanOrEqual(bottom(box) + PX);
      expect(right(shown), '화면 안').toBeLessThanOrEqual(viewport.width + PX);
      expect(bottom(shown), '화면 안').toBeLessThanOrEqual(viewport.height + PX);
      expect(shown.width, '원본보다 키우지 않는다').toBeLessThanOrEqual(NATURAL.width + PX);
      expect(
        Math.abs(shown.width / shown.height / (NATURAL.width / NATURAL.height) - 1),
        '비율',
      ).toBeLessThanOrEqual(RATIO_TOLERANCE);
      await expectNoHorizontalOverflow(page, label);
    });
  }

  test('작은 원본(1×1)은 늘려 보이지 않는다', async ({ page }) => {
    await page.route(`**${TINY_URL}`, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: ONE_PIXEL_PNG }),
    );
    await page.setViewportSize(VIEWPORTS.desktop);
    const dialog = await openPreview(page, 'tiny.png', [
      { originalName: 'tiny.png', url: TINY_URL, width: 1, height: 1 },
    ]);
    const image = dialog.locator('img');
    await expectImageLoaded(image);

    const shown = await rectOf(image);

    expect(shown.width).toBeLessThanOrEqual(1 + PX);
    expect(shown.height).toBeLessThanOrEqual(1 + PX);
  });

  test('이름이 아주 길어도 버튼이 창 밖으로 밀려나지 않고 터치 영역 44를 지킨다', async ({
    page,
  }) => {
    for (const viewport of Object.values(VIEWPORTS)) {
      await page.setViewportSize(viewport);
      const dialog = await openPreview(page, LONG_NAME, [
        { originalName: LONG_NAME, url: COVER_INDIGO },
        BETA,
      ]);
      const box = await rectOf(dialog);
      const { previous, next, copy, close, download } = inDialog(dialog);

      for (const [label, control] of Object.entries({ previous, next, copy, close, download })) {
        const rect = await rectOf(control);
        expect(rect.x, `${viewport.width}px ${label} 왼쪽`).toBeGreaterThanOrEqual(box.x - PX);
        expect(right(rect), `${viewport.width}px ${label} 오른쪽 안`).toBeLessThanOrEqual(
          Math.min(right(box), viewport.width) + PX,
        );
        expect(rect.height, `${label} 높이`).toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
        expect(rect.width, `${label} 폭`).toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
      }
      expect(box.width, '창이 화면보다 넓지 않다').toBeLessThanOrEqual(viewport.width + PX);
      await expectNoHorizontalOverflow(page, `${viewport.width}px 긴 이름`);
      await close.click();
      await expect(dialog).toBeHidden();
    }
  });

  test('이미지가 하나면 이전·다음 버튼을 그리지 않고 화살표 키도 아무 일이 없다', async ({
    page,
  }) => {
    const dialog = await openPreview(page, 'beta.png', [BETA]);

    await expect(inDialog(dialog).previous).toHaveCount(0);
    await expect(inDialog(dialog).next).toHaveCount(0);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await expect(dialogOf(page, 'beta.png')).toBeVisible();
    await expect(dialog.getByText('1 / 1', { exact: true })).toBeVisible();
  });

  for (const [label, viewport] of Object.entries(VIEWPORTS)) {
    const stacked = viewport.width < STACKED_BELOW;
    test(`${label}(${viewport.width}px): 이전·다음은 ${stacked ? '이미지 아래 한 줄이고 이미지가 창 폭을 쓴다' : '이미지 양옆에 있다'}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const dialog = await openPreview(page, 'beta.png');
      const image = dialog.locator('img');
      await expectImageLoaded(image);
      const { previous, next } = inDialog(dialog);

      const [box, shown, back, forward] = [
        await rectOf(dialog),
        await rectOf(image),
        await rectOf(previous),
        await rectOf(next),
      ];

      if (stacked) {
        expect(back.y, '이전은 이미지 아래').toBeGreaterThanOrEqual(bottom(shown) - PX);
        expect(forward.y, '다음은 이미지 아래').toBeGreaterThanOrEqual(bottom(shown) - PX);
        expect(Math.abs(back.y - forward.y), '한 줄').toBeLessThanOrEqual(PX);
        expect(back.x, '이전이 왼쪽').toBeLessThan(forward.x);
        expect(shown.width / box.width, '이미지가 창 폭을 쓴다').toBeGreaterThanOrEqual(
          STACKED_IMAGE_RATIO,
        );
      } else {
        expect(right(back), '이전은 이미지 왼쪽').toBeLessThanOrEqual(shown.x + PX);
        expect(forward.x, '다음은 이미지 오른쪽').toBeGreaterThanOrEqual(right(shown) - PX);
      }
    });
  }
});

test.describe('이전·다음·키보드 (규약 15·17)', () => {
  test('이전·다음 버튼은 이름·"n / 전체"를 바꾸고 첫·마지막에서는 aria-disabled(포커스 가능)다', async ({
    page,
  }) => {
    const dialog = await openPreview(page, 'alpha.JPG');
    const { previous, next } = inDialog(dialog);
    await expect(previous).toHaveAttribute('aria-disabled', 'true');
    await expect(previous).not.toHaveAttribute('disabled', /.*/);
    await previous.focus();
    await expect(previous).toBeFocused();

    await next.click();
    await expect(dialogOf(page, 'beta.png').getByText('2 / 3')).toBeVisible();
    await inDialog(dialogOf(page, 'beta.png')).next.click();
    const last = dialogOf(page, 'gamma.png');
    await expect(last.getByText('3 / 3')).toBeVisible();
    await expect(inDialog(last).next).toHaveAttribute('aria-disabled', 'true');
    await inDialog(last).next.click({ force: true });
    await expect(last).toBeVisible();
    await inDialog(last).previous.click();
    await expect(dialogOf(page, 'beta.png')).toBeVisible();
  });

  test('왼쪽·오른쪽 화살표 키도 이전·다음이고 처음과 끝에서는 움직이지 않는다', async ({
    page,
  }) => {
    await openPreview(page, 'alpha.JPG');

    await page.keyboard.press('ArrowLeft');
    await expect(dialogOf(page, 'alpha.JPG')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(dialogOf(page, 'beta.png')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(dialogOf(page, 'gamma.png')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(dialogOf(page, 'gamma.png')).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(dialogOf(page, 'beta.png')).toBeVisible();
  });

  test('Esc로 닫으면 포커스가 연 카드의 미리보기 버튼으로 돌아온다(옮겨 다닌 뒤에도 처음 연 카드)', async ({
    page,
  }) => {
    await openPreview(page, 'beta.png');
    await page.keyboard.press('ArrowRight');
    await expect(dialogOf(page, 'gamma.png')).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(previewButton(page, 'beta.png')).toBeFocused();
  });

  test('"닫기" 버튼으로 닫아도 포커스가 연 카드의 버튼으로 돌아온다', async ({ page }) => {
    const dialog = await openPreview(page, 'alpha.JPG');

    await inDialog(dialog).close.click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(previewButton(page, 'alpha.JPG')).toBeFocused();
  });

  test('열리면 포커스가 창 안에 있고 Tab·Shift+Tab은 창 안에서만 돈다', async ({ page }) => {
    const dialog = await openPreview(page, 'beta.png');
    expect(await focusIsInside(dialog), '처음 포커스').toBe(true);

    for (let press = 0; press < TAB_PRESSES; press += 1) {
      await page.keyboard.press('Tab');
      expect(await focusIsInside(dialog), `Tab ${press + 1}번째`).toBe(true);
    }
    for (let press = 0; press < TAB_PRESSES; press += 1) {
      await page.keyboard.press('Shift+Tab');
      expect(await focusIsInside(dialog), `Shift+Tab ${press + 1}번째`).toBe(true);
    }
  });
});

test.describe('포커스 선 (규약 18)', () => {
  /** Tab만으로 대상에 포커스를 옮긴다(:focus-visible은 키보드 이동에서만 확실히 켜진다). */
  async function tabTo(page: Page, target: Locator) {
    for (let press = 0; press < 60; press += 1) {
      if (await target.evaluate((element) => element === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    throw new Error('Tab으로 대상에 닿지 못했다');
  }

  /** 포커스 선의 바깥 가장자리 사각형(윤곽선 폭·간격 포함)과 그 선이 그려지는지. */
  const outlineOf = (control: Locator) =>
    control.evaluate((element) => {
      const style = getComputedStyle(element);
      const { x, y, width, height } = element.getBoundingClientRect();
      const grow = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
      return {
        drawn: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0,
        left: x - grow,
        top: y - grow,
        right: x + width + grow,
        bottom: y + height + grow,
      };
    });

  test('카드의 크게 보기 버튼에 키보드로 닿으면 포커스 선이 보이고 카드 밖으로 잘리지 않는다', async ({
    page,
  }) => {
    await mockMediaList(page, [ALPHA, BETA]);
    await openMedia(page);
    const button = previewButton(page, 'alpha.JPG');
    await tabTo(page, button);

    const outline = await outlineOf(button);
    const card = await rectOf(cardOf(page, 'alpha.JPG'));

    expect(outline.drawn, '포커스 선이 그려진다').toBe(true);
    expect(outline.left, '카드 왼쪽 안').toBeGreaterThanOrEqual(card.x - 0.5);
    expect(outline.top, '카드 위쪽 안').toBeGreaterThanOrEqual(card.y - 0.5);
    expect(outline.right, '카드 오른쪽 안').toBeLessThanOrEqual(right(card) + 0.5);
  });

  test('크게 보기 창의 버튼도 키보드로 닿으면 포커스 선이 보인다', async ({ page }) => {
    const dialog = await openPreview(page, 'beta.png');
    const { next, close } = inDialog(dialog);

    for (const control of [next, close]) {
      await tabTo(page, control);
      expect((await outlineOf(control)).drawn).toBe(true);
    }
  });
});

test.describe('주소 복사와 다운로드 (규약 13·17)', () => {
  test('주소 복사 결과를 창 안에서 알린다', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const dialog = await openPreview(page, 'beta.png');

    await inDialog(dialog).copy.click();

    await expect(dialog.getByText(MESSAGES.copied)).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(BETA.url);
  });

  test('주소 복사가 거부되면 실패 안내도 창 안에서 한다', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
      });
    });
    const dialog = await openPreview(page, 'beta.png');

    await inDialog(dialog).copy.click();

    await expect(dialog.getByText('주소를 복사하지 못했습니다.')).toBeVisible();
  });

  test('다운로드는 저장된 주소를 받고 이름은 원래 이름에서 확장자만 저장된 파일의 것으로 바꾼다', async ({
    page,
  }) => {
    const dialog = await openPreview(page, 'alpha.JPG');
    const link = inDialog(dialog).download;
    await expect(link).toHaveAttribute('href', ALPHA.url);
    await expect(link).toHaveAttribute('download', 'alpha.png');

    const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);

    expect(download.suggestedFilename()).toBe('alpha.png');
  });
});

test.describe('불러오기 (규약 16)', () => {
  test('느린 이미지는 불러오는 동안 이전 이미지가 새 이름 옆에 보이지 않고, 실패하면 안내하며 다른 이미지로 가면 사라진다', async ({
    page,
  }) => {
    await page.route(`**${COVER_EMERALD}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, SLOW_IMAGE_MS));
      await route.continue();
    });
    await page.route(`**${COVER_AMBER}`, (route) => route.fulfill({ status: 404, body: 'x' }));
    const dialog = await openPreview(page, 'alpha.JPG');
    await expectImageLoaded(dialog.locator('img'));

    await inDialog(dialog).next.click();

    const beta = dialogOf(page, 'beta.png');
    await expect(beta).toBeVisible();
    await expect(beta.locator('img[src*="cover-indigo"]:visible')).toHaveCount(0);
    await expectImageLoaded(beta.locator('img:visible'));
    await inDialog(beta).next.click();
    const gamma = dialogOf(page, 'gamma.png');
    await expect(gamma.getByText(MESSAGES.imageLoadFailed)).toBeVisible();
    await inDialog(gamma).previous.click();
    await expect(dialogOf(page, 'beta.png').getByText(MESSAGES.imageLoadFailed)).toHaveCount(0);
  });
});

test.describe('접근성 (규약 18)', () => {
  for (const viewport of [VIEWPORTS.desktop, VIEWPORTS.phone]) {
    test(`axe ${viewport.width}px: 열린 창에 serious·critical 위반이 없다`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const dialog = await openPreview(page, 'beta.png');
      await expectImageLoaded(dialog.locator('img'));

      const result = await new AxeBuilder({ page }).analyze();

      expect(result.violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual(
        [],
      );
    });
  }
});
