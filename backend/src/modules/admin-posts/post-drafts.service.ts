import { Injectable } from '@nestjs/common';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { draftOwner, MediaUsageService } from '../media/media-usage.service';
import { RevalidateOutbox } from '../revalidate/revalidate-outbox.service';
import { conflictWithLatest, loadDetailOrThrow } from './admin-post-conflicts';
import { validationFailed } from './admin-post-errors';
import { assertCategoryExists, assertNoNullFields, normalizeExcerpt } from './admin-post-input';
import { publicListAndPost, runInTransaction, type Scope, type Tx } from './admin-post-transaction';
import type { AdminPostDetailDto } from './dto/admin-post-response.dto';
import type {
  DiscardDraftQueryDto,
  PublishDraftDto,
  SaveDraftDto,
} from './dto/admin-post-requests.dto';
import {
  applyDraftToPost,
  assertDraftBaseCurrent,
  assertForceCombination,
  deleteMatchedDraft,
  draftConflict,
  type DraftSelector,
  findDraftOf,
  loadMatchedDraft,
} from './post-drafts';
import { type LockedPost, lockPostRow } from './post-row-lock';
import { lockTagCreation, normalizeTagNames } from './post-tags';

export const REASON_DRAFT_PUBLISHED = 'draft_published';

// 작업본 저장은 정확히 한 방식이다: 최초 생성(공개본 version) 또는 재저장(작업본 ID + version).
type SaveMode =
  { kind: 'create'; expectedPostVersion: number } | { kind: 'resave'; selector: DraftSelector };

function saveModeOf(dto: SaveDraftDto): SaveMode {
  const { expectedPostVersion, draftId, expectedVersion } = dto;
  const hasCreateField = expectedPostVersion !== undefined;
  const hasResaveField = draftId !== undefined || expectedVersion !== undefined;
  if (hasCreateField && !hasResaveField) return { kind: 'create', expectedPostVersion };
  if (!hasCreateField && draftId !== undefined && expectedVersion !== undefined) {
    return { kind: 'resave', selector: { draftId, expectedVersion } };
  }
  throw validationFailed(
    'Send either expectedPostVersion (create) or draftId with expectedVersion (resave)',
  );
}

// 작업본 본문은 전체 교체다: 보내지 않은 선택 필드는 null. 태그는 이름 배열로만 두고 Tag 행은 발행 때 만든다.
function draftContentOf(dto: SaveDraftDto) {
  return {
    title: dto.title,
    excerpt: normalizeExcerpt(dto.excerpt ?? null),
    contentMd: dto.contentMd,
    coverImageUrl: dto.coverImageUrl ?? null,
    categoryId: dto.categoryId ?? null,
    tags: normalizeTagNames(dto.tags),
    seoTitle: dto.seoTitle ?? null,
    seoDescription: dto.seoDescription ?? null,
  };
}
type DraftContent = ReturnType<typeof draftContentOf>;

// 발행·예약 글의 작업본(PostDraft) 저장·수정사항 발행·폐기(백엔드 §5.1 버전 규칙 표, §5.8).
// 모든 동작은 글 행을 먼저 잠가(post-row-lock.ts) 같은 글의 작업본 동작끼리 직렬화한다.
@Injectable()
export class PostDraftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
    private readonly usages: MediaUsageService,
  ) {}

  async save(id: number, dto: SaveDraftDto): Promise<AdminPostDetailDto> {
    assertNoNullFields(dto);
    const mode = saveModeOf(dto);
    const content = draftContentOf(dto);
    return this.transact(async ({ tx }) => {
      const post = await lockPostRow(tx, id);
      if (post.status === 'DRAFT') {
        throw await conflictWithLatest(tx, id, ERROR_CODES.POST_NOT_PUBLISHED);
      }
      const draftId =
        mode.kind === 'create'
          ? await this.createDraft(tx, post, { ...mode, content })
          : await this.resaveDraft(tx, id, { ...mode, content });
      // 최초 저장·재저장 모두 작업본의 사용처를 본문·커버 기준으로 전체 교체한다(규약 6-a).
      await this.usages.replaceUsages(tx, draftOwner(draftId), [
        content.contentMd,
        content.coverImageUrl,
      ]);
      return loadDetailOrThrow(tx, id);
    });
  }

  async publish(id: number, dto: PublishDraftDto): Promise<AdminPostDetailDto> {
    assertNoNullFields(dto);
    assertForceCombination(dto);
    const selector = { draftId: dto.draftId, expectedVersion: dto.expectedVersion };
    return this.transact(async ({ tx, record }) => {
      // 작업본 태그로 새 Tag를 만들 수 있어 태그 잠금을 첫 잠금으로 잡는다(잠금 순서: advisory → 글 행).
      await lockTagCreation(tx);
      const post = await lockPostRow(tx, id);
      const target = { post, draft: await loadMatchedDraft(tx, id, selector) };
      await assertDraftBaseCurrent(tx, target, dto);
      await applyDraftToPost(tx, target, { usages: this.usages });
      // 공개·예약 글 모두 이벤트를 남긴다(규약 4, Codex r1). 공개 여부를 시각으로 판단하면 잠금 대기·커밋 지연 중
      // 예약 시각이 지나 이미 공개된 글의 내용을 바꾸고도 무효화가 빠질 수 있다. 예약 글이면 불필요한 무효화 한 번뿐이다.
      await record(publicListAndPost(post.slug, REASON_DRAFT_PUBLISHED));
      return loadDetailOrThrow(tx, id);
    });
  }

  async discard(id: number, query: DiscardDraftQueryDto): Promise<AdminPostDetailDto> {
    const selector = { draftId: query.draftId, expectedVersion: query.expectedVersion };
    return this.transact(async ({ tx }) => {
      await lockPostRow(tx, id);
      await deleteMatchedDraft(tx, id, selector);
      return loadDetailOrThrow(tx, id);
    });
  }

  // 검사 순서: 작업본 존재(DRAFT_EXISTS) → 공개본 version(POST_CHANGED) → 카테고리(400).
  private async createDraft(
    tx: Tx,
    post: LockedPost,
    { expectedPostVersion, content }: { expectedPostVersion: number; content: DraftContent },
  ): Promise<string> {
    if ((await findDraftOf(tx, post.id)) !== null) {
      throw await conflictWithLatest(tx, post.id, ERROR_CODES.DRAFT_EXISTS);
    }
    if (expectedPostVersion !== post.version) {
      throw await conflictWithLatest(tx, post.id, ERROR_CODES.POST_CHANGED);
    }
    await assertCategoryExists(tx, content.categoryId);
    const created = await tx.postDraft.create({
      data: { ...content, postId: post.id, baseVersion: post.version },
    });
    return created.id;
  }

  // 조건을 UPDATE 자체에 둬 같은 version의 동시 재저장 중 한쪽만 성공하게 한다. baseVersion은 그대로 둔다.
  private async resaveDraft(
    tx: Tx,
    postId: number,
    { selector, content }: { selector: DraftSelector; content: DraftContent },
  ): Promise<string> {
    const draft = await loadMatchedDraft(tx, postId, selector);
    await assertCategoryExists(tx, content.categoryId);
    const changed = await tx.postDraft.updateMany({
      where: { postId, id: selector.draftId.toLowerCase(), version: selector.expectedVersion },
      data: { ...content, version: { increment: 1 } },
    });
    if (changed.count === 0) throw await draftConflict(tx, postId, selector);
    return draft.id;
  }

  private transact<T>(work: (scope: Scope) => Promise<T>): Promise<T> {
    return runInTransaction(this.prisma, this.outbox, work);
  }
}
