import type { Metadata } from 'next';
import { Container } from '@/components/layout/Container';
import { HomePortfolio } from '@/features/home/components/HomePortfolio';
import type { HomePortfolioData } from '@/features/home/lib/load-home-portfolio';
import type { components } from '@/generated/api-types';

// 개발 전용 페이지다. JBLOG_DEV_PAGES=1 빌드에서만 라우트가 되고 운영 빌드에는 들어가지 않는다 (next.config.ts).
export const metadata: Metadata = {
  title: 'Home Portfolio (dev)',
  robots: { index: false, follow: false },
};

type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];
type TechStackDto = components['schemas']['TechStackDto'];

const MINIMAL_CASE = 'minimal';

// 예시 값은 모두 더미다. 이미지는 /dev/components 페이지와 같은 E2E 픽스처 경로다.
const FULL_PROFILE: HomePortfolioData['profile'] = {
  name: 'Dummy Kim',
  title: 'Backend Developer',
  headline: '안녕하세요,\n**백엔드 개발자** 더미입니다',
  intro: '더미 소개문입니다. 예시 문장을 여러 줄로 채워\n줄바꿈과 가운데 정렬을 확인합니다.',
  bio: '더미 약력',
  email: 'hello@example.com',
  avatarUrl: '/dev/avatar-dummy.png',
  resumeUrl: 'https://example.com/dummy-resume.pdf',
  socialLinks: [],
};

const MINIMAL_PROFILE: HomePortfolioData['profile'] = {
  ...FULL_PROFILE,
  avatarUrl: null,
  resumeUrl: null,
};

const tech = (name: string, iconKey: string): TechStackDto => ({
  name,
  slug: iconKey,
  iconKey,
  category: null,
});

const FULL_TECH_STACKS: TechStackDto[] = [
  tech('TypeScript', 'typescript'),
  tech('Next.js', 'nextdotjs'),
  tech('React', 'react'),
  tech('PostgreSQL', 'postgresql'),
  tech('Docker', 'docker'),
];

// 아이콘 키가 라이브러리에 없으면 이름 글자로 보이는 경우를 함께 보여 준다
const MINIMAL_TECH_STACKS: TechStackDto[] = [
  tech('TypeScript', 'typescript'),
  tech('Dummy Tool', 'dummy-unknown-icon'),
  tech('Docker', 'docker'),
];

const THUMBNAILS = [
  '/uploads/fixtures/cover-indigo.png',
  '/uploads/fixtures/cover-rose.png',
  '/uploads/fixtures/cover-emerald.png',
  '/uploads/fixtures/cover-amber.png',
];

const project = (index: number): ProjectSummaryDto => ({
  slug: `example-project-${index + 1}`,
  title: `예시 프로젝트 ${index + 1}`,
  summary:
    '해결한 문제를 한 줄로 설명하는 더미 요약입니다. 길어지면 한 줄에서 말줄임으로 잘립니다.',
  role: index % 2 === 0 ? 'Backend' : 'Full-stack',
  startedOn: `${2023 + index}-03-01`,
  endedOn: null,
  isFeatured: true,
  thumbnailUrl: THUMBNAILS[index % THUMBNAILS.length]!,
  techStacks: [
    tech('TypeScript', 'typescript'),
    tech('NestJS', 'nestjs'),
    tech('Prisma', 'prisma'),
  ],
});

const FULL_PROJECTS = THUMBNAILS.map((_, index) => project(index));

const FULL_CASE: HomePortfolioData = {
  profile: FULL_PROFILE,
  techStacks: FULL_TECH_STACKS,
  projects: FULL_PROJECTS,
};

const MINIMAL_CASE_DATA: HomePortfolioData = {
  profile: MINIMAL_PROFILE,
  techStacks: MINIMAL_TECH_STACKS,
  projects: [],
};

type PageProps = { searchParams: Promise<{ case?: string }> };

/** Home 포트폴리오 영역 예시. 기본은 전체, `?case=minimal`은 아바타·이력서·프로젝트가 없는 경우다. */
export default async function HomePortfolioDevPage({ searchParams }: PageProps) {
  const { case: caseName } = await searchParams;
  const example = caseName === MINIMAL_CASE ? MINIMAL_CASE_DATA : FULL_CASE;
  return (
    <main data-testid="home-portfolio-preview">
      {/* Home과 같은 Container와 위 여백(Hero가 있을 때 96px) */}
      <Container className="pt-24 pb-25">
        <HomePortfolio {...example} />
      </Container>
    </main>
  );
}
