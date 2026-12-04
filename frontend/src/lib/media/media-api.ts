import type { components } from '@/generated/api-types';
import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';

// 관리자 미디어 API 호출 (지시서 M3-12a 규약 1·2). 모두 adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.
// 실패는 MediaApiError(상태·오류 코드)로 던져 화면이 코드별 안내를 고르게 한다.

type Schemas = components['schemas'];
export type MediaDto = Schemas['MediaDto'];
export type MediaListResponse = Schemas['MediaListResponseDto'];

export const IMAGE_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
// 서버(media-file-inspector)가 받는 형식과 같다. 판정은 서버가 내용으로 하므로 이 목록은 안내용이다.
export const IMAGE_UPLOAD_MIME_TYPES: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

/** 업로드한 이미지 목록 쿼리 키의 공통 접두. 업로드가 성공하면 이 아래를 모두 무효화한다. */
export const IMAGE_LIST_QUERY_KEY = ['admin', 'media', 'image'] as const;

const HTTP_UNAUTHORIZED = 401;
const IMAGE_KIND = 'image';

/** 미디어 API 실패. 401이면 adminApi가 이미 로그인 페이지로 보내는 중이다. */
export class MediaApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`관리자 미디어 API 요청 실패: ${status}${code ? ` ${code}` : ''}`);
    this.name = 'MediaApiError';
  }

  get isSignedOut(): boolean {
    return this.status === HTTP_UNAUTHORIZED;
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
    throw new MediaApiError(response.status, errorCodeOf(error));
  return body;
}

/** 올리기 전에 형식·용량을 본다. 서버가 최종 판정하므로 통과해도 서버가 거부할 수 있다. */
export function checkImageFile(file: File): 'ok' | 'type' | 'size' {
  if (!IMAGE_UPLOAD_MIME_TYPES.includes(file.type)) return 'type';
  if (file.size > IMAGE_UPLOAD_MAX_BYTES) return 'size';
  return 'ok';
}

// multipart 본문은 FormData를 그대로 보낸다. Content-Type은 브라우저가 경계값과 함께 정한다.
// 전역 FormData는 호출할 때 읽는다(모듈을 불러올 때 잡아 두지 않는다).
function uploadForm(file: File): FormData {
  const form = new FormData();
  form.append('file', file);
  form.append('kind', IMAGE_KIND);
  return form;
}

export async function uploadImage(file: File): Promise<MediaDto> {
  const form = uploadForm(file);
  return dataOrThrow(
    await adminApi.POST('/api/admin/media', {
      params: { header: CSRF_HEADERS },
      // 타입은 JSON 모양(file: string)이지만 실제 본문은 아래 직렬화기가 만든 FormData다.
      body: { file: '', kind: IMAGE_KIND },
      bodySerializer: () => form,
    }),
  );
}

export async function listImages(page: number, size?: number): Promise<MediaListResponse> {
  return dataOrThrow(
    await adminApi.GET('/api/admin/media', {
      params: { query: { kind: IMAGE_KIND, page, ...(size ? { size } : {}) } },
    }),
  );
}
