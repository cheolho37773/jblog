import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { pinTheme } from './helpers/theme';

// M4-08a ① 선작성: 좁은 화면(태블릿 미만) 가로 관리자 메뉴 (지시서 동작 규약 2). 메뉴가 9개라 한 줄에 다 안 들어간다.
// 화면을 열거나 메뉴를 옮기면 현재 메뉴가 메뉴 줄 안에 완전히 보이도록 메뉴 줄만 가로로 스크롤한다.
// 페이지 세로 스크롤·포커스는 바뀌지 않는다. 태블릿 이상(왼쪽 세로 사이드바)은 변화 없다.
// Linux 글꼴은 더 넓으므로 좌표는 ±1px 여유를 두고, 재기 전에 메뉴 줄은 건드리지 않는다(스크롤이 곧 검사 대상이다).

const NARROW = { width: 375, height: 800 };
const TABLET = { width: 1024, height: 800 };
const EDGE_TOLERANCE = 1;
const MENU_LABELS = [
  '글',
  '카테고리',
  '프로젝트',
  '경력',
  '기술스택',
  '프로필',
  '미디어',
  '메뉴 설정',
  '보안 설정',
];

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

const menuRow = (page: Page) => page.getByRole('navigation', { name: '관리자 메뉴' }).locator('ul');
const currentLink = (page: Page) =>
  page.getByRole('navigation', { name: '관리자 메뉴' }).locator('a[aria-current="page"]');

/** 현재 메뉴 링크가 메뉴 줄(스크롤 영역) 안에 가로로 완전히 들어와 있는지 잰 값. */
async function insideRow(row: Locator, link: Locator) {
  const [rowBox, linkBox] = await Promise.all([row.boundingBox(), link.boundingBox()]);
  if (!rowBox || !linkBox) return null;
  return {
    leftGap: linkBox.x - rowBox.x,
    rightGap: rowBox.x + rowBox.width - (linkBox.x + linkBox.width),
  };
}

async function expectFullyVisible(page: Page) {
  await expect
    .poll(
      async () => {
        const gaps = await insideRow(menuRow(page), currentLink(page));
        return gaps !== null && gaps.leftGap >= -EDGE_TOLERANCE && gaps.rightGap >= -EDGE_TOLERANCE;
      },
      { message: '현재 메뉴가 메뉴 줄 안에 완전히 보인다' },
    )
    .toBe(true);
}

const pageScrollY = (page: Page) => page.evaluate(() => window.scrollY);
const focusedTag = (page: Page) => page.evaluate(() => document.activeElement?.tagName ?? '');

test.describe('좁은 화면(375px)에서 현재 메뉴가 보이도록 메뉴 줄만 스크롤한다', () => {
  test.beforeEach(async ({ page }) => {
    await pinTheme(page, 'light');
    await page.setViewportSize(NARROW);
  });

  test('시험 전제: 375px에서 메뉴 9개는 한 줄에 다 들어가지 않는다(가로 스크롤이 필요하다)', async ({
    page,
  }) => {
    await page.goto('/admin/profile');

    await expect(
      page.getByRole('navigation', { name: '관리자 메뉴' }).getByRole('link'),
    ).toHaveText(MENU_LABELS);
    const { scrollWidth, clientWidth } = await menuRow(page).evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    expect(scrollWidth).toBeGreaterThan(clientWidth);
  });

  for (const [path, label] of [
    ['/admin/posts', '글'],
    ['/admin/projects', '프로젝트'],
    ['/admin/experiences', '경력'],
    ['/admin/profile', '프로필'],
    ['/admin/settings/security', '보안 설정'],
  ] as const) {
    test(`${path} 를 열면 현재 메뉴 "${label}"가 메뉴 줄 안에 완전히 보이고 페이지 세로 스크롤·포커스는 그대로다`, async ({
      page,
    }) => {
      await page.goto(path);
      await expect(currentLink(page)).toHaveText(label);

      await expectFullyVisible(page);

      expect(await pageScrollY(page)).toBe(0);
      expect(await focusedTag(page)).toBe('BODY');
    });
  }

  test('끝 메뉴("보안 설정")에서는 메뉴 줄이 실제로 오른쪽으로 스크롤되어 있고, 첫 메뉴("글")에서는 처음 위치다', async ({
    page,
  }) => {
    await page.goto('/admin/settings/security');
    await expectFullyVisible(page);
    expect(await menuRow(page).evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);

    await page.goto('/admin/posts');
    await expectFullyVisible(page);
    expect(await menuRow(page).evaluate((element) => element.scrollLeft)).toBe(0);
  });

  test('페이지가 세로로 긴 상태(본문 아래에 빈 영역을 더함)에서도 화면을 열면 페이지 세로 스크롤은 0 그대로다(scrollIntoView를 쓰지 않는다)', async ({
    page,
  }) => {
    // 준비 중 화면은 짧아 세로 스크롤이 생기지 않으므로, 하이드레이션 전에 화면 맨 아래에 높은 빈 영역을 CSS로만 더한다(React DOM은 그대로).
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = 'body::after{content:"";display:block;height:3000px}';
        document.head.appendChild(style);
      });
    });

    await page.goto('/admin/profile');
    await expectFullyVisible(page);

    const tall = await page.evaluate(
      () => document.documentElement.scrollHeight > window.innerHeight * 2,
    );
    expect(tall, '페이지가 세로로 스크롤 가능하다').toBe(true);
    expect(await pageScrollY(page)).toBe(0);
    expect(await focusedTag(page)).toBe('BODY');
  });

  test('메뉴를 눌러 화면을 옮기면 새 현재 메뉴가 보이도록 다시 스크롤하고 페이지 세로 스크롤은 그대로다', async ({
    page,
  }) => {
    await page.goto('/admin/posts');
    await expectFullyVisible(page);

    await page
      .getByRole('navigation', { name: '관리자 메뉴' })
      .getByRole('link', { name: '프로필' })
      .click();
    await page.waitForURL((url) => url.pathname === '/admin/profile');

    await expect(currentLink(page)).toHaveText('프로필');
    await expectFullyVisible(page);
    expect(await pageScrollY(page)).toBe(0);
  });
});

test('태블릿 이상(1024px)은 세로 사이드바이고 메뉴 9개가 모두 보이며 가로 스크롤이 없다', async ({
  page,
}) => {
  await pinTheme(page, 'light');
  await page.setViewportSize(TABLET);

  await page.goto('/admin/profile');

  const links = page.getByRole('navigation', { name: '관리자 메뉴' }).getByRole('link');
  await expect(links).toHaveText(MENU_LABELS);
  for (const link of await links.all()) await expect(link).toBeInViewport();
  const { scrollWidth, clientWidth } = await menuRow(page).evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
});
