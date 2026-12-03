import type { components } from '@/generated/api-types';
import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';
import type { AdminCategory, AdminPostDetail } from './editor-fields';
import type { SaveRequest } from './save-request';

// 관리자 글 API 호출 모음 (지시서 M3-11 계약 기준). 모두 adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.
// 실패는 PostApiError(상태·오류 코드)로 던져 화면이 코드별 안내를 고르게 한다.

type Schemas = components['schemas'];
export type AdminPostList = Schemas['AdminPostListResponseDto'];
export type AdminPostSummary = Schemas['AdminPostSummaryDto'];
export type PostListStatus = 'all' | 'published' | 'draft' | 'scheduled' | 'editing';

const HTTP_UNAUTHORIZED = 401;
const HTTP_CONFLICT = 409;

/** 관리자 글 API 실패. 401이면 adminApi가 이미 로그인 페이지로 보내는 중이다. */
export class PostApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
  ) {
    super(`관리자 글 API 요청 실패: ${status}${code ? ` ${code}` : ''}`);
    this.name = 'PostApiError';
  }

  get isSignedOut(): boolean {
    return this.status === HTTP_UNAUTHORIZED;
  }

  get isConflict(): boolean {
    return this.status === HTTP_CONFLICT;
  }
}

type ApiResult<T> = { data?: T; error?: unknown; response: Response };

function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { code } = error as { code?: unknown };
  return typeof code === 'string' ? code : undefined;
}

function dataOrThrow<T>({ data: body, error, response }: ApiResult<T>): T {
  if (!response.ok || body === undefined)
    throw new PostApiError(response.status, errorCodeOf(error));
  return body;
}

function okOrThrow({ error, response }: ApiResult<unknown>): void {
  if (!response.ok) throw new PostApiError(response.status, errorCodeOf(error));
}

const withCsrf = <T extends object>(params: T) => ({ ...params, header: CSRF_HEADERS });

export async function fetchPostList(query: {
  status: PostListStatus;
  q: string;
  page: number;
}): Promise<AdminPostList> {
  const result = await adminApi.GET('/api/admin/posts', {
    params: {
      query: {
        status: query.status,
        page: query.page,
        ...(query.q ? { q: query.q } : {}),
      },
    },
  });
  return dataOrThrow(result);
}

export async function fetchPostDetail(id: number): Promise<AdminPostDetail> {
  return dataOrThrow(await adminApi.GET('/api/admin/posts/{id}', { params: { path: { id } } }));
}

export async function fetchAdminCategories(): Promise<AdminCategory[]> {
  return dataOrThrow(await adminApi.GET('/api/admin/categories'));
}

/** buildSaveRequest가 만든 요청을 보낸다. 응답은 저장 뒤의 글 상세다. */
export async function sendSaveRequest(
  request: SaveRequest,
  postId: number | null,
): Promise<AdminPostDetail> {
  const header = CSRF_HEADERS;
  if (request.method === 'POST') {
    const body = request.body as Schemas['CreatePostDto'];
    return dataOrThrow(await adminApi.POST('/api/admin/posts', { params: { header }, body }));
  }
  if (postId === null) throw new Error('저장할 글 id가 없습니다');
  const path = { id: postId };
  if (request.method === 'PATCH') {
    const body = request.body as Schemas['UpdateDraftPostDto'];
    return dataOrThrow(
      await adminApi.PATCH('/api/admin/posts/{id}', { params: { path, header }, body }),
    );
  }
  const body = request.body as Schemas['SaveDraftDto'];
  return dataOrThrow(
    await adminApi.PUT('/api/admin/posts/{id}/draft', { params: { path, header }, body }),
  );
}

/** 초안 발행. publishedAt이 미래면 예약 발행이다. */
export async function publishPost(
  id: number,
  body: Schemas['PublishPostDto'],
): Promise<AdminPostDetail> {
  return dataOrThrow(
    await adminApi.POST('/api/admin/posts/{id}/publish', {
      params: withCsrf({ path: { id } }),
      body,
    }),
  );
}

/** 작업본을 공개본에 반영한다(수정사항 발행). */
export async function publishDraft(
  id: number,
  body: Schemas['PublishDraftDto'],
): Promise<AdminPostDetail> {
  return dataOrThrow(
    await adminApi.POST('/api/admin/posts/{id}/draft/publish', {
      params: withCsrf({ path: { id } }),
      body,
    }),
  );
}

export async function discardDraft(
  id: number,
  draft: { draftId: string; version: number },
): Promise<AdminPostDetail> {
  return dataOrThrow(
    await adminApi.DELETE('/api/admin/posts/{id}/draft', {
      params: withCsrf({
        path: { id },
        query: { draftId: draft.draftId, expectedVersion: draft.version },
      }),
    }),
  );
}

export async function unpublishPost(id: number, expectedVersion: number): Promise<void> {
  okOrThrow(
    await adminApi.POST('/api/admin/posts/{id}/unpublish', {
      params: withCsrf({ path: { id } }),
      body: { expectedVersion },
    }),
  );
}

export async function deletePost(id: number, expectedVersion: number): Promise<void> {
  okOrThrow(
    await adminApi.DELETE('/api/admin/posts/{id}', {
      params: withCsrf({ path: { id }, query: { expectedVersion } }),
    }),
  );
}
