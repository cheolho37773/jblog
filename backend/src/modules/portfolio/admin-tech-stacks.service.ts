import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { runInTransaction, type Scope, type Tx } from '../admin-posts/admin-post-transaction';
import { slugCandidates, slugify } from '../admin-posts/slug';
import { RevalidateOutbox } from '../revalidate/revalidate-outbox.service';
import type {
  CreateTechStackDto,
  ReorderIdsDto,
  UpdateTechStackDto,
} from './dto/portfolio-request.dto';
import type { AdminTechStackDto } from './dto/portfolio-response.dto';
import {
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

// 기술스택은 공개 목록과 프로젝트의 기술 표시(카드·상세)에 모두 쓰이므로 두 태그를 함께 무효화한다(§5.7-①).
const TECH_STACK_CHANGED_EVENT = {
  tags: ['tech-stacks', 'projects'],
  reason: REASON_TECH_STACK_CHANGED,
};

// 생성은 구조 잠금으로 줄 서므로 생성끼리는 유일 제약에 걸리지 않는다. 잠금 밖의 수정이 같은 값을
// 먼저 커밋한 드문 경우에만 다시 시도한다.
const MAX_CREATE_ATTEMPTS = 3;

// 유일해야 하는 두 필드. slug는 직접 적었을 때만 담긴다(자동 slug는 겹치면 다음 후보를 쓴다).
interface UniqueFields {
  name?: string;
  slug?: string;
}

// 자동 slug는 카테고리와 같다: 이름으로 만들고, 남는 글자가 없으면 tech-<id>, 겹치면 -2, -3 …
async function pickFreeTechStackSlug(tx: Tx, name: string, id: number): Promise<string> {
  const base = slugify(name) || `tech-${id}`;
  const taken = await techStackSlugsLike(tx, base);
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

  list(): Promise<AdminTechStackDto[]> {
    return listAdminTechStacks(this.prisma);
  }

  async create(dto: CreateTechStackDto): Promise<AdminTechStackDto> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.transact((scope) => this.createInTransaction(scope, dto));
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        await this.throwIfTakenIn(this.prisma, dto);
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
      await this.throwIfTakenIn(this.prisma, dto, id);
      throw error;
    }
  }

  reorder(dto: ReorderIdsDto): Promise<AdminTechStackDto[]> {
    return this.transact(async ({ tx, record }) => {
      // 구조 잠금으로 생성·삭제와 줄 세워, 비교한 집합이 저장할 때까지 그대로이게 한다.
      await lockTechStackStructure(tx);
      const current = await listAdminTechStacks(tx);
      const currentIds = current.map((stack) => stack.id);
      if (!isSameIdSet(dto.ids, currentIds)) throw techStackOrderOutdated(current);
      // 배열 순서대로 sortOrder를 0부터 다시 매긴다.
      await tx.$executeRaw`
        UPDATE tech_stacks SET sort_order = ordered.position - 1
          FROM unnest(${dto.ids}::int[]) WITH ORDINALITY AS ordered(id, position)
         WHERE tech_stacks.id = ordered.id`;
      await record(TECH_STACK_CHANGED_EVENT);
      return listAdminTechStacks(tx);
    });
  }

  // 프로젝트 연결(project_tech_stacks)은 외래 키의 CASCADE로 함께 지워지고 프로젝트는 남는다.
  remove(id: number): Promise<void> {
    return this.transact(async ({ tx, record }) => {
      await lockTechStackStructure(tx);
      if (!(await lockTechStackRow(tx, id))) throw techStackNotFound();
      await tx.techStack.delete({ where: { id } });
      await record(TECH_STACK_CHANGED_EVENT);
    });
  }

  // ---------- 본체 ----------

  private async createInTransaction(
    { tx, record }: Scope,
    dto: CreateTechStackDto,
  ): Promise<AdminTechStackDto> {
    await lockTechStackStructure(tx);
    await this.throwIfTakenIn(tx, dto);
    // 영문·숫자가 없는 이름이면 `tech-<id>`를 써야 하므로 id를 먼저 받는다.
    const id = await allocateTechStackId(tx);
    await tx.techStack.create({
      data: {
        id,
        name: dto.name,
        slug: dto.slug ?? (await pickFreeTechStackSlug(tx, dto.name, id)),
        iconKey: dto.iconKey,
        category: dto.category ?? null,
        showOnHome: dto.showOnHome ?? true,
        sortOrder: await nextTechStackSortOrder(tx),
      },
    });
    await record(TECH_STACK_CHANGED_EVENT);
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
    const changes = pickChanged(current, dto, UPDATABLE_FIELDS);
    if (Object.keys(changes).length === 0) return current;
    await this.throwIfTakenIn(tx, dto, id);
    await tx.techStack.update({ where: { id }, data: changes });
    await record(TECH_STACK_CHANGED_EVENT);
    return this.loadOrThrow(tx, id);
  }

  // 이름은 항상, slug는 직접 적었을 때만 검사한다. 자기 자신(exceptId)과 같은 값은 중복이 아니다.
  private async throwIfTakenIn(
    db: PortfolioDb,
    { name, slug }: UniqueFields,
    exceptId?: number,
  ): Promise<void> {
    if (name !== undefined && (await isTechStackNameTaken(db, name, exceptId))) {
      throw techStackNameTaken();
    }
    if (slug !== undefined && (await isTechStackSlugTaken(db, slug, exceptId))) {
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
