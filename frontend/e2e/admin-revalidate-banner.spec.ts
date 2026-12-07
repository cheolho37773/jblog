import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page, type Request } from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { ADMIN_REVALIDATE_EVENTS_PATH, ADMIN_REVALIDATE_SEED_PATH } from './fixtures/server';
import { FIXTURE_API_ORIGIN } from './helpers/post';

// M3-12b3 ① 선작성: 관리자 캐시 갱신 실패 배너·재시도 (prod 프로젝트, 픽스처 API, 프록시 주소).
// 픽스처 API 흉내(e2e/fixtures/server.ts): GET /api/admin/revalidate/events(status=FAILED·page·size), POST .../{id}/retry(204/404/500).
//   시험 도구 POST /__fixture/admin-revalidate `{ sid, count, retry? }`, GET ?sid=(재시도 요청 기록), DELETE ?sid=(정리).
// 격리: 실패 이벤트는 로그인 쿠키(jb_at)의 sid 클레임별로 따로 보관한다. 이 파일은 테스트마다 새 sid로 로그인하고
//   그 sid에만 이벤트를 넣으므로, 같은 서버 메모리를 쓰는 다른 관리자 E2E(각자 다른 sid)의 화면에는 배너가 뜨지 않는다.
//   테스트가 끝나면 afterEach에서 자기 sid의 이벤트를 지운다. 이 파일은 serial로 돌지 않아도 서로 간섭하지 않는다.
// 단언은 배너 영역(role="status"에 "캐시 갱신 실패" 문구)·[재시도] 버튼·alert로 한정한다.

const POSTS_UI_PATH = '/admin/posts';
const BLOCKING_IMPACTS = ['serious', 'critical'];
const NARROW_VIEWPORT = { width: 320, height: 700 };
const SUCCESS_MESSAGE = '재시도를 요청했습니다.';
const FAILED_MESSAGE = '재시도하지 못한 이벤트가 있습니다. 잠시 후 다시 시도해 주세요.';
const RETRY_PATH_PATTERN = new RegExp(`^${ADMIN_REVALIDATE_EVENTS_PATH}/(\\d+)/retry$`);

type Behavior = 'ok' | 'error' | 'gone';

let currentSid = '';

const bannerOf = (page: Page, count: number) =>
  page
    .getByRole('main')
    .getByRole('status')
    .filter({ hasText: `캐시 갱신 실패 ${count}건` });
const anyBanner = (page: Page) => page.getByRole('status').filter({ hasText: '캐시 갱신 실패' });
const retryButton = (page: Page) => page.getByRole('button', { name: '재시도', exact: true });

