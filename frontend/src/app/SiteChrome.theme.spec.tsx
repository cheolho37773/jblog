import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M4-T3 ① 선작성: SiteChrome이 공개 화면 테마를 조회해 provider로 감싼다 (지시서 동작 규약 6).
 * - 카테고리·메뉴 조회와 동시에(Promise.all) loadPublicTheme()을 부른다.
 * - PublicThemeProvider({ publicTheme })가 자기 출력 전체(건너뛰기 링크·Navbar·main·Footer)를 감싼다.
 * 서버 컴포넌트(async)라 함수로 불러 얻은 요소를 그린다. 하위 컴포넌트는 표시용 가짜다.
 */
const mocks = vi.hoisted(() => ({
  loadCategories: vi.fn(),
  loadVisibleMenus: vi.fn(),
  loadPublicTheme: vi.fn(),
  providerProps: vi.fn(),
}));

vi.mock('@/features/posts/lib/blog-list-api', () => ({ loadCategories: mocks.loadCategories }));
vi.mock('@/features/site-menus/lib/load-visible-menus', () => ({
  loadVisibleMenus: mocks.loadVisibleMenus,
}));
vi.mock('@/features/site-settings/lib/load-public-theme', () => ({
  loadPublicTheme: mocks.loadPublicTheme,
}));
// M4-07b: SiteChrome이 프로필도 조회한다. 이 파일은 프로필을 보지 않으므로 조회만 "프로필 없음"으로 가짜로 둔다(실제 모듈은 server-only를 불러 오기 때문이다).
vi.mock('@/features/profile/lib/profile-api', () => ({
  loadOptionalProfile: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/components/ui/ThemeProvider', () => ({
  PublicThemeProvider: ({
    publicTheme,
    children,
  }: {
    publicTheme: string;
    children: ReactNode;
  }) => {
    mocks.providerProps({ publicTheme });
    return (
      <div data-testid="public-theme-provider" data-public-theme={publicTheme}>
        {children}
      </div>
    );
  },
}));
vi.mock('@/components/layout/Navbar', () => ({
  Navbar: () => <header data-testid="navbar" />,
}));
vi.mock('@/components/layout/Footer', () => ({
  Footer: () => <footer data-testid="footer" />,
}));
vi.mock('@/components/protection/ProtectedShell', () => ({
  ProtectedShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

async function renderChrome() {
  const { SiteChrome } = await import('./SiteChrome');
  render(await SiteChrome({ children: <p>본문 내용</p> }));
}

beforeEach(() => {
  mocks.loadCategories.mockReset().mockResolvedValue([]);
  mocks.loadVisibleMenus.mockReset().mockResolvedValue([]);
  mocks.loadPublicTheme.mockReset().mockResolvedValue('SYSTEM');
  mocks.providerProps.mockReset();
});

describe('SiteChrome 공개 테마 (규약 6)', () => {
  it.each(['LIGHT', 'DARK', 'SYSTEM'])(
    'loadPublicTheme()의 결과(%s)를 PublicThemeProvider publicTheme으로 넘긴다',
    async (publicTheme) => {
      mocks.loadPublicTheme.mockResolvedValue(publicTheme);

      await renderChrome();

      expect(screen.getByTestId('public-theme-provider')).toHaveAttribute(
        'data-public-theme',
        publicTheme,
      );
    },
  );

  it('provider가 건너뛰기 링크·Navbar·본문·Footer 전체를 감싼다', async () => {
    await renderChrome();

    const provider = screen.getByTestId('public-theme-provider');
    expect(within(provider).getByRole('link', { name: '본문으로 건너뛰기' })).toBeInTheDocument();
    expect(within(provider).getByTestId('navbar')).toBeInTheDocument();
    expect(within(provider).getByText('본문 내용').closest('main')).toHaveAttribute('id', 'main');
    expect(within(provider).getByTestId('footer')).toBeInTheDocument();
  });

  it('provider는 하나뿐이고 SiteChrome 출력의 맨 바깥이다', async () => {
    await renderChrome();

    expect(screen.getAllByTestId('public-theme-provider')).toHaveLength(1);
    expect(screen.getByTestId('public-theme-provider').parentElement).toBe(
      document.body.firstChild,
    );
  });

  it('loadPublicTheme()는 한 번만 부른다', async () => {
    await renderChrome();

    expect(mocks.loadPublicTheme).toHaveBeenCalledTimes(1);
  });

  it('카테고리·메뉴 조회가 끝나기 전에 테마 조회도 시작한다(Promise.all, 동시 조회)', async () => {
    mocks.loadCategories.mockReturnValue(new Promise(() => undefined));
    mocks.loadVisibleMenus.mockReturnValue(new Promise(() => undefined));
    const { SiteChrome } = await import('./SiteChrome');

    void SiteChrome({ children: <p>본문</p> });
    await Promise.resolve();

    expect(mocks.loadCategories).toHaveBeenCalledTimes(1);
    expect(mocks.loadVisibleMenus).toHaveBeenCalledTimes(1);
    expect(mocks.loadPublicTheme).toHaveBeenCalledTimes(1);
  });

  it('테마 조회가 끝나기 전에 카테고리·메뉴 조회도 시작한다(순서 의존 없음)', async () => {
    mocks.loadPublicTheme.mockReturnValue(new Promise(() => undefined));
    const { SiteChrome } = await import('./SiteChrome');

    void SiteChrome({ children: <p>본문</p> });
    await Promise.resolve();

    expect(mocks.loadCategories).toHaveBeenCalledTimes(1);
    expect(mocks.loadVisibleMenus).toHaveBeenCalledTimes(1);
  });
});
