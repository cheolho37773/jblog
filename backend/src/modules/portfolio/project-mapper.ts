import type { Project } from '../../generated/prisma/client';
import type {
  AdminProjectDto,
  AdminProjectListItemDto,
  AdminProjectTechStackDto,
  InternalProjectDetailDto,
  ProjectDetailDto,
  ProjectSummaryDto,
  ProjectTechStackDto,
} from './dto/portfolio-response.dto';
import { toDateOnly } from './portfolio-mapper';

// 카드(목록)에는 고른 순서의 앞 3개까지만 보인다(규약 P3).
const CARD_TECH_STACK_LIMIT = 3;

// 원문 없는 프로젝트 행. 공개 응답 매퍼가 원문을 꺼내 쓰지 못하게 하고, 목록은 큰 원문을 아예 읽지 않는다.
export type ProjectMeta = Omit<Project, 'contentMd'>;

const toNullableDateOnly = (date: Date | null): string | null =>
  date === null ? null : toDateOnly(date);

// 공개·내부 응답에는 기술의 id를 넣지 않는다.
function toProjectTechStack(stack: AdminProjectTechStackDto): ProjectTechStackDto {
  return { name: stack.name, slug: stack.slug, iconKey: stack.iconKey };
}

function toCommonFields(row: ProjectMeta): Omit<ProjectSummaryDto, 'techStacks'> {
  return {
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    // 공개 프로젝트는 저장할 때 썸네일을 강제하므로(규약 A5) 여기서는 항상 있다.
    thumbnailUrl: row.thumbnailUrl!,
    role: row.role,
    startedOn: toNullableDateOnly(row.startedOn),
    endedOn: toNullableDateOnly(row.endedOn),
    isFeatured: row.isFeatured,
  };
}

export function toProjectSummary(
  row: ProjectMeta,
  techStacks: AdminProjectTechStackDto[],
): ProjectSummaryDto {
  return {
    ...toCommonFields(row),
    techStacks: techStacks.slice(0, CARD_TECH_STACK_LIMIT).map(toProjectTechStack),
  };
}

export function toProjectDetail(
  row: ProjectMeta,
  techStacks: AdminProjectTechStackDto[],
): ProjectDetailDto {
  return {
    ...toCommonFields(row),
    githubUrl: row.githubUrl,
    demoUrl: row.demoUrl,
    updatedAt: row.updatedAt.toISOString(),
    techStacks: techStacks.map(toProjectTechStack),
  };
}

export function toInternalProject(
  row: Project,
  techStacks: AdminProjectTechStackDto[],
): InternalProjectDetailDto {
  return { ...toProjectDetail(row, techStacks), contentMd: row.contentMd };
}

export function toAdminProjectListItem(row: ProjectMeta): AdminProjectListItemDto {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    thumbnailUrl: row.thumbnailUrl,
    isPublished: row.isPublished,
    isFeatured: row.isFeatured,
    sortOrder: row.sortOrder,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toAdminProject(
  row: Project,
  techStacks: AdminProjectTechStackDto[],
): AdminProjectDto {
  return {
    ...toAdminProjectListItem(row),
    contentMd: row.contentMd,
    role: row.role,
    startedOn: toNullableDateOnly(row.startedOn),
    endedOn: toNullableDateOnly(row.endedOn),
    githubUrl: row.githubUrl,
    demoUrl: row.demoUrl,
    techStacks,
  };
}
