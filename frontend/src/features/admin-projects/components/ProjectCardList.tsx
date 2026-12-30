import type { AdminProjectListItem } from '../lib/project-api';
import { ProjectCard, type ProjectCardHandlers } from './ProjectCard';

// 카드 한 장의 최소 폭. 폭에 맞춰 열 수가 정해지고, 이보다 좁은 화면은 한 열이다(min(…, 100%)).
const GRID_CLASS = 'grid grid-cols-[repeat(auto-fill,minmax(min(330px,100%),1fr))] gap-5';

/** 프로젝트 카드 목록 (지시서 M4-U7 규약 2). 서버 순서 그대로 전체를 그린다. */
export function ProjectCardList({
  projects,
  orderLocked,
  onMove,
  onDelete,
}: ProjectCardHandlers & { projects: AdminProjectListItem[] }) {
  return (
    <ol aria-label="프로젝트 목록" className={GRID_CLASS}>
      {projects.map((project, index) => (
        <ProjectCard
          key={project.id}
          project={project}
          index={index}
          lastIndex={projects.length - 1}
          orderLocked={orderLocked}
          onMove={onMove}
          onDelete={onDelete}
        />
      ))}
    </ol>
  );
}
