import { File as NodeFile } from 'node:buffer';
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
 * M3-10 ① 선작성: 관리자 API 클라이언트 adminApi (지시서 동작 규약 6).
 * fetch를 모의해 헤더·credentials·401 → refresh → 1회 재시도·두 번째 401 → 로그인 이동을 본다.
 * openapi-fetch는 createClient 시점의 전역 fetch를 잡으므로 모의는 파일 최상단에서 먼저 설치하고,
 * refresh 상태가 섞이지 않게 테스트마다 모듈을 새로 불러온다. 이동은 window.location(href·assign·replace)으로 본다.
 */

const http = installHttpMock();

const ME_PATH = '/api/auth/me';
const SECURITY_PATH = '/api/admin/security';
const REFRESH_PATH = '/api/auth/refresh';
const LOGOUT_PATH = '/api/auth/logout';
const SESSION_ID = '0b9f1c9e-8a51-4c43-9a43-5d1c2f7b6a10';
const SESSION_PATH = `/api/admin/security/sessions/${SESSION_ID}`;
const LOGIN_PATH = '/admin/login';
const CURRENT_PAGE = '/admin/settings/security?tab=sessions';
const CSRF = { 'X-Requested-With': 'jblog' } as const;

const ME_BODY = {
  id: '6f1f8f7e-3d0a-4a8e-9a37-0b7f1f2f3e4d',
  githubLogin: 'dummy-admin',
  avatarUrl: null,
};
const SECURITY_BODY = { loginAudits: [], sessions: [] };

type FetchResult = { data?: unknown; error?: unknown; response?: Response };
type Method = (path: string, init?: Record<string, unknown>) => Promise<FetchResult>;
type ApiClient = { GET: Method; POST: Method; DELETE: Method };

type ClientModule = { adminApi?: ApiClient; browserApi?: ApiClient };

async function loadClient(): Promise<ClientModule> {
  const path = './client';
  return (await import(/* @vite-ignore */ path)) as ClientModule;
}

async function loadAdminApi(): Promise<ApiClient> {
  const { adminApi } = await loadClient();
  if (!adminApi) throw new Error('adminApi가 없다');
  return adminApi;
}

/** 경로별로 응답 목록을 차례로 돌려준다. 마지막 응답은 계속 쓴다. */
function respondInSequence(plan: Record<string, Array<() => Response>>) {
  const used = new Map<string, number>();
  http.respondWith((call: RecordedCall) => {
    const key = `${call.method} ${call.path.split('?')[0]}`;
    const steps = plan[key];
    if (!steps) return errorResponse(500, `UNPLANNED ${key}`);
    const index = used.get(key) ?? 0;
    used.set(key, index + 1);
    return steps[Math.min(index, steps.length - 1)]!();
  });
}

const sequence = () => http.calls.map((call) => `${call.method} ${call.path.split('?')[0]}`);

