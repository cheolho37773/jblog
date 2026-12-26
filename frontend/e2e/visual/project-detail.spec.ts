import { expect, test } from '@playwright/test';
import { PROJECT_FULL_SLUG } from '../fixtures/server';
import { THEMES } from '../helpers/theme';
import { captureOptions, openForCapture, VISUAL_WIDTHS } from '../helpers/visual';

// M4-06b ① 선작성 (규약: 시각 회귀): `/projects/<모두 채운 것>`(제목 → 정보 패널 → 썸네일 → 본문, 1280 이상은 목차) 전체 페이지.
// 5폭 x Light·Dark 10장. 테스트 이름에 모두 "프로젝트 상세"를 넣어 --grep 프로젝트 상세 로 고를 수 있게 한다.
// 기준 이미지는 Linux 컨테이너(CI)에서만 만든다. 로컬에서 실행하지 않는다(첫 CI의 시각 단계는 기준 이미지가 없어 실패가 예상된다).

for (const theme of THEMES) {
  for (const width of VISUAL_WIDTHS) {
    test(`/projects/${PROJECT_FULL_SLUG} ${width}px ${theme} 프로젝트 상세 전체 페이지가 기준 이미지와 같다`, async ({
      page,
    }) => {
      await openForCapture(page, `/projects/${PROJECT_FULL_SLUG}`, { width, theme });
      await expect(page).toHaveScreenshot(
        `project-detail-${width}-${theme}.png`,
        captureOptions(page, { fullPage: true }),
      );
    });
  }
}
