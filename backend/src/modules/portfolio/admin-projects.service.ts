import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { runInTransaction, type Scope, type Tx } from '../admin-posts/admin-post-transaction';
import { clearMediaUsages, MediaUsageService, projectOwner } from '../media/media-usage.service';
import { RevalidateOutbox, type RevalidateRecord } from '../revalidate/revalidate-outbox.service';
import type {
  CreateProjectDto,
  ReorderIdsDto,
  UpdateProjectDto,
} from './dto/portfolio-request.dto';
import type { AdminProjectDto, AdminProjectListItemDto } from './dto/portfolio-response.dto';
import { assertDatesInOrder, pickChanged } from './portfolio-changes';
import {
  projectNotFound,
  projectOrderOutdated,
  projectSlugTaken,
  projectTechStackMissing,
  thumbnailRequired,
} from './portfolio-errors';
import { fromDateOnly } from './portfolio-mapper';
import { isSameIdSet, isUniqueViolation, type PortfolioDb } from './portfolio-queries';
import {
  allocateProjectId,
  findAdminProject,
  isProjectSlugTaken,
  listAdminProjects,
  lockProjectRow,
  lockProjectStructure,
  lockTechStacksForLink,
  nextProjectSortOrder,
  readInSnapshot,
  replaceTechStackLinks,
  saveProjectOrder,
} from './project-queries';
import { projectSlugCandidates } from './project-slug';

export const REASON_PROJECT_CHANGED = 'project_changed';
const PROJECT_LIST_TAG = 'projects';

// 생성은 구조 잠금으로 줄 서므로 생성끼리는 유일 제약에 걸리지 않는다. 잠금 밖의 slug 수정이 같은 값을
// 먼저 커밋한 드문 경우에만 다시 시도한다.
const MAX_CREATE_ATTEMPTS = 3;

const UPDATABLE_FIELDS = [
  'title',
  'summary',
  'slug',
  'contentMd',
  'thumbnailUrl',
  'role',
  'startedOn',
  'endedOn',
  'githubUrl',
  'demoUrl',
  'isFeatured',
  'isPublished',
] as const;
type UpdatableField = (typeof UPDATABLE_FIELDS)[number];
type ProjectChanges = Partial<Pick<AdminProjectDto, UpdatableField>>;

// 목록과 상세 캐시를 함께 무효화한다. slug가 바뀌면 이전·새 slug를 모두 담는다(규약 3절).
function projectChangedEvent(...slugs: string[]): RevalidateRecord {
  const detailTags = [...new Set(slugs)].map((slug) => `project:${slug}`);
  return { tags: [PROJECT_LIST_TAG, ...detailTags], reason: REASON_PROJECT_CHANGED };
}

// 빈 본문은 "본문 없음"과 같다(규약 A8). undefined(보내지 않음)는 그대로 둔다.
function emptyToNull(contentMd: string | null | undefined): string | null | undefined {
  return contentMd === '' ? null : contentMd;
}

const toNullableDate = (text: string | null | undefined): Date | null =>
  text === null || text === undefined ? null : fromDateOnly(text);

// 요청의 날짜 문자열만 DATE 컬럼 값으로 바꾼다.
function toColumns({ startedOn, endedOn, ...rest }: ProjectChanges): Prisma.ProjectUpdateInput {
  return {
    ...rest,
    ...(startedOn !== undefined && { startedOn: toNullableDate(startedOn) }),
    ...(endedOn !== undefined && { endedOn: toNullableDate(endedOn) }),
  };
}

type RuleFields = Pick<AdminProjectDto, 'isPublished' | 'thumbnailUrl' | 'startedOn' | 'endedOn'>;

// 저장될 최종 값으로 검사한다(규약 A4~A6).
function assertStorable(project: RuleFields): void {
  if (project.isPublished && project.thumbnailUrl === null) throw thumbnailRequired();
  assertDatesInOrder(project.startedOn, project.endedOn);
}

const isSameOrder = (a: number[], b: number[]): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

async function pickFreeProjectSlug(tx: Tx, title: string, id: number): Promise<string> {
  for (const candidate of projectSlugCandidates(title, id)) {
    if (!(await isProjectSlugTaken(tx, candidate))) return candidate;
  }
  throw new Error('unreachable: slug 후보는 끝나지 않는다');
}

