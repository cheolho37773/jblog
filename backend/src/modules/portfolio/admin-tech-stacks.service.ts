import { Injectable } from '@nestjs/common';
import { TechStackScope } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { runInTransaction, type Scope, type Tx } from '../admin-posts/admin-post-transaction';
import { slugCandidates, slugify } from '../admin-posts/slug';
import { RevalidateOutbox } from '../revalidate/revalidate-outbox.service';
import type {
  CreateTechStackDto,
  TechStackOrderDto,
  UpdateTechStackDto,
} from './dto/portfolio-request.dto';
import type { AdminTechStackDto } from './dto/portfolio-response.dto';
import {
  projectTechStackNotOnHome,
  techStackNameTaken,
  techStackNotFound,
  techStackOrderOutdated,
  techStackSlugTaken,
} from './portfolio-errors';
import { pickChanged } from './portfolio-changes';
import {
  allocateTechStackId,
  findAdminTechStack,
  isSameIdSet,
  isTechStackNameTaken,
  isTechStackSlugTaken,
  isUniqueViolation,
  listAdminTechStacks,
  lockTechStackRow,
  lockTechStackStructure,
  nextTechStackSortOrder,
  type PortfolioDb,
  techStackSlugsLike,
} from './portfolio-queries';

export const REASON_TECH_STACK_CHANGED = 'tech_stack_changed';

// About용(ABOUT) 기술은 공개 기술 목록에만, 프로젝트용(PROJECT) 기술은 프로젝트의 기술 표시(카드·상세·필터)에도
// 쓰이므로 PROJECT 변경은 두 태그를 함께 무효화한다(§5.7-①, M4-09b 규약 7).
const changedEventOf = (scope: TechStackScope): { tags: string[]; reason: string } => ({
  tags: scope === TechStackScope.PROJECT ? ['tech-stacks', 'projects'] : ['tech-stacks'],
  reason: REASON_TECH_STACK_CHANGED,
});

// 생성은 구조 잠금으로 줄 서므로 생성끼리는 유일 제약에 걸리지 않는다. 잠금 밖의 수정이 같은 값을
// 먼저 커밋한 드문 경우에만 다시 시도한다.
const MAX_CREATE_ATTEMPTS = 3;

// 유일해야 하는 두 필드. slug는 직접 적었을 때만 담긴다(자동 slug는 겹치면 다음 후보를 쓴다).
interface UniqueFields {
  scope: TechStackScope;
  name?: string;
  slug?: string;
}

