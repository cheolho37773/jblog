import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { ADMIN_MENU_LINK_LABELS } from './helpers/admin-nav';
import { FIXED_EXPERIENCES, mockExperienceApi } from './helpers/experiences-mock';
import { mockProjectApi } from './helpers/projects-mock';
import { FIXED_TECH_STACKS, mockTechStackApi } from './helpers/tech-stacks-mock';
import { pinTheme } from './helpers/theme';

// M4-08a ① 선작성: 좁은 화면(태블릿 미만) 가로 관리자 메뉴 (지시서 동작 규약 2). 메뉴가 9개라 한 줄에 다 안 들어간다.
// 화면을 열거나 메뉴를 옮기면 현재 메뉴가 메뉴 줄 안에 완전히 보이도록 메뉴 줄만 가로로 스크롤한다.
// 페이지 세로 스크롤·포커스는 바뀌지 않는다. 태블릿 이상(왼쪽 세로 사이드바)은 변화 없다.
// Linux 글꼴은 더 넓으므로 좌표는 ±1px 여유를 두고, 재기 전에 메뉴 줄은 건드리지 않는다(스크롤이 곧 검사 대상이다).

const NARROW = { width: 375, height: 800 };
const TABLET = { width: 1024, height: 800 };
const EDGE_TOLERANCE = 1;
// M4-09c: 메뉴는 그룹 5개·링크 10개다(그룹 순서). 좁은 화면 가로 메뉴는 그룹 이름 글자와 구분선이 더해져 더 길어진다.
const MENU_LABELS = [...ADMIN_MENU_LINK_LABELS];

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

