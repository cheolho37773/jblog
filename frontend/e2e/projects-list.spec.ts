import { expect, test, type Page } from '@playwright/test';
import {
  FIXTURE_TECH_STACKS,
  HIDDEN_TECH_SLUG,
  MISSING_TECH_SLUG,
  PROJECT_LONG_SLUG,
  PROJECT_SUMMARIES,
  UNUSED_TECH_SLUG,
  projectsOfTech,
} from './fixtures/server';
import { DESKTOP, MOBILE, TOLERANCE, WIDTHS, openBlog } from './helpers/blog';

// M4-06a ① 필수 검증(성공·거부·회귀): `/projects` 목록. 실제 빌드(prod) + 픽스처 서버 기준이다.
// 픽스처: 공개 프로젝트 5개(기술 4개인 것·역할 날짜 없는 것·긴 제목 포함), 기술 6개(카드에 안 나오는 docker, 아무도 안 쓰는 redis 포함).
// 간격 해석: 칩 간격은 "보이는 칩(링크) 박스" 기준이다(칩 영역의 위아래 8px 여백은 간격에 넣지 않는다, 블로그 목록과 같다). 오차 ±1px.

const GRID_SELECTOR = 'ul[aria-label="프로젝트"]';
const NOT_FOUND_STATUS = 404;
const OK_STATUS = 200;
const FIRST_TECH = 'typescript';

const grid = (page: Page) => page.locator(GRID_SELECTOR);
const cards = (page: Page) => page.locator(`${GRID_SELECTOR} > li`);
const techNav = (page: Page) => page.getByRole('navigation', { name: '기술 스택' });
const chips = (page: Page) => techNav(page).getByRole('link');
const empty = (page: Page) => page.getByTestId('projects-empty');

const slugsOf = (list: { slug: string }[]) => list.map((item) => item.slug);
const cardSlugs = (page: Page) =>
  cards(page)
    .locator('a')
    .evaluateAll((links) =>
      links.map((a) => (a.getAttribute('href') ?? '').replace('/projects/', '')),
    );

// 칩에는 전체 목록 카드에 나온 기술만, 기술 목록 순서로 나온다
const SHOWN_TECH_SLUGS = new Set(
  PROJECT_SUMMARIES.flatMap((project) => project.techStacks.map((tech) => tech.slug)),
);
const VISIBLE_TECH = FIXTURE_TECH_STACKS.filter((tech) => SHOWN_TECH_SLUGS.has(tech.slug));
const techNameOf = (slug: string) => FIXTURE_TECH_STACKS.find((tech) => tech.slug === slug)!.name;

type Rect = { top: number; bottom: number; left: number; right: number };

async function measureStack(page: Page) {
  return page.evaluate(() => {
    const rect = (el: Element | null | undefined) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    return {
      navbar: rect(document.querySelector('header')),
      pageInfo: rect(document.querySelector('main h1')?.parentElement),
      chip: rect(document.querySelector('nav[aria-label="기술 스택"] a')),
      grid: rect(document.querySelector('ul[aria-label="프로젝트"]')),
      empty: rect(document.querySelector('[data-testid="projects-empty"]')),
    };
  });
}

const gap = (upper: Rect | null, lower: Rect | null) =>
  (lower?.top ?? NaN) - (upper?.bottom ?? NaN);

