import type { components } from '@/generated/api-types';
import { topListCoverLoading } from '@/lib/cover-loading';
import { ProjectCard } from './ProjectCard';

type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];

// 열은 1024 이상 3열 · 768 이상 2열, 간격은 768 이상 20 · 미만 16 (UI §6.3)
const GRID_CLASS = 'grid grid-cols-1 gap-4 tablet:grid-cols-2 tablet:gap-5 laptop:grid-cols-3';

/** 프로젝트 목록 그리드. 순서는 받은 그대로이고 페이지 나눔이 없다. 카드 제목은 h2다. 화면 맨 위 목록이라 첫 줄 그림을 먼저 받는다. */
export function ProjectGrid({ projects }: { projects: ProjectSummaryDto[] }) {
  return (
    <ul aria-label="프로젝트" className={GRID_CLASS}>
      {projects.map((project, index) => (
        <li key={project.slug}>
          <ProjectCard
            project={project}
            headingLevel={2}
            coverLoading={topListCoverLoading(index)}
          />
        </li>
      ))}
    </ul>
  );
}
