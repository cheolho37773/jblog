import type { Prisma } from '../../generated/prisma/client';
import type {
  AdminPostDetailDto,
  AdminPostDto,
  AdminPostSummaryDto,
  PostDraftDto,
} from './dto/admin-post-response.dto';
import type { AdminPostState } from './dto/admin-post-state';

// 관리자 응답에 필요한 글 + 태그 + 작업본. 작업본은 상세·합침 판단에 모두 쓴다.
export const ADMIN_POST_INCLUDE = {
  tags: {
    select: { tag: { select: { name: true, slug: true } } },
    orderBy: { tag: { name: 'asc' } },
  },
  draft: true,
} satisfies Prisma.PostInclude;

export type AdminPostRow = Prisma.PostGetPayload<{ include: typeof ADMIN_POST_INCLUDE }>;

export const ADMIN_POST_SUMMARY_SELECT = {
  id: true,
  slug: true,
  title: true,
  status: true,
  publishedAt: true,
  isFeatured: true,
  updatedAt: true,
  version: true,
  category: { select: { name: true, slug: true } },
  draft: { select: { updatedAt: true } },
} satisfies Prisma.PostSelect;

export type AdminPostSummaryRow = Prisma.PostGetPayload<{
  select: typeof ADMIN_POST_SUMMARY_SELECT;
}>;

// DRAFT = 한 번도 발행 안 함 · SCHEDULED = PUBLISHED + 미래 publishedAt (§5.1). 판정 시각은 요청 시각이다.
export function deriveState(
  post: { status: 'DRAFT' | 'PUBLISHED'; publishedAt: Date | null },
  now: Date,
): AdminPostState {
  if (post.status === 'DRAFT') return 'DRAFT';
  if (post.publishedAt !== null && post.publishedAt > now) return 'SCHEDULED';
  return 'PUBLISHED';
}

export function toAdminSummary(row: AdminPostSummaryRow, now: Date): AdminPostSummaryDto {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    state: deriveState(row, now),
    hasDraft: row.draft !== null,
    draftUpdatedAt: row.draft?.updatedAt.toISOString() ?? null,
    isFeatured: row.isFeatured,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
    category: row.category,
  };
}

function toAdminPost(row: AdminPostRow, now: Date): AdminPostDto {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    contentMd: row.contentMd,
    coverImageUrl: row.coverImageUrl,
    categoryId: row.categoryId,
    tags: row.tags.map((postTag) => postTag.tag),
    isFeatured: row.isFeatured,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    state: deriveState(row, now),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    readingMinutes: row.readingMinutes,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toPostDraft(draft: NonNullable<AdminPostRow['draft']>): PostDraftDto {
  return {
    draftId: draft.id,
    baseVersion: draft.baseVersion,
    version: draft.version,
    title: draft.title,
    excerpt: draft.excerpt,
    contentMd: draft.contentMd,
    coverImageUrl: draft.coverImageUrl,
    categoryId: draft.categoryId,
    tags: draft.tags,
    seoTitle: draft.seoTitle,
    seoDescription: draft.seoDescription,
    updatedAt: draft.updatedAt.toISOString(),
  };
}

export function toAdminDetail(row: AdminPostRow, now: Date): AdminPostDetailDto {
  return { post: toAdminPost(row, now), draft: row.draft ? toPostDraft(row.draft) : null };
}
