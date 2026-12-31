import { describe, expect, it } from 'vitest';

/**
 * M4-08b ① 선작성: PDF 올리기 안내 문구 (지시서 규약 12). 문구는 한 글자도 다르지 않게 고정한다.
 * - 올리기 전 거부: type → "PDF 파일만 올릴 수 있습니다.", size → "10MB 이하 PDF만 올릴 수 있습니다."
 * - 서버 400 MEDIA_INVALID·413은 같은 문구, 그 밖은 "PDF를 올리지 못했습니다. 다시 시도해 주세요.", 401은 null.
 * - 이미지 문구(MEDIA_MESSAGES·uploadErrorMessage)는 그대로다(회귀).
 */

const TYPE_MESSAGE = 'PDF 파일만 올릴 수 있습니다.';
const SIZE_MESSAGE = '10MB 이하 PDF만 올릴 수 있습니다.';
const FAILED_MESSAGE = 'PDF를 올리지 못했습니다. 다시 시도해 주세요.';

interface MessagesModule {
  DOCUMENT_MESSAGES: Record<string, string>;
  documentPrecheckMessage(result: 'type' | 'size'): string;
  documentUploadErrorMessage(error: unknown): string | null;
  uploadErrorMessage(error: unknown): string | null;
}
interface ApiModule {
  MediaApiError: new (status: number, code?: string) => Error;
}

async function loadMessages(): Promise<MessagesModule> {
  const path = './media-messages';
  return (await import(/* @vite-ignore */ path)) as MessagesModule;
}

async function apiError(status: number, code?: string): Promise<Error> {
  const path = './media-api';
  const { MediaApiError } = (await import(/* @vite-ignore */ path)) as ApiModule;
  return new MediaApiError(status, code);
}

describe('DOCUMENT_MESSAGES', () => {
  it('형식·용량·일반 실패 문구를 정확히 담는다', async () => {
    const { DOCUMENT_MESSAGES } = await loadMessages();

    expect(Object.values(DOCUMENT_MESSAGES)).toEqual(
      expect.arrayContaining([TYPE_MESSAGE, SIZE_MESSAGE, FAILED_MESSAGE]),
    );
  });
});

describe('documentPrecheckMessage', () => {
  it('type은 형식 문구, size는 용량 문구다', async () => {
    const { documentPrecheckMessage } = await loadMessages();

    expect(documentPrecheckMessage('type')).toBe(TYPE_MESSAGE);
    expect(documentPrecheckMessage('size')).toBe(SIZE_MESSAGE);
  });
});

describe('documentUploadErrorMessage', () => {
  it('400 MEDIA_INVALID는 형식 문구다', async () => {
    const { documentUploadErrorMessage } = await loadMessages();

    expect(documentUploadErrorMessage(await apiError(400, 'MEDIA_INVALID'))).toBe(TYPE_MESSAGE);
  });

  it('413은 용량 문구다', async () => {
    const { documentUploadErrorMessage } = await loadMessages();

    expect(documentUploadErrorMessage(await apiError(413, 'MEDIA_TOO_LARGE'))).toBe(SIZE_MESSAGE);
    expect(documentUploadErrorMessage(await apiError(413))).toBe(SIZE_MESSAGE);
  });

  it('그 밖의 서버 오류(400 다른 코드·403·500)는 일반 실패 문구다', async () => {
    const { documentUploadErrorMessage } = await loadMessages();

    expect(documentUploadErrorMessage(await apiError(400, 'VALIDATION_FAILED'))).toBe(
      FAILED_MESSAGE,
    );
    expect(documentUploadErrorMessage(await apiError(403, 'CSRF_REQUIRED'))).toBe(FAILED_MESSAGE);
    expect(documentUploadErrorMessage(await apiError(500, 'INTERNAL_ERROR'))).toBe(FAILED_MESSAGE);
  });

  it('MediaApiError가 아닌 오류(네트워크 등)도 일반 실패 문구다', async () => {
    const { documentUploadErrorMessage } = await loadMessages();

    expect(documentUploadErrorMessage(new TypeError('Failed to fetch'))).toBe(FAILED_MESSAGE);
    expect(documentUploadErrorMessage('이상한 값')).toBe(FAILED_MESSAGE);
  });

  it('401(로그인 이동 중)은 안내하지 않는다(null)', async () => {
    const { documentUploadErrorMessage } = await loadMessages();

    expect(documentUploadErrorMessage(await apiError(401, 'UNAUTHORIZED'))).toBeNull();
  });

  it('이미지 업로드 문구는 그대로다(회귀)', async () => {
    const { uploadErrorMessage } = await loadMessages();

    expect(uploadErrorMessage(await apiError(413, 'MEDIA_TOO_LARGE'))).toBe(
      '10MB 이하 이미지만 올릴 수 있습니다.',
    );
  });
});
