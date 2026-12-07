import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RevalidateOutbox } from '../revalidate/revalidate-outbox.service';
import {
  categoryNameTaken,
  categoryNotFound,
  categoryOrderOutdated,
  categoryPostsChanged,
  categorySlugTaken,
} from './admin-category-errors';
import {
  type CategoryDb,
  categorySlugsLike,
  countCategoryPosts,
  findAdminCategory,
  isCategoryNameTaken,
  isCategorySlugTaken,
  listAdminCategories,
  lockCategoryForUpdate,
  lockCategoryStructure,
} from './admin-category-queries';
import { runInTransaction, type Scope, type Tx } from './admin-post-transaction';
import { CategoryTargetsChanged, deleteCategoryOnce, deletionPlanOf } from './category-deletion';
import type {
  CreateCategoryDto,
  DeleteCategoryQueryDto,
  ReorderCategoriesDto,
  UpdateCategoryDto,
} from './dto/admin-category-requests.dto';
import type { AdminCategoryDto } from './dto/admin-post-response.dto';
import { slugCandidates, slugify } from './slug';

export const REASON_CATEGORY_CHANGED = 'category_changed';

// 카테고리 생성·이름·slug·활성·순서 변경은 목록·필터·글 수·상세의 카테고리 표시가 바뀌므로 posts 태그 하나로
// 무효화한다(§5.7-③). 글 상세 fetch에도 posts 태그가 붙어 있어 비활성 글의 404 전환까지 갱신된다.
const CATEGORY_CHANGED_EVENT = { tags: ['posts'], reason: REASON_CATEGORY_CHANGED };

// 대상 글 집합이 잠그는 사이 바뀌면 처음부터 다시 하는 횟수(§5.1-b ③). 넘으면 409 CATEGORY_POSTS_CHANGED.
const MAX_DELETION_RETRIES = 3;

// 생성은 구조 잠금으로 직렬화돼 생성끼리는 유일 제약에 걸리지 않는다. 잠금을 잡지 않는 수정(이름·slug 변경)이
// 같은 값을 먼저 커밋한 드문 경우에만 다시 시도하며, 그런 동시 수정 수만큼이면 충분하다.
const MAX_CREATE_ATTEMPTS = 3;

// 유일해야 하는 두 필드. slug는 직접 적었을 때만 담긴다(자동 slug는 겹치면 다음 후보를 쓴다).
interface UniqueFields {
  name?: string;
  slug?: string;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

async function allocateCategoryId(tx: Tx): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ id: bigint }>>`
    SELECT nextval(pg_get_serial_sequence('categories', 'id')) AS id`;
  return Number(rows[0]!.id);
}

