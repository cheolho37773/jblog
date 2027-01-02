import { Injectable } from '@nestjs/common';
import { ADMIN_DEFAULT_PAGE_SIZE } from '../../common/dto/admin-page-query.dto';
import { isPossibleRowId, isPossibleVersion } from '../../common/db/int4';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MediaUsageService, postOwner } from '../media/media-usage.service';
import { hasItemsOnPage, type PageRequest, skipOf } from '../posts/pagination';
import { RevalidateOutbox } from '../revalidate/revalidate-outbox.service';
import { conflictWithLatest, loadDetailOrThrow } from './admin-post-conflicts';
import { postNotFound, slugReserved, validationFailed } from './admin-post-errors';
import { assertCategoryExists, assertNoNullFields, normalizeExcerpt } from './admin-post-input';
import { ADMIN_POST_SUMMARY_SELECT, toAdminSummary } from './admin-post-mapper';
import { ADMIN_LIST_ORDER, buildListWhere } from './admin-post-queries';
import { publicListAndPost, runInTransaction, type Scope, type Tx } from './admin-post-transaction';
import type { AdminPostDetailDto, AdminPostListResponseDto } from './dto/admin-post-response.dto';
import type {
  AdminPostListQueryDto,
  CreatePostDto,
  PublishPostDto,
  UnpublishPostDto,
  UpdateDraftPostDto,
} from './dto/admin-post-requests.dto';
import type { PostContentFieldsDto } from './dto/post-content-fields.dto';
import { lockFeaturedSlot, releaseOtherFeatured } from './featured-lock';
import {
  applyDraftToPost,
  assertDraftBaseCurrent,
  assertForceCombination,
  deleteMatchedDraft,
  type DraftSelector,
  findDraftOf,
  loadMatchedDraft,
  updateLockedPost,
} from './post-drafts';
import { deletePost } from './post-removal';
import { type LockedPost, lockPostRow } from './post-row-lock';
import {
  isSlugReserved,
  lockSlugAllocation,
  pickFreeSlug,
  replaceCurrentSlug,
  suggestSlugs,
} from './post-slugs';
import { lockTagCreation, replacePostTags } from './post-tags';
import { computeReadingMinutes } from './reading-time';
import { slugify } from './slug';

type SaveFields = Partial<PostContentFieldsDto>;
// 생성·수정 양쪽 입력에 그대로 들어가는 단순 값 필드 (Prisma의 연산자 객체는 쓰지 않는다)
type ContentFields = Partial<
  Pick<
    Prisma.PostUncheckedCreateInput,
    | 'title'
    | 'excerpt'
    | 'contentMd'
    | 'readingMinutes'
    | 'coverImageUrl'
    | 'categoryId'
    | 'seoTitle'
    | 'seoDescription'
  >
>;

const REASON_POST_PUBLISHED = 'post_published';
const REASON_POST_UNPUBLISHED = 'post_unpublished';
// 비공개 전환. publishedAt·isFeatured는 그대로 둔다(재발행 때 원래 발행일, §5.1).
const UNPUBLISHED = { status: 'DRAFT' } as const satisfies Prisma.PostUncheckedUpdateManyInput;
const REASON_POST_DELETED = 'post_deleted';

// 자동 slug 요청끼리는 slug 잠금으로 직렬화돼 충돌하지 않는다. 잠금 밖의 직접 slug 요청이 같은 후보를 먼저
// 커밋한 드문 경우에만 다음 접미사로 다시 시도하며, 상한은 그런 동시 직접 요청 수에만 걸린다.
const MAX_AUTO_SLUG_ATTEMPTS = 10;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

// 요청이 보낸 필드만 담는다(보내지 않은 필드는 바꾸지 않는다). 읽는 시간은 본문이 바뀔 때 함께 다시 계산한다.
// 생성과 수정이 같은 규칙(요약 비우기·읽는 시간)을 쓰도록 한곳에서 만든다.
function contentFieldsOf(dto: SaveFields): ContentFields {
  const fields: ContentFields = {};
  if (dto.title !== undefined) fields.title = dto.title;
  if (dto.excerpt !== undefined) fields.excerpt = normalizeExcerpt(dto.excerpt);
  if (dto.contentMd !== undefined) {
    fields.contentMd = dto.contentMd;
    fields.readingMinutes = computeReadingMinutes(dto.contentMd);
  }
  if (dto.coverImageUrl !== undefined) fields.coverImageUrl = dto.coverImageUrl;
  if (dto.categoryId !== undefined) fields.categoryId = dto.categoryId;
  if (dto.seoTitle !== undefined) fields.seoTitle = dto.seoTitle;
  if (dto.seoDescription !== undefined) fields.seoDescription = dto.seoDescription;
  return fields;
}