async function signInWithSid(page: Page, baseURL: string): Promise<void> {
  currentSid = randomUUID();
  const token = signAccessJwt(accessClaims({ sid: currentSid }), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await page
    .context()
    .addCookies([
      { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
    ]);
}

async function seedFailedEvents(
  request: APIRequestContext,
  count: number,
  retry: Behavior[] = [],
): Promise<string[]> {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_REVALIDATE_SEED_PATH}`, {
    data: { sid: currentSid, count, retry },
  });
  expect(response.status(), '시험 실패 이벤트 만들기').toBe(201);
  return ((await response.json()) as { ids: string[] }).ids;
}

async function inspectEvents(request: APIRequestContext) {
  const response = await request.get(
    `${FIXTURE_API_ORIGIN}${ADMIN_REVALIDATE_SEED_PATH}?sid=${currentSid}`,
  );
  expect(response.status()).toBe(200);
  return (await response.json()) as { failedIds: string[]; retryCalls: string[] };
}

/** 페이지가 보낸 retry 요청의 id를 보낸 순서대로 모은다. */
function recordRetryIds(page: Page): string[] {
  const ids: string[] = [];
  page.on('request', (request: Request) => {
    if (request.method() !== 'POST') return;
    const id = RETRY_PATH_PATTERN.exec(new URL(request.url()).pathname)?.[1];
    if (id) ids.push(id);
  });
  return ids;
}

test.beforeEach(async ({ page, baseURL }) => {
  await signInWithSid(page, baseURL!);
});

test.afterEach(async ({ request }) => {
  await request.delete(`${FIXTURE_API_ORIGIN}${ADMIN_REVALIDATE_SEED_PATH}?sid=${currentSid}`);
});

test.describe('배너 표시', () => {
  for (const path of [
    POSTS_UI_PATH,
    `${POSTS_UI_PATH}/new`,
    '/admin/media',
    '/admin/settings/security',
  ]) {
    test(`실패 3건이면 ${path}의 본문 맨 위에 "캐시 갱신 실패 3건"과 [재시도]가 보인다`, async ({
      page,
      request,
    }) => {
      await seedFailedEvents(request, 3);

      await page.goto(path);

      const banner = bannerOf(page, 3);
      await expect(banner).toBeVisible();
      await expect(banner).toContainText('공개 사이트에 바뀐 내용이 늦게 반영될 수 있습니다.');
      await expect(banner.getByRole('button', { name: '재시도', exact: true })).toBeVisible();
    });
  }

  test('실패 0건이면 배너가 없고 건수 조회는 200이다', async ({ page }) => {
    const statuses: number[] = [];
    page.on('response', (response) => {
      if (new URL(response.url()).pathname === ADMIN_REVALIDATE_EVENTS_PATH) {
        statuses.push(response.status());
      }
    });

    await page.goto(POSTS_UI_PATH);

    await expect.poll(() => statuses).toContain(200);
    await expect(page.getByRole('main')).toBeVisible();
    await expect(anyBanner(page)).toHaveCount(0);
    await expect(retryButton(page)).toHaveCount(0);
  });

  test('다른 세션의 실패 이벤트는 이 관리자 화면에 배너를 띄우지 않는다(격리)', async ({
    page,
    request,
  }) => {
    const otherSid = randomUUID();
    const seeded = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_REVALIDATE_SEED_PATH}`, {
      data: { sid: otherSid, count: 2 },
    });
    expect(seeded.status()).toBe(201);
    try {
      await page.goto(POSTS_UI_PATH);

      await expect(page.getByRole('main')).toBeVisible();
      await expect(anyBanner(page)).toHaveCount(0);
    } finally {
      await request.delete(`${FIXTURE_API_ORIGIN}${ADMIN_REVALIDATE_SEED_PATH}?sid=${otherSid}`);
    }
  });

  test('건수 조회가 500이면 배너 없이 관리자 화면이 정상으로 열린다', async ({ page, request }) => {
    await seedFailedEvents(request, 2);
    await page.route(`**${ADMIN_REVALIDATE_EVENTS_PATH}?*`, (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'x' }),
      }),
    );

    await page.goto('/admin/media');

    await expect(page.getByRole('heading', { level: 1, name: '미디어' })).toBeVisible();
    await expect(anyBanner(page)).toHaveCount(0);
    await expect(page.getByRole('alert').filter({ hasText: FAILED_MESSAGE })).toHaveCount(0);
  });
});

