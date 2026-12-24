import type { Page } from '@playwright/test';

// M4-T3: 공개 화면 첫 페인트 전 테마 적용(FOUC 없음, 규약 3)을 확인하는 도구. 픽스처 E2E(public-theme.spec)와 풀스택 E2E가 같이 쓴다.
// 초기화 스크립트가 페이지 스크립트보다 먼저 실행되어 <html data-theme> 값을 DOMContentLoaded 시점과 이후 모든 변화마다 기록한다.
// 하이드레이션이 값을 뒤늦게 바꿨다면(깜빡임) 기록에 반대 값이 남는다.

declare global {
  interface Window {
    __themeLog: (string | null)[];
    __themeAtDomContentLoaded: string | null;
  }
}

/** 페이지를 열기 전에 호출한다. */
export async function recordThemeHistory(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__themeLog = [];
    window.__themeAtDomContentLoaded = null;
    const read = () => document.documentElement.getAttribute('data-theme');
    document.addEventListener('DOMContentLoaded', () => {
      window.__themeAtDomContentLoaded = read();
      window.__themeLog.push(read());
    });
    new MutationObserver(() => window.__themeLog.push(read())).observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-theme'],
    });
  });
}

export interface ThemeHistory {
  atDomContentLoaded: string | null;
  log: (string | null)[];
  final: string | null;
}

/** 열린 페이지에서 기록을 읽는다. */
export async function readThemeHistory(page: Page): Promise<ThemeHistory> {
  return page.evaluate(() => ({
    atDomContentLoaded: window.__themeAtDomContentLoaded,
    log: window.__themeLog,
    final: document.documentElement.getAttribute('data-theme'),
  }));
}
