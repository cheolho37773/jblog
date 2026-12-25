import { render, screen } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-05c ① 선작성: HomePortfolio 조립 (지시서 동작 규약 2·4·5·9).
 * - 그릴 것이 없으면 null. 순서: ProfileHero → TechLogoRow → Featured Projects.
 * - Hero의 "프로젝트 보기": Featured Projects를 그리면 #projects, 아니면 /projects.
 * - Hero가 있으면 h1은 헤드라인 하나(숨긴 h1은 없다). Hero가 없으면 HomePortfolio는 h1을 만들지 않는다(page가 sr-only h1을 둔다).
 * 섹션 사이 간격(88·80px)은 E2E(/dev/home-portfolio)가 계산값으로 확인한다.
 */

vi.mock('server-only', () => ({}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

type ProfileDto = components['schemas']['ProfileDto'];
type TechStackDto = components['schemas']['TechStackDto'];
type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];
type Props = {
  profile: ProfileDto | null;
  techStacks: TechStackDto[];
  projects: ProjectSummaryDto[];
};

const MODULE_PATH = './HomePortfolio';

async function renderPortfolio(props: Partial<Props>) {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    HomePortfolio?: ComponentType<Props>;
  };
  if (!mod.HomePortfolio) throw new Error('HomePortfolio export가 없다');
  const Portfolio = mod.HomePortfolio;
  return render(<Portfolio profile={null} techStacks={[]} projects={[]} {...props} />);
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

const heroHeading = () => screen.queryByRole('heading', { level: 1 });
const techHeading = () => screen.queryByRole('heading', { level: 2, name: 'Experience with' });
const projectsHeading = () => screen.queryByRole('heading', { level: 2, name: 'Projects' });
const projectsCta = () => screen.queryByRole('link', { name: '프로젝트 보기' });
const follows = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('HomePortfolio: 그릴 것이 없을 때', () => {
  it('프로필 없음·기술 0개·프로젝트 0개이면 아무것도 그리지 않는다', async () => {
    const { container } = await renderPortfolio({});

    expect(container).toBeEmptyDOMElement();
  });
});

describe('HomePortfolio: 데이터 조합', () => {
  it('프로필만 있으면 Hero만 나오고 "프로젝트 보기"는 /projects로 간다', async () => {
    await renderPortfolio({ profile: PROFILE });

    expect(heroHeading()).toBeInTheDocument();
    expect(techHeading()).not.toBeInTheDocument();
    expect(projectsHeading()).not.toBeInTheDocument();
    expect(projectsCta()).toHaveAttribute('href', '/projects');
  });

  it('기술만 있으면 기술 로고만 나오고 h1은 만들지 않는다', async () => {
    await renderPortfolio({ techStacks: TECH });

    expect(techHeading()).toBeInTheDocument();
    expect(heroHeading()).not.toBeInTheDocument();
    expect(projectsHeading()).not.toBeInTheDocument();
  });

  it('프로젝트만 있으면 대표 프로젝트만 나오고 h1은 만들지 않는다', async () => {
    await renderPortfolio({ projects: PROJECTS });

    expect(projectsHeading()).toBeInTheDocument();
    expect(heroHeading()).not.toBeInTheDocument();
    expect(techHeading()).not.toBeInTheDocument();
  });

  it('프로필 없이 기술·프로젝트가 있으면 둘만 나온다', async () => {
    await renderPortfolio({ techStacks: TECH, projects: PROJECTS });

    expect(heroHeading()).not.toBeInTheDocument();
    expect(techHeading()).toBeInTheDocument();
    expect(projectsHeading()).toBeInTheDocument();
  });

  it('프로필 + 기술이 있고 프로젝트가 없으면 "프로젝트 보기"는 /projects로 간다', async () => {
    await renderPortfolio({ profile: PROFILE, techStacks: TECH });

    expect(techHeading()).toBeInTheDocument();
    expect(projectsHeading()).not.toBeInTheDocument();
    expect(projectsCta()).toHaveAttribute('href', '/projects');
  });

  it('프로필 + 프로젝트가 있으면 "프로젝트 보기"는 #projects로 간다', async () => {
    const { container } = await renderPortfolio({ profile: PROFILE, projects: PROJECTS });

    expect(projectsCta()).toHaveAttribute('href', '#projects');
    expect(container.querySelector('#projects')).not.toBeNull();
  });
});

describe('HomePortfolio: 모두 있을 때', () => {
  it('Hero → 기술 로고 → 대표 프로젝트 순서이다', async () => {
    await renderPortfolio({ profile: PROFILE, techStacks: TECH, projects: PROJECTS });

    expect(follows(heroHeading()!, techHeading()!)).toBe(true);
    expect(follows(techHeading()!, projectsHeading()!)).toBe(true);
  });

  it('h1은 헤드라인 하나뿐이고 숨긴 "jblog" h1은 없다', async () => {
    await renderPortfolio({ profile: PROFILE, techStacks: TECH, projects: PROJECTS });

    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('더미');
    expect(screen.queryByRole('heading', { level: 1, name: 'jblog' })).not.toBeInTheDocument();
  });

  it('#projects 앵커 대상은 문서에 하나뿐이다', async () => {
    const { container } = await renderPortfolio({
      profile: PROFILE,
      techStacks: TECH,
      projects: PROJECTS,
    });

    expect(container.querySelectorAll('#projects')).toHaveLength(1);
  });
});
