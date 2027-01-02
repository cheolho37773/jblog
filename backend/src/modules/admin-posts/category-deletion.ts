import { isPossibleRowId } from '../../common/db/int4';
import type { RevalidateRecord } from '../revalidate/revalidate-outbox.service';
import {
  categoryHasPosts,
  categoryNotFound,
  categoryPostsChanged,
  type CategoryPostCounts,
} from './admin-category-errors';
import {
  countCategoryPosts,
  findCategoryPostIds,
  lockCategoryForUpdate,
  lockCategoryStructure,
  lockPostRowsInOrder,
} from './admin-category-queries';
import { validationFailed } from './admin-post-errors';
import { lockCategoryForShare } from './admin-post-input';
import { lockFeaturedSlot } from './featured-lock';
import type { Scope, Tx } from './admin-post-transaction';
import type { CategoryPostAction, DeleteCategoryQueryDto } from './dto/admin-category-requests.dto';
import { deletePost } from './post-removal';

export const REASON_CATEGORY_DELETED = 'category_deleted';

// 검증을 마친 삭제 요청. action이 null이면 처리 방법을 고르지 않은 것(참조가 0건일 때만 허용).
export type CategoryDeletionPlan =
  | { action: null }
  | { action: 'UNSET' }
  | { action: 'MOVE'; targetCategoryId: number }
  | { action: 'DELETE_POSTS'; expectedPostCount: number };

// 대상 글 집합이 잠그는 사이 바뀌었다(다른 저장이 커밋됨). 트랜잭션을 롤백하고 처음부터 다시 하라는 신호다.
export class CategoryTargetsChanged extends Error {
  constructor() {
    super('category deletion targets changed while locking');
  }
}

// 쿼리 조합 규칙(§5.1-b, M3-17 규약 9). 참조 여부(409)보다 먼저 400으로 거절한다.
// targetCategoryId는 MOVE에서만 필수이고 삭제 대상과 달라야 한다. expectedPostCount는 DELETE_POSTS에서만 필수다.
export function deletionPlanOf(id: number, query: DeleteCategoryQueryDto): CategoryDeletionPlan {
  const { postAction, targetCategoryId, expectedPostCount } = query;
  if (postAction !== 'MOVE' && targetCategoryId !== undefined) {
    throw validationFailed('targetCategoryId is only allowed with postAction=MOVE');
  }
  if (postAction !== 'DELETE_POSTS' && expectedPostCount !== undefined) {
    throw validationFailed('expectedPostCount is only allowed with postAction=DELETE_POSTS');
  }
  return planOfAction(id, postAction, query);
}

function planOfAction(
  id: number,
  postAction: CategoryPostAction | undefined,
  { targetCategoryId, expectedPostCount }: DeleteCategoryQueryDto,
): CategoryDeletionPlan {
  if (postAction === undefined) return { action: null };
  if (postAction === 'UNSET') return { action: 'UNSET' };
  if (postAction === 'MOVE') {
    if (targetCategoryId === undefined) throw validationFailed('MOVE requires targetCategoryId');
    if (targetCategoryId === id) {
      throw validationFailed('targetCategoryId must differ from the deleted category');
    }
    return { action: 'MOVE', targetCategoryId };
  }
  if (expectedPostCount === undefined) {
    throw validationFailed('DELETE_POSTS requires expectedPostCount');
  }
  return { action: 'DELETE_POSTS', expectedPostCount };
}

function hasReferences({ postCount, draftOnlyCount }: CategoryPostCounts): boolean {
  return postCount > 0 || draftOnlyCount > 0;
}

