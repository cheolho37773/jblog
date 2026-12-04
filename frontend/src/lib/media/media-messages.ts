import { MediaApiError, type checkImageFile } from './media-api';

// 이미지 업로드 안내 문구 (지시서 M3-12a 규약 3). 선택 창과 에디터 붙여넣기·드롭이 같은 문구를 쓴다.
export const MEDIA_MESSAGES = {
  invalidType: 'JPG·PNG·WebP·GIF 이미지만 올릴 수 있습니다.',
  tooLarge: '10MB 이하 이미지만 올릴 수 있습니다.',
  uploadFailed: '이미지를 올리지 못했습니다. 다시 시도해 주세요.',
  listFailed: '업로드한 이미지를 불러오지 못했습니다.',
  listEmpty: '업로드한 이미지가 없습니다.',
} as const;

const HTTP_BAD_REQUEST = 400;
const HTTP_TOO_LARGE = 413;
const CODE_MEDIA_INVALID = 'MEDIA_INVALID';

/** 올리기 전 검사에서 거부된 이유의 안내 문구. */
export function precheckMessage(result: Exclude<ReturnType<typeof checkImageFile>, 'ok'>): string {
  return result === 'size' ? MEDIA_MESSAGES.tooLarge : MEDIA_MESSAGES.invalidType;
}

/** 업로드 실패의 안내 문구. 로그인 페이지로 이동 중(401)이면 안내하지 않는다(null). */
export function uploadErrorMessage(error: unknown): string | null {
  if (!(error instanceof MediaApiError)) return MEDIA_MESSAGES.uploadFailed;
  if (error.isSignedOut) return null;
  if (error.status === HTTP_TOO_LARGE) return MEDIA_MESSAGES.tooLarge;
  if (error.status === HTTP_BAD_REQUEST && error.code === CODE_MEDIA_INVALID) {
    return MEDIA_MESSAGES.invalidType;
  }
  return MEDIA_MESSAGES.uploadFailed;
}