// 관리자 프로젝트 관리 (백엔드 §5.1-e). 동시 수정은 버전 검사 없이 나중 저장이 이긴다.
// 잠금 순서: 구조 advisory → 프로젝트 행 → tech_stacks 행(id 순) → media 행(id 순).
@Injectable()
export class AdminProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
    private readonly usages: MediaUsageService,
  ) {}

  list(): Promise<AdminProjectListItemDto[]> {
    return listAdminProjects(this.prisma);
  }

  detail(id: number): Promise<AdminProjectDto> {
    return readInSnapshot(this.prisma, (tx) => this.loadOrThrow(tx, id));
  }

  async create(dto: CreateProjectDto): Promise<AdminProjectDto> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.transact((scope) => this.createInTransaction(scope, dto));
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        await this.throwIfSlugTaken(this.prisma, dto.slug);
        if (attempt >= MAX_CREATE_ATTEMPTS) throw error;
      }
    }
  }

  async update(id: number, dto: UpdateProjectDto): Promise<AdminProjectDto> {
    try {
      return await this.transact((scope) => this.updateInTransaction(scope, id, dto));
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // 미리 확인한 뒤 같은 slug가 동시에 커밋됐다. 500이 아니라 같은 409로 돌려준다.
      await this.throwIfSlugTaken(this.prisma, dto.slug, id);
      throw error;
    }
  }

  reorder({ ids }: ReorderIdsDto): Promise<AdminProjectListItemDto[]> {
    return this.transact(async ({ tx, record }) => {
      // 구조 잠금으로 생성·삭제와 줄 세워, 비교한 집합이 저장할 때까지 그대로이게 한다.
      await lockProjectStructure(tx);
      const current = await listAdminProjects(tx);
      const currentIds = current.map((project) => project.id);
      if (!isSameIdSet(ids, currentIds)) throw projectOrderOutdated(current);
      await saveProjectOrder(tx, ids);
      await record(projectChangedEvent());
      return listAdminProjects(tx);
    });
  }

  // 기술 연결은 외래 키의 CASCADE로 함께 지워지고 기술스택은 남는다. 사용처는 외래 키가 없어 직접 지운다.
  remove(id: number): Promise<void> {
    return this.transact(async ({ tx, record }) => {
      await lockProjectStructure(tx);
      if (!(await lockProjectRow(tx, id))) throw projectNotFound();
      await clearMediaUsages(tx, projectOwner(id));
      const { slug } = await tx.project.delete({ where: { id }, select: { slug: true } });
      await record(projectChangedEvent(slug));
    });
  }

  // ---------- 본체 ----------

  private async createInTransaction(
    { tx, record }: Scope,
    dto: CreateProjectDto,
  ): Promise<AdminProjectDto> {
    const { techStackIds = [], slug: requestedSlug, startedOn, endedOn, ...fields } = dto;
    const isPublished = dto.isPublished ?? false;
    assertStorable({
      isPublished,
      thumbnailUrl: dto.thumbnailUrl ?? null,
      startedOn: startedOn ?? null,
      endedOn: endedOn ?? null,
    });

    await lockProjectStructure(tx);
    await this.throwIfSlugTaken(tx, requestedSlug);
    // 영문·숫자가 없는 제목이면 `project-<id>`를 써야 하므로 id를 먼저 받는다.
    const id = await allocateProjectId(tx);
    const slug = requestedSlug ?? (await pickFreeProjectSlug(tx, dto.title, id));
    await tx.project.create({
      data: {
        ...fields,
        id,
        slug,
        contentMd: emptyToNull(dto.contentMd),
        startedOn: toNullableDate(startedOn),
        endedOn: toNullableDate(endedOn),
        sortOrder: await nextProjectSortOrder(tx),
      },
    });
    await this.linkTechStacks(tx, id, techStackIds);
    const created = await this.loadOrThrow(tx, id);
    await this.replaceMediaUsages(tx, created);
    // 비공개로 만든 프로젝트는 공개 화면 어디에도 없으므로 지울 캐시가 없다.
    if (isPublished) await record(projectChangedEvent(slug));
    return created;
  }

  private async updateInTransaction(
    { tx, record }: Scope,
    id: number,
    dto: UpdateProjectDto,
  ): Promise<AdminProjectDto> {
    // 행을 잠근 뒤에 읽어야 두 수정이 합쳐져 공개·날짜 규칙을 깨는 상태가 저장되지 않는다(규약 L3).
    if (!(await lockProjectRow(tx, id))) throw projectNotFound();
    const current = await this.loadOrThrow(tx, id);
    const requested = { ...dto, contentMd: emptyToNull(dto.contentMd) };
    const changes: ProjectChanges = pickChanged(current, requested, UPDATABLE_FIELDS);
    const currentStackIds = current.techStacks.map((stack) => stack.id);
    const areLinksChanged =
      dto.techStackIds !== undefined && !isSameOrder(dto.techStackIds, currentStackIds);
    if (Object.keys(changes).length === 0 && !areLinksChanged) return current;

    assertStorable({ ...current, ...changes });
    await this.throwIfSlugTaken(tx, changes.slug, id);
    // 기술 연결만 바뀌어도 프로젝트가 바뀐 것이므로 updatedAt을 직접 적는다(규약 A9).
    await tx.project.update({
      where: { id },
      data: { ...toColumns(changes), updatedAt: new Date() },
    });
    if (areLinksChanged) await this.linkTechStacks(tx, id, dto.techStackIds!);
    const updated = await this.loadOrThrow(tx, id);
    if (changes.thumbnailUrl !== undefined || changes.contentMd !== undefined) {
      await this.replaceMediaUsages(tx, updated);
    }
    await record(projectChangedEvent(current.slug, updated.slug));
    return updated;
  }

  private async linkTechStacks(tx: Tx, id: number, techStackIds: number[]): Promise<void> {
    if (!(await lockTechStacksForLink(tx, techStackIds))) throw projectTechStackMissing();
    await replaceTechStackLinks(tx, id, techStackIds);
  }

  // 비공개 프로젝트도 기록해, 공개하기 전에 쓰는 파일이 지워지지 않게 한다(규약 M1).
  private replaceMediaUsages(tx: Tx, project: AdminProjectDto): Promise<void> {
    return this.usages.replaceUsages(tx, projectOwner(project.id), {
      contentMd: project.contentMd ?? '',
      coverImageUrl: project.thumbnailUrl,
    });
  }

  // slug를 직접 적지 않았으면(undefined) 검사할 것이 없다.
  private async throwIfSlugTaken(
    db: PortfolioDb,
    slug: string | undefined,
    exceptId?: number,
  ): Promise<void> {
    if (slug === undefined) return;
    if (await isProjectSlugTaken(db, slug, exceptId)) throw projectSlugTaken();
  }

  private async loadOrThrow(tx: Tx, id: number): Promise<AdminProjectDto> {
    const project = await findAdminProject(tx, id);
    if (project === null) throw projectNotFound();
    return project;
  }

  private transact<T>(work: (scope: Scope) => Promise<T>): Promise<T> {
    return runInTransaction(this.prisma, this.outbox, work);
  }
}
