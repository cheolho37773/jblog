import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  ADMIN_MENU_GROUP_NAMES,
  ADMIN_MENU_LINK_HREFS,
  ADMIN_MENU_LINK_LABELS,
  adminNav,
  clickMenu,
  groupList,
  menuLink,
} from './helpers/admin-nav';
import { signIn } from './helpers/admin';
import { mockProjectApi } from './helpers/projects-mock';
import { FIXED_TECH_STACKS, mockTechStackApi } from './helpers/tech-stacks-mock';
import { freezeColorTransitions, pinTheme, THEMES } from './helpers/theme';

// M4-09c 관리자 메뉴 그룹 구성(그룹 5개·링크 10개·이전 주소·가로 메뉴)과 M4-U3 새 틀의 메뉴 동작.
// M4-U3: 그룹별 접기는 2026-12-28 개발자 결정으로 없어졌다. 그룹은 항상 모두 펼쳐 있고 그룹 이름은 버튼이 아닌 글자다.
// 사이드바 폭·배치·여닫기·저장·깜빡임·경계는 admin-shell.spec.ts가 본다. 구성·상태 로직은 AdminNav.spec.tsx가 본다.
// jsdom은 미디어 쿼리·CSS를 모르므로 "보이지 않음"·Tab 이동·폭별 모양은 여기서 본다.
// 가정(구현 지시서에 없는 부분): 가로 메뉴 줄(스크롤 영역)은 nav의 바로 아래 ul이고 그 안에 그룹 5개가 들어 있다.

const DESKTOP = { width: 1280, height: 900 };
const NARROW = { width: 375, height: 800 };
const WIDTHS = [375, 768, 1024, 1440, 1920];
const BLOCKING_IMPACTS = ['serious', 'critical'];
const TOUCH_HEIGHT = 44;
const SIZE_TOLERANCE = 1;

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

async function openAtDesktop(page: Page, path: string) {
  await page.setViewportSize(DESKTOP);
  await page.goto(path);
  await expect(adminNav(page)).toBeVisible();
}

test.describe('구성 (규약 1)', () => {
  test('nav "관리자 메뉴" 안에 그룹 목록 5개와 링크 10개가 지시서 순서대로 한 벌만 있고 그룹 버튼은 없다', async ({
    page,
  }) => {
    await openAtDesktop(page, '/admin/posts');

    const links = adminNav(page).getByRole('link', { includeHidden: true });
    await expect(links).toHaveText([...ADMIN_MENU_LINK_LABELS]);
    expect(
      await links.evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href'))),
    ).toEqual([...ADMIN_MENU_LINK_HREFS]);
    for (const group of ADMIN_MENU_GROUP_NAMES) await expect(groupList(page, group)).toHaveCount(1);
    await expect(adminNav(page).getByRole('button', { includeHidden: true })).toHaveCount(0);
  });
  test('하위 목록은 그룹 이름을 접근성 이름으로 가져 이름이 같은 "기술스택" 두 개를 구분한다', async ({
    page,
  }) => {
    await openAtDesktop(page, '/admin/posts');

    await expect(menuLink(page, '프로젝트', '기술스택')).toHaveAttribute(
      'href',
      '/admin/tech-stacks/project',
    );
    await expect(menuLink(page, 'About', '기술스택')).toHaveAttribute(
      'href',
      '/admin/tech-stacks/about',
    );
  });

  test('관리자 홈 링크(jblog 관리자)는 /admin/posts다', async ({ page }) => {
    await openAtDesktop(page, '/admin/settings/security');

    await expect(page.getByRole('link', { name: 'jblog 관리자' })).toHaveAttribute(
      'href',
      '/admin/posts',
    );
  });
});

