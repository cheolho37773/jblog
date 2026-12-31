import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  emptyResponse,
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  type LocationMock,
  type RecordedCall,
} from '../../../test/admin/browser-mocks';

/**
 * M3-12c ① 선작성: 관리자 미디어 화면용 API 호출 (지시서 규약 3·9·11, "테스트 대상 인터페이스").
 * - listMedia: GET /api/admin/media?kind&page[&size][&unused=true]. unused=false면 쿼리에서 뺀다.
 * - deleteMedia: DELETE /api/admin/media/{id} (CSRF·쿠키). 204는 값 없이 끝난다. 실패는 MediaApiError.
 * - MediaApiError: isInUse(409 && MEDIA_IN_USE). M4-U8f부터 usages를 더 담지 않는다(이름은 사용처 조회 fetchMediaUsages가 준다).
 * - MEDIA_QUERY_KEY = ['admin','media']. 기존 IMAGE_LIST_QUERY_KEY는 이 접두 아래다.
 * adminApi는 createClient 시점의 전역 fetch를 잡으므로 모의는 최상단에서 설치하고 테스트마다 모듈을 새로 불러온다.
 */

const http = installHttpMock();

const MEDIA_PATH = '/api/admin/media';
const REFRESH_PATH = '/api/auth/refresh';
const MEDIA_ID = '00000000-0000-4000-8000-0000000000aa';
const CURRENT_PAGE = '/admin/media';

type Usage = { ownerType: string; ownerId: string };

interface MediaApiModule {
  MEDIA_QUERY_KEY: readonly string[];
  IMAGE_LIST_QUERY_KEY: readonly string[];
  MediaApiError: new (
    status: number,
    code?: string,
  ) => Error & {
    status: number;
    code?: string;
    isInUse: boolean;
    isSignedOut: boolean;
  };
  listMedia(query: {
    kind: 'image' | 'document';
    unused: boolean;
    q?: string;
    page: number;
    size?: number;
  }): Promise<Record<string, unknown>>;
  deleteMedia(id: string): Promise<void>;
}

async function loadMediaApi(): Promise<MediaApiModule> {
  const path = './media-api';
  return (await import(/* @vite-ignore */ path)) as MediaApiModule;
}

const queryOf = (call: RecordedCall) => new URL(call.path, 'http://localhost').searchParams;

function inUseResponse(usages: Usage[]): Response {
  return jsonResponse(409, {
    statusCode: 409,
    code: 'MEDIA_IN_USE',
    message: 'MEDIA_IN_USE',
    path: `${MEDIA_PATH}/${MEDIA_ID}`,
    timestamp: new Date(0).toISOString(),
    usages,
  });
}

let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation(CURRENT_PAGE);
});

afterEach(() => {
  location.restore();
});

describe('MEDIA_QUERY_KEY (규약 9)', () => {
  it('["admin","media"]이고 기존 이미지 목록 키는 그 접두 아래에 있다', async () => {
    const api = await loadMediaApi();

    expect(api.MEDIA_QUERY_KEY).toEqual(['admin', 'media']);
    expect(api.IMAGE_LIST_QUERY_KEY.slice(0, 2)).toEqual(['admin', 'media']);
  });
});

describe('listMedia: GET /api/admin/media (규약 3)', () => {
  const body = { items: [], page: 1, size: 20, totalItems: 0, totalPages: 0 };

  it('kind·page·size를 쿼리로 보내고 unused=false면 unused를 쿼리에서 뺀다', async () => {
    http.respondWith(() => jsonResponse(200, body));
    const { listMedia } = await loadMediaApi();

    const result = await listMedia({ kind: 'image', unused: false, page: 1, size: 20 });

    expect(http.calls).toHaveLength(1);
    const [call] = http.calls;
    expect(call!.method).toBe('GET');
    expect(call!.path.split('?')[0]).toBe(MEDIA_PATH);
    expect(call!.credentials).toBe('include');
    const query = queryOf(call!);
    expect(query.get('kind')).toBe('image');
    expect(query.get('page')).toBe('1');
    expect(query.get('size')).toBe('20');
    expect(query.has('unused')).toBe(false);
    expect(result).toEqual(body);
  });

  it('문서·미사용만·2쪽이면 kind=document&unused=true&page=2로 보낸다', async () => {
    http.respondWith(() => jsonResponse(200, body));
    const { listMedia } = await loadMediaApi();

    await listMedia({ kind: 'document', unused: true, page: 2, size: 20 });

    const query = queryOf(http.calls[0]!);
    expect(query.get('kind')).toBe('document');
    expect(query.get('unused')).toBe('true');
    expect(query.get('page')).toBe('2');
  });

  it('size를 주지 않아도 요청이 나간다(size는 쿼리에서 생략 가능)', async () => {
    http.respondWith(() => jsonResponse(200, body));
    const { listMedia } = await loadMediaApi();

    await listMedia({ kind: 'image', unused: false, page: 3 });

    expect(queryOf(http.calls[0]!).get('page')).toBe('3');
  });

  it('q를 주면 q 쿼리로 보낸다(M4-U8d, 한글·%·&·#·공백이 든 값도 그대로 되읽힌다)', async () => {
    http.respondWith(() => jsonResponse(200, body));
    const { listMedia } = await loadMediaApi();
    const q = '100% 캐시 & #태그';

    await listMedia({ kind: 'image', unused: false, q, page: 1, size: 20 });

    expect(queryOf(http.calls[0]!).getAll('q')).toEqual([q]);
    expect(queryOf(http.calls[0]!).get('kind')).toBe('image');
  });

  it('q가 빈 문자열이거나 없으면 쿼리에서 뺀다', async () => {
    http.respondWith(() => jsonResponse(200, body));
    const { listMedia } = await loadMediaApi();

    await listMedia({ kind: 'image', unused: false, q: '', page: 1, size: 20 });
    await listMedia({ kind: 'image', unused: false, page: 1, size: 20 });

    expect(queryOf(http.calls[0]!).has('q')).toBe(false);
    expect(queryOf(http.calls[1]!).has('q')).toBe(false);
  });

  it('q와 미사용만·문서·2쪽을 함께 보낸다', async () => {
    http.respondWith(() => jsonResponse(200, body));
    const { listMedia } = await loadMediaApi();

    await listMedia({ kind: 'document', unused: true, q: 'report', page: 2, size: 20 });

    const query = queryOf(http.calls[0]!);
    expect(query.get('kind')).toBe('document');
    expect(query.get('unused')).toBe('true');
    expect(query.get('q')).toBe('report');
    expect(query.get('page')).toBe('2');
  });

  it('실패는 MediaApiError(status, code)로 던진다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    const { listMedia, MediaApiError } = await loadMediaApi();

    const failure = await listMedia({ kind: 'image', unused: false, page: 1 }).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(MediaApiError);
    expect(failure).toMatchObject({ status: 500, code: 'INTERNAL_ERROR', isInUse: false });
  });
});