// 가로 스크롤 영역은 nav 바로 아래의 ul이다(그 안에 그룹별 하위 목록 ul이 또 있으므로 :scope로 바깥 줄만 고른다).
const menuRow = (page: Page) =>
  page.getByRole('navigation', { name: '관리자 메뉴' }).locator(':scope > ul');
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

  test('시험 전제: 375px에서 메뉴 10개는 한 줄에 다 들어가지 않는다(가로 스크롤이 필요하다)', async ({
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
    ['/admin/tech-stacks/project', '기술스택'],
    ['/admin/tech-stacks/about', '기술스택'],
    ['/admin/profile', '프로필'],
    ['/admin/settings/security', '보안 설정'],
  ] as const) {
    test(`${path} 를 열면 현재 메뉴 "${label}"가 메뉴 줄 안에 완전히 보이고 페이지 세로 스크롤·포커스는 그대로다`, async ({
      page,
    }) => {
      // M4-09: 경력은 실제 화면이라 목록 API를 부른다. 픽스처 서버에 없으므로 이 화면만 흉내 낸다.
      if (path === '/admin/experiences') await mockExperienceApi(page, FIXED_EXPERIENCES);
      // M4-10b: 프로젝트도 목록 API를 부르는 실제 화면이다.
      if (path === '/admin/projects') await mockProjectApi(page);
      // M4-09c: 기술스택 두 화면도 목록 API를 부른다. 이 화면만 흉내 낸다.
      if (path.startsWith('/admin/tech-stacks/')) await mockTechStackApi(page, FIXED_TECH_STACKS);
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
    // 화면 길이는 내용에 따라 달라지므로, 하이드레이션 전에 화면 맨 아래에 높은 빈 영역을 CSS로만 더한다(React DOM은 그대로).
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

// 처음 위치는 "웹 글꼴이 적용된 뒤의 글자 폭" 기준이다. 글꼴이 늦게 와도 빨리 온 경우와 같아야 하고(규약 2 보충),
// 그사이 사용자가 메뉴 줄을 직접 밀었으면 글꼴이 와도 그 위치를 지킨다.
// 한글 글자는 Pretendard(woff2)로 그려지므로, 글꼴 응답을 붙잡아 두면 대체 글꼴 폭으로 먼저 그려진다.
test.describe('웹 글꼴이 늦게 와도 처음 스크롤 위치는 글꼴이 적용된 폭 기준이다', () => {
  const FONT_URL = '**/*.woff2';
  const SCROLL_SETTLE_MS = 300;
  const USER_PUSH = 30;
  const USER_PUSH_MARGIN = 60;
  // 글꼴을 붙잡은 동안 메뉴 글자 간격. 양수면 대체 글꼴이 웹 글꼴보다 넓은 경우, 음수면 좁은 경우다.
  const SPACING_WIDER_FALLBACK = '0.25em';
  const SPACING_MUCH_WIDER_FALLBACK = '1em';
  // Linux의 한글 대체 글꼴은 원래 웹 글꼴보다 줄 폭이 약 56px 넓다(메뉴 글자 31자 x 글자 크기 14px 기준, CI 실측).
  // 웹 글꼴이 확실히 더 넓어지려면 이 차이보다 더 줄여야 한다: 31 x 14px x 0.3em = 약 130px을 줄이면 Linux에서도 웹 글꼴이 약 74px 더 넓다.
  // 줄 폭은 웹 글꼴 641px에서 Linux 대체 글꼴 약 567px, macOS 약 511px로 모두 375px보다 넓어 가로 스크롤이 남는다.
  const SPACING_NARROWER_FALLBACK = '-0.3em';

  test.beforeEach(async ({ page }) => {
    await pinTheme(page, 'light');
    await page.setViewportSize(NARROW);
  });

  /** woff2 응답을 붙잡아 두고, release()로 한꺼번에 내보낸다. */
  async function holdFonts(page: Page) {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    await page.route(FONT_URL, async (route) => {
      await gate;
      await route.continue();
    });
    return { release: () => Promise.resolve(open()) };
  }

  const scrollLeftOf = (page: Page) => menuRow(page).evaluate((element) => element.scrollLeft);
  const rowWidthOf = (page: Page) => menuRow(page).evaluate((element) => element.scrollWidth);
  const fontsReady = (page: Page) => page.evaluate(() => document.fonts.ready.then(() => true));

  /** Pretendard(한글 웹 글꼴) 조각들의 상태. 받는 중인 조각이 하나라도 있으면 loading이다. */
  const pretendardStatus = (page: Page) =>
    page.evaluate(() => {
      const statuses = [...document.fonts]
        .filter((face) => face.family === 'pretendard')
        .map((face) => face.status);
      return ['loading', 'loaded', 'unloaded'].find((status) =>
        statuses.some((current) => current === status),
      );
    });

  /**
   * macOS의 한글 대체 글꼴은 웹 글꼴과 폭이 거의 같아 글꼴이 늦어도 폭이 달라지지 않는다(Linux CI는 다르다).
   * 그래서 글꼴을 붙잡은 동안만 메뉴 글자 간격을 넓혀 "대체 글꼴이 더 넓은" 상황을 어느 플랫폼에서든 만든다.
   * 글꼴을 풀기 전에 이 값은 되돌린다(글꼴 적용 뒤 폭은 실제 웹 글꼴 폭이다).
   */
  const WIDE_FALLBACK_STYLE_ID = 'wide-fallback-for-test';
  const restoreFallback = (page: Page) =>
    page.evaluate((id) => document.getElementById(id)?.remove(), WIDE_FALLBACK_STYLE_ID);

  /** 글꼴을 붙잡은 채로 열고 하이드레이션 뒤 잠시 기다린다(글꼴은 아직 안 왔다). */
  async function openWithHeldFonts(page: Page, path: string, options: { spacing?: string } = {}) {
    const fonts = await holdFonts(page);
    if (options.spacing) {
      await page.addInitScript(
        ([id, spacing]) => {
          document.addEventListener('DOMContentLoaded', () => {
            const style = document.createElement('style');
            style.id = id!;
            style.textContent = `nav[aria-label="관리자 메뉴"] a { letter-spacing: ${spacing}; }`;
            document.head.appendChild(style);
          });
        },
        [WIDE_FALLBACK_STYLE_ID, options.spacing!],
      );
    }
    await page.goto(path, { waitUntil: 'commit' });
    await expect(currentLink(page)).toBeVisible();
    await page.waitForTimeout(SCROLL_SETTLE_MS);
    expect(await pretendardStatus(page), '글꼴이 아직 오지 않았다').not.toBe('loaded');
    return fonts;
  }

  /** 글꼴을 늦추지 않고 열었을 때의 기준: 글꼴이 적용된 뒤의 스크롤 위치와 줄 폭. */
  async function baseline(page: Page, path: string) {
    await page.goto(path);
    await expect(currentLink(page)).toBeVisible();
    await fontsReady(page);
    await page.waitForTimeout(SCROLL_SETTLE_MS);
    return { scrollLeft: await scrollLeftOf(page), rowWidth: await rowWidthOf(page) };
  }

  const clientWidthOf = (page: Page) => menuRow(page).evaluate((element) => element.clientWidth);

  const SPACING_CASES = [
    ['대체 글꼴이 더 넓다(0.25em)', SPACING_WIDER_FALLBACK, 'wider'],
    [
      '대체 글꼴이 훨씬 넓어 글꼴 적용 뒤 줄이 좁아지며 브라우저가 스크롤을 새 끝으로 잘라 낸다(1em)',
      SPACING_MUCH_WIDER_FALLBACK,
      'clipped',
    ],
    ['웹 글꼴이 더 넓다(대체 글꼴이 더 좁다)', SPACING_NARROWER_FALLBACK, 'narrower'],
  ] as const;

  for (const [path, label] of [
    ['/admin/media', '미디어'],
    ['/admin/settings/menus', '메뉴 설정'],
  ] as const) {
    for (const [situation, spacing, kind] of SPACING_CASES) {
      test(`${path}: ${situation}: 글꼴이 늦게 와도 글꼴 적용 뒤 스크롤 위치가 글꼴을 늦추지 않고 연 경우와 같고 "${label}"가 완전히 보인다`, async ({
        page,
      }) => {
        const expected = await baseline(page, path);

        const fonts = await openWithHeldFonts(page, path, { spacing });
        const widthWithFallback = await rowWidthOf(page);
        const heldScrollLeft = await scrollLeftOf(page);
        await restoreFallback(page);
        await fonts.release();
        await fontsReady(page);
        await page.waitForTimeout(SCROLL_SETTLE_MS);
        expect(await pretendardStatus(page), '글꼴이 적용됐다').toBe('loaded');

        // 전제: 대체 글꼴과 실제 글꼴의 줄 폭이 달라야 이 검사가 의미가 있다(같으면 우연히 통과한다).
        const widthDifference = widthWithFallback - expected.rowWidth;
        expect(
          Math.abs(widthDifference),
          '대체 글꼴과 웹 글꼴의 메뉴 줄 폭이 다르다',
        ).toBeGreaterThan(EDGE_TOLERANCE);
        if (kind === 'narrower') expect(widthDifference, '웹 글꼴이 더 넓다').toBeLessThan(0);
        else expect(widthDifference, '대체 글꼴이 더 넓다').toBeGreaterThan(0);
        if (kind === 'clipped') {
          const maxAfter = (await rowWidthOf(page)) - (await clientWidthOf(page));
          expect(
            heldScrollLeft,
            '글꼴 적용 전 scrollLeft가 적용 뒤 최대값(scrollWidth − clientWidth)보다 커서 브라우저가 잘라 낸다',
          ).toBeGreaterThan(maxAfter + EDGE_TOLERANCE);
        }
        expect(await rowWidthOf(page)).toBeCloseTo(expected.rowWidth, 0);
        await expect(currentLink(page)).toHaveText(label);
        expect(Math.abs((await scrollLeftOf(page)) - expected.scrollLeft)).toBeLessThanOrEqual(
          EDGE_TOLERANCE,
        );
        await expectFullyVisible(page);
      });
    }
  }

  test('글꼴이 오기 전에 사용자가 메뉴 줄을 직접 밀면 글꼴이 온 뒤에도 그 위치가 유지된다', async ({
    page,
  }) => {
    const fonts = await openWithHeldFonts(page, '/admin/media');
    const box = (await menuRow(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const before = await scrollLeftOf(page);

    const delta = before >= USER_PUSH ? -USER_PUSH : USER_PUSH;
    await page.mouse.wheel(delta, 0);
    await expect
      .poll(() => scrollLeftOf(page), { message: '사용자가 메뉴 줄을 밀었다' })
      .toBe(before + delta);
    await page.waitForTimeout(SCROLL_SETTLE_MS);
    const userPosition = await scrollLeftOf(page);

    await fonts.release();
    await fontsReady(page);
    await page.waitForTimeout(SCROLL_SETTLE_MS);

    expect(Math.abs((await scrollLeftOf(page)) - userPosition)).toBeLessThanOrEqual(EDGE_TOLERANCE);
  });

  test('줄이 좁아지는 상황에서 사용자가 새 끝보다 안쪽으로 밀었다면 글꼴이 온 뒤에도 그 위치가 유지된다', async ({
    page,
  }) => {
    const expected = await baseline(page, '/admin/media');
    const maxAfter = expected.rowWidth - (await clientWidthOf(page));
    const userTarget = Math.max(0, maxAfter - USER_PUSH_MARGIN);

    const fonts = await openWithHeldFonts(page, '/admin/media', {
      spacing: SPACING_MUCH_WIDER_FALLBACK,
    });
    const box = (await menuRow(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const before = await scrollLeftOf(page);
    await page.mouse.wheel(userTarget - before, 0);
    await expect
      .poll(() => scrollLeftOf(page), { message: '사용자가 새 끝보다 안쪽으로 밀었다' })
      .toBe(userTarget);
    await page.waitForTimeout(SCROLL_SETTLE_MS);

    await restoreFallback(page);
    await fonts.release();
    await fontsReady(page);
    await page.waitForTimeout(SCROLL_SETTLE_MS);

    // 전제: 줄이 실제로 좁아졌고, 사용자 위치는 새 최대값 안쪽이라 잘림이 아닌 사용자 위치로 읽힌다.
    expect(before, '글꼴 적용 전 위치가 새 최대값보다 바깥쪽이었다').toBeGreaterThan(maxAfter);
    expect(userTarget).toBeLessThan(maxAfter);
    expect(Math.abs((await scrollLeftOf(page)) - userTarget)).toBeLessThanOrEqual(EDGE_TOLERANCE);
  });
});

test('태블릿 이상(1024px)은 세로 사이드바이고 그룹이 항상 펼쳐 있어 메뉴 10개가 모두 보이며 가로 스크롤이 없다', async ({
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

// M4-U3 Codex r1: 사이드바에는 가로 스크롤이 없어, 폭을 줄여 가로 메뉴가 되면 줄이 처음 위치에서 시작한다.
test.describe('사이드바로 연 뒤 창을 좁혀 가로 메뉴가 되면 현재 메뉴를 보이게 한다', () => {
  const RESIZES = [
    { from: 768, to: 767 },
    { from: 1440, to: 320 },
  ];
  for (const { from, to } of RESIZES) {
    test(`${from} → ${to}: 끝 메뉴("보안 설정")가 메뉴 줄 안에 완전히 보이고 페이지 세로 스크롤은 그대로다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: from, height: 800 });
      await page.goto('/admin/settings/security');
      await expect(currentLink(page)).toBeVisible();
      // 글꼴 적용 뒤의 다시 맞춤이 끝난 상태에서 좁혀야, 폭 변화 자체에 반응하는지 볼 수 있다.
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      await page.setViewportSize({ width: to, height: 800 });

      await expect(page.getByRole('button', { name: /^관리자 메뉴/ })).toHaveCount(0);
      await expectFullyVisible(page);
      expect(await pageScrollY(page)).toBe(0);
    });
  }
});
