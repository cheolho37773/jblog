// M3-17 카테고리 관리·공개 판정·삭제 동시 실행 테스트 공용 도구.
// `Category.isActive`는 구현 전에는 Prisma 타입에 없으므로 읽기·쓰기를 원시 SQL로 한다(타입 검사가 깨지지 않게).
// 구현 전에는 `is_active` 열이 없어 이 SQL이 실패한다 — 그것이 의도한 실패 이유다.
import type request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import type { Harness } from './admin-posts-app';
import { sleep } from './revalidate-app';

export const CATEGORIES_PATH = '/api/admin/categories';
export const ORDER_PATH = `${CATEGORIES_PATH}/order`;
export const categoryPath = (id: number | string): string => `${CATEGORIES_PATH}/${id}`;

export const REASON_CATEGORY_CHANGED = 'category_changed';
export const REASON_CATEGORY_DELETED = 'category_deleted';

/** 규약 4: AdminCategoryDto 의 키(정렬). */
export const ADMIN_CATEGORY_KEYS = [
  'draftOnlyCount',
  'id',
  'isActive',
  'name',
  'postCount',
  'slug',
  'sortOrder',
];

export interface AdminCategoryBody {
  id: number;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
  postCount: number;
  draftOnlyCount: number;
}

export type PostAction = 'UNSET' | 'MOVE' | 'DELETE_POSTS';

export interface DeleteQuery {
  postAction?: PostAction | string;
  targetCategoryId?: number | string;
  expectedPostCount?: number | string;
}

/** DELETE 요청 주소. 값이 없는 키는 쿼리에 넣지 않는다. */
export function deletePath(id: number | string, query: DeleteQuery = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, String(value));
  }
  const search = params.toString();
  return search === '' ? categoryPath(id) : `${categoryPath(id)}?${search}`;
}

export const deleteCategory = (h: Harness, id: number | string, query: DeleteQuery = {}) =>
  h.del(deletePath(id, query));

/** 카테고리 행을 DB 에 직접 넣는다. isActive 는 원시 SQL 로 바꾼다. */
export async function insertCategory(
  prisma: PrismaClient,
  seed: { name: string; slug: string; sortOrder?: number; isActive?: boolean },
) {
  const category = await prisma.category.create({
    data: { name: seed.name, slug: seed.slug, sortOrder: seed.sortOrder ?? 0 },
  });
  if (seed.isActive === false) await setCategoryActive(prisma, category.id, false);
  return category;
}

export async function setCategoryActive(
  prisma: PrismaClient,
  id: number,
  isActive: boolean,
): Promise<void> {
  await prisma.$executeRaw`UPDATE categories SET is_active = ${isActive} WHERE id = ${id}`;
}

export async function isCategoryActive(prisma: PrismaClient, id: number): Promise<boolean | null> {
  const rows = await prisma.$queryRaw<{ is_active: boolean }[]>`
    SELECT is_active FROM categories WHERE id = ${id}`;
  return rows[0]?.is_active ?? null;
}

export async function categoryExists(prisma: PrismaClient, id: number): Promise<boolean> {
  return (await prisma.category.count({ where: { id } })) === 1;
}

/** 지워진 카테고리를 가리키는 공개본·작업본(작업본 categoryId 에는 외래 키가 없다). 비어 있어야 한다. */
export async function danglingCategoryReferences(prisma: PrismaClient) {
  return prisma.$queryRaw<{ kind: string; id: string; category_id: number }[]>`
    SELECT 'post' AS kind, p.id::text AS id, p.category_id
      FROM posts p
     WHERE p.category_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM categories c WHERE c.id = p.category_id)
    UNION ALL
    SELECT 'draft' AS kind, d.id::text AS id, d.category_id
      FROM post_drafts d
     WHERE d.category_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM categories c WHERE c.id = d.category_id)`;
}

// ---------- 잠금 대기 관찰 ----------

const LOCK_POLL_INTERVAL_MS = 50;
/** 요청이 잠금 대기에 들어가기를 기다리는 최대 시간. 구현 전(라우트 없음)에는 이 시간 뒤 false 다. */
export const LOCK_WAIT_TIMEOUT_MS = 5_000;
/** 잠금을 쥔 테스트 트랜잭션 자체의 제한. 대기 관찰 시간보다 넉넉하게. */
export const HOLDER_TRANSACTION_TIMEOUT_MS = 30_000;

/** 이 DB 에서 행·advisory 잠금을 기다리는 다른 연결이 minimum 개 이상이 될 때까지 기다린다. */
export async function waitForLockWaiters(
  prisma: PrismaClient,
  minimum = 1,
  timeoutMs = LOCK_WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const rows = await prisma.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting
        FROM pg_stat_activity
       WHERE datname = current_database()
         AND wait_event_type = 'Lock'
         AND pid <> pg_backend_pid()`;
    if ((rows[0]?.waiting ?? 0) >= minimum) return true;
    await sleep(LOCK_POLL_INTERVAL_MS);
  }
  return false;
}

/** supertest 요청을 지금 보내고 응답 Promise 를 돌려준다(then 을 불러야 요청이 나간다). */
export function inFlight(call: request.Test): Promise<request.Response> {
  return new Promise((resolve, reject) => {
    call.then(resolve, reject);
  });
}