// 초안 저장으로 바뀌는 값: 보낸 본문 필드, 바뀌는 slug, isFeatured
function draftChangesOf(
  dto: UpdateDraftPostDto,
  newSlug: string | null,
): Prisma.PostUncheckedUpdateManyInput {
  return {
    ...contentFieldsOf(dto),
    ...(newSlug !== null && { slug: newSlug }),
    ...(dto.isFeatured !== undefined && { isFeatured: dto.isFeatured }),
  };
}

// 발행 시각 결정(§5.1). 요청 값이 있으면 그대로(미래만 허용, 검사는 호출 쪽).
// 없으면 저장된 발행일이 지금 이하일 때만 유지하고(재발행은 원래 발행일), 그 밖에는 지금.
function resolvePublishedAt(requested: Date | null, stored: Date | null, now: Date): Date {
  if (requested !== null) return requested;
  if (stored !== null && stored <= now) return stored;
  return now;
}

// 작업본이 없을 때는 합침·폐기 지정 필드를 받지 않는다(§5.1). 값과 관계없이 키가 있으면 거절한다.
function hasDraftHandlingFields(dto: UnpublishPostDto): boolean {
  return [
    dto.mergeDraft,
    dto.draftId,
    dto.expectedDraftVersion,
    dto.force,
    dto.confirmedPostVersion,
  ].some((value) => value !== undefined);
}

// 작업본이 있을 때의 선택. 셋 중 하나라도 없으면 선택하지 않은 것(null)으로 보고 DRAFT_EXISTS로 되묻는다.
function draftChoiceOf(
  dto: UnpublishPostDto,
): { mergeDraft: boolean; selector: DraftSelector } | null {
  const { mergeDraft, draftId, expectedDraftVersion } = dto;
  if (mergeDraft === undefined || draftId === undefined || expectedDraftVersion === undefined) {
    return null;
  }
  return { mergeDraft, selector: { draftId, expectedVersion: expectedDraftVersion } };
}

// force·confirmedPostVersion은 합칠 때의 기준 확인에만 쓴다. 폐기(mergeDraft=false)에는 의미가 없어 받지 않는다.
function assertUnpublishConfirmation(dto: UnpublishPostDto): void {
  if (
    dto.mergeDraft === false &&
    (dto.force !== undefined || dto.confirmedPostVersion !== undefined)
  ) {
    throw validationFailed('force and confirmedPostVersion are only allowed with mergeDraft=true');
  }
  assertForceCombination(dto);
}

async function allocatePostId(tx: Tx): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ id: bigint }>>`
    SELECT nextval(pg_get_serial_sequence('posts', 'id')) AS id`;
  return Number(rows[0]!.id);
}

