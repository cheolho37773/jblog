import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useTheme } from 'next-themes';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M4-T3 ① 선작성: 공개·관리자 테마 provider (지시서 동작 규약 1~4, 테스트 대상 인터페이스 ThemeProvider.tsx).
 * 실제 next-themes를 쓰고 브라우저가 가진 것(matchMedia·localStorage·<html data-theme>)만 가짜로 둔다.
 * - PublicThemeProvider({ publicTheme }): LIGHT→항상 light, DARK→항상 dark, SYSTEM→prefers-color-scheme을 따르고 OS 설정이 바뀌면 따라 바뀐다.
 *   세 값 모두 방문자 localStorage를 읽지도 쓰지도 않는다(예전 키 `theme`의 light·dark도 무시).
 * - AdminThemeProvider: 저장값 → prefers-color-scheme → Light. 저장 키는 `jblog-admin-theme`. 예전 키 `theme`은 옮기지 않는다.
 * 첫 페인트 전 적용(FOUC)은 서버 HTML·실제 브라우저 문제라 E2E(e2e/public-theme.spec.ts)가 본다.
 */

const ADMIN_STORAGE_NAME = 'jblog-admin-theme';
const LEGACY_STORAGE_NAME = 'theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

type ProvidersModule = {
  PublicThemeProvider: ComponentType<{ publicTheme: string; children?: ReactNode }>;
  AdminThemeProvider: ComponentType<{ children?: ReactNode }>;
  ADMIN_THEME_STORAGE: string;
};

// 구현 전에도 파일이 컴파일되도록 경로를 변수로 둔다(없으면 각 테스트가 export 없음으로 실패한다).
const MODULE_PATH = './ThemeProvider';

async function loadProviders(): Promise<ProvidersModule> {
  return (await import(/* @vite-ignore */ MODULE_PATH)) as ProvidersModule;
}

// ───────────────────────── 브라우저 가짜 ─────────────────────────

type MediaListener = (event: { matches: boolean }) => void;

/** 기기의 색 구성(OS 설정) 가짜. 바뀌면 등록된 수신자에게 알린다. */
function installColorScheme(initialDark: boolean) {
  let isDark = initialDark;
  const listeners = new Set<MediaListener>();
  const mediaQuery = {
    get matches() {
      return isDark;
    },
    media: DARK_QUERY,
    addEventListener: (_type: string, listener: MediaListener) => listeners.add(listener),
    removeEventListener: (_type: string, listener: MediaListener) => listeners.delete(listener),
    addListener: (listener: MediaListener) => listeners.add(listener),
    removeListener: (listener: MediaListener) => listeners.delete(listener),
    dispatchEvent: () => true,
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => mediaQuery),
  );
  return {
    setDark(next: boolean) {
      isDark = next;
      listeners.forEach((listener) => listener({ matches: next }));
    },
  };
}

const htmlTheme = () => document.documentElement.getAttribute('data-theme');

/** 렌더 뒤 effect까지 끝낸다. */
async function renderWith(ui: ReactNode) {
  await act(async () => {
    render(ui);
  });
}

function SetThemeButton({ to }: { to: string }) {
  const { setTheme } = useTheme();
  return (
    <button type="button" onClick={() => setTheme(to)}>
      테마 바꾸기
    </button>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('style');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('style');
});

describe('ADMIN_THEME_STORAGE (규약 4)', () => {
  it('"jblog-admin-theme"이다(공개와 섞이지 않는 관리자 저장 키)', async () => {
    const { ADMIN_THEME_STORAGE } = await loadProviders();

    expect(ADMIN_THEME_STORAGE).toBe(ADMIN_STORAGE_NAME);
  });
});

