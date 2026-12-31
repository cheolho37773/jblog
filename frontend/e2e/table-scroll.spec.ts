import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import {
  ADMIN_SEED_PATH,
  AFTER_TABLE_TEXT,
  NARROW_TABLE_HEADING,
  NARROW_TABLE_MD,
  PARAGRAPH_WRAP_TEXT,
  TABLE_EDGE_SLUG,
  TABLE_ARTICLE_SLUG,
  TABLE_PROJECT_SLUG,
  WIDE_TABLE_HEADING,
  WIDE_TABLE_MD,
} from './fixtures/server';
import { blockingViolations, openBlog } from './helpers/blog';
import { FIXTURE_API_ORIGIN, boxOf, expectNoHorizontalScroll, postBody } from './helpers/post';
import { wordsBrokenDespiteFitting } from './helpers/word-wrap';
import { THEMES, type Theme } from './helpers/theme';

// FIX-266 ① 재현 테스트: 본문의 표가 본문 열보다 넓어도 페이지는 넘치지 않고, 표를 감싼 상자 안에서만 가로로 스크롤한다.
// 실제 빌드(prod) + 픽스처 서버 기준이다. 새 픽스처 글·프로젝트(slug로만 열림)만 쓰므로 목록·시각 회귀에 영향이 없다.
// 수정 전 기대 실패: 375·390에서 페이지 가로 넘침, `.table-scroll` 상자 없음.
// 간격 기준(UI §7.3): 문단·블록 사이 32, 헤딩 뒤 16.

const WIDTHS = [375, 390, 768, 1440] as const;
const HEIGHT = 900;
const TOLERANCE_PX = 1;
const BLOCK_GAP_PX = 32;
const HEADING_GAP_PX = 16;
const KEY_SCROLL_MIN_PX = 10; // 화살표 한 번에 이 이상 움직이면 키보드 스크롤로 본다
const BOX = '.table-scroll';

const near = (actual: number, expected: number, message = '') =>
  expect(Math.abs(actual - expected), `${message} ${actual} vs ${expected}`).toBeLessThanOrEqual(
    TOLERANCE_PX,
  );

const open = (page: Page, path: string, view: { width: number; theme?: Theme }) =>
  openBlog(page, path, { size: { width: view.width, height: HEIGHT }, theme: view.theme });

const POSTS = `/blog/${TABLE_ARTICLE_SLUG}`;
const PROJECT = `/projects/${TABLE_PROJECT_SLUG}`;

const projectBody = (page: Page) => page.getByTestId('project-body');
const wideBox = (body: Locator) => body.locator(BOX).first();
const narrowBox = (body: Locator) => body.locator(BOX).nth(1);
const headingOf = (body: Locator, name: string) => body.getByRole('heading', { name });

const metrics = (box: Locator) =>
  box.evaluate((el) => ({ client: el.clientWidth, scroll: el.scrollWidth, left: el.scrollLeft }));

/** 상단 바(header)가 화면 폭 안에 있다 — 페이지가 옆으로 밀리면 어긋난다. */
async function expectNavbarFitsViewport(page: Page) {
  const viewport = await page.evaluate(() => document.documentElement.clientWidth);
  const header = await boxOf(page.getByRole('banner').first());
  near(header.left, 0, '상단 바 left');
  expect(header.right, '상단 바 right').toBeLessThanOrEqual(viewport + TOLERANCE_PX);
  expect(header.width, '상단 바 폭').toBeLessThanOrEqual(viewport + TOLERANCE_PX);
}

async function expectWideBoxScrollsInside(page: Page, body: Locator) {
  const box = wideBox(body);
  await expect(box, '넓은 표의 .table-scroll 상자').toHaveCount(1);
  await expect(box).toHaveAttribute('role', 'group');
  await expect(box).toHaveAttribute('aria-label', '표');
  await expect(box).toHaveAttribute('tabindex', '0');

  const viewport = await page.evaluate(() => document.documentElement.clientWidth);
  const rect = await boxOf(box);
  expect(rect.right, '상자가 화면 밖으로 나가지 않는다').toBeLessThanOrEqual(
    viewport + TOLERANCE_PX,
  );
  const before = await metrics(box);
  expect(before.scroll, '표가 상자보다 넓어 상자 안에서 스크롤된다').toBeGreaterThan(before.client);

  await box.evaluate((el) => (el.scrollLeft = 120));
  expect((await metrics(box)).left, '상자의 scrollLeft가 움직인다').toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollX), '페이지는 옆으로 가지 않는다').toBe(0);
  await expectNoHorizontalScroll(page);
}