describe('deleteMedia: DELETE /api/admin/media/{id} (규약 9·11)', () => {
  it('204면 값 없이 끝나고 CSRF 헤더·쿠키(credentials include)를 싣는다', async () => {
    http.respondWith(() => emptyResponse(204));
    const { deleteMedia } = await loadMediaApi();

    await expect(deleteMedia(MEDIA_ID)).resolves.toBeUndefined();

    expect(http.calls).toHaveLength(1);
    const [call] = http.calls;
    expect(call!.method).toBe('DELETE');
    expect(call!.path).toBe(`${MEDIA_PATH}/${MEDIA_ID}`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
  });

  it('409 MEDIA_IN_USE는 isInUse인 MediaApiError로 던지고 본문의 usages는 담지 않는다(M4-U8f)', async () => {
    const usages: Usage[] = [
      { ownerType: 'post', ownerId: '12' },
      { ownerType: 'post_draft', ownerId: '7' },
    ];
    http.respondWith(() => inUseResponse(usages));
    const { deleteMedia, MediaApiError } = await loadMediaApi();

    const failure = await deleteMedia(MEDIA_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MediaApiError);
    expect(failure).toMatchObject({ status: 409, code: 'MEDIA_IN_USE', isInUse: true });
    expect(failure).not.toHaveProperty('usages');
  });

  it('409라도 코드가 MEDIA_IN_USE가 아니면 isInUse가 아니다', async () => {
    http.respondWith(() => errorResponse(409, 'SOMETHING_ELSE'));
    const { deleteMedia } = await loadMediaApi();

    const failure = await deleteMedia(MEDIA_ID).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 409, code: 'SOMETHING_ELSE', isInUse: false });
  });

  it('404 MEDIA_NOT_FOUND는 상태·코드를 담아 던진다', async () => {
    http.respondWith(() => errorResponse(404, 'MEDIA_NOT_FOUND'));
    const { deleteMedia } = await loadMediaApi();

    const failure = await deleteMedia(MEDIA_ID).catch((error: unknown) => error);

    expect(failure).toMatchObject({
      status: 404,
      code: 'MEDIA_NOT_FOUND',
      isInUse: false,
    });
  });

  it('401 → refresh 실패면 로그인으로 이동하고 isSignedOut인 MediaApiError를 던진다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { deleteMedia, MediaApiError } = await loadMediaApi();

    const failure = await deleteMedia(MEDIA_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MediaApiError);
    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
    expect(http.callsTo(REFRESH_PATH, 'POST')).toHaveLength(1);
    expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true);
  });
});

describe('MediaApiError.isInUse (규약 11, M4-U8f)', () => {
  it('usages 속성이 없다(사용처 이름은 사용처 조회가 준다)', async () => {
    const { MediaApiError } = await loadMediaApi();

    expect(new MediaApiError(500)).not.toHaveProperty('usages');
    expect(new MediaApiError(409, 'MEDIA_IN_USE')).not.toHaveProperty('usages');
  });

  it('409 && MEDIA_IN_USE일 때만 isInUse다', async () => {
    const { MediaApiError } = await loadMediaApi();

    expect(new MediaApiError(409, 'MEDIA_IN_USE')).toMatchObject({ isInUse: true });
    expect(new MediaApiError(409, 'OTHER').isInUse).toBe(false);
    expect(new MediaApiError(404, 'MEDIA_IN_USE').isInUse).toBe(false);
    expect(new MediaApiError(409).isInUse).toBe(false);
  });
});