function loginRedirects(visits: string[]): URL[] {
  return visits
    .map((visit) => new URL(visit, 'http://localhost:3000'))
    .filter((url) => url.pathname === LOGIN_PATH);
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

describe('adminApi: 모든 요청의 공통 설정', () => {
  it.each([
    ['GET', ME_PATH],
    ['GET', SECURITY_PATH],
  ])('%s %s 는 credentials include, X-Requested-With: jblog 로 보낸다', async (method, path) => {
    respondInSequence({ [`${method} ${path}`]: [() => jsonResponse(200, {})] });
    const adminApi = await loadAdminApi();

    await adminApi.GET(path);

    const [call] = http.calls;
    expect(call?.credentials).toBe('include');
    expect(hasCsrfHeader(call!)).toBe(true);
  });

  it('DELETE·POST도 같은 헤더·credentials로 보낸다', async () => {
    respondInSequence({
      [`DELETE ${SESSION_PATH}`]: [() => emptyResponse(204)],
      [`POST ${LOGOUT_PATH}`]: [() => emptyResponse(204)],
    });
    const adminApi = await loadAdminApi();

    await adminApi.DELETE('/api/admin/security/sessions/{id}', {
      params: { path: { id: SESSION_ID }, header: CSRF },
    });
    await adminApi.POST(LOGOUT_PATH, { params: { header: CSRF } });

    expect(http.calls).toHaveLength(2);
    http.calls.forEach((call) => {
      expect(call.credentials).toBe('include');
      expect(hasCsrfHeader(call)).toBe(true);
    });
  });

  it('200이면 응답 본문을 돌려주고 refresh·이동을 하지 않는다', async () => {
    respondInSequence({ [`GET ${ME_PATH}`]: [() => jsonResponse(200, ME_BODY)] });
    const adminApi = await loadAdminApi();

    const result = await adminApi.GET(ME_PATH);

    expect(result.data).toEqual(ME_BODY);
    expect(sequence()).toEqual([`GET ${ME_PATH}`]);
    expect(location.visits).toEqual([]);
  });
});

describe('adminApi: 401 → refresh → 원 요청 1회 재시도', () => {
  it('재시도가 성공하면 그 응답을 돌려주고 이동하지 않는다', async () => {
    respondInSequence({
      [`GET ${SECURITY_PATH}`]: [
        () => errorResponse(401, 'UNAUTHORIZED'),
        () => jsonResponse(200, SECURITY_BODY),
      ],
      [`POST ${REFRESH_PATH}`]: [() => emptyResponse(204)],
    });
    const adminApi = await loadAdminApi();

    const result = await adminApi.GET(SECURITY_PATH);

    expect(sequence()).toEqual([
      `GET ${SECURITY_PATH}`,
      `POST ${REFRESH_PATH}`,
      `GET ${SECURITY_PATH}`,
    ]);
    expect(result.data).toEqual(SECURITY_BODY);
    expect(location.visits).toEqual([]);
  });

  it('refresh 요청도 CSRF 헤더·credentials include로 보낸다', async () => {
    respondInSequence({
      [`GET ${SECURITY_PATH}`]: [
        () => errorResponse(401, 'UNAUTHORIZED'),
        () => jsonResponse(200, SECURITY_BODY),
      ],
      [`POST ${REFRESH_PATH}`]: [() => emptyResponse(204)],
    });
    const adminApi = await loadAdminApi();

    await adminApi.GET(SECURITY_PATH);

    const [refresh] = http.callsTo(REFRESH_PATH, 'POST');
    expect(refresh?.credentials).toBe('include');
    expect(hasCsrfHeader(refresh!)).toBe(true);
  });

  it('DELETE도 같은 메서드·경로·헤더로 다시 보낸다', async () => {
    respondInSequence({
      [`DELETE ${SESSION_PATH}`]: [
        () => errorResponse(401, 'UNAUTHORIZED'),
        () => emptyResponse(204),
      ],
      [`POST ${REFRESH_PATH}`]: [() => emptyResponse(204)],
    });
    const adminApi = await loadAdminApi();

    const result = await adminApi.DELETE('/api/admin/security/sessions/{id}', {
      params: { path: { id: SESSION_ID }, header: CSRF },
    });

    expect(sequence()).toEqual([
      `DELETE ${SESSION_PATH}`,
      `POST ${REFRESH_PATH}`,
      `DELETE ${SESSION_PATH}`,
    ]);
    expect(hasCsrfHeader(http.calls[2]!)).toBe(true);
    expect(result.response?.status).toBe(204);
  });

  it('같은 탭에서 동시에 401을 받은 요청 2개는 refresh 1번 뒤 각각 1번씩 재시도한다', async () => {
    respondInSequence({
      [`GET ${SECURITY_PATH}`]: [
        () => errorResponse(401, 'UNAUTHORIZED'),
        () => jsonResponse(200, SECURITY_BODY),
      ],
      [`GET ${ME_PATH}`]: [
        () => errorResponse(401, 'UNAUTHORIZED'),
        () => jsonResponse(200, ME_BODY),
      ],
      [`POST ${REFRESH_PATH}`]: [() => emptyResponse(204)],
    });
    const adminApi = await loadAdminApi();

    const [security, me] = await Promise.all([adminApi.GET(SECURITY_PATH), adminApi.GET(ME_PATH)]);

    expect(http.callsTo(REFRESH_PATH, 'POST')).toHaveLength(1);
    expect(security.data).toEqual(SECURITY_BODY);
    expect(me.data).toEqual(ME_BODY);
  });
});

describe('adminApi: 요청 본문 전달 (M3-11 판정 6)', () => {
  // 401 재시도 사본을 위해 본문을 다시 만들더라도, 글자 본문(JSON·text)만 글자로 만들고 multipart·바이너리는
  // 원래 방식(clone)으로 그대로 보낸다. M3-12 미디어 업로드(POST /api/admin/media)가 이 경로를 쓴다.
  const MEDIA_PATH = '/api/admin/media';
  const FILE_MARKER = 'PNG-DUMMY-BYTES-M311';
  // UTF-8로 풀 수 없는 바이트(PNG 서명 + 0xFF 0xFE 0x80). 본문을 글자로 바꿔 다시 만들면 이 바이트가 깨진다.
  const BINARY_BYTES = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xfe, 0x80, 0x00,
  ]);
  const MEDIA_BODY = { id: '0b9f1c9e-8a51-4c43-9a43-5d1c2f7b6a11' };

  // jsdom의 FormData·File은 Node(undici) Request가 읽지 못해 파일이 빈 채로 실린다(테스트 환경 문제).
  // 실제 브라우저처럼 바이트가 실리도록 Node의 FormData(Response.formData()로 얻음)와 node:buffer File을 쓴다.
  const nodeFormData = async () =>
    (await new Response(new URLSearchParams('probe=1')).formData()).constructor as typeof FormData;

  // openapi-fetch는 `body instanceof FormData`(전역)로 multipart를 알아본다. 브라우저처럼 전역도 같은 FormData로 둔다.
  const jsdomFormData = globalThis.FormData;
  beforeEach(async () => {
    globalThis.FormData = await nodeFormData();
  });
  afterEach(() => {
    globalThis.FormData = jsdomFormData;
  });

  const uploadForm = async () => {
    const form = new FormData();
    const file = new NodeFile([BINARY_BYTES, FILE_MARKER], 'dummy.png', { type: 'image/png' });
    form.append('file', file as Blob);
    form.append('alt', '대체 글자');
    return form;
  };

  const uploadWith = async (adminApi: ApiClient) =>
    adminApi.POST(MEDIA_PATH, {
      params: { header: CSRF },
      body: await uploadForm(),
      // FormData는 JSON으로 바꾸지 않고 그대로 넘긴다(브라우저가 boundary를 붙인다).
      bodySerializer: (body: unknown) => body,
    });

  const contentTypeOf = (call: RecordedCall) => call.headers.get('content-type') ?? '';

  /** haystack 안에 needle 바이트열이 그대로 있는가. */
  const containsBytes = (haystack: Uint8Array | undefined, needle: Uint8Array) =>
    haystack !== undefined &&
    haystack.some((_, start) => needle.every((byte, offset) => haystack[start + offset] === byte));

  function expectMultipart(call: RecordedCall) {
    expect(
      containsBytes(call.bodyBytes, BINARY_BYTES),
      '파일 바이트(UTF-8 아님)가 그대로 실림',
    ).toBe(true);
    expect(contentTypeOf(call)).toMatch(/^multipart\/form-data; ?boundary=/);
    expect(call.body).toContain(FILE_MARKER);
    expect(call.body).toContain('name="file"');
    expect(call.body).toContain('filename="dummy.png"');
    expect(call.body).toContain('name="alt"');
    expect(call.body).not.toContain('[object FormData]');
  }

  it('multipart(FormData) 본문은 boundary 있는 Content-Type과 파일 바이트 그대로 보낸다', async () => {
    respondInSequence({ [`POST ${MEDIA_PATH}`]: [() => jsonResponse(201, MEDIA_BODY)] });
    const adminApi = await loadAdminApi();

    const result = await uploadWith(adminApi);

    expect(http.calls).toHaveLength(1);
    expectMultipart(http.calls[0]!);
    expect(result.data).toEqual(MEDIA_BODY);
  });

  it('multipart 요청이 401 → refresh → 재시도할 때도 같은 Content-Type·같은 본문을 다시 보낸다', async () => {
    respondInSequence({
      [`POST ${MEDIA_PATH}`]: [
        () => errorResponse(401, 'UNAUTHORIZED'),
        () => jsonResponse(201, MEDIA_BODY),
      ],
      [`POST ${REFRESH_PATH}`]: [() => emptyResponse(204)],
    });
    const adminApi = await loadAdminApi();

    const result = await uploadWith(adminApi);

    expect(sequence()).toEqual([
      `POST ${MEDIA_PATH}`,
      `POST ${REFRESH_PATH}`,
      `POST ${MEDIA_PATH}`,
    ]);
    const [first, , retried] = http.calls;
    expectMultipart(first!);
    expectMultipart(retried!);
    expect(contentTypeOf(retried!)).toBe(contentTypeOf(first!));
    expect(retried!.bodyBytes).toEqual(first!.bodyBytes);
    expect(result.data).toEqual(MEDIA_BODY);
  });

  it('JSON 본문은 401 재시도에서도 같은 JSON 글자로 다시 보낸다(회귀)', async () => {
    const body = { title: '제목', contentMd: '본문 한글', tags: [] };
    respondInSequence({
      ['POST /api/admin/posts']: [
        () => errorResponse(401, 'UNAUTHORIZED'),
        () => jsonResponse(201, { post: {}, draft: null }),
      ],
      [`POST ${REFRESH_PATH}`]: [() => emptyResponse(204)],
    });
    const adminApi = await loadAdminApi();

    await adminApi.POST('/api/admin/posts', { params: { header: CSRF }, body });

    const posts = http.callsTo('/api/admin/posts', 'POST');
    expect(posts).toHaveLength(2);
    expect(JSON.parse(posts[0]!.body ?? '')).toEqual(body);
    expect(posts[1]!.body).toBe(posts[0]!.body);
    expect(contentTypeOf(posts[1]!)).toMatch(/^application\/json/);
  });
});