test.describe('재시도', () => {
  test('[재시도]는 모든 실패 id에 retry를 차례로 보내고, 성공 안내 뒤 배너가 사라진다', async ({
    page,
    request,
  }) => {
    const ids = await seedFailedEvents(request, 3);
    const sent = recordRetryIds(page);
    await page.goto(POSTS_UI_PATH);
    await expect(bannerOf(page, 3)).toBeVisible();

    await retryButton(page).click();

    await expect(page.getByText(SUCCESS_MESSAGE)).toBeVisible();
    await expect(anyBanner(page)).toHaveCount(0);
    await expect(retryButton(page)).toHaveCount(0);
    expect(sent).toEqual(ids);
    const state = await inspectEvents(request);
    expect(state.retryCalls).toEqual(ids);
    expect(state.failedIds).toEqual([]);
  });

  test('성공 안내는 몇 초 뒤 사라진다', async ({ page, request }) => {
    await seedFailedEvents(request, 1);
    await page.goto(POSTS_UI_PATH);
    await expect(bannerOf(page, 1)).toBeVisible();

    await retryButton(page).click();

    await expect(page.getByText(SUCCESS_MESSAGE)).toBeVisible();
    await expect(page.getByText(SUCCESS_MESSAGE)).toBeHidden({ timeout: 10_000 });
  });

  test('일부가 실패(500)하면 alert로 알리고 실패한 1건은 배너에 남으며 404는 성공으로 본다', async ({
    page,
    request,
  }) => {
    const ids = await seedFailedEvents(request, 3, ['ok', 'error', 'gone']);
    await page.goto(POSTS_UI_PATH);
    await expect(bannerOf(page, 3)).toBeVisible();

    await retryButton(page).click();

    await expect(page.getByRole('alert').filter({ hasText: FAILED_MESSAGE })).toBeVisible();
    await expect(page.getByText(SUCCESS_MESSAGE)).toHaveCount(0);
    await expect(bannerOf(page, 1)).toBeVisible();
    await expect(retryButton(page)).toBeEnabled();
    const state = await inspectEvents(request);
    expect(state.retryCalls).toEqual(ids);
    expect(state.failedIds).toEqual([ids[1]]);
  });

  test('진행 중에는 버튼이 비활성이고 "재시도 중…"이며, 다시 눌러도 요청이 늘지 않는다', async ({
    page,
    request,
  }) => {
    const ids = await seedFailedEvents(request, 2);
    const sent = recordRetryIds(page);
    let releaseFirst: () => void = () => {};
    const firstHeld = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    await page.route(`**${ADMIN_REVALIDATE_EVENTS_PATH}/${ids[0]}/retry`, async (route) => {
      await firstHeld;
      await route.continue();
    });
    await page.goto(POSTS_UI_PATH);
    await expect(bannerOf(page, 2)).toBeVisible();

    await retryButton(page).click();

    const busy = page.getByRole('button', { name: '재시도 중…' });
    await expect(busy).toBeDisabled();
    await busy.click({ force: true });
    releaseFirst();
    await expect(page.getByText(SUCCESS_MESSAGE)).toBeVisible();
    expect(sent).toEqual(ids);
  });
});

