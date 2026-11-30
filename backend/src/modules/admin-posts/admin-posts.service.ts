import { Injectable } from '@nestjs/common';
import { ADMIN_DEFAULT_PAGE_SIZE } from '../../common/dto/admin-page-query.dto';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { hasItemsOnPage, type PageRequest, skipOf } from '../posts/pagination';
import { RevalidateOutbox, type RevalidateRecord } from '../revalidate/revalidate-outbox.service';
import { ADMIN_LIST_ORDER, buildListWhere } from './admin-post-queries';
import {
  ADMIN_POST_INCLUDE,
  ADMIN_POST_SUMMARY_SELECT,
  toAdminDetail,
  toAdminSummary,
} from './admin-post-mapper';
import { postConflict, postNotFound, slugReserved, validationFailed } from './admin-post-errors';
import type { AdminPostDetailDto, AdminPostListResponseDto } from './dto/admin-post-response.dto';
import type {
  AdminPostListQueryDto,
  CreatePostDto,
  PublishPostDto,
  UnpublishPostDto,
  UpdateDraftPostDto,
} from './dto/admin-post-requests.dto';
import type { PostContentFieldsDto } from './dto/post-content-fields.dto';
import { lockFeaturedSlot } from './featured-lock';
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

type Tx = Prisma.TransactionClient;
type RecordEvent = (record: RevalidateRecord) => Promise<void>;
// 한 트랜잭션 안에서 쓰는 도구 묶음: DB 클라이언트와 "같은 트랜잭션에 이벤트 남기기"
interface Scope {
  tx: Tx;
  record: RecordEvent;
}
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
const REASON_POST_DELETED = 'post_deleted';
const REASON_FEATURED_CHANGED = 'featured_changed';

// 자동 slug 요청끼리는 slug 잠금으로 직렬화돼 충돌하지 않는다. 잠금 밖의 직접 slug 요청이 같은 후보를 먼저
// 커밋한 드문 경우에만 다음 접미사로 다시 시도하며, 상한은 그런 동시 직접 요청 수에만 걸린다.
const MAX_AUTO_SLUG_ATTEMPTS = 10;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