describe('adminApi: 에디터 저장 PATCH·PUT의 401 재시도 (M3-11 ④ 독립 검증)', () => {
  // 에디터 저장(규약 4)은 PATCH /api/admin/posts/{id}·PUT .../draft를 adminApi로 보낸다. 재시도도 같은 메서드·본문·헤더여야
  // expectedVersion·draftId가 그대로 실려 서버의 버전 검사가 같은 기준으로 다시 일어난다.
  type WriteClient = ApiClient & { PATCH: Method; PUT: Method };
  const POST_PATH = '/api/admin/posts/12';
  const DRAFT_PATH = '/api/admin/posts/12/draft';
  const DETAIL_BODY = { post: {}, draft: null };

  it.each([
    { method: 'PATCH', path: POST_PATH, body: { contentMd: '본문 한글', expectedVersion: 3 } },
    {
      method: 'PUT',
      path: DRAFT_PATH,
      body: {
        title: '제목',
        contentMd: '작업본',
        tags: [],
        draftId: '0b6f3c1e-5d2a-4f7b-9c8d-1e2f3a4b5c6d',
        expectedVersion: 2,
      },
    },
  ] as const)(
    '$method 401 → refresh → 같은 메서드·같은 JSON 본문·CSRF 헤더로 1번 재시도한다',
    async ({ method, path, body }) => {
      respondInSequence({
        [`${method} ${path}`]: [
          () => errorResponse(401, 'UNAUTHORIZED'),
          () => jsonResponse(200, DETAIL_BODY),
        ],
        [`POST ${REFRESH_PATH}`]: [() => emptyResponse(204)],
      });
      const adminApi = (await loadAdminApi()) as WriteClient;
      const pathTemplate =
        method === 'PATCH' ? '/api/admin/posts/{id}' : '/api/admin/posts/{id}/draft';

      const result = await adminApi[method](pathTemplate, {
        params: { path: { id: 12 }, header: CSRF },
        body,
      });

      expect(sequence()).toEqual([
        `${method} ${path}`,
        `POST ${REFRESH_PATH}`,
        `${method} ${path}`,
      ]);
      const [first, , retried] = http.calls;
      expect(JSON.parse(first!.body ?? '')).toEqual(body);
      expect(retried!.body).toBe(first!.body);
      expect(hasCsrfHeader(retried!)).toBe(true);
      expect(retried!.credentials).toBe('include');
      expect(result.data).toEqual(DETAIL_BODY);
      expect(loginRedirects(location.visits)).toEqual([]);
    },
  );
});

