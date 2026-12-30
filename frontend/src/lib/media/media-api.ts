import type { components } from '@/generated/api-types';
import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';

// 관리자 미디어 API 호출 (지시서 M3-12a 규약 1·2). 모두 adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.
// 실패는 MediaApiError(상태·오류 코드)로 던져 화면이 코드별 안내를 고르게 한다.

type Schemas = components['schemas'];
export type MediaDto = Schemas['MediaDto'];
export type MediaListResponse = Schemas['MediaListResponseDto'];
export type MediaListItem = Schemas['MediaListItemDto'];
export type MediaUsage = Schemas['MediaUsageDto'];
export type MediaKind = 'image' | 'document';

export const IMAGE_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
// 서버(media-file-inspector)가 받는 형식과 같다. 판정은 서버가 내용으로 하므로 이 목록은 안내용이다.
export const IMAGE_UPLOAD_MIME_TYPES: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

export const DOCUMENT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
// 이력서용 문서는 PDF만 올린다. 서버가 내용으로 최종 판정하므로 안내용 검사다.
export const DOCUMENT_UPLOAD_MIME_TYPE = 'application/pdf';

/** 관리자 미디어 쿼리 키의 공통 접두. 삭제가 성공하면 이 아래(이미지 선택 창 목록 포함)를 모두 무효화한다. */
export const MEDIA_QUERY_KEY = ['admin', 'media'] as const;

/** 업로드한 이미지 목록 쿼리 키의 공통 접두. 업로드가 성공하면 이 아래를 모두 무효화한다. */
export const IMAGE_LIST_QUERY_KEY = [...MEDIA_QUERY_KEY, 'image'] as const;

const HTTP_UNAUTHORIZED = 401;
const HTTP_CONFLICT = 409;
const MEDIA_IN_USE_CODE = 'MEDIA_IN_USE';
const IMAGE_KIND = 'image';
const DOCUMENT_KIND = 'document';

/** 미디어 API 실패. 401이면 adminApi가 이미 로그인 페이지로 보내는 중이다. */
export class MediaApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    /** 삭제가 사용 중이라 거부됐을 때(409) 서버가 알려 준 사용처 */
    readonly usages: MediaUsage[] = [],
  ) {
    super(`관리자 미디어 API 요청 실패: ${status}${code ? ` ${code}` : ''}`);
    this.name = 'MediaApiError';
  }

  get isSignedOut(): boolean {
    return this.status === HTTP_UNAUTHORIZED;
  }

  get isInUse(): boolean {
    return this.status === HTTP_CONFLICT && this.code === MEDIA_IN_USE_CODE;
  }
}

type ApiResult<T> = { data?: T; error?: unknown; response: Response };

function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { code } = error as { code?: unknown };
  return typeof code === 'string' ? code : undefined;
}

function usagesOf(error: unknown): MediaUsage[] {
  if (typeof error !== 'object' || error === null) return [];
  const { usages } = error as { usages?: unknown };
  return Array.isArray(usages) ? (usages as MediaUsage[]) : [];
}

function failureOf({ error, response }: ApiResult<unknown>): MediaApiError {
  return new MediaApiError(response.status, errorCodeOf(error), usagesOf(error));
}

function dataOrThrow<T>(result: ApiResult<T>): T {
  if (!result.response.ok || result.data === undefined) throw failureOf(result);
  return result.data;
}

/** 올리기 전에 형식·용량을 본다. 서버가 최종 판정하므로 통과해도 서버가 거부할 수 있다. */
export function checkImageFile(file: File): 'ok' | 'type' | 'size' {
  if (!IMAGE_UPLOAD_MIME_TYPES.includes(file.type)) return 'type';
  if (file.size > IMAGE_UPLOAD_MAX_BYTES) return 'size';
  return 'ok';
}

/** 올리기 전에 형식(PDF)을 먼저, 용량을 그다음에 본다. 서버가 최종 판정한다. */
export function checkDocumentFile(file: File): 'ok' | 'type' | 'size' {
  if (file.type !== DOCUMENT_UPLOAD_MIME_TYPE) return 'type';
  if (file.size > DOCUMENT_UPLOAD_MAX_BYTES) return 'size';
  return 'ok';
}

// multipart 본문은 FormData를 그대로 보낸다. Content-Type은 브라우저가 경계값과 함께 정한다.
// 전역 FormData는 호출할 때 읽는다(모듈을 불러올 때 잡아 두지 않는다).
function uploadForm(file: File, kind: 'image' | 'document'): FormData {
  const form = new FormData();
  form.append('file', file);
  form.append('kind', kind);
  return form;
}

async function upload(file: File, kind: 'image' | 'document'): Promise<MediaDto> {
  const form = uploadForm(file, kind);
  return dataOrThrow(
    await adminApi.POST('/api/admin/media', {
      params: { header: CSRF_HEADERS },
      // 타입은 JSON 모양(file: string)이지만 실제 본문은 아래 직렬화기가 만든 FormData다.
      body: { file: '', kind },
      bodySerializer: () => form,
    }),
  );
}

export const uploadImage = (file: File): Promise<MediaDto> => upload(file, IMAGE_KIND);

export const uploadDocument = (file: File): Promise<MediaDto> => upload(file, DOCUMENT_KIND);

export async function listImages(page: number, size?: number): Promise<MediaListResponse> {
  return dataOrThrow(
    await adminApi.GET('/api/admin/media', {
      params: { query: { kind: IMAGE_KIND, page, ...(size ? { size } : {}) } },
    }),
  );
}

export interface MediaListQuery {
  kind: MediaKind;
  unused: boolean;
  /** 파일 이름 검색어. 비면 쿼리에서 뺀다. */
  q?: string;
  page: number;
  size?: number;
}

/** 관리자 미디어 화면의 목록. unused가 false·q가 비면 쿼리에서 뺀다(서버 기본값과 같다). */
export async function listMedia({
  kind,
  unused,
  q,
  page,
  size,
}: MediaListQuery): Promise<MediaListResponse> {
  return dataOrThrow(
    await adminApi.GET('/api/admin/media', {
      params: {
        query: {
          kind,
          page,
          ...(size ? { size } : {}),
          ...(unused ? { unused } : {}),
          ...(q ? { q } : {}),
        },
      },
    }),
  );
}

/** 삭제. 사용 중이면 409(MEDIA_IN_USE)와 사용처가 MediaApiError로 온다. */
export async function deleteMedia(id: string): Promise<void> {
  const result = await adminApi.DELETE('/api/admin/media/{id}', {
    params: { path: { id }, header: CSRF_HEADERS },
  });
  if (!result.response.ok) throw failureOf(result);
}
