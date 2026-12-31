import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ADMIN_SEED_PATH } from './fixtures/server';
import { signIn } from './helpers/admin';
import {
  bottom,
  CONTROL_SIZE,
  openAdminScreen,
  PX,
  rectOf,
  right,
  sizeLabel,
  SIZES,
  type Size,
} from './helpers/admin-table-layout';
import { FIXTURE_API_ORIGIN } from './helpers/post';
import {
  chooseEditorAction,
  editorMenuButton,
  expectEditorStates,
  openSeoFields,
  workRow,
} from './helpers/post-editor';
import { pinTheme, waitForFonts } from './helpers/theme';

// M4-U6 ③ 독립 검증: admin-post-editor-layout이 짧은 고정 글로만 보는 자리를 긴 내용과 실제 브라우저의 포커스로 본다.
// 모양은 테마와 관계없어 Light로만, 폭은 배치가 달라지는 곳만 고른다. prod 프로젝트, 픽스처 API.

const API_POSTS = '/api/admin/posts';
const [DESKTOP, LAPTOP, TABLET, MOBILE, SMALL] = SIZES;
const LONG_WORD = 'abcdefghij'.repeat(20);
const COVER_URL = '/uploads/fixtures/cover-indigo.png';
const LONG_COVER_URL = `${COVER_URL}?${LONG_WORD}`;
const LONG_BODY = [
  `# ${LONG_WORD}`,
  '',
  `한글 문단 ${LONG_WORD}`,
  '',
  `\`${LONG_WORD}\``,
  '',
  '```ts',
  `const long = '${LONG_WORD}';`,
  '```',
  '',
  `| ${Array.from({ length: 12 }, (_, index) => `머리글 칸 ${index}`).join(' | ')} |`,
  `|${' --- |'.repeat(12)}`,
  `| ${Array.from({ length: 12 }, () => '표칸내용').join(' | ')} |`,
  '',
  ...Array.from({ length: 40 }, (_, index) => `문단 ${index}\n`),
  '마지막 문단입니다.',
].join('\n');

interface Seed {
  state: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED';
  withDraft?: boolean;
  contentMd?: string;
}

async function seedPost(request: APIRequestContext, seed: Seed): Promise<number> {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, { data: seed });
  expect(response.status(), '시험 글 만들기').toBe(201);
  return ((await response.json()) as { post: { id: number } }).post.id;
}

/** 상세 응답의 공개본 필드를 바꿔 준다(시험 도구로 정할 수 없는 긴 주소·태그 등). */
async function overridePost(page: Page, id: number, overrides: Record<string, unknown>) {
  await page.route(`**${API_POSTS}/${id}`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const detail = (await response.json()) as { post: Record<string, unknown> };
    await route.fulfill({
      response,
      json: { ...detail, post: { ...detail.post, ...overrides } },
    });
  });
}

const source = (page: Page) => page.locator('.cm-content');
const panel = (page: Page) => page.getByRole('complementary', { name: '발행 설정', exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function openPost(page: Page, id: number, size: Size) {
  await pinTheme(page, 'light');
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.goto(`/admin/posts/${id}`);
  await expect(source(page)).toBeVisible();
  await waitForFonts(page);
}

async function expectNoPageOverflow(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll, '페이지가 가로로 넘치지 않는다').toBeLessThanOrEqual(client);
}

/** 상자 밖으로 나온 요소. 안에서 스크롤되거나 잘리는 상자(코드 블록·표·말줄임) 속은 그 상자까지만 본다. */
async function elementsOutside(container: Locator): Promise<string[]> {
  return container.evaluate((root) => {
    const TOLERANCE = 1.5;
    const limit = root.getBoundingClientRect();
    const clipped = (element: Element) => {
      for (let box = element.parentElement; box && box !== root; box = box.parentElement) {
        if (getComputedStyle(box).overflowX !== 'visible') return true;
      }
      return false;
    };
    return [...root.querySelectorAll('*')]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || clipped(element)) return false;
        return rect.left < limit.left - TOLERANCE || rect.right > limit.right + TOLERANCE;
      })
      .map((element) => `${element.tagName} ${element.textContent?.slice(0, 20)}`);
  });
}

/** 가운데에서 위아래·좌우로 22px 안이 모두 그 요소인가(보이는 크기가 작아도 누르는 영역은 44여야 한다). */
async function smallTouchTargets(scope: Locator): Promise<string[]> {
  const small: string[] = [];
  for (const control of await scope.locator('button:visible, a:visible').all()) {
    await control.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const missed = await control.evaluate((element, size) => {
      const rect = element.getBoundingClientRect();
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      const reach = size / 2 - 1;
      const points = [
        [x - reach, y],
        [x + reach, y],
        [x, y - reach],
        [x, y + reach],
      ] as const;
      const hit = points.every(([px, py]) => element.contains(document.elementFromPoint(px, py)));
      return hit ? null : (element.getAttribute('aria-label') ?? element.textContent);
    }, CONTROL_SIZE);
    if (missed !== null) small.push(missed);
  }
  return small;
}

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

