import createClient, { type Middleware } from 'openapi-fetch';
import type { paths } from '@/generated/api-types';
import { CSRF_HEADERS, refreshSession } from '@/lib/auth/refresh-session';

// 관리자 API 클라이언트 (지시서 M3-10 규약 6). 화면 코드는 이 모듈 대신 '@/lib/api/client'의 adminApi를 쓴다
// (공개 번들에 들어가지 않도록 client.ts가 처음 호출할 때 이 모듈을 동적으로 불러온다).

const HTTP_UNAUTHORIZED = 401;
const ADMIN_LOGIN_PATH = '/admin/login';

// 이 요청들의 401에는 refresh 하지 않는다. refresh 자신을 다시 refresh 하면 끝없이 반복되고,
// logout·GitHub 로그인은 이미 세션을 끝내거나 새로 시작하는 요청이다.
// GET /api/auth/me의 401은 다른 관리자 요청과 같이 refresh 뒤 재시도한다(프론트 §7.1 보호 레이아웃 흐름).
const NO_REFRESH_PATHS = ['/api/auth/refresh', '/api/auth/logout'];
const NO_REFRESH_PREFIX = '/api/auth/github';

function skipsRefresh(request: Request): boolean {
  const { pathname } = new URL(request.url, window.location.origin);
  return NO_REFRESH_PATHS.includes(pathname) || pathname.startsWith(NO_REFRESH_PREFIX);
}

// 세션을 되살리지 못했다. 지금 보던 곳(경로+쿼리)을 next로 남기고 로그인 페이지로 전체 이동한다.
function goToLogin(): void {
  const { pathname, search } = window.location;
  const next = encodeURIComponent(`${pathname}${search}`);
  window.location.assign(`${ADMIN_LOGIN_PATH}?next=${next}`);
}

// 글자로 다시 만들어도 바이트가 바뀌지 않는 본문 형식. multipart(파일 업로드)·바이너리는 글자로 풀면 깨진다(판정 6).
const TEXT_BODY_TYPES = [/^application\/json\b/i, /^application\/[\w.+-]+\+json\b/i, /^text\//i];

function hasTextBody(request: Request): boolean {
  const contentType = request.headers.get('Content-Type') ?? '';
  return TEXT_BODY_TYPES.some((pattern) => pattern.test(contentType));
}

/**
 * 본문을 글자로 읽어, 같은 요청을 글자 본문으로 두 벌 만든다(보낼 것과 재시도용 사본).
 * Request.clone()은 본문을 스트림으로 나눠(tee) 브라우저가 스트림 업로드로 보내게 되므로, 개발자 도구·E2E에서
 * 요청 본문이 보이지 않는다(M3-11). JSON·text 본문만 글자로 다시 만들면 일반 요청처럼 보내진다.
 */
async function withTextBody(request: Request): Promise<{ sent: Request; copy: Request }> {
  const text = await request.clone().text();
  return { sent: new Request(request, { body: text }), copy: new Request(request, { body: text }) };
}

// 401 → refresh → 원 요청 1회 재시도. 재시도에 쓸 사본은 본문이 소비되기 전(onRequest)에 만들어 둔다.
function createSessionRetry(): Middleware {
  const retryCopies = new Map<string, Request>();

  return {
    async onRequest({ request, id }) {
      if (skipsRefresh(request)) return undefined;
      // 본문이 없거나 글자가 아닌 본문(multipart 등)은 원래 바이트를 그대로 두고 사본만 만든다.
      if (request.body === null || !hasTextBody(request)) {
        retryCopies.set(id, request.clone());
        return undefined;
      }
      const { sent, copy } = await withTextBody(request);
      retryCopies.set(id, copy);
      return sent;
    },
    async onResponse({ response, id, options }) {
      const retryCopy = retryCopies.get(id);
      retryCopies.delete(id);
      if (!retryCopy || response.status !== HTTP_UNAUTHORIZED) return undefined;

      const refreshed = await refreshSession(Date.now());
      if (!refreshed) {
        goToLogin();
        return undefined;
      }
      // options.fetch(...)로 부르면 this가 options가 되어 브라우저 fetch가 Illegal invocation으로 실패한다.
      const send = options.fetch;
      const retried = await send(retryCopy);
      if (retried.status === HTTP_UNAUTHORIZED) goToLogin();
      return retried;
    },
    onError({ id }) {
      retryCopies.delete(id);
    },
  };
}

function createAdminApi() {
  const client = createClient<paths>({
    baseUrl: '',
    credentials: 'include',
    headers: CSRF_HEADERS,
  });
  client.use(createSessionRetry());
  return client;
}

export type AdminClient = ReturnType<typeof createAdminApi>;

// 관리자 화면 전용. 모든 요청에 쿠키(credentials include)와 CSRF 헤더를 붙인다 (백엔드 §5.6).
export const adminClient: AdminClient = createAdminApi();
