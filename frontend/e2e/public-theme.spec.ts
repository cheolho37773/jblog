import { expect, test, type Page } from '@playwright/test';
import { ADMIN_THEME_STORAGE_KEY } from './helpers/theme';
import { recordThemeHistory } from './helpers/theme-history';
import { FIXTURE_API_ORIGIN } from './helpers/post';

// M4-T3 ① 선작성: 공개 화면 테마 (prod 프로젝트, 픽스처 서버). 지시서 동작 규약 2·3·7·13, 필수 검증 "공개".
// 픽스처 서버는 공개 테마를 항상 SYSTEM으로 준다(규약 13). 그래서 공개 화면은 prefers-color-scheme을 따른다.
// LIGHT·DARK 설정(조회 값이 색 구성을 이기는 것)은 단위 테스트(ThemeProvider.spec)와 풀스택 E2E(fullstack/admin-public-theme.spec)가 맡는다.
// 방문자 예전 저장값 `theme`은 무시된다: 색 구성과 반대 값을 심어 두고 첫 화면의 테마가 색 구성을 따르는지 본다.
// 첫 페인트 전 적용(FOUC 없음)은 초기화 스크립트가 <html data-theme> 값을 DOMContentLoaded·이후 변화마다 기록해 확인한다.

const LEGACY_STORAGE_KEY = 'theme';
const SCHEMES = ['light', 'dark'] as const;
type Scheme = (typeof SCHEMES)[number];
const opposite = (scheme: Scheme): Scheme => (scheme === 'light' ? 'dark' : 'light');
const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 375, height: 800 };
const PUBLIC_PATHS = ['/', '/blog', '/nope-m4-t3'];

const htmlTheme = (page: Page) => page.locator('html').getAttribute('data-theme');

test.describe('공개 테마 SYSTEM: 색 구성을 따른다 (규약 2·3)', () => {
  for (const scheme of SCHEMES) {
    test(`색 구성 ${scheme} + 예전 저장값 theme=${opposite(scheme)}: 첫 페인트 전부터 data-theme="${scheme}"이고 하이드레이션 뒤에도 같다`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.addInitScript(
        ([key, value]) => window.localStorage.setItem(key!, value!),
        [LEGACY_STORAGE_KEY, opposite(scheme)],
      );
      await recordThemeHistory(page);

      const response = await page.goto('/');

      expect(response?.status()).toBe(200);
      await page.waitForLoadState('networkidle');
      expect(await page.evaluate(() => window.__themeAtDomContentLoaded)).toBe(scheme);
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      // 처음부터 끝까지 반대 테마가 한 번도 잠깐 보이지 않았다(깜빡임 없음).
      expect(await page.evaluate(() => window.__themeLog)).not.toContain(opposite(scheme));
    });
  }

  for (const scheme of SCHEMES) {
    test(`색 구성 ${scheme}: 새로고침해도 같고 방문자 저장소에 아무것도 쓰지 않는다(예전 값은 그대로)`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.addInitScript(
        ([key, value]) => {
          if (window.sessionStorage.getItem('seeded')) return;
          window.localStorage.setItem(key!, value!);
          window.sessionStorage.setItem('seeded', '1');
        },
        [LEGACY_STORAGE_KEY, opposite(scheme)],
      );

      await page.goto('/');
      await page.reload();
      await page.waitForLoadState('networkidle');

      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      const stored = await page.evaluate(() => ({ ...window.localStorage }));
      expect(stored).toEqual({ [LEGACY_STORAGE_KEY]: opposite(scheme) });
    });
  }

  test('OS 색 구성이 바뀌면 새로고침 없이 따라 바뀐다(라이트 → 다크 → 라이트)', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  for (const path of PUBLIC_PATHS) {
    test(`${path}도 색 구성(다크)을 따르고 관리자 저장값(jblog-admin-theme=light)은 읽지 않는다`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.addInitScript(
        ([key]) => window.localStorage.setItem(key!, 'light'),
        [ADMIN_THEME_STORAGE_KEY],
      );
      await recordThemeHistory(page);

      await page.goto(path);

      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      expect(await page.evaluate(() => window.__themeAtDomContentLoaded)).toBe('dark');
      expect(await htmlTheme(page)).toBe('dark');
    });
  }
});

