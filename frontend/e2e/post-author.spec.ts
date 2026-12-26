import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  FIXTURE_PROFILE,
  NO_HEADINGS_SLUG,
  OLD_SLUG,
  OLD_SLUG_TARGET,
  PROJECT_FULL_SLUG,
} from './fixtures/server';
import { DESKTOP, MOBILE, openBlog } from './helpers/blog';
import {
  FULL_SLUG,
  OLDEST_SLUG,
  TOLERANCE,
  articleRoot,
  boxOf,
  openPost,
  postBody,
  postNav,
  relatedSection,
  tagNav,
  viewportWidth,
} from './helpers/post';
import {
  MOD,
  SENTINEL,
  dragAcross,
  grantClipboard,
  primeClipboard,
  readClipboard,
  recordEvents,
  selectionText,
  toast,
} from './helpers/protection';
import { pinTheme } from './helpers/theme';

// M4-07b ① 필수 검증(성공·거부·회귀): 글 상세 하단의 작성자 소개. 실제 빌드(prod) + 픽스처 서버 기준이다.
// 위치·간격은 요소 사각형 기준 ±1px(UI §7.3, 지시서 동작 규약 6~9). 프로필 없음(404)·조회 실패일 때 생략은
// 풀스택 E2E(about.spec ①)와 글 상세 page 단위 테스트가 맡는다(픽스처 서버는 프로필을 항상 돌려준다).
// 글꼴 폭에 기대지 않고 계산값(좌표·스타일)으로 단언한다.

const profile = FIXTURE_PROFILE;
const SOCIAL_NAMES = ['GitHub', 'X', 'LinkedIn', 'YouTube', '웹사이트'].map(
  (name) => `${name} (새 탭)`,
);
const COLUMN_WIDTH: Record<number, number> = { 1440: 800, 1024: 800, 768: 720, 375: 343 };
const ARTICLE_GAP = 32;
const MISSING_SLUG = 'this-post-does-not-exist';

const near = (actual: number, expected: number, label = '') =>
  expect(Math.abs(actual - expected), `${label} ${actual} vs ${expected}`).toBeLessThanOrEqual(
    TOLERANCE,
  );

const author = (page: Page) => page.getByTestId('author-info');
const authorName = (page: Page) => author(page).getByRole('heading', { level: 2 });
const bio = (page: Page) => author(page).locator('p');
const authorSocial = (page: Page) => author(page).getByRole('list', { name: '소셜 링크' });

/** 대상을 화면 안으로 스크롤하고 뷰포트 안에 있음을 확인한 뒤 끈다. 화면 밖이면 선택이 비어 헛통과한다. */
async function dragInView(page: Page, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  await expect(target).toBeInViewport();
  await dragAcross(page, target);
}

