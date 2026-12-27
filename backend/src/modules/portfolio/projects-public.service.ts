import { Injectable } from '@nestjs/common';
import { type Prisma, type Project, TechStackScope } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SLUG_PATTERN } from '../admin-posts/dto/admin-post-requests.dto';
import type { PublicProjectsQueryDto } from './dto/portfolio-query.dto';
import type {
  AdminProjectTechStackDto,
  InternalProjectDto,
  ProjectDetailDto,
  ProjectSummaryDto,
} from './dto/portfolio-response.dto';
import { projectNotFound } from './portfolio-errors';
import { toInternalProject, toProjectDetail, toProjectSummary } from './project-mapper';
import {
  PROJECT_ORDER,
  readInSnapshot,
  techStacksByProject,
  techStacksOfProject,
} from './project-queries';

// ?featured= 는 이 값일 때만 필터가 된다. 그 밖의 값은 필터 없음(400이 아니다, 규약 P2).
const FEATURED_FILTER_ON = 'true';

interface PublishedProject {
  project: Project;
  techStacks: AdminProjectTechStackDto[];
}

// 공개·내부 프로젝트 조회 (백엔드 §4.4·§4.5·§5.1-e). 공개된 프로젝트만 본다.
@Injectable()
export class ProjectsPublicService {
  constructor(private readonly prisma: PrismaService) {}

  async list({ featured, tech }: PublicProjectsQueryDto): Promise<ProjectSummaryDto[]> {
    // 형식에 맞지 않는 slug는 있을 수 없으므로 DB에 묻지 않는다(NUL 문자처럼 DB가 오류를 내는 값도 걸러진다).
    if (tech !== undefined && !SLUG_PATTERN.test(tech)) return [];
    const where: Prisma.ProjectWhereInput = {
      isPublished: true,
      ...(featured === FEATURED_FILTER_ON && { isFeatured: true }),
      ...(tech !== undefined && {
        techStacks: { some: { techStack: { slug: tech, scope: TechStackScope.PROJECT } } },
      }),
    };
    return readInSnapshot(this.prisma, async (tx) => {
      const projects = await tx.project.findMany({
        where,
        omit: { contentMd: true },
        orderBy: PROJECT_ORDER,
      });
      const stacks = await techStacksByProject(
        tx,
        projects.map((project) => project.id),
      );
      return projects.map((project) => toProjectSummary(project, stacks.get(project.id)!));
    });
  }

  async getDetail(slug: string): Promise<ProjectDetailDto> {
    const { project, techStacks } = await this.readPublished(slug);
    return toProjectDetail(project, techStacks);
  }

  // 원문을 포함한다. 내부 키로 보호된 경로에서만 부른다(§4.5).
  async getInternalDetail(slug: string): Promise<InternalProjectDto> {
    const { project, techStacks } = await this.readPublished(slug);
    return { project: toInternalProject(project, techStacks) };
  }

  // 없음·비공개·이전 slug를 구분하지 않고 모두 같은 404로 답한다(규약 P1).
  private async readPublished(slug: string): Promise<PublishedProject> {
    if (!SLUG_PATTERN.test(slug)) throw projectNotFound();
    return readInSnapshot(this.prisma, async (tx) => {
      const project = await tx.project.findFirst({ where: { slug, isPublished: true } });
      if (project === null) throw projectNotFound();
      return { project, techStacks: await techStacksOfProject(tx, project.id) };
    });
  }
}