test.describe('공개 화면은 방문자 localStorage를 읽지도 쓰지도 않는다 (규약 2, ① 가정 1)', () => {
  // 허용: next-themes가 자기 전용(더미) 저장 키 하나를 읽는 것. 예전 키 `theme`·관리자 키 `jblog-admin-theme`을 읽거나 어떤 키든 쓰면 실패.
  for (const path of PUBLIC_PATHS) {
    test(`${path}: 예전 키·관리자 키를 getItem하지 않고 setItem·removeItem·clear도 부르지 않는다`, async ({
      page,
    }) => {
      await page.addInitScript(() => {
        const calls: string[] = [];
        (window as unknown as { __storageCalls: string[] }).__storageCalls = calls;
        const proto = Storage.prototype;
        for (const name of ['getItem', 'setItem', 'removeItem', 'clear'] as const) {
          const original = proto[name] as (...args: string[]) => unknown;
          proto[name] = function (this: Storage, ...args: string[]) {
            if (this === window.localStorage) calls.push(`${name}:${args[0] ?? ''}`);
            return original.apply(this, args);
          } as never;
        }
      });
      await page.emulateMedia({ colorScheme: 'dark' });

      await page.goto(path);
      await page.waitForLoadState('networkidle');

      const calls = await page.evaluate(
        () => (window as unknown as { __storageCalls: string[] }).__storageCalls,
      );
      expect(calls.filter((call) => /^(setItem|removeItem|clear)/.test(call))).toEqual([]);
      expect(calls).not.toContain(`getItem:${LEGACY_STORAGE_KEY}`);
      expect(calls).not.toContain(`getItem:${ADMIN_THEME_STORAGE_KEY}`);
    });
  }
});

test.describe('공개 Navbar에 테마 전환 버튼이 없다 (규약 7)', () => {
  for (const [name, size] of [
    ['1280px(데스크톱)', DESKTOP],
    ['375px(모바일)', MOBILE],
  ] as const) {
    test(`${name}: 페이지 어디에도 switch가 없고 검색은 그대로 있다`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');

      await expect(page.getByRole('banner')).toBeVisible();
      await expect(page.getByRole('switch')).toHaveCount(0);
      await expect(page.getByRole('switch', { name: '다크 모드' })).toHaveCount(0);
      const search = size === DESKTOP ? '검색' : '검색 열기';
      await expect(
        page
          .getByRole('banner')
          .getByRole(size === DESKTOP ? 'searchbox' : 'button', { name: search }),
      ).toBeVisible();
    });
  }

  test('375px: 모바일 메뉴 드로어 안에도 switch가 없다', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await page.goto('/');

    await page.getByRole('banner').getByRole('button', { name: '메뉴 열기' }).click();

    await expect(page.getByRole('dialog', { name: '메뉴' })).toBeVisible();
    await expect(page.getByRole('switch')).toHaveCount(0);
  });

  test('1280px: 검색 입력창이 Navbar 오른쪽 끝(Container 내용 오른쪽)에 있다', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');

    const header = page.getByRole('banner');
    const search = await header.getByRole('searchbox', { name: '검색' }).boundingBox();
    expect(search).not.toBeNull();
    // Container 내용 상자(바깥 상자 - 좌우 패딩)의 오른쪽 끝
    const contentRight = await header
      .locator('> div')
      .first()
      .evaluate(
        (el) => el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight),
      );
    expect(Math.abs(contentRight - (search!.x + search!.width))).toBeLessThanOrEqual(1);
  });

  test('공개 화면에서 테마를 직접 바꾸는 요소(role=switch)가 404 화면에도 없다', async ({
    page,
  }) => {
    await page.goto('/nope-m4-t3');

    await expect(page.getByRole('switch')).toHaveCount(0);
  });
});

test.describe('픽스처 서버 (규약 13)', () => {
  test('GET /api/site-settings는 SYSTEM과 Home 섹션 꺼짐 세 값을 준다', async ({ request }) => {
    const response = await request.get(`${FIXTURE_API_ORIGIN}/api/site-settings`);

    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({
      publicTheme: 'SYSTEM',
      showHomeProfile: false,
      showHomeTechStacks: false,
      showHomeProjects: false,
    });
  });
});
