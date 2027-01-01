import { isPossibleVersion } from '../../common/db/int4';
import { ERROR_CODES } from '../../common/errors/error-codes';
import type { Prisma, PostDraft } from '../../generated/prisma/client';
import {
  clearMediaUsages,
  draftOwner,
  type MediaUsageService,
  postOwner,
} from '../media/media-usage.service';
import { conflictWithLatest, type ConflictCode } from './admin-post-conflicts';
import { validationFailed } from './admin-post-errors';
import { assertCategoryExists } from './admin-post-input';
import type { Tx } from './admin-post-transaction';
import type { LockedPost } from './post-row-lock';
import { replacePostTags } from './post-tags';
import { computeReadingMinutes } from './reading-time';

// 작업본(PostDraft) 공통 처리: 작업본 ID·version 대조, 기준(baseVersion) 검사, 공개본 반영(§5.1 버전 규칙 표).
// 수정사항 발행(post-drafts.service.ts)과 작업본을 합치는 비공개(admin-posts.service.ts)가 함께 쓴다.

// 클라이언트가 "내가 보고 있는 작업본"이라고 지목하는 값
export interface DraftSelector {
  draftId: string;
  expectedVersion: number;
}

// 잠근 공개본과 그 글의 (대조를 마친) 작업본
export interface DraftTarget {
  post: LockedPost;
  draft: PostDraft;
}

// 공개본이 작업본을 만든 뒤 바뀌었을 때의 확인(강제 발행)
export interface BaseConfirmation {
  force?: boolean;
  confirmedPostVersion?: number;
}

export async function findDraftOf(tx: Tx, postId: number): Promise<PostDraft | null> {
  return tx.postDraft.findUnique({ where: { postId } });
}

// IsUUID는 대문자도 통과시키지만 Postgres uuid는 소문자로 돌려준다. 같은 ID를 다르다고 판정하지 않게 맞춘다.
function isSameDraftId(stored: string, requested: string): boolean {
  return stored === requested.toLowerCase();
}

// 작업본이 없거나 폐기·재생성돼 ID가 다르면 DRAFT_REPLACED, ID는 같고 version만 다르면 VERSION_CONFLICT.
function draftMismatchOf(
  draft: Pick<PostDraft, 'id' | 'version'> | null,
  selector: DraftSelector,
): ConflictCode | null {
  if (draft === null || !isSameDraftId(draft.id, selector.draftId)) {
    return ERROR_CODES.DRAFT_REPLACED;
  }
  if (draft.version !== selector.expectedVersion) return ERROR_CODES.VERSION_CONFLICT;
  return null;
}

// 지목한 작업본을 읽어 ID·version이 맞을 때만 돌려준다. 호출자는 글 행 잠금을 쥐고 있어 반환 뒤에도 바뀌지 않는다.
export async function loadMatchedDraft(
  tx: Tx,
  postId: number,
  selector: DraftSelector,
): Promise<PostDraft> {
  const draft = await findDraftOf(tx, postId);
  const mismatch = draftMismatchOf(draft, selector);
  if (mismatch !== null || draft === null) {
    throw await conflictWithLatest(tx, postId, mismatch ?? ERROR_CODES.DRAFT_REPLACED);
  }
  return draft;
}

// 조건부 원자 갱신·삭제가 0행일 때: 그 사이 작업본이 바뀐 이유를 다시 읽어 알맞은 409로 돌려준다.
export async function draftConflict(tx: Tx, postId: number, selector: DraftSelector) {
  const current = await findDraftOf(tx, postId);
  const code = draftMismatchOf(current, selector) ?? ERROR_CODES.VERSION_CONFLICT;
  return conflictWithLatest(tx, postId, code);
}

// force=true면 확인한 공개본 version이 반드시 있어야 하고, force가 아니면 그 값은 의미가 없어 받지 않는다.
export function assertForceCombination({ force, confirmedPostVersion }: BaseConfirmation): void {
  if (force === true && confirmedPostVersion === undefined) {
    throw validationFailed('force=true requires confirmedPostVersion');
  }
  if (force !== true && confirmedPostVersion !== undefined) {
    throw validationFailed('confirmedPostVersion is only allowed with force=true');
  }
}

