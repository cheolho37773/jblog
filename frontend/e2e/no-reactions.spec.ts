import { expect, test, type Page } from '@playwright/test';
import { adminScreens } from './helpers/admin';
import { REVIEW_PAGES } from './helpers/review-pages';

// M5-08 (프론트 §10 E2E M5): 조회수·좋아요는 M6에서 만든다. 그 전에는 화면에 보이지 않고, 기록 요청도 보내지 않는다.
// 픽스처의 글은 조회수·좋아요 값이 0이 아니므로, 화면이 값을 그리기 시작하면 아래 글자 검사에 걸린다.
// M6에서는 기능 스위치를 껐을 때의 시험으로 바꾼다.

// "View All Post" 버튼처럼 동사로 쓴 view는 조회수가 아니므로 복수형이나 숫자가 붙은 것만 잡는다.
const REACTION_TEXT = /조회\s*수|좋아요|\bviews\b|\d\s*view\b|\blikes?\b/i;
const REACTION_REQUEST = /\/(?:views?|likes?|reactions?|stats)(?:[/?]|$)/i;

/** 보이는 글자와 접근성 이름(아이콘만 있는 버튼)을 함께 모은다. */
async function readableText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const labels = [...document.querySelectorAll('[aria-label], [title], img[alt]')].flatMap(
      (element) =>
        ['aria-label', 'title', 'alt'].map((attribute) => element.getAttribute(attribute) ?? ''),
    );
    return [document.body.innerText, ...labels].join('\n');
  });
}

function recordReactionRequests(page: Page): string[] {
  const sent: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (REACTION_REQUEST.test(pathname)) sent.push(`${request.method()} ${pathname}`);
  });
  return sent;
}

test('대조: 조회수·좋아요 글자와 요청을 검사가 잡는다', async ({ page }) => {
  const sent = recordReactionRequests(page);
  await page.goto('/blog');
  await page.evaluate(async () => {
    const button = document.createElement('button');
    button.setAttribute('aria-label', '좋아요');
    document.body.append(button);
    await fetch('/api/posts/dummy/views', { method: 'POST' }).catch(() => undefined);
  });

  expect(await readableText(page)).toMatch(REACTION_TEXT);
  expect(sent).toEqual(['POST /api/posts/dummy/views']);
});

for (const reviewPage of REVIEW_PAGES) {
  test(`공개 ${reviewPage.name}: 조회수·좋아요가 없고 기록 요청을 보내지 않는다`, async ({
    page,
  }) => {
    const sent = recordReactionRequests(page);
    await page.goto(reviewPage.path);
    await page.waitForLoadState('networkidle');

    expect(await readableText(page)).not.toMatch(REACTION_TEXT);
    expect(sent).toEqual([]);
  });
}

for (const screen of adminScreens('rules')) {
  test(`관리자 ${screen.name}: 조회수·좋아요가 없고 통계 요청을 보내지 않는다`, async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const sent = recordReactionRequests(page);
    await screen.open({ page, context, request, baseURL: baseURL! });

    expect(await readableText(page)).not.toMatch(REACTION_TEXT);
    expect(sent).toEqual([]);
  });
}
