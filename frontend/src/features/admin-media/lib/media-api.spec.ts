import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  type LocationMock,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import {
  imageFile,
  installNodeFormData,
  mediaItem,
} from '../../../../test/admin/post-editor-harness';

/**
 * M3-12a ① 선작성: 미디어 API 호출 (지시서 규약 1·2, "테스트 대상 인터페이스").
 * - checkImageFile: 업로드 전 사전 검사(형식 4종·10MB). 판정은 서버가 최종이다.
 * - uploadImage: POST /api/admin/media, multipart(file·kind=image), adminApi 경유(쿠키·CSRF), 실패는 MediaApiError.
 * - listImages: GET /api/admin/media?kind=image&page&size.
 * adminApi는 createClient 시점의 전역 fetch를 잡으므로 모의는 파일 최상단에서 먼저 설치하고, 테스트마다 모듈을 새로 불러온다.
 */

const http = installHttpMock();

const MEDIA_PATH = '/api/admin/media';
const REFRESH_PATH = '/api/auth/refresh';
const TEN_MB = 10 * 1024 * 1024;
const CURRENT_PAGE = '/admin/posts/new';

interface MediaApiModule {
  IMAGE_UPLOAD_MAX_BYTES: number;
  IMAGE_UPLOAD_MIME_TYPES: readonly string[];
  MediaApiError: new (
    status: number,
    code?: string,
  ) => Error & {
    status: number;
    code?: string;
    isSignedOut: boolean;
  };
  uploadImage(file: File): Promise<Record<string, unknown>>;
  listImages(page: number, size?: number): Promise<Record<string, unknown>>;
  checkImageFile(file: File): 'ok' | 'type' | 'size';
}

async function loadMediaApi(): Promise<MediaApiModule> {
  const path = './media-api';
  return (await import(/* @vite-ignore */ path)) as MediaApiModule;
}

const queryOf = (call: RecordedCall) => new URL(call.path, 'http://localhost').searchParams;
const contentTypeOf = (call: RecordedCall) => call.headers.get('content-type') ?? '';

let location: LocationMock;
let restoreFormData: () => void;

beforeEach(async () => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation(CURRENT_PAGE);
  restoreFormData = await installNodeFormData();
});

afterEach(() => {
  restoreFormData();
  location.restore();
});

describe('checkImageFile: 업로드 전 사전 검사 (규약 2)', () => {
  it('허용 형식·용량 상수: JPEG·PNG·WebP·GIF, 10MB', async () => {
    const api = await loadMediaApi();

    expect(api.IMAGE_UPLOAD_MAX_BYTES).toBe(TEN_MB);
    expect([...api.IMAGE_UPLOAD_MIME_TYPES].sort()).toEqual(
      ['image/gif', 'image/jpeg', 'image/png', 'image/webp'].sort(),
    );
  });

  it.each(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])(
    '%s 이고 10MB 이하면 ok',
    async (type) => {
      const { checkImageFile } = await loadMediaApi();

      expect(checkImageFile(imageFile('a', type))).toBe('ok');
    },
  );

  it('정확히 10MB는 ok, 1바이트라도 넘으면 size', async () => {
    const { checkImageFile } = await loadMediaApi();

    expect(checkImageFile(imageFile('edge.png', 'image/png', TEN_MB))).toBe('ok');
    expect(checkImageFile(imageFile('big.png', 'image/png', TEN_MB + 1))).toBe('size');
  });

  it.each(['image/svg+xml', 'image/bmp', 'application/pdf', 'text/plain', ''])(
    '형식 밖(%j)이면 type',
    async (type) => {
      const { checkImageFile } = await loadMediaApi();

      expect(checkImageFile(imageFile('x', type))).toBe('type');
    },
  );
});