// 기본: 작업본을 만든 시점의 공개본이 지금도 그대로인지. 강제: 확인창에서 본 공개본이 지금도 그대로인지.
// 확인한 뒤 공개본이 또 바뀌었으면 다시 확인받게 한다(§5.1 강제 발행).
export async function assertDraftBaseCurrent(
  tx: Tx,
  { post, draft }: DraftTarget,
  confirmation: BaseConfirmation,
): Promise<void> {
  const expectedPostVersion =
    confirmation.force === true ? confirmation.confirmedPostVersion : draft.baseVersion;
  if (expectedPostVersion === post.version) return;
  throw await conflictWithLatest(tx, post.id, ERROR_CODES.DRAFT_BASE_OUTDATED);
}

// 작업본에서 공개본으로 옮기는 필드(§5.1 필드별 반영 규칙). slug·Featured·발행일·상태는 옮기지 않는다.
// 작업본의 카테고리는 외래 키가 아니라서 그 사이 지워졌을 수 있다. 공개본에 옮기기 전에 카테고리를 잠가 확인하고,
// 없으면 400으로 거절한다(§5.1-b: 수정사항 발행·mergeDraft=true 비공개도 다른 저장과 같다).
async function draftContentChangesOf(
  tx: Tx,
  draft: PostDraft,
): Promise<Prisma.PostUncheckedUpdateManyInput> {
  await assertCategoryExists(tx, draft.categoryId);
  return {
    title: draft.title,
    excerpt: draft.excerpt,
    contentMd: draft.contentMd,
    readingMinutes: computeReadingMinutes(draft.contentMd),
    coverImageUrl: draft.coverImageUrl,
    categoryId: draft.categoryId,
    seoTitle: draft.seoTitle,
    seoDescription: draft.seoDescription,
  };
}

// 조건부 원자 삭제. 호출자는 글 행 잠금을 쥐고 있으므로 보통 1행이지만, 조건을 DELETE 자체에 둔다(§5.8).
export async function deleteMatchedDraft(
  tx: Tx,
  postId: number,
  selector: DraftSelector,
): Promise<void> {
  if (!isPossibleVersion(selector.expectedVersion)) throw await draftConflict(tx, postId, selector);
  const deleted = await tx.postDraft.deleteMany({
    where: { postId, id: selector.draftId.toLowerCase(), version: selector.expectedVersion },
  });
  if (deleted.count === 0) throw await draftConflict(tx, postId, selector);
  // 작업본이 사라지면 작업본의 사용처도 함께 사라진다(규약 6-a).
  await clearMediaUsages(tx, draftOwner(selector.draftId.toLowerCase()));
}

// 공개본의 version도 UPDATE 조건에 둔다. 글 행 잠금 아래라 어긋날 일은 없지만, 어긋나면 덮어쓰지 않고 409로 끝낸다.
export async function updateLockedPost(
  tx: Tx,
  post: LockedPost,
  changes: Prisma.PostUncheckedUpdateManyInput,
): Promise<void> {
  const changed = await tx.post.updateMany({
    where: { id: post.id, version: post.version },
    data: { ...changes, version: { increment: 1 } },
  });
  if (changed.count === 0) {
    throw await conflictWithLatest(tx, post.id, ERROR_CODES.VERSION_CONFLICT);
  }
}

// usages: 글의 사용처를 다시 계산할 도구. extra: 같은 UPDATE에 함께 넣을 변경(예: 비공개 전환).
export interface ApplyDraftOptions {
  usages: MediaUsageService;
  extra?: Prisma.PostUncheckedUpdateManyInput;
}

// 작업본 내용을 공개본에 반영하고 작업본을 지운다. extra(예: 비공개 전환)를 같은 UPDATE에 넣어
// Post.version이 한 번만 오르게 한다. 태그는 M3-05 저장과 같이 upsert 후 PostTag를 교체한다.
// 글의 사용처도 반영된 본문·커버로 다시 계산한다(작업본의 사용처는 삭제 쪽에서 지워진다).
// 호출자는 태그 잠금(첫 잠금)과 글 행 잠금을 이 순서로 이미 쥐고 있어야 한다.
export async function applyDraftToPost(
  tx: Tx,
  { post, draft }: DraftTarget,
  { usages, extra = {} }: ApplyDraftOptions,
): Promise<void> {
  await updateLockedPost(tx, post, { ...(await draftContentChangesOf(tx, draft)), ...extra });
  await replacePostTags(tx, post.id, draft.tags);
  await usages.replaceUsages(tx, postOwner(post.id), draft);
  await deleteMatchedDraft(tx, post.id, { draftId: draft.id, expectedVersion: draft.version });
}
