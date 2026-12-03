import { NextResponse, type NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/access-token';
import { ADMIN_LOGIN_PATH } from '@/lib/auth/next-path';
import { env } from '@/lib/env';

// 관리자 1차 관문 (지시서 M3-10 규약 2·2-a, 접근 통제 04 §1.3·§1.4). Next.js 16에서 middleware는 proxy로 이름이 바뀌었다.
// jb_at의 서명·만료만 본다. API·DB는 부르지 않는다 — tokenVersion 폐기는 첫 API 호출의 401이 처리한다.
// 기본 Node 런타임이라 node:crypto를 쓸 수 있다(runtime 설정은 proxy에서 허용되지 않는다).

const ACCESS_COOKIE_NAME = 'jb_at';
const TEMPORARY_REDIRECT = 307;
// 관리자 첫 화면은 글 목록이다 (지시서 M3-11 규약 1·판정 4). 보호 레이아웃이 me 확인 전에는 페이지를 그리지 않아
// 페이지의 redirect()로는 HTTP 307이 나가지 않으므로 여기서 보낸다(페이지의 redirect()는 대비책으로 남는다).
const ADMIN_ROOT_PATH = '/admin';
const ADMIN_HOME_PATH = '/admin/posts';

// /admin/** 응답(로그인 페이지·리다이렉트 포함)이 검색 색인·공유 캐시에 남지 않게 한다 (04 §1.4).
// 페이지 응답의 Cache-Control은 Next가 렌더 뒤 다시 정하므로, 관리자 레이아웃은 요청 시 렌더로 고정해
// Next 기본값(no-store 포함)이 붙게 한다(src/app/admin/layout.tsx).
const ADMIN_RESPONSE_HEADERS = {
  'X-Robots-Tag': 'noindex, nofollow',
  'Cache-Control': 'no-store',
} as const;

function withAdminHeaders(response: NextResponse): NextResponse {
  for (const [name, value] of Object.entries(ADMIN_RESPONSE_HEADERS)) {
    response.headers.set(name, value);
  }
  return response;
}

function isLoginPage(pathname: string): boolean {
  return pathname === ADMIN_LOGIN_PATH || pathname.startsWith(`${ADMIN_LOGIN_PATH}/`);
}

// 로그인 뒤 원래 보던 곳(경로+쿼리)으로 돌아가게 next에 담는다. 같은 오리진 주소만 만든다.
function redirectToLogin(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const loginUrl = new URL(ADMIN_LOGIN_PATH, request.nextUrl.origin);
  loginUrl.searchParams.set('next', `${pathname}${search}`);
  return NextResponse.redirect(loginUrl, TEMPORARY_REDIRECT);
}

// 쿼리는 그대로 넘긴다. 같은 오리진 주소로 만들어 Next가 상대 경로로 내보낸다(프록시 주소 유지).
function redirectToAdminHome(request: NextRequest): NextResponse {
  const homeUrl = new URL(`${ADMIN_HOME_PATH}${request.nextUrl.search}`, request.nextUrl.origin);
  return NextResponse.redirect(homeUrl, TEMPORARY_REDIRECT);
}

export function proxy(request: NextRequest): NextResponse {
  // 로그인 페이지는 검사하지 않는다. 무효한 쿠키가 남아 있어도 리다이렉트가 반복되지 않게 한다.
  if (isLoginPage(request.nextUrl.pathname)) return withAdminHeaders(NextResponse.next());

  const accessToken = request.cookies.get(ACCESS_COOKIE_NAME)?.value;
  const signingValue = env.server.JWT_ACCESS_SECRET;
  if (!verifyAccessToken(accessToken, signingValue)) {
    return withAdminHeaders(redirectToLogin(request));
  }
  if (request.nextUrl.pathname === ADMIN_ROOT_PATH) {
    return withAdminHeaders(redirectToAdminHome(request));
  }
  return withAdminHeaders(NextResponse.next());
}

export const config = {
  matcher: ['/admin', '/admin/:path*'],
};
