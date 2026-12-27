import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-07a ① 선작성: `/about` 페이지 조립 (지시서 동작 규약 1~5·7·10·14).
 * 조회(loadProfile·loadExperiences·loadTechStacks)·connection만 가짜로 두고 나머지(작성자 소개·기술 로고·경력·연락처)는 실제로 그린다.
 * 간격·폭·배경 폭·스크롤 여백은 E2E가 계산값으로 확인한다.
 * 가정: 프로필이 없을 때 generateMetadata도 notFound()를 던진다(글·프로젝트 상세와 같다). 다르게 가야 하면 알려 달라.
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
  (await import('../../../../test/admin/post-editor-harness')).nextFontGoogleMock(),
);
vi.mock('@/lib/env', () => ({
  env: { public: { NEXT_PUBLIC_SITE_URL: 'http://site.dummy.invalid:3000' } },
}));

const mocks = vi.hoisted(() => ({
  connection: vi.fn(),
  loadProfile: vi.fn(),
  loadExperiences: vi.fn(),
  loadTechStacks: vi.fn(),
}));
vi.mock('next/server', () => ({ connection: mocks.connection }));
vi.mock('@/features/profile/lib/profile-api', () => ({
  loadProfile: mocks.loadProfile,
  loadExperiences: mocks.loadExperiences,
  // M4-09b: About은 About용 기술 목록을 읽는다(프로젝트 화면의 loadTechStacks와 다르다).
  loadAboutTechStacks: mocks.loadTechStacks,
}));

type ProfileDto = components['schemas']['ProfileDto'];
type ExperienceDto = components['schemas']['ExperienceDto'];
type TechStackDto = components['schemas']['TechStackDto'];
type Metadata = {
  title?: unknown;
  description?: unknown;
  alternates?: { canonical?: unknown };
};

const PAGE_PATH = './page';
type PageModule = {
  default: () => Promise<ReactNode>;
  generateMetadata: () => Promise<Metadata>;
};
const loadModule = async () => (await import(/* @vite-ignore */ PAGE_PATH)) as PageModule;

async function renderPage() {
  const mod = await loadModule();
  const element = await mod.default();
  return render(<>{element}</>);
}

const PROFILE: ProfileDto = {
  name: 'Dummy Kim',
  title: 'Backend Developer',
  headline: '더미 **헤드라인**',
  intro: '더미 소개문',
  bio: '첫째 줄 소개입니다.\n둘째 줄 소개입니다.',
  email: 'dummy@example.com',
  avatarUrl: null,
  resumeUrl: 'https://resume.example.invalid/dummy.pdf',
  socialLinks: [{ type: 'github', url: 'https://github.example.invalid/dummy' }],
};
const TECHS: TechStackDto[] = [
  { name: 'TypeScript', slug: 'typescript', iconKey: 'typescript', category: null },
  { name: 'Docker', slug: 'docker', iconKey: 'docker', category: null },
];
const EXPERIENCES: ExperienceDto[] = [
  {
    id: 1,
    company: 'Alpha Labs',
    role: 'Senior Developer',
    startedOn: '2024-03-01',
    endedOn: null,
    logoUrl: null,
    description: '첫째 경력 설명',
  },
  {
    id: 2,
    company: 'Beta Works',
    role: 'Developer',
    startedOn: '2021-09-01',
    endedOn: '2024-02-28',
    logoUrl: null,
    description: '둘째 경력 설명',
  },
];

beforeEach(() => {
  mocks.connection.mockReset();
  mocks.connection.mockResolvedValue(undefined);
  mocks.loadProfile.mockReset();
  mocks.loadProfile.mockResolvedValue(PROFILE);
  mocks.loadExperiences.mockReset();
  mocks.loadExperiences.mockResolvedValue(EXPERIENCES);
  mocks.loadTechStacks.mockReset();
  mocks.loadTechStacks.mockResolvedValue(TECHS);
  vi.resetModules();
});

/** a가 b보다 문서에서 앞인가. */
const isBefore = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

const NOT_FOUND_DIGEST = 'NEXT_HTTP_ERROR_FALLBACK;404';