async function expectKeyboardScroll(box: Locator) {
  await box.evaluate((el) => (el.scrollLeft = 0));
  await box.focus();
  await expect(box).toBeFocused();
  await box.page().keyboard.press('ArrowRight');
  await expect
    .poll(async () => (await metrics(box)).left, '화살표(→)로 상자가 스크롤된다')
    .toBeGreaterThan(KEY_SCROLL_MIN_PX);
}

test.describe('글 상세: 넓은 표 (규약 1·3)', () => {
  for (const width of WIDTHS) {
    test(`${width}px: 페이지 가로 넘침이 없고 상단 바가 화면 폭에 맞고 상자 안에서만 스크롤된다`, async ({
      page,
    }) => {
      await open(page, POSTS, { width });

      await expectNoHorizontalScroll(page);
      await expectNavbarFitsViewport(page);
      await expectWideBoxScrollsInside(page, postBody(page));
    });
  }

  for (const width of [375, 1440]) {
    test(`${width}px: 키보드로 상자에 포커스하고 화살표로 스크롤할 수 있다`, async ({ page }) => {
      await open(page, POSTS, { width });

      await expectKeyboardScroll(wideBox(postBody(page)));
      await expectNoHorizontalScroll(page);
    });
  }

  test('표의 table 의미가 남는다: 상자 안 table·헤더 칸 4개', async ({ page }) => {
    await open(page, POSTS, { width: 390 });

    const table = wideBox(postBody(page)).locator('> table');
    await expect(table).toHaveCount(1);
    await expect(table.locator('thead th')).toHaveCount(4);
    expect(await table.evaluate((el) => getComputedStyle(el).display)).toBe('table');
  });
});

test.describe('글 상세: 폭에 맞는 좁은 표는 그대로다 (규약 2)', () => {
  for (const width of WIDTHS) {
    test(`${width}px: 상자가 스크롤되지 않고 본문 폭 그대로이며 위아래 간격 32·헤딩 뒤 16이 유지된다`, async ({
      page,
    }) => {
      await open(page, POSTS, { width });
      const body = postBody(page);
      const box = narrowBox(body);
      await expect(box, '좁은 표의 .table-scroll 상자').toHaveCount(1);

      const sizes = await metrics(box);
      expect(sizes.scroll, '좁은 표는 스크롤이 없다').toBeLessThanOrEqual(
        sizes.client + TOLERANCE_PX,
      );
      const [bodyRect, boxRect, tableRect] = await Promise.all([
        boxOf(body),
        boxOf(box),
        boxOf(box.locator('> table')),
      ]);
      near(boxRect.width, bodyRect.width, '상자 폭 = 본문 폭');
      near(tableRect.width, boxRect.width, '표 폭 = 상자 폭(100%)');

      const heading = await boxOf(headingOf(body, NARROW_TABLE_HEADING));
      const wideHeading = await boxOf(headingOf(body, WIDE_TABLE_HEADING));
      const previous = await boxOf(wideBox(body));
      const after = await boxOf(body.getByText(AFTER_TABLE_TEXT));
      near(boxRect.top - heading.bottom, HEADING_GAP_PX, '헤딩 뒤 간격');
      near(heading.top - previous.bottom, BLOCK_GAP_PX, '앞 블록과의 간격');
      near(after.top - boxRect.bottom, BLOCK_GAP_PX, '표 뒤 간격');
      const wideBoxTop = (await boxOf(wideBox(body))).top;
      near(wideBoxTop - wideHeading.bottom, HEADING_GAP_PX, '넓은 표의 헤딩 뒤 간격');
    });
  }
});

test.describe('프로젝트 상세: 넓은 표 (규약 4)', () => {
  for (const width of WIDTHS) {
    test(`${width}px: 페이지 가로 넘침이 없고 상단 바가 화면 폭에 맞고 상자 안에서만 스크롤된다`, async ({
      page,
    }) => {
      await open(page, PROJECT, { width });

      await expectNoHorizontalScroll(page);
      await expectNavbarFitsViewport(page);
      await expectWideBoxScrollsInside(page, projectBody(page));
    });
  }

  test('390px: 키보드로 상자에 포커스하고 화살표로 스크롤할 수 있다', async ({ page }) => {
    await open(page, PROJECT, { width: 390 });

    await expectKeyboardScroll(wideBox(projectBody(page)));
  });
});

test.describe('접근성: 표 상자 (axe serious·critical 0)', () => {
  for (const theme of THEMES) {
    for (const [name, path] of [
      ['글 상세', POSTS],
      ['프로젝트 상세', PROJECT],
    ] as const) {
      test(`${name} ${theme}: 390px에서 위반이 없다`, async ({ page }) => {
        await open(page, path, { width: 390, theme });

        expect(await blockingViolations(page)).toEqual([]);
      });
    }
  }
});

