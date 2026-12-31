import { expect, test } from '@playwright/test';
import { THEMES } from '../helpers/theme';
import { captureOptions, openForCapture, VISUAL_WIDTHS } from '../helpers/visual';

// M4-05c ① 선작성 (규약: 시각 회귀): /dev/home-portfolio 전체 페이지.
// 기본(전체) 5폭 x Light·Dark 10장, ?case=minimal은 1440·375 x Light·Dark 4장.
// 테스트 이름에 모두 "포트폴리오"를 넣어 --grep 포트폴리오 로 고를 수 있게 한다.
// 기준 이미지는 Linux 컨테이너(CI)에서만 만든다. 로컬에서 실행하지 않는다.

const MINIMAL_WIDTHS = [1440, 375] as const;

for (const theme of THEMES) {
  for (const width of VISUAL_WIDTHS) {
    test(`/dev/home-portfolio ${width}px ${theme} 포트폴리오 섹션 전체 페이지가 기준 이미지와 같다`, async ({
      page,
    }) => {
      await openForCapture(page, '/dev/home-portfolio', { width, theme });
      await expect(page).toHaveScreenshot(
        `home-portfolio-${width}-${theme}.png`,
        captureOptions(page, { fullPage: true }),
      );
    });
  }

  for (const width of MINIMAL_WIDTHS) {
    test(`/dev/home-portfolio?case=minimal ${width}px ${theme} 포트폴리오 섹션 최소 구성 전체 페이지가 기준 이미지와 같다`, async ({
      page,
    }) => {
      await openForCapture(page, '/dev/home-portfolio?case=minimal', { width, theme });
      await expect(page).toHaveScreenshot(
        `home-portfolio-minimal-${width}-${theme}.png`,
        captureOptions(page, { fullPage: true }),
      );
    });
  }
}