test.describe('그룹은 항상 모두 펼쳐 있다 (규약 2, 768px 이상)', () => {
  test('어느 화면에서도 링크 10개가 모두 보인다(지금 화면의 그룹만 펼치지 않는다)', async ({
    page,
  }) => {
    await mockProjectApi(page);
    await openAtDesktop(page, '/admin/projects');

    for (const link of await adminNav(page).getByRole('link').all())
      await expect(link).toBeVisible();
    await expect(adminNav(page).getByRole('link')).toHaveCount(10);
  });

  test('그룹 이름은 버튼이 아닌 글자로 5개 보이고 aria-expanded가 없다', async ({ page }) => {
    await openAtDesktop(page, '/admin/posts');

    await expect(adminNav(page).locator('[aria-expanded], [aria-controls]')).toHaveCount(0);
    for (const group of ADMIN_MENU_GROUP_NAMES) {
      const visibleLabels = await adminNav(page)
        .getByText(group, { exact: true })
        .evaluateAll((elements) =>
          elements
            .filter((element) => element.closest('a') === null)
            .filter((element) => {
              const box = element.getBoundingClientRect();
              return box.width > 0 && box.height > 0;
            })
            .map((element) => element.closest('button') !== null),
        );
      expect(visibleLabels, `${group} 그룹 이름 글자`).toEqual([false]);
    }
  });

  test('사이드바 안의 Tab 이동: 링크 10개가 순서대로 모두 닿고 그룹 이름은 건너뛴다', async ({
    page,
  }) => {
    await openAtDesktop(page, '/admin/posts');
    await adminNav(page).getByRole('link').first().focus();

    const visited: string[] = [];
    for (let step = 0; step < 14; step += 1) {
      const here = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        const inside = active?.closest('nav[aria-label="관리자 메뉴"]') != null;
        return inside ? `${active!.tagName} ${active!.getAttribute('href') ?? ''}` : null;
      });
      if (here === null) break;
      visited.push(here);
      await page.keyboard.press('Tab');
    }

    expect(visited).toEqual(ADMIN_MENU_LINK_HREFS.map((href) => `A ${href}`));
  });
});

test.describe('현재 메뉴 표시·크기 (규약 6)', () => {
  for (const [path, group, name, href] of [
    ['/admin/tech-stacks/about', 'About', '기술스택', '/admin/tech-stacks/about'],
    ['/admin/tech-stacks/project', '프로젝트', '기술스택', '/admin/tech-stacks/project'],
  ] as const) {
    test(`${path} 에서는 ${group}의 "기술스택"만 aria-current="page"이고 다른 쪽 "기술스택"은 아니다`, async ({
      page,
    }) => {
      await mockTechStackApi(page, FIXED_TECH_STACKS);
      await openAtDesktop(page, path);

      await expect(menuLink(page, group, name)).toHaveAttribute('aria-current', 'page');
      await expect(menuLink(page, group, name)).toHaveAttribute('href', href);
      await expect(adminNav(page).locator('[aria-current="page"]')).toHaveCount(1);
    });
  }

  test('경로 단위로 비교한다: 하위 경로(/admin/posts/new)에서도 "글"이 현재 위치다', async ({
    page,
  }) => {
    await openAtDesktop(page, '/admin/posts/new');

    await expect(menuLink(page, '블로그', '글')).toHaveAttribute('aria-current', 'page');
  });

  test('1280px: 링크 높이는 44 이상이다', async ({ page }) => {
    await openAtDesktop(page, '/admin/posts');

    for (const link of await adminNav(page).getByRole('link').all()) {
      const box = (await link.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(TOUCH_HEIGHT - SIZE_TOLERANCE);
    }
  });

  test('375px: 링크 높이는 44 이상이다', async ({ page }) => {
    await page.setViewportSize(NARROW);
    await page.goto('/admin/posts');
    await expect(adminNav(page)).toBeVisible();

    for (const link of await adminNav(page).getByRole('link').all()) {
      const box = (await link.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(TOUCH_HEIGHT - SIZE_TOLERANCE);
    }
  });
});

test.describe('좁은 화면 가로 메뉴 (규약 5, 768 미만)', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(NARROW);
  });

  test('접지 않는다: 그룹 버튼이 없고 링크 10개가 모두 있다', async ({ page }) => {
    await page.goto('/admin/posts');
    await expect(adminNav(page)).toBeVisible();

    await expect(adminNav(page).getByRole('button', { includeHidden: true })).toHaveCount(0);
    const links = adminNav(page).getByRole('link');
    await expect(links).toHaveText([...ADMIN_MENU_LINK_LABELS]);
    for (const link of await links.all()) await expect(link).toBeVisible();
  });

  test('링크에는 아이콘이 없다(가로 메뉴는 글자만)', async ({ page }) => {
    await page.goto('/admin/posts');
    await expect(adminNav(page)).toBeVisible();

    await expect(adminNav(page).getByRole('link').locator('svg')).toHaveCount(0);
  });

  test('그룹마다 앞에 그룹 이름(글자, 버튼 아님)이 보인다', async ({ page }) => {
    await page.goto('/admin/posts');
    await expect(adminNav(page)).toBeVisible();

    for (const group of ADMIN_MENU_GROUP_NAMES) {
      const labels = adminNav(page).getByText(group, { exact: true });
      const visible = await labels.evaluateAll((elements) =>
        elements
          .filter((element) => {
            const box = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return box.width > 0 && box.height > 0 && style.visibility !== 'hidden';
          })
          .map((element) => ({
            tag: element.tagName,
            inButton: element.closest('button') !== null,
            inLink: element.closest('a') !== null,
          })),
      );
      // "프로젝트" 그룹 이름은 같은 이름의 링크("프로젝트")와 겹치므로 링크는 제외하고 센다.
      const groupLabels = visible.filter((label) => !label.inLink);
      expect(groupLabels, `${group} 그룹 이름 글자`).toHaveLength(1);
      expect(groupLabels[0]!.inButton, `${group}은 버튼이 아니다`).toBe(false);
    }
  });

  test('그룹 사이에 구분선이 있다(둘째 그룹부터 앞쪽 경계선·구분 요소)', async ({ page }) => {
    await page.goto('/admin/posts');
    await expect(adminNav(page)).toBeVisible();

    const separators = await adminNav(page)
      .locator(':scope > ul > li')
      .evaluateAll((groups) =>
        groups.map((group) => {
          const style = getComputedStyle(group);
          const before = getComputedStyle(group, '::before');
          const hasBorder =
            parseFloat(style.borderInlineStartWidth) > 0 ||
            parseFloat(style.borderLeftWidth) > 0 ||
            parseFloat(before.borderLeftWidth) > 0;
          const hasPseudoLine =
            before.content !== 'none' &&
            before.content !== 'normal' &&
            parseFloat(before.width) > 0;
          const hasElement = group.querySelector('hr, [role="separator"]') !== null;
          return hasBorder || hasPseudoLine || hasElement;
        }),
      );
    expect(separators).toHaveLength(5);
    expect(separators.slice(1)).toEqual([true, true, true, true]);
  });
});