describe('/about: 렌더와 조회 (규약 1)', () => {
  it('요청 시 렌더하도록 connection()을 기다린다', async () => {
    await renderPage();

    expect(mocks.connection).toHaveBeenCalled();
  });

  it('프로필·기술 스택(전체)·경력을 모두 조회한다', async () => {
    await renderPage();

    expect(mocks.loadProfile).toHaveBeenCalledTimes(1);
    expect(mocks.loadExperiences).toHaveBeenCalledTimes(1);
    expect(mocks.loadTechStacks).toHaveBeenCalledTimes(1);
    // 홈 노출 기술만이 아니라 전체다: 인자(home 필터 등)를 넘기지 않는다
    expect(mocks.loadTechStacks.mock.calls[0]).toEqual([]);
  });

  it('세 조회는 서로 기다리지 않고 함께 시작한다(병렬)', async () => {
    const pending = <T,>() => {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((done) => (resolve = done));
      return { promise, resolve };
    };
    const profile = pending<ProfileDto>();
    const experiences = pending<ExperienceDto[]>();
    const techs = pending<TechStackDto[]>();
    mocks.loadProfile.mockReturnValue(profile.promise);
    mocks.loadExperiences.mockReturnValue(experiences.promise);
    mocks.loadTechStacks.mockReturnValue(techs.promise);
    const mod = await loadModule();

    const rendering = mod.default();
    // 아무것도 끝나지 않았는데도 셋 다 시작되어 있어야 한다
    await vi.waitFor(() => {
      expect(mocks.loadProfile).toHaveBeenCalled();
      expect(mocks.loadExperiences).toHaveBeenCalled();
      expect(mocks.loadTechStacks).toHaveBeenCalled();
    });
    profile.resolve(PROFILE);
    experiences.resolve(EXPERIENCES);
    techs.resolve(TECHS);
    await expect(rendering).resolves.toBeDefined();
  });
});

describe('/about: 프로필 없음은 404 (규약 2)', () => {
  it('프로필이 없으면(null) notFound() 예외다(다른 주소로 보내지 않는다)', async () => {
    mocks.loadProfile.mockResolvedValue(null);

    const error = await renderPage().catch((caught: unknown) => caught);

    expect((error as { digest?: string }).digest).toBe(NOT_FOUND_DIGEST);
  });

  it('프로필이 없을 때 generateMetadata도 notFound()다', async () => {
    mocks.loadProfile.mockResolvedValue(null);
    const mod = await loadModule();

    const error = await mod.generateMetadata().catch((caught: unknown) => caught);

    expect((error as { digest?: string }).digest).toBe(NOT_FOUND_DIGEST);
  });
});

describe('/about: 조회 실패는 빈 값이 아니라 예외 (규약 3)', () => {
  it('프로필 조회가 실패하면 예외다', async () => {
    mocks.loadProfile.mockRejectedValue(new Error('프로필 조회 실패'));

    await expect(renderPage()).rejects.toThrow('프로필 조회 실패');
  });

  it('경력 조회가 실패하면 경력 섹션만 빼지 않고 예외다', async () => {
    mocks.loadExperiences.mockRejectedValue(new Error('경력 조회 실패'));

    await expect(renderPage()).rejects.toThrow('경력 조회 실패');
  });

  it('기술 스택 조회가 실패하면 기술 로고만 빼지 않고 예외다', async () => {
    mocks.loadTechStacks.mockRejectedValue(new Error('기술 스택 조회 실패'));

    await expect(renderPage()).rejects.toThrow('기술 스택 조회 실패');
  });

  it('프로필 조회 실패는 404(notFound)가 아니라 일반 오류다', async () => {
    mocks.loadProfile.mockRejectedValue(new Error('boom'));

    const error = await renderPage().catch((caught: unknown) => caught);

    expect((error as Error).message).toBe('boom');
    expect((error as { digest?: string }).digest).not.toBe(NOT_FOUND_DIGEST);
  });
});

describe('/about: 구성 순서와 제목 단계 (규약 5·7)', () => {
  it('작성자 소개 → 기술 로고 → 경력 → 연락처 순서다', async () => {
    const { container } = await renderPage();

    const author = screen.getByTestId('author-info');
    const techs = screen.getByRole('list', { name: '기술 스택' });
    const experience = screen.getByRole('list', { name: '경력' });
    const contact = container.querySelector('section#contact')!;
    expect(isBefore(author, techs)).toBe(true);
    expect(isBefore(techs, experience)).toBe(true);
    expect(isBefore(experience, contact)).toBe(true);
  });

  it('h1은 작성자 소개의 이름 하나다', async () => {
    await renderPage();

    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('Dummy Kim');
    expect(within(screen.getByTestId('author-info')).getByRole('heading', { level: 1 })).toBe(
      h1s[0],
    );
  });

  it('나머지 섹션 제목은 h2, 경력 항목은 h3이다', async () => {
    await renderPage();

    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Experience with', 'Experience', 'Contact']);
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(EXPERIENCES.length);
  });

  it('값이 각 섹션에 전달된다(이름·직함·기술 이름·경력·이메일)', async () => {
    const { container } = await renderPage();

    expect(screen.getByText('Backend Developer')).toBeInTheDocument();
    const techList = screen.getByRole('list', { name: '기술 스택' });
    expect(within(techList).getAllByRole('listitem')).toHaveLength(TECHS.length);
    expect(
      screen.getByRole('heading', { name: 'Senior Developer at Alpha Labs' }),
    ).toBeInTheDocument();
    expect(screen.getByText('첫째 경력 설명')).toBeInTheDocument();
    expect(
      within(container.querySelector<HTMLElement>('section#contact')!).getByRole('link', {
        name: 'dummy@example.com',
      }),
    ).toHaveAttribute('href', 'mailto:dummy@example.com');
  });

  it('작성자 소개의 소셜과 연락처의 소셜은 같은 프로필 값이다', async () => {
    const { container } = await renderPage();

    const lists = screen.getAllByRole('list', { name: '소셜 링크' });
    expect(lists).toHaveLength(2);
    expect(within(screen.getByTestId('author-info')).getByRole('list', { name: '소셜 링크' })).toBe(
      lists[0],
    );
    expect(container.querySelector('section#contact')!.contains(lists[1]!)).toBe(true);
  });
});