test.describe('기본 /projects 구성', () => {
  test('PageInfo(Projects, Home / Projects) → 칩(All 선택) → 그리드 순서이고 주황 섹션 제목은 없다', async ({
    page,
  }) => {
    await openBlog(page, '/projects');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
    const crumbs = page.getByRole('navigation', { name: '현재 위치' });
    await expect(crumbs.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    await expect(crumbs.locator('[aria-current="page"]')).toHaveText('Projects');

    await expect(chips(page).first()).toHaveText('All');
    await expect(chips(page).first()).toHaveAttribute('aria-current', 'page');
    await expect(techNav(page).locator('[aria-current="page"]')).toHaveCount(1);
    await expect(cards(page)).toHaveCount(PROJECT_SUMMARIES.length);
    await expect(page.getByRole('heading', { level: 2, name: /^projects$/i })).toHaveCount(0);
    await expect(empty(page)).toHaveCount(0);

    const stack = await measureStack(page);
    const tops = [stack.pageInfo, stack.chip, stack.grid].map((r) => r?.top ?? NaN);
    expect(tops, '위에서 아래로 PageInfo, 칩, 그리드').toEqual([...tops].sort((a, b) => a - b));
  });

  test('카드는 API 순서 그대로이고 제목은 h2, 링크는 /projects/{slug}다', async ({ page }) => {
    await openBlog(page, '/projects');

    expect(await cardSlugs(page)).toEqual(slugsOf(PROJECT_SUMMARIES));
    await expect(cards(page).getByRole('heading', { level: 2 })).toHaveText(
      PROJECT_SUMMARIES.map((project) => project.title),
    );
    await expect(page.getByRole('button', { name: 'Load More' })).toHaveCount(0);
  });

  test('카드에는 기술이 앞 3개까지만 나온다', async ({ page }) => {
    await openBlog(page, '/projects');

    for (const [index, project] of PROJECT_SUMMARIES.entries()) {
      const names = project.techStacks.map((tech) => tech.name);
      for (const name of names) {
        await expect(cards(page).nth(index).getByText(name, { exact: true })).toBeVisible();
      }
      await expect(
        cards(page).nth(index).getByText(techNameOf(HIDDEN_TECH_SLUG), { exact: true }),
      ).toHaveCount(0);
    }
  });

  test('칩은 All + 카드에 나온 기술뿐이고(4번째로만 쓴 것·아무도 안 쓴 것은 뺀다) 기술 목록 순서다', async ({
    page,
  }) => {
    await openBlog(page, '/projects');

    await expect(chips(page)).toHaveText(['All', ...VISIBLE_TECH.map((tech) => tech.name)]);
    const hrefs = await chips(page).evaluateAll((links) =>
      links.map((a) => a.getAttribute('href')),
    );
    expect(hrefs).toEqual([
      '/projects',
      ...VISIBLE_TECH.map((tech) => `/projects?tech=${tech.slug}`),
    ]);
    await expect(
      techNav(page).getByText(techNameOf(HIDDEN_TECH_SLUG), { exact: true }),
    ).toHaveCount(0);
    await expect(
      techNav(page).getByText(techNameOf(UNUSED_TECH_SLUG), { exact: true }),
    ).toHaveCount(0);
  });

  test('Navbar에서 Projects가 활성(aria-current)이고 필터 중에도 그렇다', async ({ page }) => {
    await openBlog(page, '/projects');
    const navbarLink = page
      .getByRole('banner')
      .getByRole('link', { name: 'Projects', exact: true });
    await expect(navbarLink).toHaveAttribute('aria-current', 'page');

    await openBlog(page, `/projects?tech=${FIRST_TECH}`);
    await expect(navbarLink).toHaveAttribute('aria-current', 'page');
  });
});

test.describe('기술 필터 (?tech=)', () => {
  test('칩을 누르면 ?tech=로 이동하고 그 칩만 aria-current, 그 기술을 쓰는 프로젝트만 나온다', async ({
    page,
  }) => {
    await openBlog(page, '/projects');
    await chips(page)
      .filter({ hasText: techNameOf(FIRST_TECH) })
      .click();

    await expect(page).toHaveURL(new RegExp(`/projects\\?tech=${FIRST_TECH}$`));
    const selected = techNav(page).locator('[aria-current="page"]');
    await expect(selected).toHaveCount(1);
    await expect(selected).toHaveText(techNameOf(FIRST_TECH));
    const expected = slugsOf(projectsOfTech(FIRST_TECH));
    expect(expected.length).toBeGreaterThan(0);
    await expect(cards(page)).toHaveCount(expected.length);
    expect(await cardSlugs(page)).toEqual(expected);
    // 필터 중에도 칩 목록은 전체 목록 기준 그대로다
    await expect(chips(page)).toHaveText(['All', ...VISIBLE_TECH.map((tech) => tech.name)]);
  });

  test('필터 중에도 h1·경로는 "Projects" 그대로이고 All을 누르면 전체로 돌아온다', async ({
    page,
  }) => {
    await openBlog(page, `/projects?tech=${FIRST_TECH}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
    await expect(
      page.getByRole('navigation', { name: '현재 위치' }).locator('[aria-current="page"]'),
    ).toHaveText('Projects');

    await chips(page).first().click();

    await expect(page).toHaveURL(/\/projects$/);
    await expect(cards(page)).toHaveCount(PROJECT_SUMMARIES.length);
    await expect(chips(page).first()).toHaveAttribute('aria-current', 'page');
  });

  test('같은 키가 여러 번 오면 첫 값을 쓴다', async ({ page }) => {
    await openBlog(page, `/projects?tech=nestjs&tech=${FIRST_TECH}`);

    expect(await cardSlugs(page)).toEqual(slugsOf(projectsOfTech('nestjs')));
    await expect(techNav(page).locator('[aria-current="page"]')).toHaveText(techNameOf('nestjs'));
  });

  test('빈 tech는 필터 없음이다(404가 아니다)', async ({ page }) => {
    await openBlog(page, '/projects?tech=');

    await expect(cards(page)).toHaveCount(PROJECT_SUMMARIES.length);
    await expect(chips(page).first()).toHaveAttribute('aria-current', 'page');
  });

  test('카드에 안 나오는 기술 주소는 200이고 칩을 기술 목록 순서 자리에 더해 선택 표시한다', async ({
    page,
  }) => {
    await openBlog(page, `/projects?tech=${HIDDEN_TECH_SLUG}`);

    const expectedChips = FIXTURE_TECH_STACKS.filter(
      (tech) => SHOWN_TECH_SLUGS.has(tech.slug) || tech.slug === HIDDEN_TECH_SLUG,
    ).map((tech) => tech.name);
    await expect(chips(page)).toHaveText(['All', ...expectedChips]);
    const selected = techNav(page).locator('[aria-current="page"]');
    await expect(selected).toHaveCount(1);
    await expect(selected).toHaveText(techNameOf(HIDDEN_TECH_SLUG));
    expect(await cardSlugs(page)).toEqual(slugsOf(projectsOfTech(HIDDEN_TECH_SLUG)));
    await expect(cards(page)).not.toHaveCount(0);
  });
});

test.describe('제목·canonical', () => {
  test('필터가 없으면 제목 "Projects", canonical /projects', async ({ page }) => {
    await page.goto('/projects');
    const origin = new URL(page.url()).origin;

    expect(await page.title()).toMatch(/^Projects \| jblog$/);
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${origin}/projects`,
    );
  });

  test('필터 중이면 제목 "<기술 이름> · Projects", canonical /projects?tech=<slug>', async ({
    page,
  }) => {
    await page.goto(`/projects?tech=${FIRST_TECH}`);
    const origin = new URL(page.url()).origin;

    expect(await page.title()).toBe(`${techNameOf(FIRST_TECH)} · Projects | jblog`);
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${origin}/projects?tech=${FIRST_TECH}`,
    );
  });

  test('tech가 비어 있으면 canonical은 /projects다', async ({ page }) => {
    await page.goto('/projects?tech=');
    const origin = new URL(page.url()).origin;

    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${origin}/projects`,
    );
  });
});

