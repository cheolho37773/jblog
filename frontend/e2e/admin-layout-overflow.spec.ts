import { expect, test } from '@playwright/test';
import { adminScreens } from './helpers/admin';
import { freezeColorTransitions, pinTheme } from './helpers/theme';
import { VISUAL_WIDTHS } from './helpers/visual';

// M3-13b 규약 9: 관리자 화면 5개 × 5폭 × Light에서 페이지가 가로로 넘치지 않고,
// 머리글 로그아웃 버튼(로그인 화면은 로그인 카드)의 오른쪽 끝이 뷰포트 안에 있다.
// 표가 넓어도 스크롤은 표 래퍼 안에서만 생겨야 한다(본문 열이 표 폭만큼 늘어나면 안 된다).

const VIEWPORT_HEIGHT = 900;
const SCREENS = adminScreens('visual');

for (const screen of SCREENS) {
  for (const width of VISUAL_WIDTHS) {
    test(`관리자 ${screen.name} ${width}px light: 페이지가 가로로 넘치지 않고 오른쪽 끝 요소가 화면 안에 있다`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await pinTheme(page, 'light');
      await freezeColorTransitions(page);
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      await screen.open({ page, context, request, baseURL: baseURL! });

      const edge =
        screen.key === 'login'
          ? page.getByRole('region', { name: '관리자 로그인' })
          : page.getByRole('banner').getByRole('button', { name: '로그아웃', exact: true });
      const [metrics, box] = await Promise.all([
        page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        })),
        edge.boundingBox(),
      ]);

      expect(
        metrics.scrollWidth,
        `scrollWidth(${metrics.scrollWidth}) <= 뷰포트 ${width}`,
      ).toBeLessThanOrEqual(metrics.innerWidth);
      expect(box, '오른쪽 끝 요소').not.toBeNull();
      expect(box!.x + box!.width, '오른쪽 끝 요소의 오른쪽 가장자리').toBeLessThanOrEqual(
        metrics.innerWidth,
      );
    });
  }
}
