import { expect, test } from '@playwright/test';
import { PROJECT_FULL_SLUG } from './fixtures/server';
import { openBlog } from './helpers/blog';

// M4-11 ③ 규약: Home Hero CTA만 64px(UI §6.1)로 키웠고, 다른 화면의 pill 버튼은 §5 공통 값 52px 그대로다.
// Home 쪽 64px 검사는 components/home-portfolio.spec.ts에 있다. 여기서는 "공통 버튼이 따라 커지지 않았다"를 지킨다.

const COMMON_PILL_HEIGHT = 52;
const TOLERANCE = 0.5;

test.describe('다른 화면의 pill 버튼은 공통 높이 52px다 (Hero CTA 64px 변경의 회귀 방지)', () => {
  test('404 화면의 Home 버튼은 52px다', async ({ page }) => {
    // 404 응답이라 상태를 200으로 기대하는 openBlog는 쓰지 않는다
    await page.goto('/nope');

    const homeButton = page.getByRole('main').getByRole('link', { name: 'Home' });
    await expect(homeButton).toBeVisible();
    const box = await homeButton.boundingBox();
    expect(Math.abs((box?.height ?? NaN) - COMMON_PILL_HEIGHT)).toBeLessThanOrEqual(TOLERANCE);
  });

  test('프로젝트 상세의 GitHub(채움)·Demo(외곽선) 버튼은 52px다', async ({ page }) => {
    await openBlog(page, `/projects/${PROJECT_FULL_SLUG}`);

    const info = page.getByTestId('project-info');
    for (const name of ['GitHub (새 탭)', 'Demo (새 탭)']) {
      const box = await info.getByRole('link', { name }).boundingBox();
      expect(
        Math.abs((box?.height ?? NaN) - COMMON_PILL_HEIGHT),
        `${name} 높이 ${box?.height}`,
      ).toBeLessThanOrEqual(TOLERANCE);
    }
  });
});