test.describe('긴 내용', () => {
  for (const size of [DESKTOP, LAPTOP, TABLET]) {
    test(`나란히 보기: 긴 단어·코드 줄·표가 각 칸을 넘지 않고, 상자가 본문 끝까지 늘어난다 ${sizeLabel(size)}`, async ({
      page,
      request,
    }) => {
      const id = await seedPost(request, { state: 'DRAFT', contentMd: LONG_BODY });
      await openPost(page, id, size);

      await page.getByRole('tab', { name: '나란히', exact: true }).click();
      const prose = page.locator('.prose-jblog');
      await expect(prose).toContainText('마지막 문단입니다.');

      await expectNoPageOverflow(page);
      expect(await elementsOutside(page.locator('.cm-editor')), '입력 칸 밖').toEqual([]);
      const pane = prose.locator('xpath=ancestor::div[contains(@class, "border-l")][1]');
      expect(await elementsOutside(pane), '미리보기 칸 밖').toEqual([]);
      const editor = await rectOf(page.locator('.cm-editor'));
      const preview = await rectOf(pane);
      expect(right(editor), '두 칸이 겹치지 않는다').toBeLessThanOrEqual(preview.x + PX);
      const innerScroll = await page.locator('.cm-scroller').evaluate((element) => ({
        across: element.scrollWidth - element.clientWidth,
        down: element.scrollHeight - element.clientHeight,
      }));
      expect(innerScroll.across, '긴 줄은 칸 안에서 줄이 바뀐다').toBeLessThanOrEqual(1);
      expect(innerScroll.down, '본문이 칸 안에서 따로 스크롤되지 않는다').toBeLessThanOrEqual(1);
      expect(bottom(await rectOf(prose)), '미리보기 끝이 칸 안').toBeLessThanOrEqual(
        bottom(preview) + PX,
      );
      // 두 칸은 같은 높이라 짧은 쪽의 빈 아래쪽도 입력칸이다.
      expect(Math.abs(bottom(editor) - bottom(preview)), '두 칸 높이').toBeLessThanOrEqual(PX);
      const EDGE = 12;
      await page.locator('.cm-editor').evaluate((element) => element.scrollIntoView(false));
      const shown = await rectOf(page.locator('.cm-editor'));
      await page.mouse.click(shown.x + shown.width / 2, bottom(shown) - EDGE);
      await expect(source(page)).toBeFocused();
    });
  }

  for (const size of [LAPTOP, MOBILE, SMALL]) {
    test(`긴 제목·태그·주소·커버 주소·SEO 값이 카드와 화면을 넘지 않고 버튼은 44로 눌린다 ${sizeLabel(size)}`, async ({
      page,
      request,
    }) => {
      const id = await seedPost(request, { state: 'SCHEDULED' });
      await overridePost(page, id, {
        title: LONG_WORD,
        slug: LONG_WORD,
        excerpt: LONG_WORD,
        coverImageUrl: LONG_COVER_URL,
        tags: [
          { name: LONG_WORD, slug: 'long' },
          { name: '짧은태그', slug: 'short' },
        ],
        seoTitle: LONG_WORD,
        seoDescription: LONG_WORD,
      });
      await openPost(page, id, size);
      await openSeoFields(page);

      await expect(panel(page).getByText(`/blog/${LONG_WORD}`)).toBeVisible();
      await expectNoPageOverflow(page);
      const cards = panel(page).locator(':scope > *');
      await expect(cards).toHaveCount(3);
      for (const card of await cards.all()) {
        expect(await elementsOutside(card), '카드 밖으로 나온 요소').toEqual([]);
      }
      expect(await elementsOutside(workRow(page)), '작업 줄 밖').toEqual([]);
      expect(await smallTouchTargets(panel(page)), '카드의 누르는 영역').toEqual([]);
      expect(await smallTouchTargets(workRow(page)), '작업 줄의 누르는 영역').toEqual([]);

      // 긴 태그도 삭제 버튼을 누를 수 있다.
      await button(page, `${LONG_WORD} 태그 삭제`).click();
      await expect(button(page, `${LONG_WORD} 태그 삭제`)).toHaveCount(0);
      await expect(button(page, '짧은태그 태그 삭제')).toBeVisible();
    });
  }
});

