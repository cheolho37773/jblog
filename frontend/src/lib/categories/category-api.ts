import type { components } from '@/generated/api-types';
import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';

// 관리자 카테고리 API 호출 모음 (지시서 M3-18 규약 15, 에디터도 쓰므로 공용 lib에 둔다). 모두 adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.
// 실패는 CategoryApiError(상태·코드)로 던진다. 409 본문의 글 수(삭제)·최신 목록(순서)은 화면이 바로 쓰도록 함께 담는다.

type Schemas = components['schemas'];
export type AdminCategory = Schemas['AdminCategoryDto'];
export type CategoryPostAction = Schemas['CategoryPostAction'];

/** 글 에디터·미리보기·카테고리 화면이 함께 쓰는 목록 쿼리 키(규약 14). */
export const CATEGORY_QUERY_KEY = ['admin', 'categories'] as const;

const HTTP_UNAUTHORIZED = 401;

export type CategoryPostCounts = { postCount: number; draftOnlyCount: number };

/** 카테고리 삭제 때 이 카테고리의 글을 어떻게 할지(서버가 요구하는 쿼리 모양). */
export type DeleteCategoryOptions =
  | { postAction: 'UNSET' }
  | { postAction: 'MOVE'; targetCategoryId: number }
  | { postAction: 'DELETE_POSTS'; expectedPostCount: number };

type ErrorExtras = { counts?: CategoryPostCounts; categories?: AdminCategory[] };

/** 관리자 카테고리 API 실패. 401이면 adminApi가 이미 로그인 페이지로 보내는 중이다. */
export class CategoryApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    extras: ErrorExtras = {},
  ) {
    super(`관리자 카테고리 API 요청 실패: ${status}${code ? ` ${code}` : ''}`);
    this.name = 'CategoryApiError';
    this.counts = extras.counts;
    this.categories = extras.categories;
  }

  /** 409 CATEGORY_HAS_POSTS·CATEGORY_POSTS_CHANGED 본문의 글 수. */
  readonly counts?: CategoryPostCounts;
  /** 409 CATEGORY_ORDER_OUTDATED 본문의 지금 관리자 목록. */
  readonly categories?: AdminCategory[];

  get isSignedOut(): boolean {
    return this.status === HTTP_UNAUTHORIZED;
  }
}

type ApiResult<T> = { data?: T; error?: unknown; response: Response };

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

function countsOf(body: Record<string, unknown>): CategoryPostCounts | undefined {
  const { postCount, draftOnlyCount } = body;
  if (typeof postCount !== 'number' || typeof draftOnlyCount !== 'number') return undefined;
  return { postCount, draftOnlyCount };
}

function failureOf(response: Response, error: unknown): CategoryApiError {
  const body = asRecord(error);
  const code = typeof body.code === 'string' ? body.code : undefined;
  const categories = Array.isArray(body.categories)
    ? (body.categories as AdminCategory[])
    : undefined;
  return new CategoryApiError(response.status, code, { counts: countsOf(body), categories });
}

function dataOrThrow<T>({ data: payload, error, response }: ApiResult<T>): T {
  if (!response.ok || payload === undefined) throw failureOf(response, error);
  return payload;
}

const withCsrf = <T extends object>(params: T) => ({ ...params, header: CSRF_HEADERS });

export async function fetchAdminCategories(): Promise<AdminCategory[]> {
  return dataOrThrow(await adminApi.GET('/api/admin/categories'));
}

export async function createCategory(input: {
  name: string;
  slug?: string;
  isActive: boolean;
}): Promise<AdminCategory> {
  return dataOrThrow(
    await adminApi.POST('/api/admin/categories', { params: withCsrf({}), body: input }),
  );
}

/** 보낸 필드만 바꾼다(PATCH). */
export async function updateCategory(
  id: number,
  patch: { name?: string; slug?: string; isActive?: boolean },
): Promise<AdminCategory> {
  return dataOrThrow(
    await adminApi.PATCH('/api/admin/categories/{id}', {
      params: withCsrf({ path: { id } }),
      body: patch,
    }),
  );
}

/** ids는 화면이 본 전체 목록의 새 순서다. 목록이 그사이 바뀌었으면 409(CATEGORY_ORDER_OUTDATED). */
export async function reorderCategories(ids: number[]): Promise<AdminCategory[]> {
  return dataOrThrow(
    await adminApi.PATCH('/api/admin/categories/order', {
      params: withCsrf({}),
      body: { ids },
    }),
  );
}

export async function deleteCategory(id: number, options?: DeleteCategoryOptions): Promise<void> {
  const { error, response } = await adminApi.DELETE('/api/admin/categories/{id}', {
    params: withCsrf({ path: { id }, query: options }),
  });
  if (!response.ok) throw failureOf(response, error);
}