test.describe('접근성·반응형', () => {
  test('배너가 보이는 화면에서 axe 심각·치명 위반이 없다', async ({ page, request }) => {
    await seedFailedEvents(request, 2);
    await page.goto(POSTS_UI_PATH);
    await expect(bannerOf(page, 2)).toBeVisible();

    const results = await new AxeBuilder({ page }).include('[role="status"]').analyze();

    const blocking = results.violations.filter((violation) =>
      BLOCKING_IMPACTS.includes(violation.impact ?? ''),
    );
    expect(blocking.map((violation) => violation.id)).toEqual([]);
  });

  test('폭 320px에서도 문구와 버튼이 모두 보이고 가로 넘침이 없다', async ({ page, request }) => {
    await seedFailedEvents(request, 2);
    await page.setViewportSize(NARROW_VIEWPORT);
    await page.goto(POSTS_UI_PATH);

    const banner = bannerOf(page, 2);
    await expect(banner).toBeVisible();
    await expect(banner.getByRole('button', { name: '재시도', exact: true })).toBeInViewport();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('독립 검증 ③ — 여러 관리자 화면의 배너 레이아웃(겹침·가로 스크롤)', () => {
  const SCREENS = [
    POSTS_UI_PATH,
    `${POSTS_UI_PATH}/new`,
    '/admin/media',
    '/admin/settings/security',
  ];
  const VIEWPORTS = [
    { name: '320px', size: NARROW_VIEWPORT },
    { name: '1280px', size: { width: 1280, height: 800 } },
  ];

  for (const screen of SCREENS) {
    for (const viewport of VIEWPORTS) {
      test(`${screen} ${viewport.name}: 배너가 겹치지 않고 가로 스크롤이 없다`, async ({
        page,
        request,
      }) => {
        await seedFailedEvents(request, 2);
        await page.setViewportSize(viewport.size);
        await page.goto(screen);
        const banner = bannerOf(page, 2);
        await expect(banner).toBeVisible();

        const layout = await page.evaluate(() => {
          const status = [...document.querySelectorAll('main [role="status"]')].find((node) =>
            node.textContent?.includes('캐시 갱신 실패'),
          ) as HTMLElement;
          const wrapper = status.parentElement as HTMLElement;
          const box = (element: Element) => element.getBoundingClientRect();
          const button = status.querySelector('button') as HTMLElement;
          const textBlock = button.previousElementSibling as HTMLElement;
          const next = wrapper.nextElementSibling;
          const intersects = (a: DOMRect, b: DOMRect) =>
            a.left < b.right - 1 &&
            b.left < a.right - 1 &&
            a.top < b.bottom - 1 &&
            b.top < a.bottom - 1;
          return {
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            bannerInside: box(status).left >= -0.5 && box(status).right <= window.innerWidth + 0.5,
            buttonOverlapsText: intersects(box(button), box(textBlock)),
            overlapsNext: next ? intersects(box(wrapper), box(next)) : false,
            aboveNext: next ? box(wrapper).bottom <= box(next).top + 1 : true,
          };
        });

        expect(layout.overflow).toBeLessThanOrEqual(0);
        expect(layout.bannerInside).toBe(true);
        expect(layout.buttonOverlapsText).toBe(false);
        expect(layout.overlapsNext).toBe(false);
        expect(layout.aboveNext).toBe(true);
      });
    }
  }

  test('실패 안내(alert)가 떠도 axe 심각·치명 위반이 없다', async ({ page, request }) => {
    await seedFailedEvents(request, 2, ['error', 'ok']);
    await page.goto(POSTS_UI_PATH);
    await retryButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: FAILED_MESSAGE })).toBeVisible();

    const results = await new AxeBuilder({ page }).include('main').analyze();

    const blocking = results.violations.filter((violation) =>
      BLOCKING_IMPACTS.includes(violation.impact ?? ''),
    );
    expect(blocking.map((violation) => violation.id)).toEqual([]);
  });
});

test.describe('자체 검사 1 — 라이브 영역 구조', () => {
  test('0건이어도 status·alert 영역이 비어 있는 채로 있고 높이·여백이 없다', async ({ page }) => {
    await page.goto(POSTS_UI_PATH);
    await expect(page.getByRole('main')).toBeVisible();

    const regions = await page.evaluate(() =>
      ['status', 'alert'].map((role) => {
        const element = document.querySelector(`main [role="${role}"]`) as HTMLElement | null;
        if (!element) return { role, found: false };
        const style = getComputedStyle(element);
        return {
          role,
          found: true,
          text: element.textContent,
          height: element.getBoundingClientRect().height,
          spacing: [style.marginTop, style.marginBottom, style.paddingTop, style.paddingBottom],
        };
      }),
    );
    expect(regions).toEqual(
      ['status', 'alert'].map((role) => ({
        role,
        found: true,
        text: '',
        height: 0,
        spacing: ['0px', '0px', '0px', '0px'],
      })),
    );
    await expect(retryButton(page)).toHaveCount(0);
  });

  test('배너·실패 안내가 떠 있어도 라이브 영역이 중첩되지 않는다', async ({ page, request }) => {
    await seedFailedEvents(request, 2, ['error', 'ok']);
    await page.goto(POSTS_UI_PATH);
    await retryButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: FAILED_MESSAGE })).toBeVisible();

    const nested = await page.evaluate(() => {
      const live = '[aria-live], [role="status"], [role="alert"]';
      return [...document.querySelectorAll(live)]
        .filter((element) => element.parentElement?.closest(live) != null)
        .map((element) => element.outerHTML.slice(0, 80));
    });
    expect(nested).toEqual([]);
  });
});
