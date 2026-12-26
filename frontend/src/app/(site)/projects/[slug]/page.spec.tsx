import { render, screen, within } from '@testing-library/react';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-06b ① 선작성: `/projects/[slug]` 페이지 조립 (지시서 규약 1~4·9·10·14).
 * 조회(loadProjectDetail)·connection·목차(DesktopTableOfContents, 폭을 보는 클라이언트 컴포넌트)만 가짜로 두고 나머지는 실제로 그린다.
 * 간격·폭·배치는 E2E가 계산값으로 확인한다.
 * 가정: 없는 프로젝트의 notFound()는 next/navigation의 실제 함수가 던지는 예외로 흉내 낸다(loadProjectDetail이 던진다).
 */

vi.mock('server-only', () => ({}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const SITE_URL = 'http://site.dummy.invalid:3000';
// Prose가 next/font/google의 글꼴 함수를 부르는데 이는 Next 컴파일러가 바꿔 주는 것이라 Vitest에서는 가짜로 둔다.
vi.mock('next/font/google', async () =>
  (await import('../../../../../test/admin/post-editor-harness')).nextFontGoogleMock(),
);
vi.mock('@/lib/env', () => ({ env: { public: { NEXT_PUBLIC_SITE_URL: SITE_URL } } }));

const mocks = vi.hoisted(() => ({ connection: vi.fn(), loadProjectDetail: vi.fn() }));
vi.mock('next/server', () => ({ connection: mocks.connection }));
vi.mock('@/features/projects/lib/project-detail-api', () => ({
  loadProjectDetail: mocks.loadProjectDetail,
}));
vi.mock('@/features/posts/components/DesktopTableOfContents', () => ({
  DesktopTableOfContents: ({ headings }: { headings: { text: string; depth: number }[] }) => (
    <nav aria-label="목차" data-testid="toc-stub">
      {headings.map((heading) => (
        <span key={heading.text}>{heading.text}</span>
      ))}
    </nav>
  ),
}));

type Project = components['schemas']['InternalProjectDetailDto'];
type Params = { slug: string };
type Metadata = {
  title?: unknown;
  description?: unknown;
  alternates?: { canonical?: unknown };
  openGraph?: Record<string, unknown>;
  twitter?: Record<string, unknown>;
};

const PAGE_PATH = './page';
type PageModule = {
  default: (props: { params: Promise<Params> }) => Promise<ReactNode>;
  generateMetadata: (props: { params: Promise<Params> }) => Promise<Metadata>;
};
const loadModule = async () => (await import(/* @vite-ignore */ PAGE_PATH)) as PageModule;

async function renderPage(slug = 'my-project') {
  const mod = await loadModule();
  const element = await mod.default({ params: Promise.resolve({ slug }) });
  return render(<>{element}</>);
}

const BODY_MD = `## 개요

본문 첫 문단입니다.

### 세부

- 항목 하나

## 마무리

\`\`\`ts
const answer = 42;
\`\`\`
`;

const makeProject = (overrides: Partial<Project> = {}): Project => ({
  slug: 'my-project',
  title: '더미 프로젝트',
  summary: '더미 한 줄 요약',
  role: 'Backend',
  startedOn: '2025-09-01',
  endedOn: null,
  isFeatured: false,
  thumbnailUrl: '/uploads/dummy-thumb.png',
  techStacks: [{ name: 'TypeScript', slug: 'typescript', iconKey: 'typescript' }],
  githubUrl: 'https://git.example.invalid/dummy',
  demoUrl: 'https://demo.example.invalid/dummy',
  contentMd: BODY_MD,
  updatedAt: '2026-12-20T03:00:00.000Z',
  ...overrides,
});

beforeEach(() => {
  mocks.connection.mockReset();
  mocks.connection.mockResolvedValue(undefined);
  mocks.loadProjectDetail.mockReset();
  mocks.loadProjectDetail.mockResolvedValue(makeProject());
  vi.resetModules();
});

/** a가 b보다 문서에서 앞인가. */
const isBefore = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('/projects/[slug]: 렌더와 조회 (규약 1)', () => {
  it('요청 시 렌더하도록 connection()을 기다린다', async () => {
    await renderPage();

    expect(mocks.connection).toHaveBeenCalled();
  });

  it('URL의 slug로 프로젝트를 조회한다', async () => {
    await renderPage('hello-project');

    expect(mocks.loadProjectDetail).toHaveBeenCalledWith('hello-project');
  });

  it('조회가 실패하면 빈 화면 대신 예외다', async () => {
    mocks.loadProjectDetail.mockRejectedValue(new Error('프로젝트 조회 실패'));

    await expect(renderPage()).rejects.toThrow('프로젝트 조회 실패');
  });
});

describe('/projects/[slug]: 없는 프로젝트 (규약 2)', () => {
  it('조회가 notFound()를 던지면 그대로 올라온다(404, 다른 주소로 보내지 않는다)', async () => {
    mocks.loadProjectDetail.mockImplementation(async () => notFound());

    const error = await renderPage('gone').catch((caught: unknown) => caught);

    expect((error as { digest?: string }).digest).toBe('NEXT_HTTP_ERROR_FALLBACK;404');
  });

  it('generateMetadata도 notFound()를 그대로 올린다', async () => {
    mocks.loadProjectDetail.mockImplementation(async () => notFound());
    const mod = await loadModule();

    const error = await mod
      .generateMetadata({ params: Promise.resolve({ slug: 'gone' }) })
      .catch((caught: unknown) => caught);

    expect((error as { digest?: string }).digest).toBe('NEXT_HTTP_ERROR_FALLBACK;404');
  });

  it('generateMetadata도 조회 실패(401·5xx·연결 실패)를 404로 바꾸지 않고 던진다', async () => {
    mocks.loadProjectDetail.mockRejectedValue(new Error('API 서버 오류: 503'));
    const mod = await loadModule();

    await expect(mod.generateMetadata({ params: Promise.resolve({ slug: 'x' }) })).rejects.toThrow(
      '503',
    );
  });
});

describe('/projects/[slug]: 메타데이터 (규약 3)', () => {
  it('제목은 프로젝트명, 설명은 summary, canonical은 /projects/<slug>이다', async () => {
    const mod = await loadModule();

    const meta = await mod.generateMetadata({ params: Promise.resolve({ slug: 'my-project' }) });

    expect(meta.title).toBe('더미 프로젝트');
    expect(meta.description).toBe('더미 한 줄 요약');
    expect(meta.alternates?.canonical).toBe('/projects/my-project');
    expect(mocks.loadProjectDetail).toHaveBeenCalledWith('my-project');
  });

  it('OG article(수정 시각)과 Twitter summary_large_image, 이미지는 썸네일이다', async () => {
    const mod = await loadModule();

    const meta = await mod.generateMetadata({ params: Promise.resolve({ slug: 'my-project' }) });

    expect(meta.openGraph).toMatchObject({
      type: 'article',
      modifiedTime: '2026-12-20T03:00:00.000Z',
      images: ['/uploads/dummy-thumb.png'],
    });
    expect(meta.twitter).toMatchObject({
      card: 'summary_large_image',
      images: ['/uploads/dummy-thumb.png'],
    });
  });
});

describe('/projects/[slug]: 배치 순서·제목 (규약 4·5)', () => {
  it('main 영역에 h1은 프로젝트명 하나뿐이다', async () => {
    await renderPage();

    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('더미 프로젝트');
  });

  it('제목은 text-h1이고 단어 단위로 줄바꿈한다(break-keep·wrap-anywhere)', async () => {
    await renderPage();

    expect(screen.getByRole('heading', { level: 1 })).toHaveClass(
      'text-h1',
      'break-keep',
      'wrap-anywhere',
    );
  });

  it('순서는 제목(h1) → 정보 패널 → 썸네일 → 본문이다', async () => {
    await renderPage();

    const title = screen.getByRole('heading', { level: 1 });
    const info = screen.getByTestId('project-info');
    const cover = screen.getByTestId('project-cover');
    const body = screen.getByTestId('project-body');
    expect(isBefore(title, info)).toBe(true);
    expect(isBefore(info, cover)).toBe(true);
    expect(isBefore(cover, body)).toBe(true);
  });

  it('글 상세처럼 article 하나에 블록이 세로로 쌓인다(블록 간 gap 32 = gap-8)', async () => {
    const { container } = await renderPage();

    const article = container.querySelector('article');
    expect(article).not.toBeNull();
    expect(article).toHaveClass('flex', 'flex-col', 'gap-8');
    for (const id of ['project-info', 'project-cover', 'project-body']) {
      expect(article).toContainElement(screen.getByTestId(id));
    }
  });
});

describe('/projects/[slug]: 썸네일 (규약 9)', () => {
  it('썸네일은 장식 일반 img이고 먼저 받는다(alt="", draggable false, fetchPriority high)', async () => {
    await renderPage();

    const cover = screen.getByTestId('project-cover');
    expect(cover.tagName).toBe('IMG');
    expect(cover).toHaveAttribute('src', '/uploads/dummy-thumb.png');
    expect(cover).toHaveAttribute('alt', '');
    expect(cover).toHaveAttribute('draggable', 'false');
    expect(cover).toHaveAttribute('fetchpriority', 'high');
    expect(cover).not.toHaveAttribute('loading', 'lazy');
  });

  it('썸네일은 800/462 비율에 둥근 모서리(rounded-lg), 본문 열 폭(max-w-200 가운데)이다', async () => {
    await renderPage();

    expect(screen.getByTestId('project-cover')).toHaveClass(
      'aspect-[800/462]',
      'rounded-lg',
      'object-cover',
      'mx-auto',
      'w-full',
      'max-w-200',
    );
  });
});

describe('/projects/[slug]: 정보 패널 (규약 6·7)', () => {
  it('패널에 기간·역할·기술·버튼이 들어간다', async () => {
    await renderPage();

    const info = screen.getByTestId('project-info');
    expect(info).toHaveTextContent('2025.09 – 진행 중');
    expect(info).toHaveTextContent('Backend');
    expect(within(info).getByText('TypeScript')).toBeInTheDocument();
    expect(within(info).getByRole('link', { name: 'GitHub (새 탭)' })).toBeInTheDocument();
    expect(within(info).getByRole('link', { name: 'Demo (새 탭)' })).toBeInTheDocument();
  });

  it('보일 줄도 버튼도 없으면 패널을 그리지 않는다(나머지는 그대로)', async () => {
    mocks.loadProjectDetail.mockResolvedValue(
      makeProject({
        role: null,
        startedOn: null,
        endedOn: null,
        techStacks: [],
        githubUrl: null,
        demoUrl: null,
      }),
    );
    await renderPage();

    expect(screen.queryByTestId('project-info')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByTestId('project-cover')).toBeInTheDocument();
    expect(screen.getByTestId('project-body')).toBeInTheDocument();
  });
});

describe('/projects/[slug]: 본문·목차 (규약 4·10)', () => {
  it('본문은 Markdown을 서버에서 렌더한 결과이고 마크다운 원문은 글자로 남지 않는다', async () => {
    await renderPage();

    const body = screen.getByTestId('project-body');
    expect(within(body).getByRole('heading', { level: 2, name: /^개요/ })).toBeInTheDocument();
    expect(within(body).getByRole('heading', { level: 3, name: /^세부/ })).toBeInTheDocument();
    expect(within(body).getByText('본문 첫 문단입니다.')).toBeInTheDocument();
    expect(within(body).getByText('항목 하나')).toBeInTheDocument();
    expect(body.textContent).not.toContain('## ');
    expect(body.textContent).not.toContain('```');
  });

  it('본문은 글 상세와 같은 Prose 안에 그린다(prose-jblog)', async () => {
    await renderPage();

    expect(screen.getByTestId('project-body').className).toContain('prose');
  });

  it('본문 열은 폭 800 가운데이다(max-w-200 mx-auto w-full)', async () => {
    await renderPage();

    expect(screen.getByTestId('project-body')).toHaveClass('mx-auto', 'w-full', 'max-w-200');
  });

  it('목차에는 본문의 h2·h3 헤딩이 순서대로 들어간다', async () => {
    await renderPage();

    const toc = screen.getByTestId('toc-stub');
    expect([...toc.children].map((item) => item.textContent)).toEqual(['개요', '세부', '마무리']);
  });

  it.each([
    ['null', null],
    ['빈 문자열', ''],
  ])('본문이 %s이면 본문·목차를 그리지 않는다(나머지는 그대로)', async (_label, contentMd) => {
    mocks.loadProjectDetail.mockResolvedValue(makeProject({ contentMd }));
    await renderPage();

    expect(screen.queryByTestId('project-body')).not.toBeInTheDocument();
    expect(screen.queryByTestId('toc-stub')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByTestId('project-info')).toBeInTheDocument();
    expect(screen.getByTestId('project-cover')).toBeInTheDocument();
  });

  it('본문에 헤딩이 없으면 목차 항목이 없다(빈 목차 컴포넌트는 스스로 그리지 않는다)', async () => {
    mocks.loadProjectDetail.mockResolvedValue(
      makeProject({ contentMd: '문단만 있는 본문입니다.' }),
    );
    await renderPage();

    expect(screen.getByTestId('project-body')).toHaveTextContent('문단만 있는 본문입니다.');
    const toc = screen.queryByTestId('toc-stub');
    expect(toc === null || toc.children.length === 0).toBe(true);
  });
});

describe('/projects/[slug]: 서버에서만 그린다 (규약 10·14)', () => {
  it('원문(contentMd)은 어떤 요소의 속성·데이터로도 실리지 않는다', async () => {
    const { container } = await renderPage();

    expect(container.innerHTML).not.toContain('## 개요');
    expect(container.innerHTML).not.toContain('contentMd');
  });
});
