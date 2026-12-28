import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  ADMIN_MENU_GROUP_NAMES,
  ADMIN_MENU_LINK_HREFS,
  ADMIN_MENU_LINK_LABELS,
  TABLET_MIN_WIDTH,
  adminNav,
  clickMenu,
  groupButton,
  groupList,
  menuLink,
  type AdminMenuGroup,
} from './helpers/admin-nav';
import { signIn } from './helpers/admin';
import { FIXED_CATEGORIES, mockCategoryApi } from './helpers/categories-mock';
import { FIXED_EXPERIENCES, mockExperienceApi } from './helpers/experiences-mock';
import { mockProjectApi } from './helpers/projects-mock';
import { FIXED_TECH_STACKS, mockTechStackApi } from './helpers/tech-stacks-mock';
import { freezeColorTransitions, pinTheme, THEMES } from './helpers/theme';

// M4-09c ① 선작성: 관리자 메뉴 그룹화 (지시서 동작 규약 1~6, prod 프로젝트, 픽스처 API).
// 768px 이상은 왼쪽 세로 사이드바에서 상위 메뉴 button으로 접고 펼치고, 768 미만은 접지 않는 가로 한 줄(그룹 이름 글자 + 구분선)이다.
// jsdom은 미디어 쿼리·CSS를 모르므로 "보이지 않음"·Tab 이동·폭별 모양은 여기서 본다. 구성·상태 로직은 AdminNav.spec.tsx가 본다.
// 가정(구현 지시서에 없는 부분): 가로 메뉴 줄(스크롤 영역)은 nav의 바로 아래 ul이고 그 안에 그룹 5개가 들어 있다.

const DESKTOP = { width: 1280, height: 800 };
const NARROW = { width: 375, height: 800 };
const WIDTHS = [375, 768, 1024, 1440, 1920];
const BLOCKING_IMPACTS = ['serious', 'critical'];
const TOUCH_HEIGHT = 44;
const SIDEBAR_WIDTH = 224;
const SIZE_TOLERANCE = 1;

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

const expandedOf = (page: Page, group: AdminMenuGroup) =>
  groupButton(page, group).getAttribute('aria-expanded');

async function expandedStates(page: Page) {
  return Promise.all(ADMIN_MENU_GROUP_NAMES.map((group) => expandedOf(page, group)));
}

async function openAtDesktop(page: Page, path: string) {
  await page.setViewportSize(DESKTOP);
  await page.goto(path);
  await expect(adminNav(page)).toBeVisible();
}

