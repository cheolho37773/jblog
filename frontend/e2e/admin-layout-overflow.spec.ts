import { expect, test, type Locator } from '@playwright/test';
import { adminScreens } from './helpers/admin';
import { freezeColorTransitions, pinTheme } from './helpers/theme';
import { VISUAL_WIDTHS } from './helpers/visual';

// M3-13b 규약 9: 관리자 화면 5개 × 5폭 × Light에서 페이지가 가로로 넘치지 않고,
// 머리글 로그아웃 버튼(로그인 화면은 로그인 카드)의 오른쪽 끝이 뷰포트 안에 있다.
// 표가 넓어도 스크롤은 표 래퍼 안에서만 생겨야 한다(본문 열이 표 폭만큼 늘어나면 안 된다).

const VIEWPORT_HEIGHT = 900;
const SCREENS = adminScreens('visual');

for (const screen of SCREENS) {
  for (const width of VISUAL_WIDTHS) {
    test(`관리자 ${screen.name} ${width}px light: 페이지가 가로로 넘치지 않고 오른쪽 끝 요소가 화면 안에 있다`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await pinTheme(page, 'light');
      await freezeColorTransitions(page);
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      await screen.open({ page, context, request, baseURL: baseURL! });

      const edge =
        screen.key === 'login'
          ? page.getByRole('region', { name: '관리자 로그인' })
          : page.getByRole('banner').getByRole('button', { name: '로그아웃', exact: true });
      const [metrics, box] = await Promise.all([
        page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        })),
        edge.boundingBox(),
      ]);

      expect(
        metrics.scrollWidth,
        `scrollWidth(${metrics.scrollWidth}) <= 뷰포트 ${width}`,
      ).toBeLessThanOrEqual(metrics.innerWidth);
      expect(box, '오른쪽 끝 요소').not.toBeNull();
      expect(box!.x + box!.width, '오른쪽 끝 요소의 오른쪽 가장자리').toBeLessThanOrEqual(
        metrics.innerWidth,
      );
    });
  }
}

// M3-13b 규약 10: 글 목록의 상태 배지("초안"·"발행"·"예약"·"편집 중")는 모든 폭에서 한 줄이다.
// 열이 좁아져도 글자가 한 글자씩 세로로 끊기면 안 된다.
// M4-U4: 상태 표시는 StatusTag이고 첫 자식이 장식 점(span, 글자 없음)이다. 글자는 그 뒤의 글자 노드라 점이 아니라 글자 노드를 잰다.
// 판정: 배지 글자(Range)가 차지한 줄 수가 1이다. line-height가 `normal`이면 계산값에서 줄 높이를 알 수 없어
// 높이 비교 대신 글자 조각들의 세로 위치(top)가 몇 갈래인지 센다.
const BADGE_TEXT = /^(초안|발행|예약|편집 중)$/;
const SAME_LINE_TOLERANCE_PX = 2;

for (const width of VISUAL_WIDTHS) {
  test(`관리자 글 목록 ${width}px light: 상태 배지는 모두 한 줄이다`, async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const postsScreen = SCREENS.find((screen) => screen.key === 'posts')!;
    await pinTheme(page, 'light');
    await freezeColorTransitions(page);
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    await postsScreen.open({ page, context, request, baseURL: baseURL! });

    const badges = page.locator('tbody span').filter({ hasText: BADGE_TEXT });
    expect(await badges.count(), '표 안의 상태 배지 수').toBeGreaterThan(0);
    const measured = await badges.evaluateAll((elements, tolerance) => {
      const ownText = (element: Element) =>
        Array.from(element.childNodes).find(
          (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '',
        );
      return (
        elements
          // 두 표시를 감싼 묶음(글자 노드가 없음)과 점은 빼고, 글자를 직접 가진 표시만 잰다.
          .filter((element) => /^(초안|발행|예약|편집 중)$/.test(element.textContent?.trim() ?? ''))
          .filter((element) => ownText(element) !== undefined)
          .map((element) => {
            const range = document.createRange();
            // 글자 조각만 센다(요소 자신의 상자·앞의 점은 제외하려고 글자 노드를 고른다).
            range.selectNodeContents(ownText(element)!);
            const tops: number[] = [];
            for (const rect of range.getClientRects()) {
              if (!tops.some((top) => Math.abs(top - rect.top) <= tolerance)) tops.push(rect.top);
            }
            return {
              text: element.textContent?.trim() ?? '',
              lines: tops.length,
              height: Math.round(element.getBoundingClientRect().height),
            };
          })
      );
    }, SAME_LINE_TOLERANCE_PX);
    expect(measured.length, '글자를 가진 상태 표시 수').toBeGreaterThan(0);

    const broken = measured.filter((badge) => badge.lines !== 1);
    expect(
      broken,
      `여러 줄로 끊긴 배지: ${broken.map((b) => `"${b.text}" ${b.lines}줄 높이 ${b.height}px`).join(', ')}`,
    ).toEqual([]);
  });
}

// M3-13b 규약 11: 글 목록의 "글 상태" 탭 5개는 모든 폭에서 탭 줄의 보이는 영역 안에 온전히 들어온다.
// 검색칸과 한 줄에 놓여 탭 줄이 좁아지면 마지막 탭이 잘리거나 가려지면 안 된다.
const TAB_COUNT = 5;
const EDGE_TOLERANCE_PX = 0.5;

interface Box {
  x: number;
  width: number;
}

const rangeText = (box: Box | null) =>
  box ? `${box.x.toFixed(1)}~${(box.x + box.width).toFixed(1)}` : '?';

const isInside = (inner: Box | null, outer: Box | null) =>
  inner !== null &&
  outer !== null &&
  inner.x >= outer.x - EDGE_TOLERANCE_PX &&
  inner.x + inner.width <= outer.x + outer.width + EDGE_TOLERANCE_PX;

/** 탭 줄 밖으로 나간 탭을 "이름 좌표 (탭 줄 좌표)" 문장으로 모은다. */
async function tabsOutside(tablist: Locator): Promise<string[]> {
  const listBox = await tablist.boundingBox();
  const outside: string[] = [];
  for (const tab of await tablist.getByRole('tab').all()) {
    const box = await tab.boundingBox();
    if (isInside(box, listBox)) continue;
    const name = (await tab.textContent())?.trim() ?? '';
    outside.push(`"${name}" x=${rangeText(box)} (탭 줄 ${rangeText(listBox)})`);
  }
  return outside;
}

for (const width of VISUAL_WIDTHS) {
  test(`관리자 글 목록 ${width}px light: 글 상태 탭이 모두 탭 줄 안에 온전히 보인다`, async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const postsScreen = SCREENS.find((screen) => screen.key === 'posts')!;
    await pinTheme(page, 'light');
    await freezeColorTransitions(page);
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    await postsScreen.open({ page, context, request, baseURL: baseURL! });

    const tablist = page.getByRole('tablist', { name: '글 상태' });
    expect(await tablist.getByRole('tab').count(), '글 상태 탭 수').toBe(TAB_COUNT);
    const scroll = await tablist.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    const outside = await tabsOutside(tablist);

    expect(
      scroll.scrollWidth,
      `탭 줄 scrollWidth(${scroll.scrollWidth}) <= clientWidth(${scroll.clientWidth}), 벗어난 탭: ${outside.join(', ') || '없음'}`,
    ).toBeLessThanOrEqual(scroll.clientWidth);
    expect(outside, '탭 줄 밖으로 나간 탭').toEqual([]);
  });
}