@Injectable()
export class AdminPostsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
    private readonly usages: MediaUsageService,
  ) {}

  async list(query: AdminPostListQueryDto): Promise<AdminPostListResponseDto> {
    const now = new Date();
    const pageRequest: PageRequest = {
      page: query.page ?? 1,
      size: query.size ?? ADMIN_DEFAULT_PAGE_SIZE,
    };
    const where = buildListWhere(query, now);
    const totalItems = await this.prisma.post.count({ where });
    const rows = hasItemsOnPage(totalItems, pageRequest)
      ? await this.prisma.post.findMany({
          where,
          select: ADMIN_POST_SUMMARY_SELECT,
          orderBy: ADMIN_LIST_ORDER,
          skip: skipOf(pageRequest),
          take: pageRequest.size,
        })
      : [];
    return {
      items: rows.map((row) => toAdminSummary(row, now)),
      page: pageRequest.page,
      size: pageRequest.size,
      totalItems,
      totalPages: Math.ceil(totalItems / pageRequest.size),
    };
  }

  async detail(id: number): Promise<AdminPostDetailDto> {
    return loadDetailOrThrow(this.prisma, id);
  }

  async create(dto: CreatePostDto): Promise<AdminPostDetailDto> {
    assertNoNullFields(dto);
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.transact((scope) => this.createInTransaction(scope, dto));
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // 동시 요청이 같은 slug를 먼저 커밋했다. 직접 적은 slug는 거절하고, 자동 생성은 다음 접미사로 다시 시도한다.
        if (dto.slug !== undefined) throw slugReserved(await suggestSlugs(this.prisma, dto.slug));
        if (attempt >= MAX_AUTO_SLUG_ATTEMPTS) throw error;
      }
    }
  }

  async update(id: number, dto: UpdateDraftPostDto): Promise<AdminPostDetailDto> {
    assertNoNullFields(dto);
    try {
      return await this.transact((scope) => this.updateInTransaction(scope, id, dto));
    } catch (error) {
      if (isUniqueViolation(error) && dto.slug !== undefined) {
        throw slugReserved(await suggestSlugs(this.prisma, dto.slug));
      }
      throw error;
    }
  }

  async publish(id: number, dto: PublishPostDto): Promise<AdminPostDetailDto> {
    const now = new Date();
    const requested = dto.publishedAt === undefined ? null : new Date(dto.publishedAt);
    return this.transact(async ({ tx, record }) => {
      const current = await this.findOrThrow(tx, id);
      if (current.status === 'PUBLISHED') {
        throw await conflictWithLatest(tx, id, ERROR_CODES.POST_ALREADY_PUBLISHED);
      }
      if (requested !== null && requested <= now) {
        throw validationFailed('publishedAt must be in the future');
      }
      if (!isPossibleVersion(dto.expectedVersion)) throw await this.versionConflict(tx, id);
      const publishedAt = resolvePublishedAt(requested, current.publishedAt, now);
      const changed = await tx.post.updateMany({
        where: { id, version: dto.expectedVersion, status: 'DRAFT' },
        data: { status: 'PUBLISHED', publishedAt, version: { increment: 1 } },
      });
      if (changed.count === 0) throw await this.versionConflict(tx, id);
      // 예약 발행도 항상 이벤트를 남긴다(#110, §5.7-③). 요청이 잠금을 기다리다 예약 시각 뒤에 커밋되면
      // 1분 주기 작업이 이 글을 놓치기 때문이다.
      await record(publicListAndPost(current.slug, REASON_POST_PUBLISHED));
      return loadDetailOrThrow(tx, id);
    });
  }

  // 검사 순서(M3-06 규약 6): 404 → POST_NOT_PUBLISHED → 공개본 version → 작업본.
  // 작업본이 있으면 합침(true)·폐기(false) 중 하나를 골라야 한다. 작업본이 남은 DRAFT 글은 만들지 않는다(§5.1).
  async unpublish(id: number, dto: UnpublishPostDto): Promise<AdminPostDetailDto> {
    assertNoNullFields(dto);
    assertUnpublishConfirmation(dto);
    return this.transact(async ({ tx, record }) => {
      // 합치면 작업본 태그로 새 Tag를 만들 수 있어 태그 잠금을 첫 잠금으로 잡는다(잠금 순서: advisory → 글 행).
      if (dto.mergeDraft === true) await lockTagCreation(tx);
      const post = await lockPostRow(tx, id);
      if (post.status === 'DRAFT') {
        throw await conflictWithLatest(tx, id, ERROR_CODES.POST_NOT_PUBLISHED);
      }
      if (post.version !== dto.expectedVersion) throw await this.versionConflict(tx, id);
      if ((await findDraftOf(tx, id)) === null) {
        await this.unpublishWithoutDraft(tx, post, dto);
      } else {
        await this.unpublishWithDraft(tx, post, dto);
      }
      await record(publicListAndPost(post.slug, REASON_POST_UNPUBLISHED));
      return loadDetailOrThrow(tx, id);
    });
  }

  async remove(id: number, expectedVersion: number): Promise<void> {
    await this.transact(async ({ tx, record }) => {
      // 글 행을 먼저 잠가 작업본 동작과 직렬화한다. 지울 작업본의 ID도 이 잠금 아래에서 확정된다.
      const current = await lockPostRow(tx, id);
      if (!(await deletePost(tx, { id, expectedVersion })))
        throw await this.versionConflict(tx, id);
      if (current.status === 'PUBLISHED') {
        await record(publicListAndPost(current.slug, REASON_POST_DELETED));
      }
    });
  }

  // ---------- 비공개 본체 ----------

  private async unpublishWithoutDraft(
    tx: Tx,
    post: LockedPost,
    dto: UnpublishPostDto,
  ): Promise<void> {
    if (hasDraftHandlingFields(dto)) {
      throw validationFailed('작업본이 없으면 mergeDraft·draftId 등을 보낼 수 없습니다');
    }
    await updateLockedPost(tx, post, UNPUBLISHED);
  }

  // 어느 쪽이든 Post.version은 한 번만 오른다: 합칠 때는 내용 반영과 상태 전환을 같은 UPDATE로 한다.
  private async unpublishWithDraft(tx: Tx, post: LockedPost, dto: UnpublishPostDto): Promise<void> {
    const choice = draftChoiceOf(dto);
    if (choice === null) throw await conflictWithLatest(tx, post.id, ERROR_CODES.DRAFT_EXISTS);
    const target = { post, draft: await loadMatchedDraft(tx, post.id, choice.selector) };
    if (choice.mergeDraft) {
      await assertDraftBaseCurrent(tx, target, dto);
      await applyDraftToPost(tx, target, { usages: this.usages, extra: UNPUBLISHED });
      return;
    }
    // 폐기: 작업본은 기준 검사 없이 버리고 본문은 마지막 공개본 그대로 둔다.
    await updateLockedPost(tx, post, UNPUBLISHED);
    await deleteMatchedDraft(tx, post.id, choice.selector);
  }

  // ---------- 생성·수정 본체 ----------

  private async createInTransaction(scope: Scope, dto: CreatePostDto): Promise<AdminPostDetailDto> {
    const { tx } = scope;
    await this.lockForSave(tx, {
      featured: dto.isFeatured === true,
      tags: dto.tags.length > 0,
      autoSlug: dto.slug === undefined,
    });
    // 한글 제목처럼 slug 재료가 없으면 `post-<id>`를 써야 하므로 id를 먼저 받는다.
    const id = await allocatePostId(tx);
    // 다른 글 행(Featured 해제)은 카테고리 잠금보다 먼저 잡는다(잠금 순서 글 → 카테고리, §5.1-b).
    // 카테고리를 쥔 채 글 행을 기다리면, 그 글을 잠그고 카테고리를 기다리는 카테고리 삭제와 교착한다.
    if (dto.isFeatured === true) await releaseOtherFeatured(scope, id);
    await assertCategoryExists(tx, dto.categoryId);
    const slug = await this.resolveNewSlug(tx, dto, id);
    await tx.post.create({
      data: {
        ...contentFieldsOf(dto),
        id,
        slug,
        title: dto.title,
        contentMd: dto.contentMd,
        readingMinutes: computeReadingMinutes(dto.contentMd),
        isFeatured: dto.isFeatured ?? false,
      },
    });
    await tx.postSlug.create({ data: { slug, postId: id, isCurrent: true } });
    await replacePostTags(tx, id, dto.tags);
    await this.usages.replaceUsages(tx, postOwner(id), dto);
    return loadDetailOrThrow(tx, id);
  }

  private async resolveNewSlug(tx: Tx, dto: CreatePostDto, id: number): Promise<string> {
    if (dto.slug === undefined) return pickFreeSlug(tx, slugify(dto.title) || `post-${id}`);
    await this.assertSlugFree(tx, dto.slug);
    return dto.slug;
  }

  private async updateInTransaction(
    scope: Scope,
    id: number,
    dto: UpdateDraftPostDto,
  ): Promise<AdminPostDetailDto> {
    const { tx } = scope;
    await this.lockForSave(tx, {
      featured: dto.isFeatured === true,
      tags: dto.tags !== undefined && dto.tags.length > 0,
    });
    // 카테고리를 확인하기 전에 글 행을 잠근다(잠금 순서 글 → 카테고리, §5.1-b).
    const current = await lockPostRow(tx, id);
    if (current.status === 'PUBLISHED') {
      throw await conflictWithLatest(tx, id, ERROR_CODES.POST_PUBLISHED_USE_DRAFT);
    }
    // 다른 글 행(Featured 해제)도 카테고리 잠금보다 먼저 잡는다(생성과 같은 이유).
    if (dto.isFeatured === true) await releaseOtherFeatured(scope, id);
    await assertCategoryExists(tx, dto.categoryId);
    const newSlug = await this.resolveSlugChange(tx, current.slug, dto.slug);
    await this.saveDraftFields(
      tx,
      { id, expectedVersion: dto.expectedVersion },
      draftChangesOf(dto, newSlug),
    );

    if (newSlug !== null) await replaceCurrentSlug(tx, current, newSlug);
    if (dto.tags !== undefined) await replacePostTags(tx, id, dto.tags);
    if (dto.contentMd !== undefined || dto.coverImageUrl !== undefined) {
      await this.refreshPostUsages(tx, id);
    }
    return loadDetailOrThrow(tx, id);
  }

  // 본문과 커버 중 하나만 바뀌어도 사용처는 둘을 합쳐 다시 계산해야 하므로 저장된 값을 읽는다.
  // 글 행은 이미 잠가 두었다(잠금 순서: 글 행 → Media 행).
  private async refreshPostUsages(tx: Tx, id: number): Promise<void> {
    const saved = await tx.post.findUniqueOrThrow({
      where: { id },
      select: { contentMd: true, coverImageUrl: true },
    });
    await this.usages.replaceUsages(tx, postOwner(id), saved);
  }

  // 현재 slug와 같거나 보내지 않았으면 변경 없음(null). 바꾸려는 slug가 예약돼 있으면 거절한다.
  private async resolveSlugChange(
    tx: Tx,
    currentSlug: string,
    requested: string | undefined,
  ): Promise<string | null> {
    if (requested === undefined || requested === currentSlug) return null;
    await this.assertSlugFree(tx, requested);
    return requested;
  }

  // 상태·버전 조건을 UPDATE 자체에 넣어, 같은 버전으로 동시에 저장하면 한쪽만 성공하게 한다(§5.8).
  private async saveDraftFields(
    tx: Tx,
    target: { id: number; expectedVersion: number },
    changes: Prisma.PostUncheckedUpdateManyInput,
  ): Promise<void> {
    if (!isPossibleVersion(target.expectedVersion)) throw await this.versionConflict(tx, target.id);
    const changed = await tx.post.updateMany({
      where: { id: target.id, version: target.expectedVersion, status: 'DRAFT' },
      data: { ...changes, version: { increment: 1 } },
    });
    if (changed.count === 0) throw await this.versionConflict(tx, target.id);
  }

  // ---------- 공통 처리 ----------

  // 저장 전에 잠금을 잡는 순서는 Featured → 태그 → slug → 글 행으로 고정한다(교착 방지, featured-lock.ts 참고).
  private async lockForSave(
    tx: Tx,
    locks: { featured: boolean; tags: boolean; autoSlug?: boolean },
  ): Promise<void> {
    if (locks.featured) await lockFeaturedSlot(tx);
    if (locks.tags) await lockTagCreation(tx);
    if (locks.autoSlug) await lockSlugAllocation(tx);
  }

  private async assertSlugFree(tx: Tx, slug: string): Promise<void> {
    if (!(await isSlugReserved(tx, slug))) return;
    throw slugReserved(await suggestSlugs(tx, slug));
  }

  // ---------- 조회·오류 ----------

  private async findOrThrow(tx: Tx, id: number) {
    if (!isPossibleRowId(id)) throw postNotFound();
    const post = await tx.post.findUnique({
      where: { id },
      select: {
        id: true,
        slug: true,
        status: true,
        publishedAt: true,
      },
    });
    if (post === null) throw postNotFound();
    return post;
  }

  // 조건부 UPDATE가 0행이면 버전이 어긋났거나(또는 그 사이 글이 사라졌다). 글이 없으면 404, 있으면 최신 상태와 함께 409.
  private versionConflict(tx: Tx, id: number) {
    return conflictWithLatest(tx, id, ERROR_CODES.VERSION_CONFLICT);
  }

  private transact<T>(work: (scope: Scope) => Promise<T>): Promise<T> {
    return runInTransaction(this.prisma, this.outbox, work);
  }
}