test.describe('구성 (규약 1)', () => {
  test('nav "관리자 메뉴" 안에 그룹 5개(블로그·프로젝트·About·공통·설정)와 링크 10개가 지시서 순서대로 한 벌만 있다', async ({
    page,
  }) => {
    await openAtDesktop(page, '/admin/posts');

    await expect(adminNav(page).getByRole('button', { includeHidden: true })).toHaveText([
      ...ADMIN_MENU_GROUP_NAMES,
    ]);
    const links = adminNav(page).getByRole('link', { includeHidden: true });
    await expect(links).toHaveText([...ADMIN_MENU_LINK_LABELS]);
    expect(
      await links.evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href'))),
    ).toEqual([...ADMIN_MENU_LINK_HREFS]);
    for (const group of ADMIN_MENU_GROUP_NAMES) await expect(groupList(page, group)).toHaveCount(1);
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

test.describe('접고 펼치기 (규약 2, 768px 이상)', () => {
  test('상위 메뉴는 button이고 aria-expanded와 하위 목록을 가리키는 aria-controls를 가진다', async ({
    page,
  }) => {
    await openAtDesktop(page, '/admin/posts');

    for (const group of ADMIN_MENU_GROUP_NAMES) {
      const button = groupButton(page, group);
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute('aria-expanded', /^(true|false)$/);
      const controls = await button.getAttribute('aria-controls');
      expect(controls, `${group} aria-controls`).toBeTruthy();
      // id에 ":"가 들어갈 수 있으므로 속성 선택자로 찾는다. 가리키는 대상은 그 그룹의 하위 목록(ul)이다.
      const target = page.locator(`[id="${controls}"]`);
      await expect(target).toHaveCount(1);
      expect(await target.evaluate((element) => element.tagName)).toBe('UL');
      const firstLink = groupList(page, group).getByRole('link', { includeHidden: true }).first();
      await expect(target).toContainText((await firstLink.textContent())!.trim());
    }
  });

  test('처음에는 지금 화면의 그룹(블로그)만 펼쳐져 있고 접힌 그룹의 링크는 보이지 않는다', async ({
    page,
  }) => {
    await openAtDesktop(page, '/admin/posts');

    expect(await expandedStates(page)).toEqual(['true', 'false', 'false', 'false', 'false']);
    await expect(menuLink(page, '블로그', '글')).toBeVisible();
    await expect(menuLink(page, '블로그', '카테고리')).toBeVisible();
    for (const [group, name] of [
      ['프로젝트', '프로젝트'],
      ['프로젝트', '기술스택'],
      ['About', '프로필'],
      ['About', '경력'],
      ['About', '기술스택'],
      ['공통', '미디어'],
      ['설정', '메뉴 설정'],
      ['설정', '보안 설정'],
    ] as const) {
      await expect(menuLink(page, group, name), `${group} ${name}`).toBeHidden();
    }
  });

  test('누르면 접고 다시 누르면 펼친다(마우스). 접힌 그룹의 링크는 안 보이고 펼치면 보인다', async ({
    page,
  }) => {
    await openAtDesktop(page, '/admin/posts');

    await groupButton(page, '블로그').click();
    await expect(groupButton(page, '블로그')).toHaveAttribute('aria-expanded', 'false');
    await expect(menuLink(page, '블로그', '글')).toBeHidden();

    await groupButton(page, '블로그').click();
    await expect(groupButton(page, '블로그')).toHaveAttribute('aria-expanded', 'true');
    await expect(menuLink(page, '블로그', '글')).toBeVisible();
  });

  for (const [name, key] of [
    ['Enter', 'Enter'],
    ['Space', 'Space'],
  ] as const) {
    test(`키보드 ${name}로 접고 펼친다`, async ({ page }) => {
      await openAtDesktop(page, '/admin/posts');
      await groupButton(page, '공통').focus();

      await page.keyboard.press(key);
      await expect(groupButton(page, '공통')).toHaveAttribute('aria-expanded', 'true');
      await expect(menuLink(page, '공통', '미디어')).toBeVisible();

      await page.keyboard.press(key);
      await expect(groupButton(page, '공통')).toHaveAttribute('aria-expanded', 'false');
      await expect(menuLink(page, '공통', '미디어')).toBeHidden();
    });
  }

  test('여러 그룹을 함께 펼칠 수 있다(다른 그룹을 펼쳐도 앞서 펼친 그룹이 접히지 않는다)', async ({
    page,
  }) => {
    await openAtDesktop(page, '/admin/posts');

    await groupButton(page, 'About').click();
    await groupButton(page, '설정').click();

    expect(await expandedStates(page)).toEqual(['true', 'false', 'true', 'false', 'true']);
    await expect(menuLink(page, '블로그', '글')).toBeVisible();
    await expect(menuLink(page, 'About', '프로필')).toBeVisible();
    await expect(menuLink(page, '설정', '보안 설정')).toBeVisible();
  });

  test('접힌 그룹의 링크는 Tab으로도 가지 않고, 펼친 그룹의 링크와 상위 메뉴는 간다', async ({
    page,
  }) => {
    await openAtDesktop(page, '/admin/posts');
    await groupButton(page, '블로그').focus();

    // 사이드바 안에서 Tab으로 갈 수 있는 곳을 순서대로 모은다. 사이드바를 벗어나면 멈춘다.
    const visited: string[] = [];
    for (let step = 0; step < 15; step += 1) {
      const here = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        const inside = active?.closest('nav[aria-label="관리자 메뉴"]') !== null;
        return inside
          ? `${active!.tagName} ${active!.textContent?.trim()} ${active!.getAttribute('href') ?? ''}`.trim()
          : null;
      });
      if (here === null) break;
      visited.push(here);
      await page.keyboard.press('Tab');
    }

    expect(visited).toEqual([
      'BUTTON 블로그',
      'A 글 /admin/posts',
      'A 카테고리 /admin/categories',
      'BUTTON 프로젝트',
      'BUTTON About',
      'BUTTON 공통',
      'BUTTON 설정',
    ]);
  });

  test('접어 두었다 펼친 그룹의 링크는 다시 Tab으로 간다', async ({ page }) => {
    await openAtDesktop(page, '/admin/posts');
    await groupButton(page, '공통').click();
    await groupButton(page, '공통').focus();

    await page.keyboard.press('Tab');

    await expect(menuLink(page, '공통', '미디어')).toBeFocused();
  });

  test('펼침 여부를 화살표 방향으로도 보여 준다(펼침과 접힘의 모양이 다르다)', async ({ page }) => {
    await openAtDesktop(page, '/admin/posts');
    const arrowTransform = (group: AdminMenuGroup) =>
      groupButton(page, group)
        .locator('svg')
        .evaluate((icon) => getComputedStyle(icon).transform);
    await expect(groupButton(page, '블로그').locator('svg')).toBeVisible();
    await expect(groupButton(page, '프로젝트').locator('svg')).toBeVisible();

    const open = await arrowTransform('블로그');
    const closed = await arrowTransform('프로젝트');

    expect(open, '펼침 ▾').not.toBe(closed);
    expect(['none', 'matrix(1, 0, 0, 1, 0, 0)']).toContain(open);
    await groupButton(page, '블로그').click();
    await expect.poll(() => arrowTransform('블로그')).toBe(closed);
  });
});

test.describe('첫 HTML부터 지금 그룹이 펼쳐져 있다 (규약 3)', () => {
  /** 메뉴 버튼이 처음 DOM에 붙는 순간의 aria-expanded와 그 뒤의 변화를 모두 기록한다. */
  async function recordNavStates(page: Page) {
    await page.addInitScript(() => {
      const log: string[] = [];
      (window as unknown as { __navLog: string[] }).__navLog = log;
      const note = (button: Element) =>
        log.push(`${button.textContent?.trim()}=${button.getAttribute('aria-expanded')}`);
      new MutationObserver((records) => {
        for (const record of records) {
          if (record.type === 'attributes' && record.target instanceof Element) {
            if (record.target.matches('nav button[aria-expanded]')) note(record.target);
          }
          for (const added of record.addedNodes) {
            if (!(added instanceof Element)) continue;
            if (added.matches('nav button[aria-expanded]')) note(added);
            added
              .querySelectorAll('nav button[aria-expanded], button[aria-expanded]')
              .forEach((button) => {
                if (button.closest('nav')) note(button);
              });
          }
        }
      }).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['aria-expanded'],
      });
    });
  }

  for (const [path, expected] of [
    ['/admin/posts', ['블로그=true', '프로젝트=false', 'About=false', '공통=false', '설정=false']],
    [
      '/admin/projects',
      ['블로그=false', '프로젝트=true', 'About=false', '공통=false', '설정=false'],
    ],
    [
      '/admin/settings/security',
      ['블로그=false', '프로젝트=false', 'About=false', '공통=false', '설정=true'],
    ],
  ] as const) {
    test(`${path} 를 처음 열거나 새로고침하면 메뉴가 붙는 순간부터 지금 그룹만 펼쳐져 있고 나중에 바뀌지 않는다`, async ({
      page,
    }) => {
      // M4-10b: 프로젝트는 목록 API를 부르는 실제 화면이다. 픽스처 서버에 없으므로 흉내 낸다.
      if (path === '/admin/projects') await mockProjectApi(page);
      await page.setViewportSize(DESKTOP);
      await recordNavStates(page);

      await page.goto(path);
      await expect(adminNav(page)).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(300);

      const log = () => page.evaluate(() => (window as unknown as { __navLog: string[] }).__navLog);
      expect(await log()).toEqual([...expected]);

      await page.reload();
      await expect(adminNav(page)).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(300);
      expect(await log()).toEqual([...expected]);
    });
  }

  test('경력(About) 화면을 열면 About만 펼쳐져 있다', async ({ page }) => {
    await mockExperienceApi(page, FIXED_EXPERIENCES);
    await openAtDesktop(page, '/admin/experiences');

    expect(await expandedStates(page)).toEqual(['false', 'false', 'true', 'false', 'false']);
  });

  test('펼침 상태는 저장하지 않는다: 직접 펼친 그룹도 새로고침하면 지금 그룹만 펼쳐져 있다', async ({
    page,
  }) => {
    await openAtDesktop(page, '/admin/posts');
    await groupButton(page, '설정').click();
    await expect(groupButton(page, '설정')).toHaveAttribute('aria-expanded', 'true');

    await page.reload();

    await expect(adminNav(page)).toBeVisible();
    expect(await expandedStates(page)).toEqual(['true', 'false', 'false', 'false', 'false']);
  });
});

