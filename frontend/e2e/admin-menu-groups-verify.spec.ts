import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { adminNav, clickMenu, groupButton, menuLink } from './helpers/admin-nav';
import { mockProjectApi } from './helpers/projects-mock';
import {
  FIXED_PROJECT_TECH_STACKS,
  FIXED_TECH_STACKS,
  mockTechStackApi,
} from './helpers/tech-stacks-mock';
import { freezeColorTransitions, pinTheme, THEMES } from './helpers/theme';

// M4-09c ③ 독립 검증: 선작성 뒤에 더한 검사. 뒤로 가기, 두 화면을 오가도 섞이지 않음, 표 버튼 한 줄, 375 가로 넘침, 현재 위치 배경 위 hover 대비.

const DESKTOP = { width: 1280, height: 900 };
const NARROW = { width: 375, height: 800 };
const BLOCKING_IMPACTS = ['serious', 'critical'];
const BUTTON_ROW_TOLERANCE = 2;

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

const lists = { ABOUT: FIXED_TECH_STACKS, PROJECT: FIXED_PROJECT_TECH_STACKS };
const table = (page: Page) => page.getByRole('table');

test('뒤로 가기: 설정으로 옮겼다 돌아오면 그 그룹도 펼쳐지고 이미 펼친 그룹은 그대로다', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('/admin/posts');
  await clickMenu(page, '설정', '보안 설정');
  await page.waitForURL((url) => url.pathname === '/admin/settings/security');
  await expect(groupButton(page, '블로그')).toHaveAttribute('aria-expanded', 'true');

  await page.goBack();

  await page.waitForURL((url) => url.pathname === '/admin/posts');
  await expect(groupButton(page, '블로그')).toHaveAttribute('aria-expanded', 'true');
  await expect(groupButton(page, '설정')).toHaveAttribute('aria-expanded', 'true');
  await expect(menuLink(page, '블로그', '글')).toHaveAttribute('aria-current', 'page');
});

test('같은 그룹 안에서 링크로 옮기면 접어 둔 그룹이 아니라 현재 그룹이 다시 펼쳐져 있다(About 프로필 → 경력)', async ({
  page,
}) => {
  await mockTechStackApi(page, lists);
  await page.setViewportSize(DESKTOP);
  await page.goto('/admin/profile');
  await menuLink(page, 'About', '경력').click();
  await page.waitForURL((url) => url.pathname === '/admin/experiences');
  await expect(groupButton(page, 'About')).toHaveAttribute('aria-expanded', 'true');
  await groupButton(page, 'About').click();
  await expect(menuLink(page, 'About', '프로필')).toBeHidden();
  await page.goBack();
  await page.waitForURL((url) => url.pathname === '/admin/profile');
  await expect(groupButton(page, 'About')).toHaveAttribute('aria-expanded', 'true');
  await expect(menuLink(page, 'About', '프로필')).toBeVisible();
});

test('375px: 사이드바에서 접어 둔 그룹도 모든 링크가 보이고 Tab으로 간다', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('/admin/posts');
  await groupButton(page, '블로그').click();
  await page.setViewportSize(NARROW);

  const links = adminNav(page).getByRole('link');
  await expect(links).toHaveCount(10);
  for (const link of await links.all()) await expect(link).toBeVisible();
  await menuLink(page, '블로그', '글').focus();
  await expect(menuLink(page, '블로그', '글')).toBeFocused();
});