describe('PublicThemeProvider: 세 값 (규약 2)', () => {
  it.each([
    ['LIGHT', false, 'light'],
    ['LIGHT', true, 'light'],
    ['DARK', false, 'dark'],
    ['DARK', true, 'dark'],
  ])('%s은 기기 다크=%s여도 항상 data-theme="%s"이다', async (publicTheme, isDark, expected) => {
    installColorScheme(isDark);
    const { PublicThemeProvider } = await loadProviders();

    await renderWith(
      <PublicThemeProvider publicTheme={publicTheme}>
        <p>본문</p>
      </PublicThemeProvider>,
    );

    expect(htmlTheme()).toBe(expected);
    expect(screen.getByText('본문')).toBeInTheDocument();
  });

  it.each([
    [false, 'light'],
    [true, 'dark'],
  ])('SYSTEM은 기기 다크=%s이면 data-theme="%s"이다', async (isDark, expected) => {
    installColorScheme(isDark);
    const { PublicThemeProvider } = await loadProviders();

    await renderWith(<PublicThemeProvider publicTheme="SYSTEM">{null}</PublicThemeProvider>);

    expect(htmlTheme()).toBe(expected);
  });

  it('SYSTEM은 OS 설정이 바뀌면 새로고침 없이 따라 바뀐다(라이트 → 다크 → 라이트)', async () => {
    const scheme = installColorScheme(false);
    const { PublicThemeProvider } = await loadProviders();
    await renderWith(<PublicThemeProvider publicTheme="SYSTEM">{null}</PublicThemeProvider>);
    expect(htmlTheme()).toBe('light');

    await act(async () => scheme.setDark(true));
    expect(htmlTheme()).toBe('dark');

    await act(async () => scheme.setDark(false));
    expect(htmlTheme()).toBe('light');
  });

  it.each([
    ['LIGHT', 'light'],
    ['DARK', 'dark'],
  ])('%s은 OS 설정이 바뀌어도 data-theme="%s"을 유지한다', async (publicTheme, expected) => {
    const scheme = installColorScheme(false);
    const { PublicThemeProvider } = await loadProviders();
    await renderWith(<PublicThemeProvider publicTheme={publicTheme}>{null}</PublicThemeProvider>);

    await act(async () => scheme.setDark(true));
    expect(htmlTheme()).toBe(expected);
    await act(async () => scheme.setDark(false));
    expect(htmlTheme()).toBe(expected);
  });

  it('공개 테마 값이 바뀐 새 요청(다시 렌더)이면 새 값이 적용된다(LIGHT → DARK)', async () => {
    installColorScheme(false);
    const { PublicThemeProvider } = await loadProviders();
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(<PublicThemeProvider publicTheme="LIGHT">{null}</PublicThemeProvider>);
    });
    expect(htmlTheme()).toBe('light');

    await act(async () => {
      view.rerender(<PublicThemeProvider publicTheme="DARK">{null}</PublicThemeProvider>);
    });

    expect(htmlTheme()).toBe('dark');
  });
});

describe('PublicThemeProvider: 방문자 저장값 무시 (규약 2)', () => {
  it.each([
    ['LIGHT', 'dark', 'light'],
    ['DARK', 'light', 'dark'],
  ])('%s은 예전 저장값 theme=%s가 남아 있어도 "%s"이다', async (publicTheme, stored, expected) => {
    installColorScheme(stored === 'dark');
    window.localStorage.setItem(LEGACY_STORAGE_NAME, stored);
    const { PublicThemeProvider } = await loadProviders();

    await renderWith(<PublicThemeProvider publicTheme={publicTheme}>{null}</PublicThemeProvider>);

    expect(htmlTheme()).toBe(expected);
  });

  it.each([
    [false, 'dark', 'light'],
    [true, 'light', 'dark'],
  ])(
    'SYSTEM은 기기 다크=%s이고 예전 저장값 theme=%s가 있어도 기기 설정("%s")을 따른다',
    async (isDark, stored, expected) => {
      installColorScheme(isDark);
      window.localStorage.setItem(LEGACY_STORAGE_NAME, stored);
      const { PublicThemeProvider } = await loadProviders();

      await renderWith(<PublicThemeProvider publicTheme="SYSTEM">{null}</PublicThemeProvider>);

      expect(htmlTheme()).toBe(expected);
    },
  );

  it.each([['LIGHT'], ['DARK'], ['SYSTEM']])(
    '%s은 예전 키(theme)·관리자 키를 읽지 않고 방문자 localStorage에 아무것도 쓰지 않으며 예전 값도 그대로 둔다',
    async (publicTheme) => {
      installColorScheme(false);
      window.localStorage.setItem(LEGACY_STORAGE_NAME, 'dark');
      const getItem = vi.spyOn(Storage.prototype, 'getItem');
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      const removeItem = vi.spyOn(Storage.prototype, 'removeItem');
      const { PublicThemeProvider } = await loadProviders();

      await renderWith(<PublicThemeProvider publicTheme={publicTheme}>{null}</PublicThemeProvider>);

      // 읽지 않는다 = 예전 전환 버튼 키(theme)와 관리자 키(jblog-admin-theme)를 읽지 않는다. 라이브러리가 자기 전용 키를 확인하는 것까지 막지는 않는다.
      const readKeys = getItem.mock.calls.map(([key]) => key);
      expect(readKeys).not.toContain(LEGACY_STORAGE_NAME);
      expect(readKeys).not.toContain(ADMIN_STORAGE_NAME);
      expect(setItem).not.toHaveBeenCalled();
      expect(removeItem).not.toHaveBeenCalled();
      expect(window.localStorage.getItem(LEGACY_STORAGE_NAME)).toBe('dark');
      expect(window.localStorage.length).toBe(1);
    },
  );

  it('SYSTEM에서 기기 설정이 바뀌어도 localStorage에 아무것도 쓰지 않는다', async () => {
    const scheme = installColorScheme(false);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const { PublicThemeProvider } = await loadProviders();
    await renderWith(<PublicThemeProvider publicTheme="SYSTEM">{null}</PublicThemeProvider>);

    await act(async () => scheme.setDark(true));

    expect(setItem).not.toHaveBeenCalled();
  });
});