// 자동 slug(§5.1 글 slug 자동 생성 규칙과 같다): 이름으로 만들고, 남는 글자가 없으면 category-<id>, 겹치면 -2, -3 …
async function pickFreeCategorySlug(tx: Tx, name: string, id: number): Promise<string> {
  const base = slugify(name) || `category-${id}`;
  const taken = await categorySlugsLike(tx, base);
  for (const candidate of slugCandidates(base)) {
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error('unreachable: slug 후보는 끝나지 않는다');
}

// 새 카테고리는 맨 뒤(최댓값 + 1). 카테고리가 없으면 0부터 시작한다.
async function nextSortOrder(tx: Tx): Promise<number> {
  const { _max } = await tx.category.aggregate({ _max: { sortOrder: true } });
  return _max.sortOrder === null ? 0 : _max.sortOrder + 1;
}

// 지금 값과 다른 필드만 담는다. 비어 있으면 바뀌는 것이 없다(이벤트도 남기지 않는다).
function changedFieldsOf(
  current: AdminCategoryDto,
  dto: UpdateCategoryDto,
): Prisma.CategoryUpdateInput {
  const changes: Prisma.CategoryUpdateInput = {};
  if (dto.name !== undefined && dto.name !== current.name) changes.name = dto.name;
  if (dto.slug !== undefined && dto.slug !== current.slug) changes.slug = dto.slug;
  if (dto.isActive !== undefined && dto.isActive !== current.isActive) {
    changes.isActive = dto.isActive;
  }
  return changes;
}

function isSameIdSet(requested: number[], current: number[]): boolean {
  const currentIds = new Set(current);
  return requested.length === currentIds.size && requested.every((id) => currentIds.has(id));
}

// 관리자 카테고리 관리(백엔드 §5.1-b). 잠금 순서: 구조 advisory → 글 행 → 카테고리 행(§5.8).
@Injectable()
export class AdminCategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
  ) {}

  list(): Promise<AdminCategoryDto[]> {
    return listAdminCategories(this.prisma);
  }

  async create(dto: CreateCategoryDto): Promise<AdminCategoryDto> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.transact((scope) => this.createInTransaction(scope, dto));
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // 잠금 밖의 수정이 같은 이름·slug를 먼저 커밋했다. 이름·직접 slug면 409, 자동 slug는 다음 후보로 다시 한다.
        await this.throwIfTaken(dto);
        if (attempt >= MAX_CREATE_ATTEMPTS) throw error;
      }
    }
  }

  async update(id: number, dto: UpdateCategoryDto): Promise<AdminCategoryDto> {
    try {
      return await this.transact((scope) => this.updateInTransaction(scope, id, dto));
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // 미리 확인한 뒤 같은 이름·slug가 동시에 커밋됐다. 500이 아니라 같은 409로 돌려준다.
      await this.throwIfTaken(dto, id);
      throw error;
    }
  }

  async reorder(dto: ReorderCategoriesDto): Promise<AdminCategoryDto[]> {
    return this.transact(async ({ tx, record }) => {
      // 구조 잠금으로 생성·삭제와 줄 세워, 비교한 집합이 저장할 때까지 그대로이게 한다.
      await lockCategoryStructure(tx);
      const current = await listAdminCategories(tx);
      if (
        !isSameIdSet(
          dto.ids,
          current.map((category) => category.id),
        )
      ) {
        throw categoryOrderOutdated(current);
      }
      // 배열 순서대로 sortOrder를 0부터 다시 매긴다.
      await tx.$executeRaw`
        UPDATE categories SET sort_order = ordered.position - 1
          FROM unnest(${dto.ids}::int[]) WITH ORDINALITY AS ordered(id, position)
         WHERE categories.id = ordered.id`;
      await record(CATEGORY_CHANGED_EVENT);
      return listAdminCategories(tx);
    });
  }

  // 형식 오류(400)를 참조 여부(409)보다 먼저 검사한다. 대상 글 집합이 잠그는 사이 바뀌면 롤백 후 처음부터 다시 한다.
  async remove(id: number, query: DeleteCategoryQueryDto): Promise<void> {
    const plan = deletionPlanOf(id, query);
    for (let retry = 0; retry <= MAX_DELETION_RETRIES; retry += 1) {
      try {
        await this.transact((scope) => deleteCategoryOnce(scope, id, plan));
        return;
      } catch (error) {
        if (!(error instanceof CategoryTargetsChanged)) throw error;
      }
    }
    throw categoryPostsChanged(await countCategoryPosts(this.prisma, id));
  }

  // ---------- 본체 ----------

  private async createInTransaction(
    { tx, record }: Scope,
    dto: CreateCategoryDto,
  ): Promise<AdminCategoryDto> {
    await lockCategoryStructure(tx);
    await this.throwIfTakenIn(tx, dto);
    // 영문·숫자가 없는 이름이면 `category-<id>`를 써야 하므로 id를 먼저 받는다.
    const id = await allocateCategoryId(tx);
    await tx.category.create({
      data: {
        id,
        name: dto.name,
        slug: dto.slug ?? (await pickFreeCategorySlug(tx, dto.name, id)),
        sortOrder: await nextSortOrder(tx),
        isActive: dto.isActive ?? true,
      },
    });
    await record(CATEGORY_CHANGED_EVENT);
    return this.loadOrThrow(tx, id);
  }

  private async updateInTransaction(
    { tx, record }: Scope,
    id: number,
    dto: UpdateCategoryDto,
  ): Promise<AdminCategoryDto> {
    // 같은 카테고리의 동시 수정을 줄 세우고, 그사이 삭제되면 404로 끝낸다.
    if (!(await lockCategoryForUpdate(tx, id))) throw categoryNotFound();
    const current = await this.loadOrThrow(tx, id);
    const changes = changedFieldsOf(current, dto);
    if (Object.keys(changes).length === 0) return current;
    await this.throwIfTakenIn(tx, dto, id);
    await tx.category.update({ where: { id }, data: changes });
    await record(CATEGORY_CHANGED_EVENT);
    return this.loadOrThrow(tx, id);
  }

  // ---------- 중복 확인 ----------

  // 이름은 항상, slug는 직접 적었을 때만 검사한다. 자기 자신(exceptId)과 같은 값은 중복이 아니다.
  private async throwIfTakenIn(
    db: CategoryDb,
    { name, slug }: UniqueFields,
    exceptId?: number,
  ): Promise<void> {
    if (name !== undefined && (await isCategoryNameTaken(db, name, exceptId))) {
      throw categoryNameTaken();
    }
    if (slug !== undefined && (await isCategorySlugTaken(db, slug, exceptId))) {
      throw categorySlugTaken();
    }
  }

  // 트랜잭션이 유일 제약으로 실패한 뒤, 커밋된 값을 다시 읽어 어느 409인지 가린다.
  private throwIfTaken(fields: UniqueFields, exceptId?: number): Promise<void> {
    return this.throwIfTakenIn(this.prisma, fields, exceptId);
  }

  private async loadOrThrow(tx: Tx, id: number): Promise<AdminCategoryDto> {
    const category = await findAdminCategory(tx, id);
    if (category === null) throw categoryNotFound();
    return category;
  }

  private transact<T>(work: (scope: Scope) => Promise<T>): Promise<T> {
    return runInTransaction(this.prisma, this.outbox, work);
  }
}
