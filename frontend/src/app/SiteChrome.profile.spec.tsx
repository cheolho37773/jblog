import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-07b ① 선작성: SiteChrome이 프로필을 조회해 Footer에 넘긴다 (지시서 동작 규약 3·4).
 * - loadOptionalProfile()을 다른 조회(카테고리·메뉴·테마)와 병렬로 부른다(서로 기다리지 않는다).
 * - Footer에 about={intro}, contact={{ email, githubUrl }}를 넘긴다. githubUrl은 첫 번째 github, 없으면 생략.
 * - 프로필이 null이면 about·contact를 아예 넘기지 않는다(칸이 없는 지금 모양 그대로). 프로필을 Navbar에는 넘기지 않는다.
 * - 예외를 올리지 않는 조회라서 SiteChrome은 try/catch 없이 그대로 쓴다. 프로필 조회가 던져도 나머지 화면은 그려지는지는 loadOptionalProfile 단위 테스트가 맡는다.
 * 서버 컴포넌트(async)라 함수로 불러 얻은 요소를 그린다. 하위 컴포넌트는 받은 props만 기록하는 가짜다.
 */

type ProfileDto = components['schemas']['ProfileDto'];

const mocks = vi.hoisted(() => ({
  loadCategories: vi.fn(),
  loadVisibleMenus: vi.fn(),
  loadPublicTheme: vi.fn(),
  loadOptionalProfile: vi.fn(),
  navbarProps: vi.fn(),
  footerProps: vi.fn(),
}));