test.describe('거부: 없는 기술은 404, 결과 없음은 빈 상태', () => {
  test(`없는 기술 slug는 상태 코드도 ${NOT_FOUND_STATUS}이고 목록·빈 상태 안내가 없다`, async ({
    request,
    page,
  }) => {
    // 대조: /projects 자체는 열려야 한다(페이지가 없어서 나오는 404와 구분).
    expect((await request.get('/projects')).status()).toBe(OK_STATUS);
    const path = `/projects?tech=${MISSING_TECH_SLUG}`;
    expect((await request.get(path)).status()).toBe(NOT_FOUND_STATUS);

    const rendered = await page.goto(path);
    expect(rendered?.status()).toBe(NOT_FOUND_STATUS);
    await expect(grid(page)).toHaveCount(0);
    await expect(empty(page)).toHaveCount(0);
  });

  test('등록됐지만 쓰는 프로젝트가 없는 기술은 200 빈 상태이고 칩은 그대로다', async ({
    request,
    page,
  }) => {
    const path = `/projects?tech=${UNUSED_TECH_SLUG}`;
    expect((await request.get(path)).status()).toBe(OK_STATUS);

    await openBlog(page, path);

    await expect(empty(page)).toBeVisible();
    await expect(empty(page)).toContainText('아직 프로젝트가 없습니다');
    await expect(grid(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
    await expect(chips(page)).toHaveCount(1 + VISIBLE_TECH.length + 1);
    await expect(techNav(page).locator('[aria-current="page"]')).toHaveText(
      techNameOf(UNUSED_TECH_SLUG),
    );
  });

  test('빈 상태의 Home 버튼은 /로 간다', async ({ page }) => {
    await openBlog(page, `/projects?tech=${UNUSED_TECH_SLUG}`);

    await expect(empty(page).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
  });
});

test.describe('자바스크립트를 꺼도 목록·필터가 동작한다 (규약 12)', () => {
  test('목록이 서버에서 그려지고 칩 링크를 따라가면 필터된 목록이 나온다', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: DESKTOP });
    const page = await context.newPage();
    try {
      await page.goto('/projects');
      await expect(cards(page)).toHaveCount(PROJECT_SUMMARIES.length);

      await chips(page)
        .filter({ hasText: techNameOf(FIRST_TECH) })
        .click();

      await expect(page).toHaveURL(new RegExp(`/projects\\?tech=${FIRST_TECH}$`));
      expect(await cardSlugs(page)).toEqual(slugsOf(projectsOfTech(FIRST_TECH)));
      await expect(techNav(page).locator('[aria-current="page"]')).toHaveText(
        techNameOf(FIRST_TECH),
      );
    } finally {
      await context.close();
    }
  });

  test('없는 기술은 자바스크립트가 꺼져도 404다', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    try {
      const response = await page.goto(`/projects?tech=${MISSING_TECH_SLUG}`);
      expect(response?.status()).toBe(NOT_FOUND_STATUS);
    } finally {
      await context.close();
    }
  });
});

