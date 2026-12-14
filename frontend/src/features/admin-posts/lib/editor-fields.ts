import type { components } from '@/generated/api-types';

// 에디터가 다루는 글 필드와, 서버 응답(AdminPostDto·PostDraftDto)을 그 모양으로 바꾸는 도구.
// 서버의 null(비어 있음)은 입력 상자에 그대로 넣을 수 있도록 ''로 바꾼다. 다시 보낼 때는 save-request가 null로 되돌린다.

type Schemas = components['schemas'];
export type AdminPost = Schemas['AdminPostDto'];
export type PostDraft = Schemas['PostDraftDto'];
export type AdminPostDetail = Schemas['AdminPostDetailDto'];
export type AdminCategory = Schemas['AdminCategoryDto'];

export interface EditorFields {
  title: string;
  slug: string;
  contentMd: string;
  excerpt: string;
  coverImageUrl: string;
  categoryId: number | null;
  tags: string[];
  seoTitle: string;
  seoDescription: string;
  isFeatured: boolean;
}

export type EditorFieldName = keyof EditorFields;

/**
 * new: 아직 서버에 없음 / draft: 한 번도 발행하지 않은 글(PATCH) / revision: 발행·예약 글의 작업본(PUT .../draft)
 * (지시서 M3-11 규약 3)
 */
export type EditorMode = 'new' | 'draft' | 'revision';

export const EDITOR_FIELD_NAMES: readonly EditorFieldName[] = [
  'title',
  'slug',
  'contentMd',
  'excerpt',
  'coverImageUrl',
  'categoryId',
  'tags',
  'seoTitle',
  'seoDescription',
  'isFeatured',
];

export const EMPTY_FIELDS: EditorFields = {
  title: '',
  slug: '',
  contentMd: '',
  excerpt: '',
  coverImageUrl: '',
  categoryId: null,
  tags: [],
  seoTitle: '',
  seoDescription: '',
  isFeatured: false,
};

export const MAX_TITLE_LENGTH = 200;
export const MAX_EXCERPT_LENGTH = 300;

export function modeOf(post: AdminPost): Exclude<EditorMode, 'new'> {
  return post.state === 'DRAFT' ? 'draft' : 'revision';
}

export function fieldsFromPost(post: AdminPost): EditorFields {
  return {
    title: post.title,
    slug: post.slug,
    contentMd: post.contentMd,
    excerpt: post.excerpt ?? '',
    coverImageUrl: post.coverImageUrl ?? '',
    categoryId: post.categoryId,
    tags: post.tags.map((tag) => tag.name),
    seoTitle: post.seoTitle ?? '',
    seoDescription: post.seoDescription ?? '',
    isFeatured: post.isFeatured,
  };
}

/** 작업본 내용 + 공개본의 slug·isFeatured(작업본에 없는 즉시 반영 필드). */
export function fieldsFromDraft(post: AdminPost, draft: PostDraft): EditorFields {
  return {
    title: draft.title,
    slug: post.slug,
    contentMd: draft.contentMd,
    excerpt: draft.excerpt ?? '',
    coverImageUrl: draft.coverImageUrl ?? '',
    categoryId: draft.categoryId,
    tags: [...draft.tags],
    seoTitle: draft.seoTitle ?? '',
    seoDescription: draft.seoDescription ?? '',
    isFeatured: post.isFeatured,
  };
}

/** 편집을 시작할 값: 작업본이 있으면 작업본, 없으면 공개본(또는 초안) 내용 (규약 3). */
export function fieldsFromDetail({ post, draft }: AdminPostDetail): EditorFields {
  return draft ? fieldsFromDraft(post, draft) : fieldsFromPost(post);
}

function sameValue(left: EditorFields[EditorFieldName], right: EditorFields[EditorFieldName]) {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => item === right[index]);
  }
  return left === right;
}

export function changedFieldNames(current: EditorFields, base: EditorFields): EditorFieldName[] {
  return EDITOR_FIELD_NAMES.filter((name) => !sameValue(current[name], base[name]));
}

export function sameFields(left: EditorFields, right: EditorFields): boolean {
  return changedFieldNames(left, right).length === 0;
}

/**
 * 저장된 값(localStorage 백업 등)을 EditorFields로 맞춘다. 빠지거나 모양이 다른 필드는 fallback 값을 쓴다.
 * 백업은 사용자가 손댈 수 있는 저장소에서 오므로 형식을 믿지 않는다.
 */
export function coerceFields(raw: unknown, fallback: EditorFields): EditorFields {
  if (typeof raw !== 'object' || raw === null) return fallback;
  const source = raw as Record<string, unknown>;
  const text = (name: EditorFieldName) =>
    typeof source[name] === 'string' ? (source[name] as string) : (fallback[name] as string);
  const categoryId = source.categoryId;
  const tags = source.tags;
  return {
    title: text('title'),
    slug: text('slug'),
    contentMd: text('contentMd'),
    excerpt: text('excerpt'),
    coverImageUrl: text('coverImageUrl'),
    categoryId:
      categoryId === null || Number.isInteger(categoryId)
        ? (categoryId as number | null)
        : fallback.categoryId,
    tags:
      Array.isArray(tags) && tags.every((tag) => typeof tag === 'string')
        ? (tags as string[])
        : fallback.tags,
    seoTitle: text('seoTitle'),
    seoDescription: text('seoDescription'),
    isFeatured: typeof source.isFeatured === 'boolean' ? source.isFeatured : fallback.isFeatured,
  };
}
