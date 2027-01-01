import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';
import { makePost } from '@/features/posts/components/post-card.test-data';

/**
 * M4-05c ① 선작성: Home 조립 (지시서 동작 규약 4~6).
 * - 모두 꺼짐(빈 포트폴리오): 지금 Home과 같다 — sr-only h1 "jblog", 위 여백 24px 구성(pt-6), Latest Post.
 * - 프로필이 있으면 헤드라인이 h1이고 숨긴 h1은 없다. 언제나 h1 1개.
 * - 순서: Hero → 기술 로고 → Featured Projects → FeaturedHeroCard → Latest Post.
 * - 포트폴리오 조회와 글 조회는 서로 기다리지 않는다. 조회 실패는 오류로 올라간다.
 * 조회 함수만 가짜로 두고 하위 컴포넌트는 실제로 그린다. 간격 수치는 E2E가 계산값으로 확인한다.
 */

vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ connection: () => Promise.resolve() }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/env', () => ({
  env: { public: { NEXT_PUBLIC_SITE_URL: 'http://localhost:3100' }, server: {} },
}));

const mocks = vi.hoisted(() => ({
  loadHomePosts: vi.fn(),
  loadHomePortfolio: vi.fn(),
  loadHomeSections: vi.fn(),
}));

vi.mock('@/features/posts/lib/home-api', () => ({ loadHomePosts: mocks.loadHomePosts }));
vi.mock('@/app/(site)/_home/load-home-portfolio', () => ({
  loadHomePortfolio: mocks.loadHomePortfolio,
}));
// 쪽에서 섹션 설정을 직접 읽더라도 데이터 조회 결과(위 가짜)가 기준이 되도록 둔다.
vi.mock('@/features/site-settings/lib/load-home-sections', () => ({
  loadHomeSections: mocks.loadHomeSections,
}));

type ProfileDto = components['schemas']['ProfileDto'];
type TechStackDto = components['schemas']['TechStackDto'];
type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];

const PAGE_PATH = './page';

async function renderHome() {
  const mod = (await import(/* @vite-ignore */ PAGE_PATH)) as {
    default: () => Promise<ReactNode>;
  };
  const element = await mod.default();
  return render(<>{element}</>);
}

const PROFILE: ProfileDto = {
  name: 'Dummy Kim',
  title: 'Backend Developer',
  headline: '더미 **헤드라인**',
  intro: '더미 소개',
  bio: '더미 약력',
  email: 'dummy@example.com',
  avatarUrl: null,
  resumeUrl: null,
  socialLinks: [],
};
const TECH: TechStackDto[] = [
  { name: 'TypeScript', slug: 'typescript', iconKey: 'typescript', category: null },
];
const PROJECTS: ProjectSummaryDto[] = [
  {
    slug: 'dummy-project',
    title: '더미 프로젝트',
    summary: '요약',
    role: null,
    startedOn: null,
    endedOn: null,
    isFeatured: true,
    thumbnailUrl: '/uploads/dummy.png',
    techStacks: [],
  },
];
const EMPTY = { profile: null, techStacks: [], projects: [] };
const LATEST = [makePost({ title: '최신 글 하나', slug: 'latest-one' })];
const FEATURED = makePost({ title: '대표 글', slug: 'featured-one' });

beforeEach(() => {
  mocks.loadHomePosts.mockReset();
  mocks.loadHomePortfolio.mockReset();
  mocks.loadHomeSections.mockReset();
  mocks.loadHomeSections.mockResolvedValue({ profile: false, techStacks: false, projects: false });
  mocks.loadHomePosts.mockResolvedValue({ featured: null, latest: LATEST });
  mocks.loadHomePortfolio.mockResolvedValue(EMPTY);
});

const follows = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('Home: 모두 꺼짐이면 지금과 같다 (규약 6)', () => {
  it('h1은 숨긴 "jblog" 하나이다', async () => {
    await renderHome();

    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('jblog');
    expect(h1s[0]).toHaveClass('sr-only');
  });

  it('포트폴리오 섹션이 하나도 없고 Latest Post가 그대로 나온다', async () => {
    await renderHome();

    expect(screen.queryByRole('heading', { name: 'Experience with' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Projects' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '프로젝트 보기' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Latest Post' })).toBeVisible();
    expect(screen.getByRole('link', { name: '최신 글 하나' })).toHaveAttribute(
      'href',
      '/blog/latest-one',
    );
    expect(screen.getByRole('link', { name: 'View All Post' })).toHaveAttribute('href', '/blog');
  });

  it('위 여백은 지금 Home과 같은 구성(pt-6)이다', async () => {
    const { container } = await renderHome();

    expect(container.firstElementChild).toHaveClass('pt-6');
  });

  it('Featured 글이 있으면 Latest Post 앞에 나온다(기존 조건 그대로)', async () => {
    mocks.loadHomePosts.mockResolvedValue({ featured: FEATURED, latest: LATEST });
    await renderHome();

    const featured = screen.getByRole('heading', { level: 2, name: '대표 글' });
    const latest = screen.getByRole('heading', { level: 2, name: 'Latest Post' });
    expect(follows(featured, latest)).toBe(true);
  });
});

