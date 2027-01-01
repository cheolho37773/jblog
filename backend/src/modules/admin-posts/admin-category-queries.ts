import { isPossibleRowId } from '../../common/db/int4';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { CategoryPostCounts } from './admin-category-errors';
import type { Tx } from './admin-post-transaction';
import type { AdminCategoryDto } from './dto/admin-post-response.dto';

export type CategoryDb = Tx | PrismaService;
type Db = CategoryDb;

// 카테고리 구조(생성·순서·삭제) 전용 advisory lock 번호. Featured·태그·slug 잠금(5_730_001~003)과 값이 달라야 한다.
const CATEGORY_STRUCTURE_LOCK_ID = 5_730_004n;

// 생성·순서 변경·삭제를 서로 줄 세운다(트랜잭션이 끝나면 자동 해제). 순서 변경이 읽은 집합에 동시 생성·삭제가
// 끼어들지 않고, 같은 이름·slug의 동시 생성이 유일 제약 오류 대신 409가 되며, 서로를 이동 대상으로 삼는 두 삭제가
// 교착 없이 차례로 끝난다(§5.8 ⑤). 글 저장 경로는 이 잠금을 잡지 않는다.
// 잠금 순서는 (삭제만 Featured →) 이 잠금 → 글 행 → 카테고리 행이다. 다른 advisory 잠금 뒤, 행 잠금 앞에서 부른다.
export async function lockCategoryStructure(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CATEGORY_STRUCTURE_LOCK_ID}::bigint)`;
}

// postCount: 공개본 카테고리가 이것인 글(모든 상태). draftOnlyCount: 공개본 카테고리는 다르고(없음 포함)
// 작업본만 이것을 고른 글(§5.1-b). 한 글은 둘 중 한쪽에만 들어간다.
const ADMIN_CATEGORY_COLUMNS = Prisma.sql`
  c.id, c.name, c.slug, c.sort_order AS "sortOrder", c.is_active AS "isActive",
  (SELECT count(*)::int FROM posts p WHERE p.category_id = c.id) AS "postCount",
  (SELECT count(*)::int
     FROM post_drafts d JOIN posts p ON p.id = d.post_id
    WHERE d.category_id = c.id AND p.category_id IS DISTINCT FROM c.id) AS "draftOnlyCount"`;

// 모든 카테고리(비활성 포함). sortOrder가 같으면 id(만든 순서)로 항상 같은 순서가 되게 한다.
export async function listAdminCategories(db: Db): Promise<AdminCategoryDto[]> {
  return db.$queryRaw<AdminCategoryDto[]>`
    SELECT ${ADMIN_CATEGORY_COLUMNS} FROM categories c ORDER BY c.sort_order, c.id`;
}

export async function findAdminCategory(db: Db, id: number): Promise<AdminCategoryDto | null> {
  const rows = await db.$queryRaw<AdminCategoryDto[]>`
    SELECT ${ADMIN_CATEGORY_COLUMNS} FROM categories c WHERE c.id = ${id}`;
  return rows[0] ?? null;
}

export async function countCategoryPosts(db: Db, id: number): Promise<CategoryPostCounts> {
  const item = await findAdminCategory(db, id);
  return { postCount: item?.postCount ?? 0, draftOnlyCount: item?.draftOnlyCount ?? 0 };
}

// 삭제의 "대상 글": 공개본 또는 작업본이 이 카테고리인 글. id 순이라 이 순서대로 잠그면 된다.
export async function findCategoryPostIds(tx: Tx, categoryId: number): Promise<number[]> {
  const rows = await tx.$queryRaw<Array<{ id: number }>>`
    SELECT p.id FROM posts p
     WHERE p.category_id = ${categoryId}
        OR EXISTS (SELECT 1 FROM post_drafts d WHERE d.post_id = p.id AND d.category_id = ${categoryId})
     ORDER BY p.id`;
  return rows.map((row) => row.id);
}

// 글 행을 id 순으로 잠근다. 여러 글을 잠그는 요청끼리 서로 다른 순서로 잡지 않게 한다.
export async function lockPostRowsInOrder(tx: Tx, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await tx.$queryRaw`
    SELECT id FROM posts WHERE id = ANY(${ids}::int[]) ORDER BY id FOR UPDATE`;
}

// 삭제할 카테고리는 FOR UPDATE: 저장 경로의 FOR SHARE·외래 키 검사가 끝나기를 기다리고, 이후의 저장은 막는다.
export async function lockCategoryForUpdate(tx: Tx, id: number): Promise<boolean> {
  if (!isPossibleRowId(id)) return false;
  const rows = await tx.$queryRaw<Array<{ id: number }>>`
    SELECT id FROM categories WHERE id = ${id} FOR UPDATE`;
  return rows.length > 0;
}

// 이름이 같은 다른 카테고리가 있는지(앞뒤 공백을 뺀 뒤 정확히 같은 문자열, 대소문자 구분).
export async function isCategoryNameTaken(
  db: Db,
  name: string,
  exceptId?: number,
): Promise<boolean> {
  const found = await db.category.findFirst({
    where: { name, ...(exceptId !== undefined && { id: { not: exceptId } }) },
    select: { id: true },
  });
  return found !== null;
}

export async function isCategorySlugTaken(
  db: Db,
  slug: string,
  exceptId?: number,
): Promise<boolean> {
  const found = await db.category.findFirst({
    where: { slug, ...(exceptId !== undefined && { id: { not: exceptId } }) },
    select: { id: true },
  });
  return found !== null;
}

// base와 base-N 꼴로 이미 쓰인 카테고리 slug. 카테고리 slug는 글 slug와 달리 영구 예약하지 않는다(§5.1-b).
export async function categorySlugsLike(tx: Tx, base: string): Promise<Set<string>> {
  const rows = await tx.category.findMany({
    where: { OR: [{ slug: base }, { slug: { startsWith: `${base}-` } }] },
    select: { slug: true },
  });
  return new Set(rows.map((row) => row.slug));
}