describe('/about: 데이터가 없는 섹션은 통째로 생략 (규약 2)', () => {
  it('기술이 0개면 기술 로고 섹션(제목 포함)만 없다', async () => {
    mocks.loadTechStacks.mockResolvedValue([]);

    const { container } = await renderPage();

    expect(screen.queryByRole('heading', { name: 'Experience with' })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: '기술 스택' })).not.toBeInTheDocument();
    expect(screen.getByTestId('author-info')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Experience' })).toBeInTheDocument();
    expect(container.querySelector('section#contact')).not.toBeNull();
  });

  it('경력이 0개면 경력 섹션(제목 포함)만 없다', async () => {
    mocks.loadExperiences.mockResolvedValue([]);

    const { container } = await renderPage();

    expect(screen.queryByRole('heading', { name: 'Experience' })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: '경력' })).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: '기술 스택' })).toBeInTheDocument();
    expect(container.querySelector('section#contact')).not.toBeNull();
  });

  it('기술·경력이 모두 0개여도 작성자 소개와 연락처는 있다', async () => {
    mocks.loadTechStacks.mockResolvedValue([]);
    mocks.loadExperiences.mockResolvedValue([]);

    const { container } = await renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Dummy Kim' })).toBeInTheDocument();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Contact']);
    expect(container.querySelector('section#contact')).not.toBeNull();
  });
});

describe('/about: 복사 방지 (규약 14)', () => {
  it('이름·소개문·경력 설명·연락처 제목은 .allow-select 밖이다', async () => {
    await renderPage();

    const bio = screen.getByText(
      (_, node) => node?.tagName === 'P' && node.textContent === PROFILE.bio,
    );
    const protectedElements = [
      screen.getByRole('heading', { level: 1 }),
      bio,
      screen.getByText('첫째 경력 설명'),
      screen.getByRole('heading', { level: 2, name: 'Contact' }),
    ];
    for (const element of protectedElements) expect(element.closest('.allow-select')).toBeNull();
  });

  it('.allow-select는 작성자 소개의 소셜과 연락처의 이메일·소셜에 있다', async () => {
    const { container } = await renderPage();

    const contact = container.querySelector<HTMLElement>('section#contact')!;
    expect(
      within(contact).getByRole('link', { name: 'dummy@example.com' }).closest('.allow-select'),
    ).not.toBeNull();
    for (const link of screen.getAllByRole('link', { name: 'GitHub (새 탭)' })) {
      expect(link.closest('.allow-select')).not.toBeNull();
    }
  });
});

describe('/about: 메타데이터 (규약 4)', () => {
  const metadata = async () => (await loadModule()).generateMetadata();

  it('제목은 "About"이다', async () => {
    expect((await metadata()).title).toBe('About');
  });

  it('설명은 bio의 줄바꿈을 공백으로 바꾼 값이다', async () => {
    expect((await metadata()).description).toBe('첫째 줄 소개입니다. 둘째 줄 소개입니다.');
  });

  it('설명은 앞 160자까지만이다', async () => {
    const bio = `${'가'.repeat(100)}\n${'나'.repeat(100)}`;
    mocks.loadProfile.mockResolvedValue({ ...PROFILE, bio });

    const description = (await metadata()).description as string;

    expect(description).toBe(`${'가'.repeat(100)} ${'나'.repeat(59)}`);
    expect(description).toHaveLength(160);
  });

  it('160자 이하이면 그대로(자르지도 말줄임을 붙이지도 않는다)', async () => {
    const bio = '다'.repeat(160);
    mocks.loadProfile.mockResolvedValue({ ...PROFILE, bio });

    expect((await metadata()).description).toBe(bio);
  });

  it('canonical은 /about이다', async () => {
    const canonical = (await metadata()).alternates?.canonical;

    expect(new URL(String(canonical), 'http://site.dummy.invalid:3000').pathname).toBe('/about');
  });

  it('메타데이터는 프로필만 조회하고 경력·기술 스택은 부르지 않는다', async () => {
    await metadata();

    expect(mocks.loadProfile).toHaveBeenCalled();
    expect(mocks.loadExperiences).not.toHaveBeenCalled();
    expect(mocks.loadTechStacks).not.toHaveBeenCalled();
  });

  it('조회가 실패하면 메타데이터도 오류를 삼키지 않는다', async () => {
    mocks.loadProfile.mockRejectedValue(new Error('프로필 조회 실패'));

    await expect(metadata()).rejects.toThrow('프로필 조회 실패');
  });
});