for (const [path, group, heading] of [
  ['/admin/tech-stacks/about', 'About', 'About 기술스택'],
  ['/admin/tech-stacks/project', '프로젝트', '프로젝트 기술스택'],
] as const) {
  test(`${path}: 1280px 표의 편집·삭제 버튼이 한 줄이다`, async ({ page }) => {
    await mockTechStackApi(page, lists);
    await page.setViewportSize(DESKTOP);
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    const rows = table(page).locator('tbody tr');
    // 제목은 목록 응답보다 먼저 보인다. 행이 그려진 뒤에 센다.
    await expect(rows.first()).toBeVisible();
    const count = await rows.count();
    for (let index = 0; index < count; index += 1) {
      const row = rows.nth(index);
      const edit = (await row.getByRole('button', { name: /편집$/ }).boundingBox())!;
      const remove = (await row.getByRole('button', { name: /삭제$/ }).boundingBox())!;
      expect(
        Math.abs(edit.y - remove.y),
        `${index}번째 행 편집·삭제 세로 위치`,
      ).toBeLessThanOrEqual(BUTTON_ROW_TOLERANCE);
      expect(remove.x, `${index}번째 행 삭제는 편집 오른쪽`).toBeGreaterThan(edit.x);
    }
  });

  test(`${path}: 375px에서 페이지가 가로로 넘치지 않고 현재 메뉴가 줄 안에 보인다`, async ({
    page,
  }) => {
    await mockTechStackApi(page, lists);
    await page.setViewportSize(NARROW);
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();

    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    await expect(menuLink(page, group, '기술스택')).toBeInViewport();
  });
}

test('두 화면을 오가도 안내·열린 창·목록이 섞이지 않는다', async ({ page }) => {
  await mockTechStackApi(page, lists);
  await page.setViewportSize(DESKTOP);
  await page.goto('/admin/tech-stacks/project');
  await expect(page.getByRole('heading', { level: 1, name: '프로젝트 기술스택' })).toBeVisible();
  await page.getByRole('button', { name: '새 기술' }).click();
  const dialog = page.getByRole('dialog', { name: '새 기술' });
  await dialog.getByRole('textbox', { name: '이름' }).fill('Fs Mixed');
  await dialog.getByLabel('아이콘 키').fill('apachekafka');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(page.getByText('기술을 추가했습니다.').first()).toBeVisible();
  await page.getByRole('button', { name: '새 기술' }).click();
  await expect(page.getByRole('dialog', { name: '새 기술' })).toBeVisible();

  // 열린 창이 있는 채 뒤로 가기·앞으로 가기 없이 About으로 직접 이동한다(주소 이동).
  await page.goto('/admin/tech-stacks/about');
  await expect(page.getByRole('heading', { level: 1, name: 'About 기술스택' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('기술을 추가했습니다.')).toHaveCount(0);
  await expect(page.getByText('Fs Mixed')).toHaveCount(0);
  await expect(
    page.getByText('Home의 기술 로고 섹션은 메뉴 설정에서 켜야 보입니다.'),
  ).toBeVisible();
  await expect(table(page).getByText('프로젝트 수')).toHaveCount(0);

  // 메뉴 이동(클라이언트 이동)에서도 안내가 따라오지 않는다.
  await clickMenu(page, '프로젝트', '기술스택');
  await page.waitForURL((url) => url.pathname === '/admin/tech-stacks/project');
  await expect(page.getByText('기술을 추가했습니다.')).toHaveCount(0);
  await expect(page.getByText('Home의 기술 로고 섹션은 메뉴 설정에서 켜야 보입니다.')).toHaveCount(
    0,
  );
  await expect(page.getByText('TypeScript', { exact: true })).toHaveCount(0);
});

for (const theme of THEMES) {
  test(`axe(${theme}): 현재 위치 배경 위 hover(현재 링크·접힌 현재 그룹 버튼)에서도 대비가 충분하다`, async ({
    page,
  }) => {
    await pinTheme(page, theme);
    await freezeColorTransitions(page);
    await page.setViewportSize(DESKTOP);
    await mockProjectApi(page);
    await page.goto('/admin/projects');
    await expect(adminNav(page)).toBeVisible();

    await menuLink(page, '프로젝트', '프로젝트').hover();
    const onLink = await new AxeBuilder({ page }).include('nav').analyze();
    await groupButton(page, '프로젝트').click();
    await groupButton(page, '프로젝트').hover();
    const onGroup = await new AxeBuilder({ page }).include('nav').analyze();

    for (const { violations } of [onLink, onGroup])
      expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
  });
}