test.describe('프로젝트 편집 화면의 이미지 배치 패널 (규약 10)', () => {
  for (const size of [LAPTOP, SMALL]) {
    test(`상자나 다른 칸에 가려지지 않고 [적용]이 본문에 들어간다 ${sizeLabel(size)}`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await openAdminScreen(
        'project-editor',
        { page, context, request, baseURL: baseURL! },
        { size, theme: 'light' },
      );
      const trigger = button(page, '이미지 배치');
      await trigger.click();
      const layout = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"]`);
      await layout.evaluate((element) => element.scrollIntoView({ block: 'center' }));

      const rect = await rectOf(layout);
      expect(rect.x, '왼쪽이 화면 안').toBeGreaterThanOrEqual(0);
      expect(right(rect), '오른쪽이 화면 안').toBeLessThanOrEqual(size.width);
      // 상자가 넘침을 숨기면 브라우저가 상자를 옆으로 밀어 패널은 보여도 도구 모음이 잘린다. 그래서 상자 자체를 본다.
      const clippedBy = await layout.evaluate((element) => {
        const panelRect = element.getBoundingClientRect();
        const clipping: string[] = [];
        for (let box = element.parentElement; box && box.id !== 'main'; box = box.parentElement) {
          const { left, right: end } = box.getBoundingClientRect();
          const sticksOut = panelRect.left < left || panelRect.right > end;
          const hides = getComputedStyle(box).overflowX !== 'visible';
          if (hides && (sticksOut || box.scrollLeft !== 0)) clipping.push(box.className);
        }
        return clipping;
      });
      expect(clippedBy, '패널을 자르는 상자').toEqual([]);
      const covered = await layout.evaluate((element) =>
        [...element.querySelectorAll('input, button')].filter((control) => {
          const { x, y, width, height } = control.getBoundingClientRect();
          return !element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        }),
      );
      expect(covered, '가려진 선택지·버튼').toEqual([]);
      await layout.getByRole('button', { name: '적용', exact: true }).click();
      await expect(source(page)).toContainText('{width=50%');
    });
  }
});

test.describe('사라지거나 꺼지는 버튼 뒤의 포커스', () => {
  test('작업본 폐기를 실행하면 ⋯ 버튼으로 돌아온다', async ({ page, request }) => {
    const id = await seedPost(request, { state: 'PUBLISHED', withDraft: true });
    await openPost(page, id, DESKTOP);

    await chooseEditorAction(page, '작업본 폐기');
    await page.getByRole('dialog').getByRole('button', { name: '확인', exact: true }).click();

    await expectEditorStates(page, ['발행']);
    await expect(editorMenuButton(page)).toBeFocused();
  });

  test('비공개로 바꿔 ⋯ 버튼이 사라져도 바로 이어서 입력하고 저장할 수 있다', async ({
    page,
    request,
  }) => {
    const id = await seedPost(request, { state: 'PUBLISHED' });
    await openPost(page, id, DESKTOP);

    await chooseEditorAction(page, '비공개로 전환');
    await page.getByRole('dialog').getByRole('button', { name: '확인', exact: true }).click();

    await expectEditorStates(page, ['초안']);
    await expect(editorMenuButton(page)).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await source(page).click();
    await page.keyboard.insertText('U6-AFTER-UNPUBLISH');
    const saved = page.waitForResponse(
      (response) => response.request().method() === 'PATCH' && response.url().endsWith(`/${id}`),
    );
    await page.keyboard.press('ControlOrMeta+s');
    expect((await saved).status()).toBe(200);
  });

  test('커버 [지우기]를 키보드로 누르면 [이미지 선택]으로 간다', async ({ page, request }) => {
    const id = await seedPost(request, { state: 'DRAFT' });
    await overridePost(page, id, { coverImageUrl: COVER_URL });
    await openPost(page, id, DESKTOP);

    await button(page, '커버 지우기').focus();
    await page.keyboard.press('Enter');

    await expect(button(page, '커버 지우기')).toHaveCount(0);
    await expect(button(page, '이미지 선택')).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('Featured 요청이 실패하면 스위치가 원래 값으로 돌아오고 포커스도 돌아온다', async ({
    page,
    request,
  }) => {
    const id = await seedPost(request, { state: 'PUBLISHED' });
    await page.route(`**${API_POSTS}/${id}/featured`, async (route) => {
      // 비활성 상태를 거치도록 응답을 잠깐 늦춘다.
      await new Promise((resolve) => setTimeout(resolve, 300));
      await route.fulfill({ status: 500, json: { statusCode: 500, code: 'INTERNAL_ERROR' } });
    });
    await openPost(page, id, DESKTOP);
    const featured = page.getByRole('switch', { name: 'Featured', exact: true });

    await featured.focus();
    await page.keyboard.press('Space');

    await expect(featured).toBeDisabled();
    await expect(featured).toHaveAttribute('aria-checked', 'true');
    await expect(featured).toBeEnabled();
    await expect(featured).toHaveAttribute('aria-checked', 'false');
    await expect(featured).toBeFocused();
    await expect(page.getByRole('alert').filter({ hasText: '서버 오류로' })).toBeVisible();
  });
});