test.describe('위치: 태그 → 작성자 소개 → 이전/다음 → 관련 글 (규약 6)', () => {
  for (const size of [DESKTOP, MOBILE]) {
    test(`${size.width}px 모든 요소가 있는 글: 본문 → 태그 → 작성자 소개 → 이전/다음 → 관련 글, 간격 32`, async ({
      page,
    }) => {
      await openPost(page, FULL_SLUG, { size });
      const [body, tags, box, nav, related] = await Promise.all([
        boxOf(postBody(page)),
        boxOf(tagNav(page)),
        boxOf(author(page)),
        boxOf(postNav(page)),
        boxOf(relatedSection(page)),
      ]);

      near(tags.top - body.bottom, ARTICLE_GAP, '본문 → 태그');
      near(box.top - tags.bottom, ARTICLE_GAP, '태그 → 작성자 소개');
      near(nav.top - box.bottom, ARTICLE_GAP, '작성자 소개 → 이전/다음');
      near(related.top - nav.bottom, ARTICLE_GAP, '이전/다음 → 관련 글');
    });
  }

  test('작성자 소개는 글(article) 안에 하나뿐이고 DOM 순서도 태그 다음, 이전/다음 앞이다', async ({
    page,
  }) => {
    await openPost(page, FULL_SLUG);

    await expect(page.getByTestId('author-info')).toHaveCount(1);
    await expect(articleRoot(page).getByTestId('author-info')).toHaveCount(1);
    const order = await articleRoot(page).evaluate((root) => {
      const index = (selector: string) =>
        Array.from(root.children).findIndex(
          (child) => child.matches(selector) || child.querySelector(selector),
        );
      return {
        tags: index('nav[aria-label="태그"]'),
        author: index('[data-testid="author-info"]'),
        nav: index('nav[aria-label="이전·다음 글"]'),
        related: index('[data-testid="related-posts"]'),
      };
    });
    expect(order.tags).toBeGreaterThan(-1);
    expect(order.author).toBeGreaterThan(order.tags);
    expect(order.nav).toBeGreaterThan(order.author);
    expect(order.related).toBeGreaterThan(order.nav);
  });

  test('태그가 없는 글도 본문 다음, 이전/다음 앞에 있다(간격 32)', async ({ page }) => {
    await openPost(page, OLDEST_SLUG, { size: DESKTOP });
    await expect(tagNav(page)).toHaveCount(0);

    const [body, box, nav] = await Promise.all([
      boxOf(postBody(page)),
      boxOf(author(page)),
      boxOf(postNav(page)),
    ]);
    near(box.top - body.bottom, ARTICLE_GAP, '본문 → 작성자 소개');
    near(nav.top - box.bottom, ARTICLE_GAP, '작성자 소개 → 이전/다음');
  });

  test('태그·이전/다음·관련 글이 모두 없는 글은 본문 바로 아래 32에 작성자 소개가 마지막 블록으로 온다', async ({
    page,
  }) => {
    await openPost(page, NO_HEADINGS_SLUG, { size: DESKTOP });
    await expect(tagNav(page)).toHaveCount(0);
    await expect(postNav(page)).toHaveCount(0);
    await expect(relatedSection(page)).toHaveCount(0);

    const [body, box, article] = await Promise.all([
      boxOf(postBody(page)),
      boxOf(author(page)),
      boxOf(articleRoot(page)),
    ]);
    near(box.top - body.bottom, ARTICLE_GAP, '본문 → 작성자 소개');
    near(article.bottom, box.bottom, '작성자 소개가 글의 마지막 블록');
  });

  test('이전 slug로 들어가 308로 옮겨 간 글에도 작성자 소개가 있다 (이동은 그대로)', async ({
    page,
    request,
  }) => {
    const moved = await request.get(`/blog/${OLD_SLUG}`, { maxRedirects: 0 });
    expect(moved.status()).toBe(308);

    await openBlog(page, `/blog/${OLD_SLUG}`, { size: DESKTOP });
    await expect(page).toHaveURL(new RegExp(`/blog/${OLD_SLUG_TARGET}$`));
    await expect(author(page)).toHaveCount(1);
  });

  test('없는 글은 404이고 작성자 소개는 없다(Footer는 있다)', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const response = await page.goto(`/blog/${MISSING_SLUG}`);

    expect(response?.status()).toBe(404);
    await expect(author(page)).toHaveCount(0);
    await expect(
      page.getByRole('contentinfo').getByRole('heading', { name: 'About' }),
    ).toBeVisible();
  });

  test('글 상세 밖에는 작성자 소개를 더하지 않는다(홈·목록·검색·프로젝트 상세)', async ({
    page,
  }) => {
    for (const path of [
      '/',
      '/blog',
      `/search?q=${encodeURIComponent('캐시')}`,
      `/projects/${PROJECT_FULL_SLUG}`,
    ]) {
      await openBlog(page, path, { size: DESKTOP });
      await expect(author(page), path).toHaveCount(0);
    }
  });
});

test.describe('폭과 모양: 본문 열과 같은 최대 800 (규약 7, UI §6.6)', () => {
  for (const [width, expected] of Object.entries(COLUMN_WIDTH)) {
    test(`${width}px: 폭 ${expected}이고 본문 열과 같은 가운데 위치다`, async ({ page }) => {
      await openPost(page, FULL_SLUG, { size: { width: Number(width), height: 900 } });
      const [box, body, viewport] = await Promise.all([
        boxOf(author(page)),
        boxOf(postBody(page)),
        viewportWidth(page),
      ]);

      near(box.width, expected, '작성자 소개 폭');
      near(box.left, (viewport - expected) / 2, '왼쪽 위치');
      near(box.left, body.left, '본문 열과 같은 왼쪽');
      near(box.width, body.width, '본문 열과 같은 폭');
    });
  }

  test('배경 bg-subtle · 둥근 모서리 12 · padding 48(375px은 24)', async ({ page }) => {
    await pinTheme(page, 'light');
    for (const [size, padding] of [
      [DESKTOP, '48px'],
      [MOBILE, '24px'],
    ] as const) {
      await openPost(page, FULL_SLUG, { size });
      const style = await author(page).evaluate((element) => {
        const s = getComputedStyle(element);
        return {
          background: s.backgroundColor,
          radius: s.borderTopLeftRadius,
          paddingTop: s.paddingTop,
          paddingLeft: s.paddingLeft,
        };
      });

      expect(style).toEqual({
        background: 'rgb(246, 246, 247)',
        radius: '12px',
        paddingTop: padding,
        paddingLeft: padding,
      });
    }
  });

  test('이름 · 직함 · 소개문 · 소셜 5개가 프로필 값 그대로 있다', async ({ page }) => {
    await openPost(page, FULL_SLUG);

    await expect(authorName(page)).toHaveText(profile.name);
    await expect(author(page).getByText(profile.title, { exact: true })).toBeVisible();
    await expect(bio(page)).toHaveText(profile.bio);
    await expect(authorSocial(page).getByRole('link')).toHaveCount(5);
    for (const [index, name] of SOCIAL_NAMES.entries()) {
      await expect(authorSocial(page).getByRole('link').nth(index)).toHaveAccessibleName(name);
    }
    const whiteSpace = await bio(page).evaluate((element) => getComputedStyle(element).whiteSpace);
    expect(whiteSpace).toBe('pre-line');
  });
});

