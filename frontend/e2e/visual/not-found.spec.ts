import { expect, test } from '@playwright/test';
import { THEMES } from '../helpers/theme';
import { captureOptions, openForCapture, VISUAL_WIDTHS } from '../helpers/visual';

// M2-11 규약 6: 404(`/nope`) 전체 페이지. 5폭 x Light/Dark. 기준 이미지는 Linux 컨테이너에서만 만든다(pnpm test:visual).

for (const theme of THEMES) {
  for (const width of VISUAL_WIDTHS) {
    test(`/nope (404) ${width}px ${theme} 전체 페이지가 기준 이미지와 같다`, async ({ page }) => {
      await openForCapture(page, '/nope', { width, theme });
      await expect(page).toHaveScreenshot(
        `not-found-${width}-${theme}.png`,
        captureOptions(page, { fullPage: true }),
      );
    });
  }
}