test.describe('옮길 때 자동 펼침과 접힌 현재 그룹 (규약 3·4)', () => {
  test('다른 그룹의 화면으로 옮기면 그 그룹이 펼쳐지고, 이미 펼쳐 둔 그룹은 그대로다', async ({
    page,
  }) => {
    await mockProjectApi(page);
    await openAtDesktop(page, '/admin/projects');
    await groupButton(page, '설정').click();
    expect(await expandedStates(page)).toEqual(['false', 'true', 'false', 'false', 'true']);

    // 머리글의 "jblog 관리자"는 /admin/posts(블로그 그룹)로 간다. 메뉴 링크가 아니라 다른 그룹으로 옮기는 방법이다.
    await page.getByRole('link', { name: 'jblog 관리자' }).click();
    await page.waitForURL((url) => url.pathname === '/admin/posts');

    expect(await expandedStates(page)).toEqual(['true', 'true', 'false', 'false', 'true']);
  });

  test('지금 화면의 그룹도 접을 수 있고, 접혀 있는 동안 그 상위 메뉴에 현재 위치 배경(bg-primary-soft)을 준다', async ({
    page,
  }) => {
    // 색 전환(200ms) 중에는 배경 computed 값이 투명이라 전환을 끄고 잰다.
    await freezeColorTransitions(page);
    await mockProjectApi(page);
    await openAtDesktop(page, '/admin/projects');
    const current = groupButton(page, '프로젝트');
    await expect(current).not.toHaveClass(/(^|\s)bg-primary-soft(\s|$)/);

    await current.click();

    await expect(current).toHaveAttribute('aria-expanded', 'false');
    await expect(current).toHaveClass(/(^|\s)bg-primary-soft(\s|$)/);
    await expect(groupButton(page, '블로그')).not.toHaveClass(/(^|\s)bg-primary-soft(\s|$)/);
    const background = (button: ReturnType<typeof groupButton>) =>
      button.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(await background(current)).not.toBe(await background(groupButton(page, '블로그')));

    await current.click();
    await expect(current).toHaveAttribute('aria-expanded', 'true');
  });

  test('같은 그룹 안에서 다른 화면으로 옮기면 접어 둔 현재 그룹이 다시 펼쳐진다', async ({
    page,
  }) => {
    await mockCategoryApi(page, FIXED_CATEGORIES);
    await openAtDesktop(page, '/admin/categories');
    await groupButton(page, '블로그').click();
    await expect(menuLink(page, '블로그', '글')).toBeHidden();

    // 같은 그룹(블로그)의 다른 화면(/admin/posts)으로 머리글 링크로 옮긴다.
    await page.getByRole('link', { name: 'jblog 관리자' }).click();
    await page.waitForURL((url) => url.pathname === '/admin/posts');

    await expect(groupButton(page, '블로그')).toHaveAttribute('aria-expanded', 'true');
    await expect(menuLink(page, '블로그', '글')).toBeVisible();
  });

  test('접은 현재 그룹의 현재 링크 표시(aria-current)는 펼치면 그대로 있다', async ({ page }) => {
    await mockProjectApi(page);
    await openAtDesktop(page, '/admin/projects');
    await groupButton(page, '프로젝트').click();
    await groupButton(page, '프로젝트').click();

    await expect(menuLink(page, '프로젝트', '프로젝트')).toHaveAttribute('aria-current', 'page');
    await expect(menuLink(page, '프로젝트', '기술스택')).not.toHaveAttribute(
      'aria-current',
      'page',
    );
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

  test('1280px: 링크 높이는 44 이상이고 사이드바 폭은 224다', async ({ page }) => {
    await openAtDesktop(page, '/admin/posts');
    await groupButton(page, 'About').click();

    for (const link of await adminNav(page).getByRole('link').all()) {
      const box = (await link.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(TOUCH_HEIGHT - SIZE_TOLERANCE);
    }
    const navBox = (await adminNav(page).boundingBox())!;
    expect(navBox.width).toBeGreaterThanOrEqual(SIDEBAR_WIDTH - SIZE_TOLERANCE);
    // nav 오른쪽 테두리 1px이 더해질 수 있다.
    expect(navBox.width).toBeLessThanOrEqual(SIDEBAR_WIDTH + 1 + SIZE_TOLERANCE);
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

  test('접지 않는다: 상위 메뉴 button은 보이지 않고 링크 10개가 모두 있다', async ({ page }) => {
    await page.goto('/admin/posts');
    await expect(adminNav(page)).toBeVisible();

    for (const group of ADMIN_MENU_GROUP_NAMES) await expect(groupButton(page, group)).toBeHidden();
    const links = adminNav(page).getByRole('link');
    await expect(links).toHaveText([...ADMIN_MENU_LINK_LABELS]);
    for (const link of await links.all()) await expect(link).toBeVisible();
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

  test('사이드바에서 접어 둔 그룹도 폭을 줄이면 보인다', async ({ page }) => {
    await openAtDesktop(page, '/admin/posts');
    await groupButton(page, '블로그').click();
    await expect(menuLink(page, '블로그', '글')).toBeHidden();

    await page.setViewportSize(NARROW);

    await expect(menuLink(page, '블로그', '글')).toBeVisible();
    await expect(menuLink(page, '블로그', '카테고리')).toBeVisible();
    await expect(groupButton(page, '블로그')).toBeHidden();
  });

  test('경계: 767px는 가로 메뉴(버튼 없음), 768px는 사이드바(버튼 있음)', async ({ page }) => {
    await page.setViewportSize({ width: TABLET_MIN_WIDTH - 1, height: 800 });
    await page.goto('/admin/posts');
    await expect(adminNav(page)).toBeVisible();
    await expect(groupButton(page, '설정')).toBeHidden();

    await page.setViewportSize({ width: TABLET_MIN_WIDTH, height: 800 });

    await expect(groupButton(page, '설정')).toBeVisible();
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
    for (const [state, prepare] of [
      [
        '접힘(지금 그룹도 접음)',
        async (page: Page) => {
          await groupButton(page, '블로그').click();
          await expect(groupButton(page, '블로그')).toHaveAttribute('aria-expanded', 'false');
        },
      ],
      [
        '모두 펼침',
        async (page: Page) => {
          for (const group of ADMIN_MENU_GROUP_NAMES.slice(1))
            await groupButton(page, group).click();
          expect(await expandedStates(page)).toEqual(['true', 'true', 'true', 'true', 'true']);
        },
      ],
    ] as const) {
      test(`axe(${theme}, ${state}): serious·critical 위반 0`, async ({ page }) => {
        await pinTheme(page, theme);
        await freezeColorTransitions(page);
        await openAtDesktop(page, '/admin/posts');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await prepare(page);

        const { violations } = await new AxeBuilder({ page }).analyze();

        expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
      });
    }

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
    for (const expandAll of [false, true]) {
      test(`${width}px(${expandAll ? '모두 펼침' : '처음 상태'}): 페이지가 가로로 넘치지 않는다`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/admin/posts');
        await expect(adminNav(page)).toBeVisible();
        if (expandAll && width >= TABLET_MIN_WIDTH) {
          for (const group of ADMIN_MENU_GROUP_NAMES.slice(1))
            await groupButton(page, group).click();
        }

        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));

        expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
      });
    }
  }
});

test('메뉴 링크로 화면을 옮기면 현재 위치가 따라 바뀐다(공통 → 설정)', async ({ page }) => {
  await openAtDesktop(page, '/admin/media');
  await expect(menuLink(page, '공통', '미디어')).toHaveAttribute('aria-current', 'page');

  await clickMenu(page, '설정', '보안 설정');

  await page.waitForURL((url) => url.pathname === '/admin/settings/security');
  await expect(menuLink(page, '설정', '보안 설정')).toHaveAttribute('aria-current', 'page');
  await expect(menuLink(page, '공통', '미디어')).not.toHaveAttribute('aria-current', 'page');
  expect(await expandedStates(page)).toEqual(['false', 'false', 'false', 'true', 'true']);
});