test.describe('세로 간격 (UI §7.2, 블로그 목록과 같다)', () => {
  for (const size of [DESKTOP, MOBILE]) {
    test(`${size.width}px: Navbar→PageInfo 24, PageInfo→칩 24, 칩→그리드 48`, async ({ page }) => {
      await openBlog(page, '/projects', { size });
      const s = await measureStack(page);

      const measured = {
        'Navbar→PageInfo': gap(s.navbar, s.pageInfo),
        'PageInfo→칩': gap(s.pageInfo, s.chip),
        '칩→그리드': gap(s.chip, s.grid),
      };
      const expected = { 'Navbar→PageInfo': 24, 'PageInfo→칩': 24, '칩→그리드': 48 };
      for (const [name, value] of Object.entries(measured)) {
        expect
          .soft(Math.abs(value - expected[name as keyof typeof expected]), `${name}: ${value}px`)
          .toBeLessThanOrEqual(TOLERANCE);
      }
    });

    test(`${size.width}px: 그리드 아래 여백은 64(Container 아래)다`, async ({ page }) => {
      await openBlog(page, '/projects', { size });

      const bottomGap = await page.evaluate(() => {
        const list = document.querySelector('ul[aria-label="프로젝트"]')!.getBoundingClientRect();
        const footer = document.querySelector('footer')!.getBoundingClientRect();
        return footer.top - list.bottom;
      });
      expect(Math.abs(bottomGap - 64), `그리드→Footer ${bottomGap}`).toBeLessThanOrEqual(TOLERANCE);
    });
  }
});

