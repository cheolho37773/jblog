import { describe, expect, it } from 'vitest';

/**
 * M3-12a ① 선작성: 안내 문구 (지시서 규약 3). 문구는 한 글자도 다르지 않게 고정한다.
 * uploadErrorMessage(error): 서버 400 MEDIA_INVALID → 형식, 413 → 용량, 그 밖 → 일반 실패, 401(로그인 이동 중) → null.
 * MEDIA_MESSAGES의 키 이름은 정해져 있지 않아 값만 본다.
 */

const TYPE_MESSAGE = 'JPG·PNG·WebP·GIF 이미지만 올릴 수 있습니다.';
const SIZE_MESSAGE = '10MB 이하 이미지만 올릴 수 있습니다.';
const FAILED_MESSAGE = '이미지를 올리지 못했습니다. 다시 시도해 주세요.';
const LIST_FAILED_MESSAGE = '업로드한 이미지를 불러오지 못했습니다.';
const LIST_EMPTY_MESSAGE = '업로드한 이미지가 없습니다.';

interface MessagesModule {
  uploadErrorMessage(error: unknown): string | null;
  MEDIA_MESSAGES: Record<string, string>;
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

describe('MEDIA_MESSAGES: 규약 3 문구', () => {
  it('형식·용량·일반 실패·목록 실패·목록 비었음 문구를 정확히 담는다', async () => {
    const { MEDIA_MESSAGES } = await loadMessages();

    expect(Object.values(MEDIA_MESSAGES)).toEqual(
      expect.arrayContaining([
        TYPE_MESSAGE,
        SIZE_MESSAGE,
        FAILED_MESSAGE,
        LIST_FAILED_MESSAGE,
        LIST_EMPTY_MESSAGE,
      ]),
    );
  });
});

describe('uploadErrorMessage', () => {
  it('400 MEDIA_INVALID는 형식 문구다', async () => {
    const { uploadErrorMessage } = await loadMessages();

    expect(uploadErrorMessage(await apiError(400, 'MEDIA_INVALID'))).toBe(TYPE_MESSAGE);
  });

  it('413 MEDIA_TOO_LARGE는 용량 문구다', async () => {
    const { uploadErrorMessage } = await loadMessages();

    expect(uploadErrorMessage(await apiError(413, 'MEDIA_TOO_LARGE'))).toBe(SIZE_MESSAGE);
  });

  it('코드가 없는 413(앞단 프록시가 막은 경우)도 용량 문구다', async () => {
    const { uploadErrorMessage } = await loadMessages();

    expect(uploadErrorMessage(await apiError(413))).toBe(SIZE_MESSAGE);
  });

  it.each([
    [400, 'VALIDATION_FAILED'],
    [403, 'CSRF_REQUIRED'],
    [500, 'INTERNAL_ERROR'],
    [502, undefined],
  ])('그 밖의 서버 실패(%i %s)는 일반 실패 문구다', async (status, code) => {
    const { uploadErrorMessage } = await loadMessages();

    expect(uploadErrorMessage(await apiError(status, code))).toBe(FAILED_MESSAGE);
  });

  it('401(로그인으로 이동 중)은 안내하지 않는다(null)', async () => {
    const { uploadErrorMessage } = await loadMessages();

    expect(uploadErrorMessage(await apiError(401, 'UNAUTHORIZED'))).toBeNull();
  });

  it('네트워크 실패(TypeError)·알 수 없는 값도 일반 실패 문구다', async () => {
    const { uploadErrorMessage } = await loadMessages();

    expect(uploadErrorMessage(new TypeError('Failed to fetch'))).toBe(FAILED_MESSAGE);
    expect(uploadErrorMessage('boom')).toBe(FAILED_MESSAGE);
    expect(uploadErrorMessage(undefined)).toBe(FAILED_MESSAGE);
  });
});
