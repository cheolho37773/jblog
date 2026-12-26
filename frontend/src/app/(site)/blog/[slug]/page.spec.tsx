import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-07b ① 선작성: 글 상세 하단의 작성자 소개 (지시서 동작 규약 1·6~8·10, UI §7.3·§6.6).
 * - article 안 순서: 헤더 → 본문 → 태그 → **작성자 소개** → 이전/다음 → 관련 글. 태그가 없어도 본문 다음, 이전/다음 앞이다.
 * - loadOptionalProfile()만 쓴다(loadProfile 아님). 글 조회와 병렬로 시작하고 한 번만 부른다. generateMetadata는 프로필을 조회하지 않는다.
 * - 프로필이 null(없음·조회 실패)이면 빈 자리 없이 생략하고 페이지는 정상이다. 글이 없으면(notFound)·이전 slug 이동(redirect)은 그대로 예외다.
 * - 이름은 h2(기본값), 폭은 본문 열과 같은 최대 800(max-w-200). 새 'use client' 없음, 프로필 객체를 클라이언트 컴포넌트에 넘기지 않는다.
 * 조회·connection·마크다운·클라이언트 컴포넌트만 가짜이고 태그·이전/다음·관련 글·작성자 소개는 실제로 그린다.
 * 간격(gap-8 = 32)·폭 계산값은 E2E가 본다.
 */