test.describe('관리자 미리보기: 같은 렌더러 (규약 4)', () => {
  async function signIn(context: BrowserContext, baseURL: string) {
    const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
    await context.addCookies([
      { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
    ]);
  }

  test('Preview 탭: 넓은 표는 상자 안에서만 스크롤되고 페이지는 넘치지 않는다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await signIn(context, baseURL!);
    const seeded = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
      data: { state: 'DRAFT', withDraft: false },
    });
    expect(seeded.status(), '시험 글 만들기').toBe(201);
    const { post } = (await seeded.json()) as { post: { id: number } };
    await page.setViewportSize({ width: 390, height: HEIGHT });
    await page.goto(`/admin/posts/${post.id}`);
    const editor = page.locator('.cm-content');
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.insertText(`\n\n${WIDE_TABLE_MD}\n\n${NARROW_TABLE_MD}\n\n`);
    await page.getByRole('tab', { name: '미리보기', exact: true }).click();

    const prose = page.locator('.prose-jblog').first();
    await expect(prose.locator(BOX)).toHaveCount(2);
    await expectWideBoxScrollsInside(page, prose);
  });
});

// FIX-266 ③ 규약 6: 표 칸의 한글은 단어(띄어쓰기) 단위로 줄을 바꾼다. 문단은 그대로(단어 중간에서 나뉠 수 있다).
const EDGE = `/blog/${TABLE_EDGE_SLUG}`;
const EDGE_WIDTHS = [375, 390] as const;

test.describe('표 칸 줄바꿈: 단어 단위 (규약 6)', () => {
  for (const width of EDGE_WIDTHS) {
    test(`${width}px: 표 칸의 한글 단어는 한 줄에 들어가는데 중간에서 나뉘지 않는다`, async ({
      page,
    }) => {
      await open(page, EDGE, { width });
      const korean = postBody(page).locator('table').first();
      const multiLine = await korean.locator('td').evaluateAll(
        (cells) =>
          cells.filter((cell) => {
            const range = document.createRange();
            range.selectNodeContents(cell);
            return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
          }).length,
      );
      expect(multiLine, '여러 줄로 줄바꿈되는 칸이 있어야 의미 있는 검사다').toBeGreaterThan(0);

      expect(await wordsBrokenDespiteFitting(korean.locator('th, td'))).toEqual([]);
      expect(
        await korean
          .locator('td')
          .first()
          .evaluate((el) => getComputedStyle(el).wordBreak),
      ).toBe('keep-all');
    });
  }

  test('375px: 표 밖 문단의 줄바꿈 방식은 그대로다(keep-all이 아니다)', async ({ page }) => {
    await open(page, EDGE, { width: 375 });

    const paragraph = postBody(page).locator('p', { hasText: PARAGRAPH_WRAP_TEXT.trim() }).first();
    expect(await paragraph.evaluate((el) => getComputedStyle(el).wordBreak)).not.toBe('keep-all');
  });
});

test.describe('넘침 경계: 긴 URL·긴 코드·이미지·중첩 표', () => {
  for (const width of WIDTHS) {
    test(`${width}px: 표 안 긴 URL·이미지와 목록·인용문·콜아웃 안의 넓은 표도 페이지를 넘치게 하지 않는다`, async ({
      page,
    }) => {
      await open(page, EDGE, { width });

      await expectNoHorizontalScroll(page);
      await expectNavbarFitsViewport(page);
      const boxes = postBody(page).locator(BOX);
      await expect(boxes).toHaveCount(6);
      const viewport = await page.evaluate(() => document.documentElement.clientWidth);
      for (const rect of await boxes.evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().right),
      )) {
        expect(rect).toBeLessThanOrEqual(viewport + TOLERANCE_PX);
      }
    });
  }

  test('390px: 목록·인용문·콜아웃 안의 넓은 표 상자는 안에서 스크롤된다', async ({ page }) => {
    await open(page, EDGE, { width: 390 });

    for (const selector of ['li', 'blockquote']) {
      const box = postBody(page).locator(`${selector} ${BOX}`).first();
      const sizes = await metrics(box);
      expect(sizes.scroll, `${selector} 안의 표`).toBeGreaterThan(sizes.client);
    }
  });
});

test.describe('포커스 표시', () => {
  test('상자에 키보드 포커스하면 윤곽선이 보인다', async ({ page }) => {
    await open(page, POSTS, { width: 390 });
    const box = wideBox(postBody(page));

    await page.keyboard.press('Tab');
    await box.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(box).toBeFocused();
    const outline = await box.evaluate((el) => {
      const style = getComputedStyle(el);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
    });
    expect(outline.style, '포커스 윤곽선 스타일').not.toBe('none');
    expect(outline.width, '포커스 윤곽선 두께').toBeGreaterThan(0);
  });
});
