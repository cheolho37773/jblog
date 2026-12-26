import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M3-20 ① 선작성: SiteChrome이 메뉴·카테고리를 함께 조회해 Navbar·Footer에 넘긴다 (지시서 동작 규약 12).
 * - loadCategories와 loadVisibleMenus를 동시에(Promise.all) 부른다.
 * - 같은 메뉴 목록을 Navbar menus·Footer menus에 넘긴다. Footer 카테고리 규칙(글 있는 것만, 6개까지)은 그대로.
 * 서버 컴포넌트(async)라 함수로 불러 얻은 요소를 그린다. 하위 컴포넌트는 받은 props만 기록하는 가짜다.
 */
const mocks = vi.hoisted(() => ({
  loadCategories: vi.fn(),
  loadVisibleMenus: vi.fn(),
  loadPublicTheme: vi.fn(),
  navbarProps: vi.fn(),
  footerProps: vi.fn(),
}));

vi.mock('@/features/posts/lib/blog-list-api', () => ({ loadCategories: mocks.loadCategories }));
vi.mock('@/features/site-menus/lib/load-visible-menus', () => ({
  loadVisibleMenus: mocks.loadVisibleMenus,
}));
// M4-07b: SiteChrome이 프로필도 조회한다. 이 파일은 프로필을 보지 않으므로 조회만 "프로필 없음"으로 가짜로 둔다(실제 모듈은 server-only를 불러 오기 때문이다).
vi.mock('@/features/profile/lib/profile-api', () => ({
  loadOptionalProfile: vi.fn().mockResolvedValue(null),
}));
// M4-T3: SiteChrome이 공개 테마도 조회해 provider로 감싼다. 이 파일은 메뉴만 보므로 두 가지는 가짜로 둔다.
vi.mock('@/features/site-settings/lib/load-public-theme', () => ({
  loadPublicTheme: mocks.loadPublicTheme,
}));
vi.mock('@/components/ui/ThemeProvider', () => ({
  PublicThemeProvider: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/layout/Navbar', () => ({
  Navbar: (props: unknown) => {
    mocks.navbarProps(props);
    return <header data-testid="navbar" />;
  },
}));
vi.mock('@/components/layout/Footer', () => ({
  Footer: (props: unknown) => {
    mocks.footerProps(props);
    return <footer data-testid="footer" />;
  },
}));
vi.mock('@/components/protection/ProtectedShell', () => ({
  ProtectedShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const VISIBLE = [
  { key: 'HOME', label: 'Home', href: '/', match: 'exact', prefetch: true },
  { key: 'PROJECTS', label: 'Projects', href: '/projects', match: 'prefix', prefetch: true },
];

const category = (index: number, postCount: number) => ({
  id: index,
  name: `분류${index}`,
  slug: `category-${index}`,
  postCount,
});

const lastProps = (spy: ReturnType<typeof vi.fn>) =>
  spy.mock.calls.at(-1)![0] as { menus?: unknown; categories?: { name: string }[] };

async function renderChrome() {
  const { SiteChrome } = await import('./SiteChrome');
  render(await SiteChrome({ children: <p>본문 내용</p> }));
}

beforeEach(() => {
  mocks.loadCategories.mockReset().mockResolvedValue([]);
  mocks.loadVisibleMenus.mockReset().mockResolvedValue(VISIBLE);
  mocks.loadPublicTheme.mockReset().mockResolvedValue('SYSTEM');
  mocks.navbarProps.mockReset();
  mocks.footerProps.mockReset();
});

describe('SiteChrome 메뉴 반영', () => {
  it('loadVisibleMenus 결과를 Navbar menus로 넘긴다', async () => {
    await renderChrome();

    expect(lastProps(mocks.navbarProps).menus).toBe(VISIBLE);
  });

  it('같은 목록을 Footer menus로도 넘긴다', async () => {
    await renderChrome();

    expect(lastProps(mocks.footerProps).menus).toBe(VISIBLE);
  });

  it('본문과 건너뛰기 링크는 그대로 그린다', async () => {
    await renderChrome();

    expect(screen.getByText('본문 내용').closest('main')).toHaveAttribute('id', 'main');
    expect(screen.getByRole('link', { name: '본문으로 건너뛰기' })).toHaveAttribute(
      'href',
      '#main',
    );
  });

  it('카테고리 조회가 끝나기 전에 메뉴 조회를 시작한다(동시 조회)', async () => {
    let releaseCategories: (value: unknown[]) => void = () => undefined;
    mocks.loadCategories.mockReturnValue(
      new Promise<unknown[]>((resolve) => (releaseCategories = resolve)),
    );
    const { SiteChrome } = await import('./SiteChrome');

    const pending = SiteChrome({ children: <p>본문</p> });
    await Promise.resolve();

    expect(mocks.loadCategories).toHaveBeenCalledTimes(1);
    expect(mocks.loadVisibleMenus).toHaveBeenCalledTimes(1);
    releaseCategories([]);
    await pending;
  });

  it('메뉴 조회가 끝나기 전에 카테고리 조회도 시작한다(순서 의존 없음)', async () => {
    mocks.loadVisibleMenus.mockReturnValue(new Promise(() => undefined));
    const { SiteChrome } = await import('./SiteChrome');

    void SiteChrome({ children: <p>본문</p> });
    await Promise.resolve();

    expect(mocks.loadCategories).toHaveBeenCalledTimes(1);
  });

  it('Footer 카테고리는 글이 있는 것만, 6개까지 넘긴다(기존 규칙 유지)', async () => {
    mocks.loadCategories.mockResolvedValue([
      category(1, 3),
      category(2, 0),
      ...[3, 4, 5, 6, 7, 8, 9].map((index) => category(index, 1)),
    ]);

    await renderChrome();

    const names = lastProps(mocks.footerProps).categories?.map((item) => item.name);
    expect(names).toEqual(['분류1', '분류3', '분류4', '분류5', '분류6', '분류7']);
  });
});