describe('adminApi: 재시도도 실패하면 로그인으로 (무한 반복 없음)', () => {
  it('재시도도 401이면 /admin/login?next=<현재 경로+쿼리> 로 한 번 이동하고 더 부르지 않는다', async () => {
    respondInSequence({
      [`GET ${SECURITY_PATH}`]: [() => errorResponse(401, 'UNAUTHORIZED')],
      [`POST ${REFRESH_PATH}`]: [() => emptyResponse(204)],
    });
    const adminApi = await loadAdminApi();

    await adminApi.GET(SECURITY_PATH);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(sequence()).toEqual([
      `GET ${SECURITY_PATH}`,
      `POST ${REFRESH_PATH}`,
      `GET ${SECURITY_PATH}`,
    ]);
    const redirects = loginRedirects(location.visits);
    expect(redirects).toHaveLength(1);
    expect(redirects[0]?.searchParams.get('next')).toBe(CURRENT_PAGE);
  });

  it.each([
    ['401', () => errorResponse(401, 'UNAUTHORIZED')],
    ['403', () => errorResponse(403, 'CSRF_REQUIRED')],
    ['500', () => errorResponse(500, 'INTERNAL_ERROR')],
  ])(
    'refresh가 %s 이면 원 요청을 재시도하지 않고 로그인으로 이동한다',
    async (_case, refreshReply) => {
      respondInSequence({
        [`GET ${SECURITY_PATH}`]: [() => errorResponse(401, 'UNAUTHORIZED')],
        [`POST ${REFRESH_PATH}`]: [refreshReply],
      });
      const adminApi = await loadAdminApi();

      await adminApi.GET(SECURITY_PATH);

      expect(sequence()).toEqual([`GET ${SECURITY_PATH}`, `POST ${REFRESH_PATH}`]);
      const redirects = loginRedirects(location.visits);
      expect(redirects).toHaveLength(1);
      expect(redirects[0]?.searchParams.get('next')).toBe(CURRENT_PAGE);
    },
  );
});

