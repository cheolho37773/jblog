import type { components } from '@/generated/api-types';
import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';
import type { AdminPostDetail } from './editor-fields';
import type { SaveRequest } from './save-request';

// 관리자 글 API 호출 모음 (지시서 M3-11 계약 기준). 모두 adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.
// 실패는 PostApiError(상태·오류 코드)로 던져 화면이 코드별 안내를 고르게 한다. 충돌 409는 서버의 지금 상태(latest)도
// 함께 담아 에디터가 확인창에서 비교·선택하게 한다(지시서 M3-12b1 규약 1, 백엔드 §5.1). 주소 예약 거부(SLUG_RESERVED)는
// 대안 주소(suggestions)를 담는다(M3-12b2 규약 5).

// 목록 조회는 카테고리 화면과 함께 쓰므로 admin-categories 쪽으로 옮겼다(M3-18 규약 15). 기존 import 호환을 위해 다시 내보낸다.
export { fetchAdminCategories } from '@/lib/categories/category-api';

type Schemas = components['schemas'];
export type AdminPostList = Schemas['AdminPostListResponseDto'];
export type AdminPostSummary = Schemas['AdminPostSummaryDto'];
export type PostListStatus = 'all' | 'published' | 'draft' | 'scheduled' | 'editing';

const HTTP_UNAUTHORIZED = 401;
const HTTP_CONFLICT = 409;

/** 에디터가 확인창으로 다루는 충돌 409 코드 (백엔드 §5.1 버전 규칙 표). */
export type ConflictCode =
  'VERSION_CONFLICT' | 'DRAFT_REPLACED' | 'DRAFT_EXISTS' | 'POST_CHANGED' | 'DRAFT_BASE_OUTDATED';

/** 관리자 글 API 실패. 401이면 adminApi가 이미 로그인 페이지로 보내는 중이다. */
export class PostApiError extends Error {
  /** 주소 예약 거부(409 SLUG_RESERVED)의 대안 주소. 그 밖의 실패거나 본문에 없으면 undefined(SlugReservedError만 채운다). */
  declare readonly suggestions?: string[];