describe('Home: 첫 화면의 그림만 먼저 받는다 (M5-02)', () => {
  const COVERS = { featured: '/uploads/featured.png', latest: '/uploads/latest.png' };
  const featured = { ...FEATURED, coverImageUrl: COVERS.featured };
  const latest = [{ ...LATEST[0]!, coverImageUrl: COVERS.latest }];
  const imageOf = (container: HTMLElement, src: string) =>
    container.querySelector(`img[src="${src}"]`);

  it('글 목록이 맨 위면 첫 카드의 그림을 먼저 받는다', async () => {
    mocks.loadHomePosts.mockResolvedValue({ featured: null, latest });
    const { container } = await renderHome();

    expect(imageOf(container, COVERS.latest)).toHaveAttribute('fetchpriority', 'high');
    expect(imageOf(container, COVERS.latest)).not.toHaveAttribute('loading');
  });

  it('대표 글이 맨 위면 대표 글만 먼저 받고 목록은 늦게 받는다', async () => {
    mocks.loadHomePosts.mockResolvedValue({ featured, latest });
    const { container } = await renderHome();

    expect(imageOf(container, COVERS.featured)).toHaveAttribute('fetchpriority', 'high');
    expect(imageOf(container, COVERS.latest)).toHaveAttribute('loading', 'lazy');
  });

  it.each([
    ['프로필', { ...EMPTY, profile: PROFILE }],
    ['기술 로고', { ...EMPTY, techStacks: TECH }],
    ['대표 프로젝트', { ...EMPTY, projects: PROJECTS }],
  ])('위에 %s 영역이 있으면 글의 그림을 모두 늦게 받는다', async (_name, portfolio) => {
    mocks.loadHomePortfolio.mockResolvedValue(portfolio);
    mocks.loadHomePosts.mockResolvedValue({ featured, latest });
    const { container } = await renderHome();

    expect(imageOf(container, COVERS.featured)).not.toHaveAttribute('fetchpriority');
    expect(imageOf(container, COVERS.featured)).toHaveAttribute('loading', 'lazy');
    expect(imageOf(container, COVERS.latest)).toHaveAttribute('loading', 'lazy');
  });
});

describe('Home: 포트폴리오 섹션 조립 (규약 4·5)', () => {
  it('프로필이 있으면 헤드라인이 유일한 h1이고 숨긴 "jblog" h1은 없다', async () => {
    mocks.loadHomePortfolio.mockResolvedValue({ ...EMPTY, profile: PROFILE });
    const { container } = await renderHome();

    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('더미');
    expect(screen.queryByRole('heading', { level: 1, name: 'jblog' })).not.toBeInTheDocument();
    expect(container.querySelector('h1.sr-only')).toBeNull();
  });

  it('프로필이 없고 기술·프로젝트만 있어도 h1은 숨긴 "jblog" 하나이다', async () => {
    mocks.loadHomePortfolio.mockResolvedValue({ ...EMPTY, techStacks: TECH, projects: PROJECTS });
    await renderHome();

    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('jblog');
  });

  it('섹션 순서는 Hero → 기술 로고 → 대표 프로젝트 → Featured 글 → Latest Post이다', async () => {
    mocks.loadHomePortfolio.mockResolvedValue({
      profile: PROFILE,
      techStacks: TECH,
      projects: PROJECTS,
    });
    mocks.loadHomePosts.mockResolvedValue({ featured: FEATURED, latest: LATEST });
    await renderHome();

    const order = [
      screen.getByRole('heading', { level: 1 }),
      screen.getByRole('heading', { level: 2, name: 'Experience with' }),
      screen.getByRole('heading', { level: 2, name: 'Projects' }),
      screen.getByRole('heading', { level: 2, name: '대표 글' }),
      screen.getByRole('heading', { level: 2, name: 'Latest Post' }),
    ];
    for (let index = 1; index < order.length; index += 1) {
      expect(follows(order[index - 1]!, order[index]!)).toBe(true);
    }
  });

  it('Hero와 Featured Projects가 있으면 "프로젝트 보기"는 #projects로 간다', async () => {
    mocks.loadHomePortfolio.mockResolvedValue({ ...EMPTY, profile: PROFILE, projects: PROJECTS });
    await renderHome();

    expect(screen.getByRole('link', { name: '프로젝트 보기' })).toHaveAttribute(
      'href',
      '#projects',
    );
  });

  it('Featured Projects가 없으면 "프로젝트 보기"는 /projects로 간다', async () => {
    mocks.loadHomePortfolio.mockResolvedValue({ ...EMPTY, profile: PROFILE });
    await renderHome();

    expect(screen.getByRole('link', { name: '프로젝트 보기' })).toHaveAttribute(
      'href',
      '/projects',
    );
  });

  it('포트폴리오가 있어도 글 영역(Latest Post)은 그대로 나온다', async () => {
    mocks.loadHomePortfolio.mockResolvedValue({
      profile: PROFILE,
      techStacks: TECH,
      projects: PROJECTS,
    });
    await renderHome();

    const latest = screen.getByRole('heading', { level: 2, name: 'Latest Post' });
    expect(within(latest.closest('section') as HTMLElement).getByRole('list')).toBeVisible();
  });
});

