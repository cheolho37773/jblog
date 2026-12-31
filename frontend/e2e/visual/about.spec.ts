import { expect, test } from '@playwright/test';
import { THEMES } from '../helpers/theme';
import { captureOptions, openForCapture, VISUAL_WIDTHS } from '../helpers/visual';

// M4-07a ① 선작성 (규약: 시각 회귀): `/about`(작성자 소개 → 기술 로고 → 경력 → 연락처 → Footer) 전체 페이지.
// 5폭 x Light·Dark 10장. 테스트 이름에 모두 "About 페이지"를 넣어 --grep "About 페이지" 로 고를 수 있게 한다.
// 기준 이미지는 Linux 컨테이너(CI)에서만 만든다. 로컬에서 실행하지 않는다(첫 CI의 시각 단계는 기준 이미지가 없어 실패가 예상된다).

for (const theme of THEMES) {
  for (const width of VISUAL_WIDTHS) {
    test(`/about ${width}px ${theme} About 페이지 전체가 기준 이미지와 같다`, async ({ page }) => {
      await openForCapture(page, '/about', { width, theme });
      await expect(page).toHaveScreenshot(
        `about-${width}-${theme}.png`,
        captureOptions(page, { fullPage: true }),
      );
    });
  }
}