vi.mock('@/features/posts/lib/blog-list-api', () => ({ loadCategories: mocks.loadCategories }));
vi.mock('@/features/site-menus/lib/load-visible-menus', () => ({
  loadVisibleMenus: mocks.loadVisibleMenus,
}));
vi.mock('@/features/site-settings/lib/load-public-theme', () => ({
  loadPublicTheme: mocks.loadPublicTheme,
}));
// toFooterProfile은 실제 모듈을 쓴다(SiteChrome이 변환까지 맡는지 값으로 본다). 조회만 가짜다.
vi.mock('@/features/profile/lib/profile-api', () => ({
  loadOptionalProfile: mocks.loadOptionalProfile,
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

const PROFILE: ProfileDto = {
  name: 'Dummy Kim',
  title: 'Backend Developer',
  headline: '더미 **헤드라인**',
  intro: '더미 소개 첫째 줄\n둘째 줄',
  bio: '더미 약력',
  email: 'dummy@example.com',
  avatarUrl: null,
  resumeUrl: 'https://resume.example.invalid/dummy.pdf',
  socialLinks: [
    { type: 'x', url: 'https://x.example.invalid/dummy' },
    { type: 'github', url: 'https://github.example.invalid/first' },
    { type: 'github', url: 'https://github.example.invalid/second' },
  ],
};

type FooterProps = {
  about?: string;
  contact?: { email?: string; githubUrl?: string };
  categories?: unknown[];
  menus?: unknown;
};

const footerProps = () => mocks.footerProps.mock.calls.at(-1)![0] as FooterProps;

async function renderChrome() {
  const { SiteChrome } = await import('./SiteChrome');
  render(await SiteChrome({ children: <p>본문 내용</p> }));
}

beforeEach(() => {
  mocks.loadCategories.mockReset().mockResolvedValue([]);
  mocks.loadVisibleMenus.mockReset().mockResolvedValue([]);
  mocks.loadPublicTheme.mockReset().mockResolvedValue('SYSTEM');
  mocks.loadOptionalProfile.mockReset().mockResolvedValue(PROFILE);
  mocks.navbarProps.mockReset();
  mocks.footerProps.mockReset();
});

describe('SiteChrome → Footer 프로필 값', () => {
  it('소개는 intro, 연락처는 이메일과 첫 번째 GitHub 주소로 넘긴다', async () => {
    await renderChrome();

    expect(footerProps().about).toBe(PROFILE.intro);
    expect(footerProps().contact).toEqual({
      email: 'dummy@example.com',
      githubUrl: 'https://github.example.invalid/first',
    });
  });

  it('GitHub 링크가 없으면 githubUrl 없이 이메일만 넘긴다(다른 소셜은 넘기지 않는다)', async () => {
    mocks.loadOptionalProfile.mockResolvedValue({
      ...PROFILE,
      socialLinks: [{ type: 'x', url: 'https://x.example.invalid/dummy' }],
    });

    await renderChrome();

    expect(footerProps().contact).toEqual({ email: 'dummy@example.com' });
    expect(footerProps().contact?.githubUrl).toBeUndefined();
  });

  it('프로필이 null이면 소개도 연락처도 넘기지 않는다', async () => {
    mocks.loadOptionalProfile.mockResolvedValue(null);

    await renderChrome();

    expect(footerProps().about).toBeUndefined();
    expect(footerProps().contact).toBeUndefined();
  });

  it('프로필 값과 별개로 메뉴·카테고리는 기존대로 넘긴다', async () => {
    const menus = [{ key: 'HOME', label: 'Home', href: '/', match: 'exact', prefetch: true }];
    mocks.loadVisibleMenus.mockResolvedValue(menus);
    mocks.loadCategories.mockResolvedValue([
      { id: 1, name: '분류', slug: 'category', postCount: 2 },
    ]);

    await renderChrome();

    expect(footerProps().menus).toBe(menus);
    expect(footerProps().categories).toEqual([
      { id: 1, name: '분류', slug: 'category', postCount: 2 },
    ]);
  });

  it('프로필이 null이어도 본문·Navbar·Footer를 그대로 그린다', async () => {
    mocks.loadOptionalProfile.mockResolvedValue(null);
    const { SiteChrome } = await import('./SiteChrome');

    const view = render(await SiteChrome({ children: <p>본문 내용</p> }));

    expect(view.getByText('본문 내용').closest('main')).toHaveAttribute('id', 'main');
    expect(view.getByTestId('navbar')).toBeInTheDocument();
    expect(view.getByTestId('footer')).toBeInTheDocument();
  });

  it('프로필 객체를 Navbar에는 넘기지 않는다', async () => {
    await renderChrome();

    const navbar = mocks.navbarProps.mock.calls.at(-1)![0] as Record<string, unknown>;
    expect(Object.keys(navbar)).not.toContain('profile');
    expect(JSON.stringify(navbar)).not.toContain('dummy@example.com');
  });
});

describe('SiteChrome 병렬 조회', () => {
  it('프로필 조회가 끝나기 전에 카테고리·메뉴·테마 조회를 모두 시작한다', async () => {
    mocks.loadOptionalProfile.mockReturnValue(new Promise(() => undefined));
    const { SiteChrome } = await import('./SiteChrome');

    void SiteChrome({ children: <p>본문</p> });
    await Promise.resolve();

    expect(mocks.loadOptionalProfile).toHaveBeenCalledTimes(1);
    expect(mocks.loadCategories).toHaveBeenCalledTimes(1);
    expect(mocks.loadVisibleMenus).toHaveBeenCalledTimes(1);
    expect(mocks.loadPublicTheme).toHaveBeenCalledTimes(1);
  });

  it('카테고리 조회가 끝나기 전에 프로필 조회를 시작한다(순서 의존 없음)', async () => {
    let releaseCategories: (value: unknown[]) => void = () => undefined;
    mocks.loadCategories.mockReturnValue(
      new Promise<unknown[]>((resolve) => (releaseCategories = resolve)),
    );
    const { SiteChrome } = await import('./SiteChrome');

    const pending = SiteChrome({ children: <p>본문</p> });
    await Promise.resolve();

    expect(mocks.loadOptionalProfile).toHaveBeenCalledTimes(1);
    releaseCategories([]);
    await pending;
  });

  it('프로필 조회 한 번만 부른다(SiteChrome이 두 번 부르지 않는다)', async () => {
    await renderChrome();

    expect(mocks.loadOptionalProfile).toHaveBeenCalledTimes(1);
  });
});