describe('uploadImage: POST /api/admin/media (규약 1)', () => {
  it('multipart로 file·kind=image를 한 번 보내고 CSRF 헤더·쿠키(credentials include)를 싣는다', async () => {
    const dto = mediaItem({ originalName: 'upload-me.png' });
    http.respondWith(() => jsonResponse(201, dto));
    const { uploadImage } = await loadMediaApi();

    const result = await uploadImage(imageFile('upload-me.png'));

    expect(http.calls).toHaveLength(1);
    const [call] = http.calls;
    expect(call!.method).toBe('POST');
    expect(call!.path).toBe(MEDIA_PATH);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
    // Content-Type은 브라우저가 경계값과 함께 정한다(직접 application/json 등으로 정하지 않는다).
    expect(contentTypeOf(call!)).toMatch(/^multipart\/form-data; ?boundary=/);
    expect(call!.body).toContain('name="file"');
    expect(call!.body).toContain('filename="upload-me.png"');
    expect(call!.body).toMatch(/name="kind"\r?\n\r?\nimage\r?\n/);
    expect(result).toEqual(dto);
  });

  it.each([
    [400, 'MEDIA_INVALID'],
    [413, 'MEDIA_TOO_LARGE'],
    [403, 'CSRF_REQUIRED'],
  ])('%i %s 응답은 MediaApiError(status, code)로 던진다', async (status, code) => {
    http.respondWith(() => errorResponse(status, code));
    const { uploadImage, MediaApiError } = await loadMediaApi();

    const failure = await uploadImage(imageFile()).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MediaApiError);
    expect(failure).toMatchObject({ status, code, isSignedOut: false });
  });

  it('본문이 JSON이 아닌 실패(코드 없음)도 상태만 담아 던진다', async () => {
    http.respondWith(() => new Response('Bad Gateway', { status: 502 }));
    const { uploadImage, MediaApiError } = await loadMediaApi();

    const failure = await uploadImage(imageFile()).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MediaApiError);
    expect(failure).toMatchObject({ status: 502, code: undefined });
  });

  it('401 → refresh 실패면 로그인으로 이동하고 isSignedOut인 MediaApiError를 던진다', async () => {
    // 미디어 요청도, refresh도 401이라 세션을 되살리지 못한다.
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { uploadImage, MediaApiError } = await loadMediaApi();

    const failure = await uploadImage(imageFile()).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MediaApiError);
    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
    expect(http.callsTo(REFRESH_PATH, 'POST')).toHaveLength(1);
    expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true);
  });
});

describe('listImages: GET /api/admin/media?kind=image&page&size (규약 6)', () => {
  it('kind=image·page·size를 쿼리로 보내고 목록 응답을 그대로 돌려준다', async () => {
    const body = {
      items: [mediaItem({ originalName: 'a.png' })],
      page: 2,
      size: 24,
      totalItems: 25,
      totalPages: 2,
    };
    http.respondWith(() => jsonResponse(200, body));
    const { listImages } = await loadMediaApi();

    const result = await listImages(2, 24);

    expect(http.calls).toHaveLength(1);
    const [call] = http.calls;
    expect(call!.method).toBe('GET');
    expect(call!.path.split('?')[0]).toBe(MEDIA_PATH);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
    const query = queryOf(call!);
    expect(query.get('kind')).toBe('image');
    expect(query.get('page')).toBe('2');
    expect(query.get('size')).toBe('24');
    expect(result).toEqual(body);
  });

  it('실패는 MediaApiError(status, code)로 던진다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    const { listImages, MediaApiError } = await loadMediaApi();

    const failure = await listImages(1, 24).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MediaApiError);
    expect(failure).toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
  });
});

describe('MediaApiError', () => {
  it('status 401만 isSignedOut이다', async () => {
    const { MediaApiError } = await loadMediaApi();

    expect(new MediaApiError(401, undefined).isSignedOut).toBe(true);
    expect(new MediaApiError(403, 'CSRF_REQUIRED').isSignedOut).toBe(false);
    expect(new MediaApiError(500, undefined).isSignedOut).toBe(false);
  });
});
