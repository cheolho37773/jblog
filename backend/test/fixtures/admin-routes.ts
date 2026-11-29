// 관리자 JWT(기본 방식)로 보호되는 경로 목록 (백엔드 §5.6 표의 "GET /api/auth/me, /api/admin/**" 행).
// 계약(M3-01)의 모든 관리자 연산을 담는다. 핸들러는 아직 501 이므로, 가드를 통과하면 501 이 온다.
// 본문은 검증 파이프를 통과하는 유효한 값이라 가드를 통과한 요청이 핸들러까지 닿는다.

const SAMPLE_UUID = '3f2b8c1e-5a7d-4e29-9b1c-0d4e6f8a2b3c';
const FUTURE_ISO = '2999-01-01T00:00:00.000Z';
const CONTENT = { title: '제목', contentMd: '본문', tags: [] };

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';
export type RouteCall = [HttpMethod, string, Record<string, unknown> | undefined];

export const STATE_CHANGING_METHODS: ReadonlySet<HttpMethod> = new Set([
  'post',
  'put',
  'patch',
  'delete',
]);

export const ADMIN_JWT_ROUTES: RouteCall[] = [
  ['get', '/api/auth/me', undefined],
  ['get', '/api/admin/security', undefined],
  ['delete', `/api/admin/security/sessions/${SAMPLE_UUID}`, undefined],
  ['get', '/api/admin/posts', undefined],
  ['get', '/api/admin/posts/1', undefined],
  ['post', '/api/admin/posts', CONTENT],
  ['patch', '/api/admin/posts/1', { expectedVersion: 1 }],
  ['delete', '/api/admin/posts/1?expectedVersion=1', undefined],
  ['post', '/api/admin/posts/1/publish', { expectedVersion: 1 }],
  ['post', '/api/admin/posts/1/unpublish', { expectedVersion: 1 }],
  ['put', '/api/admin/posts/1/draft', { ...CONTENT, expectedPostVersion: 1 }],
  ['post', '/api/admin/posts/1/draft/publish', { draftId: SAMPLE_UUID, expectedVersion: 1 }],
  ['delete', `/api/admin/posts/1/draft?draftId=${SAMPLE_UUID}&expectedVersion=1`, undefined],
  ['patch', '/api/admin/posts/1/featured', { expectedVersion: 1, isFeatured: true }],
  ['post', '/api/admin/posts/1/slug', { expectedVersion: 1, slug: 'new-slug' }],
  ['post', '/api/admin/posts/1/schedule', { expectedVersion: 1, publishedAt: FUTURE_ISO }],
  ['get', '/api/admin/categories', undefined],
  ['get', '/api/admin/media', undefined],
  ['delete', `/api/admin/media/${SAMPLE_UUID}`, undefined],
  ['get', '/api/admin/revalidate/events', undefined],
  ['post', '/api/admin/revalidate/events/1/retry', undefined],
  ['post', '/api/admin/revalidate/all', undefined],
];

export const STATE_CHANGING_ADMIN_ROUTES = ADMIN_JWT_ROUTES.filter(([method]) =>
  STATE_CHANGING_METHODS.has(method),
);
export const READ_ONLY_ADMIN_ROUTES = ADMIN_JWT_ROUTES.filter(
  ([method]) => !STATE_CHANGING_METHODS.has(method),
);

// @RefreshAuth 경로. 이 작업에서는 CSRF 만 검사하고 핸들러(501, M3-03)로 넘긴다.
export const REFRESH_AUTH_ROUTES: RouteCall[] = [
  ['post', '/api/auth/refresh', undefined],
  ['post', '/api/auth/logout', undefined],
  ['post', '/api/auth/logout?all=true', undefined],
];

export function pathOf(url: string): string {
  return url.split('?')[0] ?? url;
}
