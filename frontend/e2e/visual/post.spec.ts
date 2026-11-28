import { expect, test } from '@playwright/test';
import { THEMES } from '../helpers/theme';
import type { Page } from '@playwright/test';
import { captureOptions, openForCapture, VISUAL_WIDTHS } from '../helpers/visual';
import { LONG_SLUG } from '../fixtures/server';

// M2-11 규약 6: 상세(`fixture-long-article`: 헤딩 h2·h3로 TOC가 생기는 긴 글) 전체 페이지. 5폭 x Light/Dark. 기준 이미지는 Linux 컨테이너에서만 만든다(pnpm test:visual).

// 목차는 데스크톱 폭(globals.css --breakpoint-desktop)에서만 그린다 (UI §7.3).
const DESKTOP_MIN_WIDTH = 1280;

/**
 * 목차는 하이드레이션 뒤에 폭을 보고 그려지고, 현재 항목(`aria-current`)도 그 뒤 effect에서 처음 계산된다.
 * 느린 환경에서는 캡처가 그보다 먼저 일어나 목차가 통째로 빠진 화면이 찍힌다(부하 시험에서 1440·1920 Light 1300픽셀 차이).
 * 데스크톱 폭에서는 목차와 현재 항목이 나타날 때까지 기다리고, 좁은 폭에서는 목차가 없는 채로 안정되는 것을 확인한다.
 * 마지막으로 화면 높이를 문서 높이로 맞춰, 전체 페이지 캡처 중 크기 변경으로 현재 항목이 다시 계산되지 않게 한다.
 */
async function settleTableOfContents(page: Page, width: number): Promise<void> {
  const toc = page.getByRole('navigation', { name: '목차' });
  const hasToc = width >= DESKTOP_MIN_WIDTH;
  await expect(toc).toHaveCount(hasToc ? 1 : 0);
  await expect(toc.locator('[aria-current="location"]')).toHaveCount(hasToc ? 1 : 0);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width, height });
  await expect(toc.locator('[aria-current="location"]')).toHaveCount(hasToc ? 1 : 0);
}

const ROUTE = `/blog/${LONG_SLUG}`;

for (const theme of THEMES) {
  for (const width of VISUAL_WIDTHS) {
    test(`/blog/fixture-long-article ${width}px ${theme} 전체 페이지가 기준 이미지와 같다`, async ({
      page,
    }) => {
      await openForCapture(page, ROUTE, { width, theme });
      await settleTableOfContents(page, width);
      await expect(page).toHaveScreenshot(
        `post-${width}-${theme}.png`,
        captureOptions(page, { fullPage: true }),
      );
    });
  }
}
