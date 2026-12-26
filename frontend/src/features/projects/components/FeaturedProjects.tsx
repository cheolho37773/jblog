import Link from 'next/link';
import { PORTFOLIO_SECTION_CLASS } from '@/components/layout/portfolio-section-class';
import { Button } from '@/components/ui/Button';
import type { components } from '@/generated/api-types';
import { cn } from '@/lib/cn';
import { ProjectCard } from './ProjectCard';

type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];

// 열은 768 이상 2열, 간격은 1280 이상 30 · 1024 이상 24 · 768 이상 20 · 미만 16 (UI §6.3)
const GRID_CLASS =
  'mt-7 grid grid-cols-1 gap-4 tablet:grid-cols-2 tablet:gap-5 laptop:gap-6 desktop:gap-7.5';

/**
 * Home 대표 프로젝트 (UI §6.3). 프로젝트가 없으면 그리지 않는다(빈 제목·버튼도 없다).
 * "프로젝트 보기" 버튼이 #projects로 올 때 고정 Navbar에 제목이 가리지 않도록 scroll-mt를 둔다.
 */
export function FeaturedProjects({ projects }: { projects: ProjectSummaryDto[] }) {
  if (projects.length === 0) return null;
  return (
    <section id="projects" className={cn(PORTFOLIO_SECTION_CLASS, 'scroll-mt-28')}>
      <h2 className="text-display-section font-display text-gradient-orange text-center uppercase">
        Projects
      </h2>
      <ul aria-label="대표 프로젝트" className={GRID_CLASS}>
        {projects.map((project) => (
          <li key={project.slug}>
            <ProjectCard project={project} headingLevel={3} />
          </li>
        ))}
      </ul>
      <div className="mt-8 flex justify-center">
        <Button asChild variant="outline">
          <Link href="/projects" prefetch={false}>
            View All Projects
          </Link>
        </Button>
      </div>
    </section>
  );
}