test.describe('그리드 열·gap (UI §4.2)와 넘침', () => {
  const EXPECTED: Record<number, { columns: number; gap: number }> = {
    1440: { columns: 3, gap: 20 },
    1024: { columns: 3, gap: 20 },
    768: { columns: 2, gap: 20 },
    375: { columns: 1, gap: 16 },
  };

  for (const width of WIDTHS) {
    test(`${width}px: ${EXPECTED[width]?.columns}열, gap ${EXPECTED[width]?.gap}, 카드가 화면을 넘지 않는다`, async ({
      page,
    }) => {
      await openBlog(page, '/projects', { size: { width, height: 900 } });
      const layout = await page.evaluate((selector) => {
        const items = [...document.querySelectorAll(`${selector} > li`)].map((li) => {
          const r = li.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
        });
        return {
          items,
          viewport: document.documentElement.clientWidth,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      }, GRID_SELECTOR);

      const { items } = layout;
      const columns = items.filter((item) => Math.abs(item.top - items[0]!.top) < 1).length;
      const { columns: expectedColumns, gap: expectedGap } = EXPECTED[width]!;
      expect(items).toHaveLength(PROJECT_SUMMARIES.length);
      expect(columns).toBe(expectedColumns);
      if (columns > 1) {
        expect(Math.abs(items[1]!.left - items[0]!.right - expectedGap)).toBeLessThanOrEqual(
          TOLERANCE,
        );
      }
      expect(Math.abs(items[columns]!.top - items[0]!.bottom - expectedGap)).toBeLessThanOrEqual(
        TOLERANCE,
      );
      for (const item of items) expect(item.right).toBeLessThanOrEqual(layout.viewport);
      expect(layout.overflow).toBeLessThanOrEqual(0);
    });
  }

  test('375px: 페이지에 가로 스크롤이 없고 긴 제목 카드도 카드 안에서 줄이 바뀐다', async ({
    page,
  }) => {
    await openBlog(page, '/projects', { size: MOBILE });

    const result = await page.evaluate((slug) => {
      const root = document.documentElement;
      const link = document.querySelector(`a[href="/projects/${slug}"]`)!;
      const heading = link.querySelector('h2')!.getBoundingClientRect();
      const card = link.getBoundingClientRect();
      return {
        page: root.scrollWidth - root.clientWidth,
        body: document.body.scrollWidth - root.clientWidth,
        headingRight: heading.right,
        cardRight: card.right,
      };
    }, PROJECT_LONG_SLUG);

    expect(result.page).toBeLessThanOrEqual(0);
    expect(result.body).toBeLessThanOrEqual(0);
    expect(result.headingRight).toBeLessThanOrEqual(result.cardRight + TOLERANCE);
  });

  test('375px: 카드 제목의 단어는 중간에서 꺾이지 않는다(한 줄보다 긴 단어 제외, 규약 13)', async ({
    page,
  }) => {
    await openBlog(page, '/projects', { size: MOBILE });

    const broken = await page.evaluate(() => {
      const words: { word: string; lines: number; width: number; maxWidth: number }[] = [];
      for (const heading of document.querySelectorAll('ul[aria-label="프로젝트"] h2')) {
        const maxWidth = heading.getBoundingClientRect().width;
        const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          for (const match of (node.textContent ?? '').matchAll(/\S+/g)) {
            const range = document.createRange();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
            const width = Math.max(...rects.map((rect) => rect.width), 0);
            const lines = new Set(rects.map((rect) => Math.round(rect.top))).size;
            words.push({ word: match[0], lines, width, maxWidth });
          }
        }
      }
      // 한 줄보다 긴 단어는 꺾여도 된다. 줄 수가 둘 이상이면서 한 줄 폭에 들어가는 단어만 위반이다.
      return words.filter((w) => w.lines > 1 && w.width < w.maxWidth).map((w) => w.word);
    });

    expect(broken).toEqual([]);
  });

  for (const width of WIDTHS) {
    test(`${width}px: 한 행의 카드 높이가 같다`, async ({ page }) => {
      await openBlog(page, '/projects', { size: { width, height: 900 } });
      const rows = await page.evaluate((selector) => {
        const byTop = new Map<number, number[]>();
        for (const li of document.querySelectorAll(`${selector} > li`)) {
          const key = Math.round(li.getBoundingClientRect().top);
          const link = li.querySelector('a')!.getBoundingClientRect();
          byTop.set(key, [...(byTop.get(key) ?? []), link.height]);
        }
        return [...byTop.values()];
      }, GRID_SELECTOR);

      for (const heights of rows) {
        expect(
          Math.max(...heights) - Math.min(...heights),
          `행 높이 ${heights}`,
        ).toBeLessThanOrEqual(0.5);
      }
    });
  }
});

test.describe('칩 줄: 가로 스크롤·줄바꿈 없음·44px 터치 (카테고리 칩과 같다)', () => {
  test('320px: 칩은 한 줄로 놓이고 nav가 가로로 스크롤되며 페이지는 넘치지 않는다', async ({
    page,
  }) => {
    await openBlog(page, '/projects', { size: { width: 320, height: 800 } });

    const result = await page.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="기술 스택"]')!;
      const tops = [...nav.querySelectorAll('a')].map((a) =>
        Math.round(a.getBoundingClientRect().top),
      );
      const root = document.documentElement;
      return {
        overflowX: getComputedStyle(nav).overflowX,
        tops,
        navOverflows: nav.scrollWidth > nav.clientWidth,
        pageOverflow: root.scrollWidth - root.clientWidth,
      };
    });

    expect(result.overflowX).toBe('auto');
    expect(new Set(result.tops).size, '모든 칩이 같은 줄').toBe(1);
    expect(result.navOverflows, '320px에서는 칩 줄이 폭보다 길어 스크롤된다').toBe(true);
    expect(result.pageOverflow).toBeLessThanOrEqual(0);
  });

  test('칩의 터치 영역은 44px 이상이다', async ({ page }) => {
    await openBlog(page, '/projects', { size: MOBILE });

    const sizes = await chips(page).evaluateAll((links) =>
      links.map((a) => {
        const after = getComputedStyle(a, '::after');
        return { width: parseFloat(after.width), height: parseFloat(after.height) };
      }),
    );
    for (const size of sizes) {
      expect(size.width).toBeGreaterThanOrEqual(44);
      expect(size.height).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe('접근성 구조', () => {
  test('카드 링크 안에 칩 링크가 섞이지 않고 목록은 "프로젝트" 이름의 목록이다', async ({
    page,
  }) => {
    await openBlog(page, '/projects');

    await expect(page.getByRole('list', { name: '프로젝트' })).toHaveCount(1);
    await expect(grid(page).locator('nav')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  });
});