test.describe('제목 단계 (규약 7)', () => {
  test('페이지 h1은 글 제목 하나이고 작성자 이름은 h2다', async ({ page }) => {
    await openPost(page, FULL_SLUG);

    await expect(page.locator('h1')).toHaveCount(1);
    await expect(author(page).getByRole('heading', { level: 1 })).toHaveCount(0);
    await expect(author(page).getByRole('heading')).toHaveCount(1);
    await expect(authorName(page)).toHaveText(profile.name);
  });

  test('글 안의 h2는 작성자 이름 → 관련 글 순서이고 단계를 건너뛰지 않는다', async ({ page }) => {
    await openPost(page, FULL_SLUG);

    const levels = await articleRoot(page).evaluate((root) =>
      Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6'))
        .filter((heading) => !heading.closest('[data-testid="post-body"]'))
        .map((heading) => ({ level: Number(heading.tagName.slice(1)), text: heading.textContent })),
    );
    const outsideBody = levels.map((heading) => heading.level);
    for (let index = 1; index < outsideBody.length; index += 1) {
      expect(outsideBody[index]! - outsideBody[index - 1]!, `제목 ${index}`).toBeLessThanOrEqual(1);
    }
    const h2Texts = levels.filter((heading) => heading.level === 2).map((heading) => heading.text);
    expect(h2Texts.slice(0, 2)).toEqual([profile.name, '관련 글']);
  });
});

test.describe('복사 규칙: 작성자 소개문은 보호, 소셜만 선택 가능 (규약 9)', () => {
  test('이름·소개문을 드래그해도 선택이 비어 있다', async ({ page }) => {
    await grantClipboard(page);
    await openPost(page, FULL_SLUG);
    await recordEvents(page);

    await dragInView(page, bio(page));
    expect(await selectionText(page)).toBe('');
    await dragInView(page, authorName(page));
    expect(await selectionText(page)).toBe('');
  });

  test('소개문을 선택하고 Cmd/Ctrl+C를 눌러도 복사되지 않고 안내 토스트가 뜬다', async ({
    page,
  }) => {
    await grantClipboard(page);
    await openPost(page, FULL_SLUG);
    await recordEvents(page);
    await primeClipboard(page);

    await bio(page).scrollIntoViewIfNeeded();
    await bio(page).evaluate((element) => window.getSelection()?.selectAllChildren(element));
    await page.keyboard.press(`${MOD}+c`);

    await expect(toast(page)).toHaveCount(1);
    expect(await readClipboard(page)).toBe(SENTINEL);
  });

  test('user-select: 소셜 링크는 text, 이름·직함·소개문은 none이다', async ({ page }) => {
    await openPost(page, FULL_SLUG);
    const userSelect = (locator: Locator) =>
      locator.evaluate((element) => getComputedStyle(element).userSelect);

    expect(await userSelect(authorSocial(page).getByRole('link').first())).toBe('text');
    expect(await userSelect(authorName(page))).toBe('none');
    expect(await userSelect(author(page).getByText(profile.title, { exact: true }))).toBe('none');
    expect(await userSelect(bio(page))).toBe('none');
    await expect(
      authorSocial(page)
        .first()
        .locator('xpath=ancestor-or-self::*[contains(@class,"allow-select")]'),
    ).toHaveCount(1);
    await expect(
      bio(page).locator('xpath=ancestor-or-self::*[contains(@class,"allow-select")]'),
    ).toHaveCount(0);
  });
});

test.describe('자바스크립트를 꺼도 보인다 (규약 10)', () => {
  test('글 상세 하단에 작성자 소개가 서버 렌더로 들어 있다', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      await page.setViewportSize(DESKTOP);
      const response = await page.goto(`/blog/${FULL_SLUG}`);
      expect(response?.status()).toBe(200);

      await expect(author(page)).toHaveCount(1);
      await expect(authorName(page)).toHaveText(profile.name);
      await expect(bio(page)).toHaveText(profile.bio);
      await expect(authorSocial(page).getByRole('link')).toHaveCount(5);
    } finally {
      await context.close();
    }
  });
});
