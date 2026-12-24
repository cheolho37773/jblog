import type { Page } from '@playwright/test';

export type Theme = 'light' | 'dark';
export const THEMES: readonly Theme[] = ['light', 'dark'];

// 관리자 화면 테마 저장 키 (M4-T3 규약 4·14). 공개 화면은 방문자 저장값을 읽지 않고(예전 키 `theme`도 무시) 공개 테마 설정과
// prefers-color-scheme으로 정해지므로, 이 키는 관리자 화면·개발용 페이지(/dev/**)의 테마를 고정하는 데만 의미가 있다.
// 예전 키 `theme`은 더 이상 쓰지 않는다(남겨 두어도 공개 테마 결정에 쓰이지 않는다).
export const ADMIN_THEME_STORAGE_KEY = 'jblog-admin-theme';

/**
 * 페이지를 열기 전에 호출한다. 색 구성(prefers-color-scheme)과 관리자 저장값을 같이 고정한다.
 * 공개 화면(공개 테마 SYSTEM)은 색 구성 에뮬레이션만으로 라이트·다크가 정해지고, 관리자·개발용 화면은 저장값이 정한다.
 */
export async function pinTheme(page: Page, theme: Theme): Promise<void> {
  await page.emulateMedia({ colorScheme: theme });
  await page.addInitScript((saved) => window.localStorage.setItem(saved.key, saved.value), {
    key: ADMIN_THEME_STORAGE_KEY,
    value: theme,
  });
}

/**
 * 색·대비를 읽는 검사는 페이지를 열기 전에 호출한다. 사이트 CSS의 색 전환(200ms)을 끈다(움직임 줄이기 설정).
 * 왜: 전환 중에 읽으면 두 색의 중간값이 나와 토큰 밖 색으로 오검출된다. 느린 CPU(CI)에서는 스트리밍으로 늦게 붙는 요소
 * (관련 글 카드 등)가 부모 body의 색 전환을 따라가며 프레임마다 전환을 취소·재시작해, waitForTransitions가 취소된
 * 전환을 끝난 것으로 보고 일찍 돌아온다(FIX-84). 전환을 아예 만들지 않으면 기다릴 것이 없다.
 * pinTheme과 따로 둔 이유: pinTheme을 쓰는 hover·모션 검사는 움직임 줄이기가 켜지면 의미가 바뀐다.
 * colorScheme은 건드리지 않는다(지정하지 않은 항목은 유지된다).
 */
export async function freezeColorTransitions(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

/** 웹폰트 로딩이 끝날 때까지 기다린다 (캡처·측정 흔들림 방지). */
export async function waitForFonts(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/**
 * 테마가 적용된 뒤에도 body 배경·글자색은 200ms 전환(transition) 중이라 바로 읽으면 이전 색이 섞여 나온다.
 * 끝나지 않는 반복 애니메이션(스켈레톤 pulse)은 기다리지 않는다.
 */
export async function waitForTransitions(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}