// 작성자가 요약을 비우면(빈 문자열·공백) null로 저장해 읽을 때 본문에서 자동 요약하게 한다.
function normalizeExcerpt(excerpt: string | null): string | null {
  const trimmed = excerpt?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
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

// 계약(CreatePostDto·UpdateDraftPostDto)에 null을 받는 필드는 없다. 그런데 선택 필드의 검증(IsOptional)은
// null도 통과시키므로, 서비스 진입에서 모든 필드의 null을 거부한다(안 그러면 contentMd·tags의 null이 500이 된다).
// DTO 데코레이터를 고치지 않은 이유: PartialType이 모든 필드에 IsOptional을 다시 붙이고, DTO는 계약 작업의 소유다.
function assertNoNullFields(dto: object): void {
  const nullFields = Object.entries(dto)
    .filter(([, value]) => value === null)
    .map(([field]) => field);
  if (nullFields.length > 0) {
    throw validationFailed(`${nullFields.join(', ')} must not be null`);
  }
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

type ConflictCode =
  | typeof ERROR_CODES.VERSION_CONFLICT
  | typeof ERROR_CODES.POST_PUBLISHED_USE_DRAFT
  | typeof ERROR_CODES.POST_ALREADY_PUBLISHED
  | typeof ERROR_CODES.POST_NOT_PUBLISHED
  | typeof ERROR_CODES.DRAFT_EXISTS;

const CONFLICT_MESSAGES: Record<ConflictCode, string> = {
  VERSION_CONFLICT: 'The post was changed by someone else',
  POST_PUBLISHED_USE_DRAFT: 'A published post must be edited through its draft',
  POST_ALREADY_PUBLISHED: 'The post is already published',
  POST_NOT_PUBLISHED: 'The post is not published',
  DRAFT_EXISTS: 'The post has a draft',
};

// 목록·상세 캐시 태그 둘 다 무효화한다(§5.7-③).
function publicListAndPost(slug: string, reason: string): RevalidateRecord {
  return { tags: ['posts', `post:${slug}`], reason };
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

async function allocatePostId(tx: Tx): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ id: bigint }>>`
    SELECT nextval(pg_get_serial_sequence('"Post"', 'id')) AS id`;
  return Number(rows[0]!.id);
}

@Injectable()
export class AdminPostsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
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
    return this.loadDetailOrThrow(this.prisma, id);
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
        throw await this.conflictWithLatest(tx, id, ERROR_CODES.POST_ALREADY_PUBLISHED);
      }
      if (requested !== null && requested <= now) {
        throw validationFailed('publishedAt must be in the future');
      }
      const publishedAt = resolvePublishedAt(requested, current.publishedAt, now);
      const changed = await tx.post.updateMany({
        where: { id, version: dto.expectedVersion, status: 'DRAFT' },
        data: { status: 'PUBLISHED', publishedAt, version: { increment: 1 } },
      });
      if (changed.count === 0) throw await this.versionConflict(tx, id);
      // 예약이면 이벤트가 없다. 시각이 지나면 주기 작업이 만든다(M3-04).
      if (publishedAt <= now) await record(publicListAndPost(current.slug, REASON_POST_PUBLISHED));
      return this.loadDetailOrThrow(tx, id);
    });
  }

  async unpublish(id: number, dto: UnpublishPostDto): Promise<AdminPostDetailDto> {
    return this.transact(async ({ tx, record }) => {
      const current = await this.findOrThrow(tx, id);
      if (current.status === 'DRAFT') {
        throw await this.conflictWithLatest(tx, id, ERROR_CODES.POST_NOT_PUBLISHED);
      }
      if (current.draft !== null) {
        // 합침·폐기 처리는 작업본을 다루는 M3-06에서 구현한다. 지금은 항상 거절한다.
        throw await this.conflictWithLatest(tx, id, ERROR_CODES.DRAFT_EXISTS);
      }
      if (hasDraftHandlingFields(dto)) {
        throw validationFailed('작업본이 없으면 mergeDraft·draftId 등을 보낼 수 없습니다');
      }
      const changed = await tx.post.updateMany({
        where: { id, version: dto.expectedVersion, status: 'PUBLISHED' },
        data: { status: 'DRAFT', version: { increment: 1 } },
      });
      if (changed.count === 0) throw await this.versionConflict(tx, id);
      await record(publicListAndPost(current.slug, REASON_POST_UNPUBLISHED));
      return this.loadDetailOrThrow(tx, id);
    });
  }

  async remove(id: number, expectedVersion: number): Promise<void> {
    await this.transact(async ({ tx, record }) => {
      const current = await this.findOrThrow(tx, id);
      const deleted = await tx.post.deleteMany({ where: { id, version: expectedVersion } });
      if (deleted.count === 0) throw await this.versionConflict(tx, id);
      if (current.status === 'PUBLISHED') {
        await record(publicListAndPost(current.slug, REASON_POST_DELETED));
      }
    });
  }

  // ---------- 생성·수정 본체 ----------

  private async createInTransaction(scope: Scope, dto: CreatePostDto): Promise<AdminPostDetailDto> {
    const { tx } = scope;
    await this.lockForSave(tx, {
      featured: dto.isFeatured === true,
      tags: dto.tags.length > 0,
      autoSlug: dto.slug === undefined,
    });
    await this.assertCategoryExists(tx, dto.categoryId);
    // 한글 제목처럼 slug 재료가 없으면 `post-<id>`를 써야 하므로 id를 먼저 받는다.
    const id = await allocatePostId(tx);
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
    if (dto.isFeatured === true) await this.releaseOtherFeatured(scope, id);
    return this.loadDetailOrThrow(tx, id);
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
    const current = await this.findOrThrow(tx, id);
    if (current.status === 'PUBLISHED') {
      throw await this.conflictWithLatest(tx, id, ERROR_CODES.POST_PUBLISHED_USE_DRAFT);
    }
    await this.assertCategoryExists(tx, dto.categoryId);
    const newSlug = await this.resolveSlugChange(tx, current.slug, dto.slug);
    await this.saveDraftFields(
      tx,
      { id, expectedVersion: dto.expectedVersion },
      draftChangesOf(dto, newSlug),
    );

    if (newSlug !== null) await replaceCurrentSlug(tx, current, newSlug);
    if (dto.tags !== undefined) await replacePostTags(tx, id, dto.tags);
    if (dto.isFeatured === true) await this.releaseOtherFeatured(scope, id);
    return this.loadDetailOrThrow(tx, id);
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
    const changed = await tx.post.updateMany({
      where: { id: target.id, version: target.expectedVersion, status: 'DRAFT' },
      data: { ...changes, version: { increment: 1 } },
    });
    if (changed.count === 0) throw await this.versionConflict(tx, target.id);
  }

  // ---------- 공통 처리 ----------

  // Featured는 한 글만 가진다(§5.1). 해제된 글이 공개 중이면 공개 Featured가 바뀐 것이므로
  // 그 글의 version을 올리고 목록 캐시를 무효화한다.
  // 상태 판정과 version 증가를 한 UPDATE로 한다: 미리 읽은 status는 그 사이 발행으로 낡을 수 있다.
  // 행 잠금을 얻은 뒤의 최신 행으로 판정·반환하므로 RETURNING의 status가 실제로 갱신된 상태다.
  private async releaseOtherFeatured({ tx, record }: Scope, keepId: number): Promise<void> {
    const released = await tx.$queryRaw<Array<{ id: number; status: string }>>`
      UPDATE "Post"
      SET "isFeatured" = false,
          "version" = "version" + CASE WHEN "status" = 'PUBLISHED' THEN 1 ELSE 0 END,
          "updatedAt" = now()
      WHERE "isFeatured" AND "id" <> ${keepId}
      RETURNING "id", "status"::text AS "status"`;
    if (released.some((post) => post.status === 'PUBLISHED')) {
      await record({ tags: ['posts'], reason: REASON_FEATURED_CHANGED });
    }
  }

  // 저장 전에 잠금을 잡는 순서는 Featured → 태그 → slug → 글 행으로 고정한다(교착 방지, featured-lock.ts 참고).
  private async lockForSave(
    tx: Tx,
    locks: { featured: boolean; tags: boolean; autoSlug?: boolean },
  ): Promise<void> {
    if (locks.featured) await lockFeaturedSlot(tx);
    if (locks.tags) await lockTagCreation(tx);
    if (locks.autoSlug) await lockSlugAllocation(tx);
  }

  private async assertCategoryExists(tx: Tx, categoryId: number | undefined | null): Promise<void> {
    if (categoryId === undefined || categoryId === null) return;
    const category = await tx.category.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    if (category === null) throw validationFailed('categoryId does not exist');
  }

  private async assertSlugFree(tx: Tx, slug: string): Promise<void> {
    if (!(await isSlugReserved(tx, slug))) return;
    throw slugReserved(await suggestSlugs(tx, slug));
  }

  // ---------- 조회·오류 ----------

  private async findOrThrow(tx: Tx, id: number) {
    const post = await tx.post.findUnique({
      where: { id },
      select: {
        id: true,
        slug: true,
        status: true,
        publishedAt: true,
        draft: { select: { id: true } },
      },
    });
    if (post === null) throw postNotFound();
    return post;
  }

  // 상태 판정(예약 여부)은 읽는 시각 기준이다.
  private async loadDetailOrThrow(db: Tx | PrismaService, id: number): Promise<AdminPostDetailDto> {
    const row = await db.post.findUnique({ where: { id }, include: ADMIN_POST_INCLUDE });
    if (row === null) throw postNotFound();
    return toAdminDetail(row, new Date());
  }

  private async conflictWithLatest(tx: Tx, id: number, code: ConflictCode) {
    return postConflict(code, CONFLICT_MESSAGES[code], await this.loadDetailOrThrow(tx, id));
  }

  // 조건부 UPDATE가 0행이면 버전이 어긋났거나(또는 그 사이 글이 사라졌다). 글이 없으면 404, 있으면 최신 상태와 함께 409.
  private versionConflict(tx: Tx, id: number) {
    return this.conflictWithLatest(tx, id, ERROR_CODES.VERSION_CONFLICT);
  }

  // 변경과 이벤트를 한 트랜잭션에 묶고, 커밋된 뒤에만 작업자에게 알린다(§5.7-②).
  private async transact<T>(work: (scope: Scope) => Promise<T>): Promise<T> {
    let recorded = false;
    const result = await this.prisma.$transaction((tx) =>
      work({
        tx,
        record: async (event) => {
          await this.outbox.record(tx, event);
          recorded = true;
        },
      }),
    );
    if (recorded) this.outbox.notifyCommitted();
    return result;
  }
}