describe('adminApi: /api/auth/refresh·/api/auth/logout 자신의 401에는 refresh 하지 않는다', () => {
  it('POST /api/auth/refresh 가 401이면 다시 refresh 하지 않고 이동하지도 않는다', async () => {
    respondInSequence({ [`POST ${REFRESH_PATH}`]: [() => errorResponse(401, 'UNAUTHORIZED')] });
    const adminApi = await loadAdminApi();

    const result = await adminApi.POST(REFRESH_PATH, { params: { header: CSRF } });

    expect(sequence()).toEqual([`POST ${REFRESH_PATH}`]);
    expect(result.response?.status).toBe(401);
    expect(location.visits).toEqual([]);
  });

  it('POST /api/auth/logout 이 401이면 refresh 하지 않는다', async () => {
    respondInSequence({ [`POST ${LOGOUT_PATH}`]: [() => errorResponse(401, 'UNAUTHORIZED')] });
    const adminApi = await loadAdminApi();

    await adminApi.POST(LOGOUT_PATH, { params: { header: CSRF } });

    expect(sequence()).toEqual([`POST ${LOGOUT_PATH}`]);
  });
});

describe('adminApi: 401이 아닌 오류는 그대로 돌려준다', () => {
  it.each([403, 404, 409, 500])(
    '%s 이면 refresh·재시도·이동 없이 error를 돌려준다',
    async (status) => {
      respondInSequence({ [`GET ${SECURITY_PATH}`]: [() => errorResponse(status, 'ANY_ERROR')] });
      const adminApi = await loadAdminApi();

      const result = await adminApi.GET(SECURITY_PATH);

      expect(sequence()).toEqual([`GET ${SECURITY_PATH}`]);
      expect(result.error).toBeDefined();
      expect(location.visits).toEqual([]);
    },
  );
});

describe('browserApi 회귀: 공개 Load More용 클라이언트는 그대로다', () => {
  it('CSRF 헤더를 붙이지 않고 401이어도 refresh 하지 않는다', async () => {
    respondInSequence({ ['GET /api/posts']: [() => errorResponse(401, 'UNAUTHORIZED')] });
    const { browserApi } = await loadClient();
    if (!browserApi) throw new Error('browserApi가 없다');

    await browserApi.GET('/api/posts');

    expect(sequence()).toEqual(['GET /api/posts']);
    expect(hasCsrfHeader(http.calls[0]!)).toBe(false);
    expect(location.visits).toEqual([]);
  });
});
