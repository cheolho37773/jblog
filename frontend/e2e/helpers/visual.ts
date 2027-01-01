import { expect, type Locator, type Page } from '@playwright/test';
import { pinTheme, waitForFonts, type Theme } from './theme';

// M1-05 규약 6: 시각 회귀 캡처 폭. UI §11 1번(1920 / 1440 / 1024 / 768 / 375).
export const VISUAL_WIDTHS = [1920, 1440, 1024, 768, 375] as const;
export const MOBILE_WIDTH = 375;
const VIEWPORT_HEIGHT = 900;

/** 폭·테마를 고정해 페이지를 열고 웹폰트까지 기다린다. 캡처 직전 상태가 항상 같아야 흔들리지 않는다. */
export async function openForCapture(
  page: Page,
  route: string,
  view: { width: number; theme: Theme; open?: () => Promise<void> },
): Promise<void> {
  const { width, theme, open } = view;
  await pinTheme(page, theme);
  await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
  // open: 로그인 쿠키·시험 데이터 준비처럼 goto만으로 열 수 없는 화면(관리자)이 직접 연다(M3-13b).
  if (open) await open();
  else await page.goto(route);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await waitForFonts(page);
  await loadAllImages(page);
  await waitForTransitionsToSettle(page, theme);
  await repaintFromScratch(page);
}

/**
 * 지연 로딩(`loading="lazy"`) 이미지는 전체 페이지 캡처 중에 늦게 도착해 연속 캡처가 달라질 수 있다.
 * 모두 즉시 로딩으로 바꾸고 디코딩까지 기다려, 캡처 시점의 이미지 상태를 고정한다.
 */
async function loadAllImages(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      [...document.images].map((image) => {
        image.loading = 'eager';
        return image.decode().catch(() => undefined);
      }),
    ),
  );
}

/**
 * ThemeToggle 노브는 마운트 뒤에 다크 위치로 200ms 전환한다. 느린(에뮬레이션) 환경에서는 그 전환이
 * 캡처와 겹쳐 약 2000픽셀이 흔들리므로, 스위치 상태가 테마를 따라온 뒤 진행 중인 전환이 끝날 때까지 기다린다.
 */
async function waitForTransitionsToSettle(page: Page, theme: Theme): Promise<void> {
  const expectedChecked = theme === 'dark' ? 'true' : 'false';
  for (const toggle of await page.getByRole('switch', { name: '다크 모드' }).all()) {
    await expect(toggle).toHaveAttribute('aria-checked', expectedChecked);
  }
  // 무한 반복 애니메이션(스켈레톤 pulse)은 끝나지 않으므로 기다리지 않는다. 캡처 때 Playwright가 처음 상태로 되돌린다.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

/**
 * 화면 전체를 한 번 감췄다가 다시 그린다.
 * 글꼴·이미지가 도착한 순서에 따라 둥근 모서리의 색이 1~2단계 달라진 채 남는다. 같은 화면도 실행마다 다르게 찍히므로,
 * 모두 도착한 뒤 처음부터 다시 그려 결과를 하나로 만든다(#325: 480번 반복에서 모두 같음).
 * `display: none`은 안쪽 스크롤 위치를 지우므로 `visibility`를 쓴다.
 */
async function repaintFromScratch(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // 첫 프레임 콜백은 그리기 직전에 불리므로, 그 프레임이 실제로 그려진 뒤까지 기다리려면 두 번 필요하다.
    const nextPaint = () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const root = document.documentElement;
    root.style.setProperty('visibility', 'hidden', 'important');
    await nextPaint();
    root.style.removeProperty('visibility');
    await nextPaint();
  });
}

/**
 * 저작권 문구(`© {올해} jblog…`)는 서버가 렌더링한 현재 연도를 담아 해마다 바뀐다.
 * 브라우저 시계만 고정해서는 서버 렌더링 결과를 막을 수 없으므로 비교에서 뺀다.
 * 문구의 위치·배치는 spec-values*.spec.ts가 DOM 수치로 검증한다.
 */
export function copyrightLocator(page: Page): Locator {
  return page.locator('footer p', { hasText: '©' });
}

// 마스크는 테스트 코드 안의 캡처 처리다(디자인 토큰 대상 아님). 고정 색이라 캡처마다 같다.
const MASK_COLOR = '#ff00ff';

/** 모든 시각 회귀 캡처에 공통으로 쓰는 옵션: 연도가 들어간 저작권 문구를 가린다. */
export function captureOptions(page: Page, options: { fullPage?: boolean } = {}) {
  return { ...options, mask: [copyrightLocator(page)], maskColor: MASK_COLOR };
}