function isSameIds(left: number[], right: number[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

// 카테고리 행을 id 순으로 잠근다: 삭제할 카테고리는 FOR UPDATE, MOVE의 이동 대상은 FOR SHARE.
// 두 삭제가 서로를 이동 대상으로 삼아도 같은 순서로 잡아 순환 대기가 생기지 않는다.
async function lockCategories(tx: Tx, id: number, plan: CategoryDeletionPlan): Promise<void> {
  const targetId = plan.action === 'MOVE' ? plan.targetCategoryId : null;
  if (targetId !== null && targetId < id) await assertMoveTargetExists(tx, targetId);
  if (!(await lockCategoryForUpdate(tx, id))) throw categoryNotFound();
  if (targetId !== null && targetId > id) await assertMoveTargetExists(tx, targetId);
}

// 이동 대상이 없으면(동시에 삭제됨) 롤백하고 400. 다시 시도하지 않는다: 화면이 목록을 다시 불러 고른다(§5.1-b ②).
async function assertMoveTargetExists(tx: Tx, targetId: number): Promise<void> {
  if (!(await lockCategoryForShare(tx, targetId))) {
    throw validationFailed('targetCategoryId does not exist');
  }
}

// 글 처리 방법을 고르지 않았거나 확인한 글 수가 달라졌으면 409로 화면이 다시 고르게 한다.
async function assertPlanStillValid(tx: Tx, id: number, plan: CategoryDeletionPlan): Promise<void> {
  if (plan.action !== null && plan.action !== 'DELETE_POSTS') return;
  const counts = await countCategoryPosts(tx, id);
  if (plan.action === null && hasReferences(counts)) throw categoryHasPosts(counts);
  // 확인한 것보다 많은(또는 다른) 글을 지우지 않게 한다(§5.8 ③).
  if (plan.action === 'DELETE_POSTS' && counts.postCount !== plan.expectedPostCount) {
    throw categoryPostsChanged(counts);
  }
}

// UNSET·MOVE: 공개본·작업본의 이 카테고리를 바꾸고 바뀐 행만 version+1(열린 에디터가 충돌 확인을 거치게, §5.1-b).
// 작업본의 baseVersion은 그대로 둔다.
async function reassignCategory(tx: Tx, id: number, newCategoryId: number | null): Promise<void> {
  await tx.post.updateMany({
    where: { categoryId: id },
    data: { categoryId: newCategoryId, version: { increment: 1 } },
  });
  await tx.postDraft.updateMany({
    where: { categoryId: id },
    data: { categoryId: newCategoryId, version: { increment: 1 } },
  });
}

// DELETE_POSTS: 공개본이 이 카테고리인 글을 모두 지운다(모든 상태, §5.1 글 삭제와 같은 처리).
// 그 뒤에 남은 이 카테고리의 작업본은 다른 카테고리 글의 것이므로 카테고리만 비운다.
// 돌려주는 값: 지운 글 중 status=PUBLISHED였던 글의 slug(상세 캐시 무효화용, 예약 글 포함).
async function deleteCategoryPosts(tx: Tx, id: number): Promise<string[]> {
  const posts = await tx.post.findMany({
    where: { categoryId: id },
    select: { id: true, slug: true, status: true },
    orderBy: { id: 'asc' },
  });
  for (const post of posts) await deletePost(tx, { id: post.id });
  await reassignCategory(tx, id, null);
  return posts.filter((post) => post.status === 'PUBLISHED').map((post) => post.slug);
}

// 글 처리 → 카테고리 삭제. 돌려주는 값은 남길 캐시 이벤트다(§5.7-③).
async function applyDeletion(
  tx: Tx,
  id: number,
  plan: CategoryDeletionPlan,
): Promise<RevalidateRecord> {
  let deletedPublishedSlugs: string[] = [];
  if (plan.action === 'DELETE_POSTS') {
    deletedPublishedSlugs = await deleteCategoryPosts(tx, id);
  } else {
    await reassignCategory(tx, id, plan.action === 'MOVE' ? plan.targetCategoryId : null);
  }
  await tx.category.delete({ where: { id } });
  const postTags = deletedPublishedSlugs.map((slug) => `post:${slug}`);
  return { tags: ['posts', ...postTags], reason: REASON_CATEGORY_DELETED };
}

// 카테고리 삭제 한 번의 시도(§5.1-b 잠금 순서 ①~④, §5.8 카테고리 삭제 행).
// 잠금 순서(advisory: Featured → 카테고리 구조 → 글 행 → 카테고리 행):
// Featured·구조 잠금 → ① 대상 글을 id 순 FOR UPDATE → ② 카테고리 행을 id 순으로 → ③ 대상 글 집합 재확인 → ④ 처리.
// Featured 잠금을 먼저 잡는 이유: Featured를 켜는 저장(생성·초안 PATCH·즉시 동작)은 자기 글 행을 잡은 뒤 다른 글
// 행(이전 Featured)을 잠근다. 그 두 글이 모두 삭제 대상이면 id 순으로 잡는 삭제와 순서가 엇갈려 교착할 수 있다.
// 그 저장들은 모두 이 잠금을 첫 잠금으로 잡으므로 여기서 함께 잡으면 서로 직렬화된다.
// 재시도는 매번 새 트랜잭션이라 시도마다 처음에 다시 잡는다.
// ③에서 집합이 달라졌으면 CategoryTargetsChanged를 던져 롤백한다. 카테고리를 쥔 채 새 글 행을 기다리면 글 → 카테고리
// 순서로 잡는 저장과 교착하므로, 기다리지 않고 처음부터 다시 잡는다.
export async function deleteCategoryOnce(
  { tx, record }: Scope,
  id: number,
  plan: CategoryDeletionPlan,
): Promise<void> {
  // 대상 글을 카테고리 행보다 먼저 조회하므로, 있을 수 없는 id는 여기서 거른다.
  if (!isPossibleRowId(id)) throw categoryNotFound();
  await lockFeaturedSlot(tx);
  await lockCategoryStructure(tx);
  const targets = await findCategoryPostIds(tx, id);
  await lockPostRowsInOrder(tx, targets);
  await lockCategories(tx, id, plan);
  // 카테고리를 FOR UPDATE로 쥔 뒤라 이제는 이 카테고리를 새로 쓰는 저장이 커밋될 수 없다.
  if (!isSameIds(targets, await findCategoryPostIds(tx, id))) throw new CategoryTargetsChanged();
  await assertPlanStillValid(tx, id, plan);
  await record(await applyDeletion(tx, id, plan));
}