describe('AdminThemeProvider (규약 4)', () => {
  it('저장값이 없으면 기기가 라이트일 때 light', async () => {
    installColorScheme(false);
    const { AdminThemeProvider } = await loadProviders();

    await renderWith(<AdminThemeProvider>{null}</AdminThemeProvider>);

    expect(htmlTheme()).toBe('light');
  });

  it('저장값이 없으면 기기가 다크일 때 dark', async () => {
    installColorScheme(true);
    const { AdminThemeProvider } = await loadProviders();

    await renderWith(<AdminThemeProvider>{null}</AdminThemeProvider>);

    expect(htmlTheme()).toBe('dark');
  });

  it.each([
    ['dark', false],
    ['light', true],
  ])('저장값 jblog-admin-theme=%s가 기기 설정(다크=%s)보다 앞선다', async (stored, isDark) => {
    installColorScheme(isDark);
    window.localStorage.setItem(ADMIN_STORAGE_NAME, stored);
    const { AdminThemeProvider } = await loadProviders();

    await renderWith(<AdminThemeProvider>{null}</AdminThemeProvider>);

    expect(htmlTheme()).toBe(stored);
  });

  it.each([
    ['dark', false, 'light'],
    ['light', true, 'dark'],
  ])(
    '예전 키 theme=%s는 옮기지 않는다(기기 다크=%s이면 "%s")',
    async (legacy, isDark, expected) => {
      installColorScheme(isDark);
      window.localStorage.setItem(LEGACY_STORAGE_NAME, legacy);
      const { AdminThemeProvider } = await loadProviders();

      await renderWith(<AdminThemeProvider>{null}</AdminThemeProvider>);

      expect(htmlTheme()).toBe(expected);
      expect(window.localStorage.getItem(ADMIN_STORAGE_NAME)).not.toBe(legacy);
    },
  );

  it('setTheme으로 고르면 jblog-admin-theme에 저장하고 theme 키에는 쓰지 않는다', async () => {
    installColorScheme(false);
    const { AdminThemeProvider } = await loadProviders();
    await renderWith(
      <AdminThemeProvider>
        <SetThemeButton to="dark" />
      </AdminThemeProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: '테마 바꾸기' }));

    expect(htmlTheme()).toBe('dark');
    expect(window.localStorage.getItem(ADMIN_STORAGE_NAME)).toBe('dark');
    expect(window.localStorage.getItem(LEGACY_STORAGE_NAME)).toBeNull();
  });

  it('공개 provider(저장 키 없음)는 관리자 저장값 jblog-admin-theme도 읽지 않는다', async () => {
    installColorScheme(false);
    window.localStorage.setItem(ADMIN_STORAGE_NAME, 'dark');
    const { PublicThemeProvider } = await loadProviders();

    await renderWith(<PublicThemeProvider publicTheme="SYSTEM">{null}</PublicThemeProvider>);

    expect(htmlTheme()).toBe('light');
  });
});
