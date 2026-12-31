import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-06a ① 선작성: `/projects` 페이지 조립 (지시서 규약 1~10).
 * 조회 함수(loadProjects·loadTechStacks)만 가짜로 두고 하위 컴포넌트는 실제로 그린다. 간격·열 수는 E2E가 계산값으로 확인한다.
 * 가정: 없는 slug의 notFound()는 next/navigation의 실제 함수가 던지는 예외(digest NEXT_HTTP_ERROR_FALLBACK;404)로 확인한다.
 */

vi.mock('server-only', () => ({}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const mocks = vi.hoisted(() => ({
  connection: vi.fn(),
  loadProjects: vi.fn(),
  loadTechStacks: vi.fn(),
}));

vi.mock('next/server', () => ({ connection: mocks.connection }));
vi.mock('@/features/projects/lib/project-list-api', () => ({
  loadProjects: mocks.loadProjects,
  loadTechStacks: mocks.loadTechStacks,
}));

type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];
type TechStackDto = components['schemas']['TechStackDto'];
type SearchParams = Record<string, string | string[] | undefined>;

const PAGE_PATH = './page';

type PageModule = {
  default: (props: { searchParams: Promise<SearchParams> }) => Promise<ReactNode>;
  generateMetadata: (props: {
    searchParams: Promise<SearchParams>;
  }) => Promise<{ title?: unknown; alternates?: { canonical?: unknown } }>;
};

const loadModule = async () => (await import(/* @vite-ignore */ PAGE_PATH)) as PageModule;

async function renderPage(searchParams: SearchParams = {}) {
  const mod = await loadModule();
  const element = await mod.default({ searchParams: Promise.resolve(searchParams) });
  return render(<>{element}</>);
}

const tech = (slug: string, name = `Tech ${slug}`): TechStackDto => ({
  name,
  slug,
  iconKey: 'typescript',
  category: null,
});

const project = (n: number, techSlugs: string[] = []): ProjectSummaryDto => ({
  slug: `project-${n}`,
  title: `프로젝트 ${n}`,
  summary: `요약 ${n}`,
  role: null,
  startedOn: null,
  endedOn: null,
  isFeatured: false,
  thumbnailUrl: `/uploads/dummy-${n}.png`,
  techStacks: techSlugs.map((slug) => ({ name: `Tech ${slug}`, slug, iconKey: 'typescript' })),
});

// /api/tech-stacks 순서: ts, nest, hidden(카드에는 안 나오는 기술), unused(아무도 안 씀)
const TECH_STACKS = [
  tech('ts', 'TypeScript'),
  tech('nest', 'NestJS'),
  tech('hidden', 'Hidden Tool'),
  tech('unused', 'Unused Tool'),
];
const ALL_PROJECTS = [project(1, ['nest', 'ts']), project(2, ['ts']), project(3)];

const projectCalls = () =>
  mocks.loadProjects.mock.calls.map((call) => call[0] as string | undefined);

beforeEach(() => {
  mocks.connection.mockReset();
  mocks.connection.mockResolvedValue(undefined);
  mocks.loadProjects.mockReset();
  mocks.loadTechStacks.mockReset();
  mocks.loadTechStacks.mockResolvedValue(TECH_STACKS);
  mocks.loadProjects.mockImplementation(async (techSlug?: string) =>
    techSlug === undefined
      ? ALL_PROJECTS
      : ALL_PROJECTS.filter((item) => item.techStacks.some((t) => t.slug === techSlug)),
  );
  vi.resetModules();
});

describe('/projects: 렌더와 조회 (규약 1·2)', () => {
  it('요청 시 렌더하도록 connection()을 기다린다', async () => {
    await renderPage();

    expect(mocks.connection).toHaveBeenCalled();
  });

  it('필터가 없으면 전체 목록과 기술 목록을 한 번씩만 조회한다', async () => {
    await renderPage();

    expect(projectCalls()).toEqual([undefined]);
    expect(mocks.loadTechStacks).toHaveBeenCalledTimes(1);
  });

  it('tech가 있으면 전체 목록·기술 목록·필터 목록을 조회한다', async () => {
    await renderPage({ tech: 'ts' });

    expect(projectCalls().sort()).toEqual(['ts', undefined].sort());
    expect(mocks.loadTechStacks).toHaveBeenCalledTimes(1);
  });

  it('조회들은 서로 기다리지 않고 함께 시작한다', async () => {
    const never = new Promise(() => undefined);
    mocks.loadProjects.mockReturnValue(never);
    mocks.loadTechStacks.mockReturnValue(never);
    const mod = await loadModule();

    void mod.default({ searchParams: Promise.resolve({ tech: 'ts' }) });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(projectCalls().sort()).toEqual(['ts', undefined].sort());
    expect(mocks.loadTechStacks).toHaveBeenCalledTimes(1);
  });
});

describe('/projects: 조회 실패는 예외 (규약 3)', () => {
  it('프로젝트 조회가 실패하면 빈 목록 대신 예외다', async () => {
    mocks.loadProjects.mockRejectedValue(new Error('프로젝트 조회 실패'));

    await expect(renderPage()).rejects.toThrow('프로젝트 조회 실패');
  });

  it('기술 목록 조회가 실패하면 예외다', async () => {
    mocks.loadTechStacks.mockRejectedValue(new Error('기술 조회 실패'));

    await expect(renderPage()).rejects.toThrow('기술 조회 실패');
  });

  it('필터 목록 조회가 실패하면 예외다', async () => {
    mocks.loadProjects.mockImplementation(async (techSlug?: string) => {
      if (techSlug !== undefined) throw new Error('필터 조회 실패');
      return ALL_PROJECTS;
    });

    await expect(renderPage({ tech: 'ts' })).rejects.toThrow('필터 조회 실패');
  });
});

describe('/projects: tech 해석 (규약 4)', () => {
  it('/api/tech-stacks에 없는 slug는 404(notFound)다', async () => {
    await expect(renderPage({ tech: 'no-such-tech' })).rejects.toMatchObject({
      digest: expect.stringContaining('404'),
    });
  });

  it('여러 값이면 첫 값만 쓴다', async () => {
    await renderPage({ tech: ['nest', 'ts'] });

    expect(projectCalls()).toContain('nest');
    expect(projectCalls()).not.toContain('ts');
  });

  it('빈 문자열은 필터 없음이다(404가 아니다)', async () => {
    await renderPage({ tech: '' });

    expect(projectCalls()).toEqual([undefined]);
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(3);
  });

  it('등록됐지만 카드에 안 나오는 기술도 있는 slug라 404가 아니다', async () => {
    mocks.loadProjects.mockImplementation(async (techSlug?: string) =>
      techSlug === 'hidden' ? [project(9, ['ts', 'nest'])] : ALL_PROJECTS,
    );

    await expect(renderPage({ tech: 'hidden' })).resolves.toBeDefined();
  });
});

describe('/projects: 제목·경로 (규약 5·10)', () => {
  it('PageInfo 제목(h1)은 "Projects" 하나이고 경로는 Home / Projects다', async () => {
    await renderPage();

    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent(/^Projects$/);
    const path = screen.getByRole('navigation', { name: '현재 위치' });
    expect(within(path).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(within(path).getByText('Projects')).toHaveAttribute('aria-current', 'page');
  });

  it('필터 중에도 제목과 경로는 같다', async () => {
    await renderPage({ tech: 'ts' });

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Projects$/);
    const path = screen.getByRole('navigation', { name: '현재 위치' });
    expect(within(path).getAllByRole('listitem')).toHaveLength(2);
  });

  it('주황 "PROJECTS" 섹션 제목을 따로 넣지 않는다(카드 제목 h2만 있다)', async () => {
    await renderPage();

    expect(
      screen.queryByRole('heading', { level: 2, name: /^projects$/i }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      '프로젝트 1',
      '프로젝트 2',
      '프로젝트 3',
    ]);
  });
});

describe('/projects: 메타데이터 (규약 5)', () => {
  it('필터가 없으면 제목 "Projects", canonical /projects', async () => {
    const mod = await loadModule();

    const metadata = await mod.generateMetadata({ searchParams: Promise.resolve({}) });

    expect(metadata.title).toBe('Projects');
    expect(metadata.alternates?.canonical).toBe('/projects');
  });

  it('필터 중이면 제목 "<기술 이름> · Projects", canonical /projects?tech=<slug>', async () => {
    const mod = await loadModule();

    const metadata = await mod.generateMetadata({
      searchParams: Promise.resolve({ tech: 'nest' }),
    });

    expect(metadata.title).toBe('NestJS · Projects');
    expect(metadata.alternates?.canonical).toBe('/projects?tech=nest');
  });

  it('필터 없는 메타데이터는 프로젝트·기술 조회를 하지 않거나 해도 최대 한 번씩이다', async () => {
    const mod = await loadModule();

    await mod.generateMetadata({ searchParams: Promise.resolve({}) });

    expect(mocks.loadProjects.mock.calls.length).toBeLessThanOrEqual(1);
    expect(mocks.loadTechStacks.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('필터 중인 메타데이터가 부르는 조회는 페이지가 쓰는 조회의 부분집합이다(같은 인자로 나눠 쓴다)', async () => {
    const mod = await loadModule();

    await mod.generateMetadata({ searchParams: Promise.resolve({ tech: 'nest' }) });

    // 인자가 다른 새 조회를 만들면 cache를 나눠 쓰지 못한다: undefined(전체)와 'nest'(필터)만 허용한다
    for (const arg of projectCalls()) expect([undefined, 'nest']).toContain(arg);
    for (const call of mocks.loadTechStacks.mock.calls) expect(call).toEqual([]);
  });
});

describe('/projects: 칩 (규약 6)', () => {
  it('"기술 스택" nav에 All과 카드에 나온 기술만 /api/tech-stacks 순서로 나온다', async () => {
    await renderPage();

    const nav = screen.getByRole('navigation', { name: '기술 스택' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['All', 'TypeScript', 'NestJS']);
  });

  it('카드에 안 나오는 기술(4번째로만 쓴 것·아무도 안 쓴 것)은 칩에 없다', async () => {
    await renderPage();

    const nav = screen.getByRole('navigation', { name: '기술 스택' });
    expect(within(nav).queryByRole('link', { name: 'Hidden Tool' })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Unused Tool' })).not.toBeInTheDocument();
  });

  it('필터가 없으면 All이 선택(aria-current=page)이다', async () => {
    await renderPage();

    const nav = screen.getByRole('navigation', { name: '기술 스택' });
    expect(within(nav).getByRole('link', { name: 'All' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'All' })).toHaveAttribute('href', '/projects');
  });

  it('필터 중이면 그 기술 칩만 선택되고 칩 목록은 전체 목록 기준 그대로다', async () => {
    await renderPage({ tech: 'nest' });

    const nav = screen.getByRole('navigation', { name: '기술 스택' });
    const current = within(nav)
      .getAllByRole('link')
      .filter((l) => l.getAttribute('aria-current') === 'page');
    expect(current.map((l) => l.textContent)).toEqual(['NestJS']);
    expect(within(nav).getByRole('link', { name: 'TypeScript' })).toHaveAttribute(
      'href',
      '/projects?tech=ts',
    );
  });

  it('등록됐지만 카드에 안 나오는 기술 주소로 들어오면 칩을 더해 선택 표시한다', async () => {
    mocks.loadProjects.mockImplementation(async (techSlug?: string) =>
      techSlug === 'hidden' ? [project(9, ['ts', 'nest'])] : ALL_PROJECTS,
    );
    await renderPage({ tech: 'hidden' });

    const nav = screen.getByRole('navigation', { name: '기술 스택' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['All', 'TypeScript', 'NestJS', 'Hidden Tool']);
    expect(within(nav).getByRole('link', { name: 'Hidden Tool' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('전체 목록이 0개면 칩을 그리지 않는다', async () => {
    mocks.loadProjects.mockResolvedValue([]);
    await renderPage();

    expect(screen.queryByRole('navigation', { name: '기술 스택' })).not.toBeInTheDocument();
  });
});

describe('/projects: 그리드 (규약 7)', () => {
  it('"프로젝트" 목록에 API 순서 그대로 카드가 나온다', async () => {
    await renderPage();

    const list = screen.getByRole('list', { name: '프로젝트' });
    expect(
      within(list)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(['프로젝트 1', '프로젝트 2', '프로젝트 3']);
  });

  it('필터 중이면 필터 목록 결과만 나온다', async () => {
    await renderPage({ tech: 'nest' });

    const list = screen.getByRole('list', { name: '프로젝트' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(within(list).getByRole('heading', { level: 2, name: '프로젝트 1' })).toBeVisible();
  });

  it('페이지 나눔(더 보기·페이지 이동)이 없다', async () => {
    await renderPage();

    expect(screen.queryByRole('button', { name: 'Load More' })).not.toBeInTheDocument();
  });

  it('빈 상태가 아니면 빈 상태 안내가 없다', async () => {
    await renderPage();

    expect(screen.queryByTestId('projects-empty')).not.toBeInTheDocument();
  });
});

describe('/projects: 빈 상태 (규약 9)', () => {
  it('프로젝트가 0개면 그리드 대신 "아직 프로젝트가 없습니다"와 Home 버튼이 나온다', async () => {
    mocks.loadProjects.mockResolvedValue([]);
    await renderPage();

    const empty = screen.getByTestId('projects-empty');
    expect(empty).toHaveTextContent('아직 프로젝트가 없습니다');
    expect(within(empty).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('list', { name: '프로젝트' })).not.toBeInTheDocument();
  });

  it('제목(h1)과 경로는 빈 상태에서도 그대로다', async () => {
    mocks.loadProjects.mockResolvedValue([]);
    await renderPage();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Projects$/);
    expect(screen.getByRole('navigation', { name: '현재 위치' })).toBeVisible();
  });

  it('필터 결과가 0개면 빈 상태이고 칩은 그대로 둔다', async () => {
    mocks.loadProjects.mockImplementation(async (techSlug?: string) =>
      techSlug === undefined ? ALL_PROJECTS : [],
    );
    await renderPage({ tech: 'unused' });

    expect(screen.getByTestId('projects-empty')).toHaveTextContent('아직 프로젝트가 없습니다');
    expect(screen.queryByRole('list', { name: '프로젝트' })).not.toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: '기술 스택' });
    expect(within(nav).getByRole('link', { name: 'All' })).toBeVisible();
    expect(within(nav).getByRole('link', { name: 'Unused Tool' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});