  constructor(
    readonly status: number,
    readonly code: string | undefined,
    /** 충돌 409 본문(PostConflictErrorDto)의 서버 지금 상태. 409가 아니거나 본문에 없으면 undefined. */
    readonly latest?: AdminPostDetail,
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

/** latest가 글 상세(post + draft) 모양인지 가볍게 확인한다. 모양이 다르면 예상 밖 응답으로 보고 쓰지 않는다. */
function isPostDetail(value: unknown): value is AdminPostDetail {
  if (typeof value !== 'object' || value === null) return false;
  const { post, draft } = value as { post?: unknown; draft?: unknown };
  const hasPost =
    typeof post === 'object' &&
    post !== null &&
    typeof (post as { version?: unknown }).version === 'number';
  const hasDraftSlot = draft === null || typeof draft === 'object';
  return hasPost && hasDraftSlot;
}

function latestOf(status: number, error: unknown): AdminPostDetail | undefined {
  if (status !== HTTP_CONFLICT || typeof error !== 'object' || error === null) return undefined;
  const { latest } = error as { latest?: unknown };
  return isPostDetail(latest) ? latest : undefined;
}

/**
 * 주소 예약 거부(409 SLUG_RESERVED, SlugReservedErrorDto). 쓰였거나 예약된 주소 대신 쓸 수 있는 주소를 담는다(M3-12b2 규약 5).
 * 생성자 세 번째 인자가 latest인 PostApiError의 모양(M3-12b1)을 그대로 두려고 하위 클래스로 둔다. 화면은 PostApiError로 다룬다.
 */
class SlugReservedError extends PostApiError {
  constructor(
    status: number,
    code: string | undefined,
    override readonly suggestions?: string[],
  ) {
    super(status, code);
  }
}

const SLUG_RESERVED_CODE = 'SLUG_RESERVED';

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

function suggestionsOf(error: unknown): string[] | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { suggestions } = error as { suggestions?: unknown };
  return isStringList(suggestions) ? suggestions : undefined;
}

function failureOf(response: Response, error: unknown): PostApiError {
  const { status } = response;
  const code = errorCodeOf(error);
  if (status === HTTP_CONFLICT && code === SLUG_RESERVED_CODE) {
    return new SlugReservedError(status, code, suggestionsOf(error));
  }
  return new PostApiError(status, code, latestOf(status, error));
}

function dataOrThrow<T>({ data: body, error, response }: ApiResult<T>): T {
  if (!response.ok || body === undefined) throw failureOf(response, error);
  return body;
}

function okOrThrow({ error, response }: ApiResult<unknown>): void {
  if (!response.ok) throw failureOf(response, error);
}

const withCsrf = <T extends object>(params: T) => ({ ...params, header: CSRF_HEADERS });

export async function fetchPostList(query: {
  status: PostListStatus;
  q: string;
  page: number;
  /** 한 쪽의 개수(최대 50). 없으면 서버 기본값(20)이다. */
  size?: number;
}): Promise<AdminPostList> {
  const result = await adminApi.GET('/api/admin/posts', {
    params: {
      query: {
        status: query.status,
        page: query.page,
        ...(query.q ? { q: query.q } : {}),
        ...(query.size ? { size: query.size } : {}),
      },
    },
  });
  return dataOrThrow(result);
}

export async function fetchPostDetail(id: number): Promise<AdminPostDetail> {
  return dataOrThrow(await adminApi.GET('/api/admin/posts/{id}', { params: { path: { id } } }));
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

/**
 * 작업본을 공개본에 반영한다(수정사항 발행). 강제 발행은 force·confirmedPostVersion(확인창에 보인 공개본 version)을
 * 함께 보낸다(프론트 §7.3 DRAFT_BASE_OUTDATED).
 */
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

/**
 * 비공개 전환. 작업본이 있으면 합침·버림(mergeDraft)과 작업본 id·version을 함께 보낸다(lib/unpublish-request가 본문을 만든다).
 * 응답은 초안이 된 글 상세다(작업본은 없어진다).
 */
export async function unpublishPost(
  id: number,
  body: Schemas['UnpublishPostDto'],
): Promise<AdminPostDetail> {
  return dataOrThrow(
    await adminApi.POST('/api/admin/posts/{id}/unpublish', {
      params: withCsrf({ path: { id } }),
      body,
    }),
  );
}

// ───────── 즉시 반영 필드 (지시서 M3-12b2 규약 2~6, 백엔드 §5.1 필드별 반영 규칙) ─────────
// 발행·예약 글의 Featured·주소·예약 시각은 작업본을 거치지 않고 공개본에 바로 반영된다. expectedVersion은 공개본 version이다.

export async function setFeatured(
  id: number,
  body: Schemas['SetFeaturedDto'],
): Promise<AdminPostDetail> {
  return dataOrThrow(
    await adminApi.PATCH('/api/admin/posts/{id}/featured', {
      params: withCsrf({ path: { id } }),
      body,
    }),
  );
}

/** 주소 변경. 이전 주소는 새 주소로 이동하고, 쓴 주소는 다시 쓸 수 없다(409 SLUG_RESERVED + suggestions). */
export async function changeSlug(
  id: number,
  body: Schemas['ChangeSlugDto'],
): Promise<AdminPostDetail> {
  return dataOrThrow(
    await adminApi.POST('/api/admin/posts/{id}/slug', {
      params: withCsrf({ path: { id } }),
      body,
    }),
  );
}

/** 예약 시각 변경. 예약 글만, 미래 시각만 받는다(과거·지금은 400). */
export async function changeSchedule(
  id: number,
  body: Schemas['ChangeScheduleDto'],
): Promise<AdminPostDetail> {
  return dataOrThrow(
    await adminApi.POST('/api/admin/posts/{id}/schedule', {
      params: withCsrf({ path: { id } }),
      body,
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