// 자동 slug는 카테고리와 같다: 이름으로 만들고, 남는 글자가 없으면 tech-<id>, 겹치면 -2, -3 …
async function pickFreeTechStackSlug(
  tx: Tx,
  { scope, name, id }: { scope: TechStackScope; name: string; id: number },
): Promise<string> {
  const base = slugify(name) || `tech-${id}`;
  const taken = await techStackSlugsLike(tx, scope, base);
  for (const candidate of slugCandidates(base)) {
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error('unreachable: slug 후보는 끝나지 않는다');
}

const UPDATABLE_FIELDS = ['name', 'slug', 'iconKey', 'category', 'showOnHome'] as const;

// 관리자 기술스택 관리 (백엔드 §5.1-e). 잠금 순서: 구조 advisory → 기술스택 행.
@Injectable()
export class AdminTechStacksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
  ) {}

  list(scope: TechStackScope = TechStackScope.ABOUT): Promise<AdminTechStackDto[]> {
    return listAdminTechStacks(this.prisma, scope);
  }

  async create(dto: CreateTechStackDto): Promise<AdminTechStackDto> {
    const scope = dto.scope ?? TechStackScope.ABOUT;
    // 잠금·쓰기 전에 거부해 행도 이벤트도 남기지 않는다.
    if (scope === TechStackScope.PROJECT && dto.showOnHome === true) {
      throw projectTechStackNotOnHome();
    }
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.transact((transaction) => this.createInTransaction(transaction, dto));
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        await this.throwIfTakenIn(this.prisma, { ...dto, scope });
        if (attempt >= MAX_CREATE_ATTEMPTS) throw error;
      }
    }
  }

  async update(id: number, dto: UpdateTechStackDto): Promise<AdminTechStackDto> {
    try {
      return await this.transact((scope) => this.updateInTransaction(scope, id, dto));
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // 미리 확인한 뒤 같은 이름·slug가 동시에 커밋됐다. 500이 아니라 같은 409로 돌려준다.
      const current = await findAdminTechStack(this.prisma, id);
      if (current !== null) {
        await this.throwIfTakenIn(this.prisma, { ...dto, scope: current.scope }, id);
      }
      throw error;
    }
  }

  reorder(dto: TechStackOrderDto): Promise<AdminTechStackDto[]> {
    const scope = dto.scope ?? TechStackScope.ABOUT;
    return this.transact(async ({ tx, record }) => {
      // 구조 잠금으로 생성·삭제와 줄 세워, 비교한 집합이 저장할 때까지 그대로이게 한다.
      await lockTechStackStructure(tx);
      // 그 목록의 기술만 비교한다. 다른 목록의 id가 섞이면 집합이 달라 409다.
      const current = await listAdminTechStacks(tx, scope);
      const currentIds = current.map((stack) => stack.id);
      if (!isSameIdSet(dto.ids, currentIds)) throw techStackOrderOutdated(current);
      // 배열 순서대로 sortOrder를 0부터 다시 매긴다.
      await tx.$executeRaw`
        UPDATE tech_stacks SET sort_order = ordered.position - 1
          FROM unnest(${dto.ids}::int[]) WITH ORDINALITY AS ordered(id, position)
         WHERE tech_stacks.id = ordered.id`;
      await record(changedEventOf(scope));
      return listAdminTechStacks(tx, scope);
    });
  }

  // 프로젝트 연결(project_tech_stacks)은 외래 키의 CASCADE로 함께 지워지고 프로젝트는 남는다.
  remove(id: number): Promise<void> {
    return this.transact(async ({ tx, record }) => {
      await lockTechStackStructure(tx);
      if (!(await lockTechStackRow(tx, id))) throw techStackNotFound();
      const removed = await tx.techStack.delete({ where: { id }, select: { scope: true } });
      await record(changedEventOf(removed.scope));
    });
  }

  // ---------- 본체 ----------

  private async createInTransaction(
    { tx, record }: Scope,
    dto: CreateTechStackDto,
  ): Promise<AdminTechStackDto> {
    await lockTechStackStructure(tx);
    const scope = dto.scope ?? TechStackScope.ABOUT;
    await this.throwIfTakenIn(tx, { ...dto, scope });
    // 영문·숫자가 없는 이름이면 `tech-<id>`를 써야 하므로 id를 먼저 받는다.
    const id = await allocateTechStackId(tx);
    await tx.techStack.create({
      data: {
        id,
        scope,
        name: dto.name,
        slug: dto.slug ?? (await pickFreeTechStackSlug(tx, { scope, name: dto.name, id })),
        iconKey: dto.iconKey,
        category: dto.category ?? null,
        showOnHome: dto.showOnHome ?? scope === TechStackScope.ABOUT,
        sortOrder: await nextTechStackSortOrder(tx, scope),
      },
    });
    await record(changedEventOf(scope));
    return this.loadOrThrow(tx, id);
  }

  private async updateInTransaction(
    { tx, record }: Scope,
    id: number,
    dto: UpdateTechStackDto,
  ): Promise<AdminTechStackDto> {
    // 같은 행의 동시 수정을 줄 세우고, 그사이 삭제되면 404로 끝낸다.
    if (!(await lockTechStackRow(tx, id))) throw techStackNotFound();
    const current = await this.loadOrThrow(tx, id);
    if (current.scope === TechStackScope.PROJECT && dto.showOnHome === true) {
      throw projectTechStackNotOnHome();
    }
    const changes = pickChanged(current, dto, UPDATABLE_FIELDS);
    if (Object.keys(changes).length === 0) return current;
    await this.throwIfTakenIn(tx, { ...dto, scope: current.scope }, id);
    await tx.techStack.update({ where: { id }, data: changes });
    await record(changedEventOf(current.scope));
    return this.loadOrThrow(tx, id);
  }

  // 이름은 항상, slug는 직접 적었을 때만 검사한다. 같은 목록(scope) 안에서만 보고, 자기 자신(exceptId)과 같은 값은 중복이 아니다.
  private async throwIfTakenIn(
    db: PortfolioDb,
    { scope, name, slug }: UniqueFields,
    exceptId?: number,
  ): Promise<void> {
    if (name !== undefined && (await isTechStackNameTaken(db, { scope, name }, exceptId))) {
      throw techStackNameTaken();
    }
    if (slug !== undefined && (await isTechStackSlugTaken(db, { scope, slug }, exceptId))) {
      throw techStackSlugTaken();
    }
  }

  private async loadOrThrow(tx: Tx, id: number): Promise<AdminTechStackDto> {
    const stack = await findAdminTechStack(tx, id);
    if (stack === null) throw techStackNotFound();
    return stack;
  }

  private transact<T>(work: (scope: Scope) => Promise<T>): Promise<T> {
    return runInTransaction(this.prisma, this.outbox, work);
  }
}