test.describe('이전 주소와 새 주소 (규약 7)', () => {
  test('이전 주소 /admin/tech-stacks 는 /admin/tech-stacks/about 으로 간다', async ({ page }) => {
    await mockTechStackApi(page, FIXED_TECH_STACKS);

    await page.goto('/admin/tech-stacks');

    await page.waitForURL((url) => url.pathname === '/admin/tech-stacks/about');
    await expect(page.getByRole('heading', { level: 1, name: 'About 기술스택' })).toBeVisible();
  });

  test('이전 주소는 로그인하지 않으면 로그인 화면으로 간다(새 주소도 같다)', async ({
    browser,
  }) => {
    for (const path of [
      '/admin/tech-stacks',
      '/admin/tech-stacks/about',
      '/admin/tech-stacks/project',
    ]) {
      const anonymous = await browser.newContext();
      const page = await anonymous.newPage();

      await page.goto(path);

      await page.waitForURL((url) => url.pathname === '/admin/login');
      await anonymous.close();
    }
  });

  test('메뉴의 두 "기술스택" 링크로 각 화면(h1)에 간다', async ({ page }) => {
    await mockTechStackApi(page, FIXED_TECH_STACKS);
    await mockProjectApi(page);
    await openAtDesktop(page, '/admin/projects');

    await clickMenu(page, '프로젝트', '기술스택');
    await page.waitForURL((url) => url.pathname === '/admin/tech-stacks/project');
    await expect(page.getByRole('heading', { level: 1, name: '프로젝트 기술스택' })).toBeVisible();
  });
});

test.describe('접근성·가로 넘침', () => {
  for (const theme of THEMES) {
    test(`axe(${theme}, 1280px 사이드바): serious·critical 위반 0`, async ({ page }) => {
      await pinTheme(page, theme);
      await freezeColorTransitions(page);
      await openAtDesktop(page, '/admin/posts');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      const { violations } = await new AxeBuilder({ page }).analyze();

      expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
    });

    test(`axe(${theme}, 375px 가로 메뉴): serious·critical 위반 0`, async ({ page }) => {
      await pinTheme(page, theme);
      await freezeColorTransitions(page);
      await page.setViewportSize(NARROW);
      await page.goto('/admin/posts');
      await expect(adminNav(page)).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      const { violations } = await new AxeBuilder({ page }).analyze();

      expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
    });
  }

  for (const width of WIDTHS) {
    test(`${width}px: 페이지가 가로로 넘치지 않는다`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/admin/posts');
      await expect(adminNav(page)).toBeVisible();

      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));

      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    });
  }
});

test('메뉴 링크로 화면을 옮기면 현재 위치가 따라 바뀐다(공통 → 설정)', async ({ page }) => {
  await openAtDesktop(page, '/admin/media');
  await expect(menuLink(page, '공통', '미디어')).toHaveAttribute('aria-current', 'page');

  await clickMenu(page, '설정', '보안 설정');

  await page.waitForURL((url) => url.pathname === '/admin/settings/security');
  await expect(menuLink(page, '설정', '보안 설정')).toHaveAttribute('aria-current', 'page');
  await expect(menuLink(page, '공통', '미디어')).not.toHaveAttribute('aria-current', 'page');
});