describe('Home: 병렬·실패 (규약 2·3)', () => {
  it('글 조회가 끝나기 전에 포트폴리오 조회가 시작된다(서로 기다리지 않는다)', async () => {
    mocks.loadHomePosts.mockReturnValue(new Promise(() => undefined));
    const mod = (await import(/* @vite-ignore */ PAGE_PATH)) as {
      default: () => Promise<ReactNode>;
    };

    void mod.default();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mocks.loadHomePosts).toHaveBeenCalledTimes(1);
    expect(mocks.loadHomePortfolio).toHaveBeenCalledTimes(1);
  });

  it('포트폴리오 조회가 끝나기 전에 글 조회가 시작된다', async () => {
    mocks.loadHomePortfolio.mockReturnValue(new Promise(() => undefined));
    const mod = (await import(/* @vite-ignore */ PAGE_PATH)) as {
      default: () => Promise<ReactNode>;
    };

    void mod.default();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mocks.loadHomePosts).toHaveBeenCalledTimes(1);
    expect(mocks.loadHomePortfolio).toHaveBeenCalledTimes(1);
  });

  it('포트폴리오 조회가 예외면 페이지도 예외다(오류 화면)', async () => {
    mocks.loadHomePortfolio.mockRejectedValue(new Error('API 서버 오류: 503'));
    const mod = (await import(/* @vite-ignore */ PAGE_PATH)) as {
      default: () => Promise<ReactNode>;
    };

    await expect(mod.default()).rejects.toThrow();
  });

  it('글 조회가 예외면 페이지도 예외다(기존 동작)', async () => {
    mocks.loadHomePosts.mockRejectedValue(new Error('Home 글 조회 실패'));
    const mod = (await import(/* @vite-ignore */ PAGE_PATH)) as {
      default: () => Promise<ReactNode>;
    };

    await expect(mod.default()).rejects.toThrow();
  });
});

// M4-11 규약 6(대응표 "데이터 없음" 빈 칸): 글이 하나도 없는 Home. 포트폴리오 섹션 유무와 관계없이 같은 안내다.
describe('Home: 글이 하나도 없다', () => {
  beforeEach(() => {
    mocks.loadHomePosts.mockResolvedValue({ featured: null, latest: [] });
  });

  it('Latest Post 제목 아래에 "아직 글이 없습니다"만 나오고 글 그리드·View All Post는 없다', async () => {
    await renderHome();

    expect(screen.getByRole('heading', { level: 2, name: 'Latest Post' })).toBeVisible();
    expect(screen.getByText('아직 글이 없습니다')).toBeVisible();
    expect(screen.queryByRole('list', { name: '최신 글' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View All Post' })).not.toBeInTheDocument();
  });

  it('포트폴리오 섹션을 켠 상태에서도 같은 안내이고 h1은 헤드라인 하나다', async () => {
    mocks.loadHomeSections.mockResolvedValue({ profile: true, techStacks: true, projects: true });
    mocks.loadHomePortfolio.mockResolvedValue({
      profile: PROFILE,
      techStacks: TECH,
      projects: PROJECTS,
    });
    await renderHome();

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText('아직 글이 없습니다')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'View All Post' })).not.toBeInTheDocument();
  });
});