vi.mock('server-only', () => ({}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next/font/google', async () =>
  (await import('../../../../../test/admin/post-editor-harness')).nextFontGoogleMock(),
);
vi.mock('@/lib/env', () => ({
  env: { public: { NEXT_PUBLIC_SITE_URL: 'http://site.dummy.invalid:3000' } },
}));

const mocks = vi.hoisted(() => ({
  connection: vi.fn(),
  loadPostDetail: vi.fn(),
  loadOptionalProfile: vi.fn(),
  loadProfile: vi.fn(),
  clientProps: vi.fn(),
}));
vi.mock('next/server', () => ({ connection: mocks.connection }));
vi.mock('@/features/posts/lib/post-detail-api', () => ({ loadPostDetail: mocks.loadPostDetail }));
vi.mock('@/features/profile/lib/profile-api', () => ({
  loadOptionalProfile: mocks.loadOptionalProfile,
  loadProfile: mocks.loadProfile,
}));
vi.mock('@/features/posts/lib/post-metadata', () => ({
  buildPostMetadata: (post: { title: string }) => ({ title: post.title }),
}));
vi.mock('@/lib/markdown', () => ({
  extractHeadings: () => [],
  renderMarkdown: async () => <p>본문 내용</p>,
}));
// 클라이언트 컴포넌트·JSON-LD는 받은 props만 기록하는 가짜다(프로필 값이 넘어가지 않는지 본다).
vi.mock('@/features/posts/components/CopyLinkButton', () => ({
  CopyLinkButton: (props: unknown) => {
    mocks.clientProps('CopyLinkButton', props);
    return <button type="button">링크 복사</button>;
  },
}));
vi.mock('@/features/posts/components/DesktopTableOfContents', () => ({
  DesktopTableOfContents: (props: unknown) => {
    mocks.clientProps('DesktopTableOfContents', props);
    return null;
  },
}));
vi.mock('@/features/posts/components/PostJsonLd', () => ({ PostJsonLd: () => null }));

type ProfileDto = components['schemas']['ProfileDto'];
type PostDetail = components['schemas']['InternalPostResponseDto'];

const PAGE_PATH = './page';
type PageModule = {
  default: (props: { params: Promise<{ slug: string }> }) => Promise<ReactNode>;
  generateMetadata: (props: { params: Promise<{ slug: string }> }) => Promise<unknown>;
};
const loadModule = async () => (await import(/* @vite-ignore */ PAGE_PATH)) as PageModule;
const props = { params: Promise.resolve({ slug: 'dummy-post' }) };

async function renderPage() {
  const mod = await loadModule();
  return render(<>{await mod.default(props)}</>);
}

const PROFILE: ProfileDto = {
  name: 'Dummy Kim',
  title: 'Backend Developer',
  headline: '더미 **헤드라인**',
  intro: '더미 소개문',
  bio: '첫째 줄 소개입니다.\n둘째 줄 소개입니다.',
  email: 'dummy-author@example.com',
  avatarUrl: null,
  resumeUrl: 'https://resume.example.invalid/dummy.pdf',
  socialLinks: [{ type: 'github', url: 'https://github.example.invalid/dummy' }],
};

const link = (slug: string) => ({ slug, title: `제목 ${slug}` });
const summary = (slug: string) => ({
  slug,
  title: `관련 ${slug}`,
  excerpt: '요약',
  coverImageUrl: null,
  category: null,
  publishedAt: '2026-01-01T00:00:00.000Z',
  readingMinutes: 3,
});
const detail = (overrides: Partial<PostDetail> = {}, post: Partial<PostDetail['post']> = {}) =>
  ({
    post: {
      slug: 'dummy-post',
      title: '더미 글 제목',
      excerpt: '요약',
      contentMd: '# 본문',
      coverImageUrl: null,
      category: null,
      tags: [{ name: '태그', slug: 'tag' }],
      publishedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      readingMinutes: 3,
      seoTitle: null,
      seoDescription: null,
      ...post,
    },
    prev: link('older'),
    next: link('newer'),
    related: [summary('related-1')],
    ...overrides,
  }) as unknown as PostDetail;

const NOT_FOUND_DIGEST = 'NEXT_HTTP_ERROR_FALLBACK;404';

beforeEach(() => {
  mocks.connection.mockReset().mockResolvedValue(undefined);
  mocks.loadPostDetail.mockReset().mockResolvedValue(detail());
  mocks.loadOptionalProfile.mockReset().mockResolvedValue(PROFILE);
  mocks.loadProfile.mockReset().mockRejectedValue(new Error('loadProfile을 쓰면 안 된다'));
  mocks.clientProps.mockReset();
  vi.resetModules();
});

// 관련 글 카드도 article이라 글 전체(첫 번째 article)를 고른다.
const article = () => screen.getAllByRole('article')[0]!;
const authorBox = () => screen.getByTestId('author-info');
const tagsNav = () => screen.queryByRole('navigation', { name: '태그' });
const postNav = () => screen.queryByRole('navigation', { name: '이전·다음 글' });
const related = () => screen.queryByTestId('related-posts');
const body = () => screen.getByTestId('post-body');
const isBefore = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
const classesOf = (element: Element) => (element.getAttribute('class') ?? '').split(/\s+/);

describe('글 상세: 작성자 소개 위치 (규약 6)', () => {
  it('본문 → 태그 → 작성자 소개 → 이전/다음 → 관련 글 순서다', async () => {
    await renderPage();

    const order = [body(), tagsNav()!, authorBox(), postNav()!, related()!];
    for (let index = 0; index < order.length - 1; index += 1) {
      expect(isBefore(order[index]!, order[index + 1]!), `${index}번째`).toBe(true);
    }
  });

  it('작성자 소개는 article의 직계 자식이고 태그·이전/다음과 같은 흐름(gap-8)에 있다', async () => {
    await renderPage();

    expect(authorBox().parentElement).toBe(article());
    expect(classesOf(article())).toContain('gap-8');
    expect(classesOf(article())).toContain('flex-col');
  });

  it('태그가 없어도 본문 다음, 이전/다음 앞이다', async () => {
    mocks.loadPostDetail.mockResolvedValue(detail({}, { tags: [] }));

    await renderPage();

    expect(tagsNav()).toBeNull();
    expect(isBefore(body(), authorBox())).toBe(true);
    expect(isBefore(authorBox(), postNav()!)).toBe(true);
    expect(isBefore(authorBox(), related()!)).toBe(true);
  });

  it('이전/다음·관련 글이 없는 글에서는 작성자 소개가 마지막 블록이다', async () => {
    mocks.loadPostDetail.mockResolvedValue(
      detail({ prev: null, next: null, related: [] } as Partial<PostDetail>, { tags: [] }),
    );

    await renderPage();

    expect(postNav()).toBeNull();
    expect(related()).toBeNull();
    expect(article().lastElementChild).toBe(authorBox());
  });
});

describe('글 상세: 작성자 소개 모양 (규약 7)', () => {
  it('기존 AuthorInfoBox다: 이름 h2 · 직함 · 소개문 · 소셜', async () => {
    await renderPage();

    const box = within(authorBox());
    expect(box.getByRole('heading', { level: 2, name: 'Dummy Kim' })).toBeInTheDocument();
    expect(box.getByText('Backend Developer')).toBeInTheDocument();
    expect(
      box.getByText(
        (_, element) => element?.tagName === 'P' && element.textContent === PROFILE.bio,
      ),
    ).toBeInTheDocument();
    expect(box.getByRole('link', { name: 'GitHub (새 탭)' })).toHaveAttribute(
      'href',
      'https://github.example.invalid/dummy',
    );
  });

  it('글 제목만 h1이고 작성자 이름은 h1이 아니다', async () => {
    await renderPage();

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(within(authorBox()).queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('폭은 본문 열과 같은 최대 800이다(w-full max-w-200 가운데)', async () => {
    await renderPage();

    const names = classesOf(authorBox());
    for (const expected of ['mx-auto', 'w-full', 'max-w-200']) expect(names).toContain(expected);
    // 본문 열과 같은 클래스 조합이라는 뜻이다
    for (const expected of ['mx-auto', 'w-full', 'max-w-200']) {
      expect(classesOf(body())).toContain(expected);
    }
  });
});

describe('글 상세: 프로필이 없으면 생략 (규약 8)', () => {
  it('프로필이 null이면 작성자 소개가 없고 나머지 블록은 그대로다(빈 자리 없음)', async () => {
    mocks.loadOptionalProfile.mockResolvedValue(null);

    await renderPage();

    expect(screen.queryByTestId('author-info')).toBeNull();
    expect(tagsNav()).not.toBeNull();
    expect(postNav()).not.toBeNull();
    expect(related()).not.toBeNull();
    // 태그 바로 다음이 이전/다음이다(사이에 빈 요소가 없다)
    expect(tagsNav()!.nextElementSibling).toBe(postNav());
  });

  it('프로필이 null이어도 글 제목·본문은 그대로 그린다(페이지는 오류가 아니다)', async () => {
    mocks.loadOptionalProfile.mockResolvedValue(null);

    await renderPage();

    expect(screen.getByRole('heading', { level: 1, name: '더미 글 제목' })).toBeInTheDocument();
    expect(body()).toHaveTextContent('본문 내용');
  });

  it('없는 글은 프로필과 상관없이 notFound() 예외 그대로다', async () => {
    const { notFound } = await import('next/navigation');
    mocks.loadPostDetail.mockImplementation(async () => notFound());

    const error = await renderPage().catch((caught: unknown) => caught);

    expect((error as { digest?: string }).digest).toBe(NOT_FOUND_DIGEST);
  });

  it('이전 slug는 이동(redirect) 예외 그대로다', async () => {
    const { permanentRedirect } = await import('next/navigation');
    mocks.loadPostDetail.mockImplementation(async () => permanentRedirect('/blog/new-slug'));

    const error = await renderPage().catch((caught: unknown) => caught);

    expect(String((error as { digest?: string }).digest)).toMatch(/NEXT_REDIRECT/);
  });
});

describe('글 상세: 조회 (규약 1)', () => {
  it('프로필은 loadOptionalProfile로만 조회하고 loadProfile은 부르지 않는다', async () => {
    await renderPage();

    expect(mocks.loadOptionalProfile).toHaveBeenCalledTimes(1);
    expect(mocks.loadProfile).not.toHaveBeenCalled();
  });

  it('글 조회가 끝나기 전에 프로필 조회를 시작한다(병렬)', async () => {
    let releasePost: (value: PostDetail) => void = () => undefined;
    mocks.loadPostDetail.mockReturnValue(
      new Promise<PostDetail>((resolve) => (releasePost = resolve)),
    );
    const mod = await loadModule();

    const rendering = mod.default(props);
    await vi.waitFor(() => expect(mocks.loadOptionalProfile).toHaveBeenCalledTimes(1));
    releasePost(detail());
    await expect(rendering).resolves.toBeDefined();
  });

  it('프로필 조회가 끝나기 전에 글 조회도 시작한다(순서 의존 없음)', async () => {
    mocks.loadOptionalProfile.mockReturnValue(new Promise(() => undefined));
    const mod = await loadModule();

    void mod.default(props);
    await vi.waitFor(() => expect(mocks.loadPostDetail).toHaveBeenCalledTimes(1));
  });

  it('generateMetadata는 프로필을 조회하지 않는다', async () => {
    const mod = await loadModule();

    await mod.generateMetadata(props);

    expect(mocks.loadOptionalProfile).not.toHaveBeenCalled();
    expect(mocks.loadProfile).not.toHaveBeenCalled();
  });
});

describe('글 상세: 클라이언트 경계 (규약 10)', () => {
  it('프로필 값을 클라이언트 컴포넌트(링크 복사·목차)에 넘기지 않는다', async () => {
    await renderPage();

    const passed = JSON.stringify(mocks.clientProps.mock.calls);
    for (const secret of [PROFILE.email, PROFILE.bio, PROFILE.name, PROFILE.resumeUrl!]) {
      expect(passed).not.toContain(secret);
    }
  });

  it("page.tsx에 새 'use client'가 없고 loadProfile 대신 loadOptionalProfile을 쓴다", () => {
    const source = readFileSync(path.resolve(__dirname, 'page.tsx'), 'utf8');

    expect(source).not.toMatch(/['"]use client['"]/);
    expect(source).toMatch(/loadOptionalProfile/);
    expect(source).not.toMatch(/\bloadProfile\b/);
  });
});
