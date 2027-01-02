// 관리자 JWT(기본 방식)로 보호되는 경로 목록 (백엔드 §5.6 표의 "GET /api/auth/me, /api/admin/**" 행).
// 계약(M3-01)의 모든 관리자 연산을 담는다. 가드를 통과한 뒤의 응답은 statusAfterGuard 를 본다.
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

// M4-01 포트폴리오 관리자 작업(프로젝트·경력·기술스택·프로필). 본문은 검증을 통과하는 유효한 값이라
// 가드를 통과하면 핸들러까지 닿는다. M4-02·M4-03 으로 모두 구현돼 실제 상태는 IMPLEMENTED_STATUS_AFTER_GUARD 에 있다.
export const PORTFOLIO_PROFILE_BODY = {
  name: '홍길동',
  title: 'Backend Developer',
  headline: '**신뢰할 수 있는** 서비스를 만듭니다',
  intro: '한 줄 소개',
  bio: '자기소개 본문',
  email: 'dev@example.com',
  avatarUrl: null,
  resumeUrl: null,
  socialLinks: [{ type: 'github', url: 'https://github.com/example' }],
};

export const PORTFOLIO_ADMIN_ROUTES: RouteCall[] = [
  ['get', '/api/admin/projects', undefined],
  ['get', '/api/admin/projects/1', undefined],
  ['post', '/api/admin/projects', { title: 'Portfolio Project', summary: '한 줄 소개' }],
  ['patch', '/api/admin/projects/1', { title: 'Renamed Project' }],
  ['delete', '/api/admin/projects/1', undefined],
  ['patch', '/api/admin/projects/order', { ids: [1] }],
  ['get', '/api/admin/experiences', undefined],
  [
    'post',
    '/api/admin/experiences',
    { company: 'Acme', role: 'Engineer', startedOn: '2024-01-01', description: '업무 설명' },
  ],
  ['patch', '/api/admin/experiences/1', { role: 'Lead Engineer' }],
  ['delete', '/api/admin/experiences/1', undefined],
  ['patch', '/api/admin/experiences/order', { ids: [1] }],
  ['get', '/api/admin/tech-stacks', undefined],
  ['post', '/api/admin/tech-stacks', { name: 'TypeScript', iconKey: 'typescript' }],
  ['patch', '/api/admin/tech-stacks/1', { name: 'TS' }],
  ['delete', '/api/admin/tech-stacks/1', undefined],
  ['patch', '/api/admin/tech-stacks/order', { ids: [1] }],
  ['get', '/api/admin/profile', undefined],
  ['put', '/api/admin/profile', PORTFOLIO_PROFILE_BODY],
];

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
  ['post', '/api/admin/categories', { name: 'Guard Category' }],
  ['patch', '/api/admin/categories/order', { ids: [1] }],
  ['patch', '/api/admin/categories/1', { name: 'Renamed' }],
  ['delete', '/api/admin/categories/1', undefined],
  ['get', '/api/admin/site-menus', undefined],
  ['patch', '/api/admin/site-menus/BLOG', { isActive: true }],
  ['get', '/api/admin/site-settings', undefined],
  ['patch', '/api/admin/site-settings', { publicTheme: 'SYSTEM' }],
  ...PORTFOLIO_ADMIN_ROUTES,
  ['post', '/api/admin/media', undefined],
  ['get', '/api/admin/media', undefined],
  ['get', `/api/admin/media/${SAMPLE_UUID}/usages`, undefined],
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

const NOT_IMPLEMENTED_STATUS = 501;
// M3-03 에서 핸들러가 구현된 관리자 경로가 가드를 통과했을 때의 응답. 나머지는 아직 501 이다.
// 세션 삭제의 SAMPLE_UUID 는 없는 세션이라 404 SESSION_NOT_FOUND 다(M3-03 규약 6).
const IMPLEMENTED_STATUS_AFTER_GUARD: Record<string, number> = {
  'get /api/auth/me': 200,
  'get /api/admin/security': 200,
  // M4-U8e: 사용처 조회. 빈 DB 라 없는 미디어다(404 MEDIA_NOT_FOUND).
  [`get /api/admin/media/${SAMPLE_UUID}/usages`]: 404,
  [`delete /api/admin/security/sessions/${SAMPLE_UUID}`]: 404,
  // M3-04: 캐시 갱신 관리. 없는 이벤트 1번의 재시도는 404 EVENT_NOT_FOUND, 전체 갱신은 202 다.
  'get /api/admin/revalidate/events': 200,
  'post /api/admin/revalidate/events/1/retry': 404,
  'post /api/admin/revalidate/all': 202,
  // M3-05: 글 목록·상세·생성·초안 저장·삭제·발행·비공개. 빈 DB 라 1번 글은 없다(404 POST_NOT_FOUND), 생성은 201 이다.
  'get /api/admin/posts': 200,
  'get /api/admin/posts/1': 404,
  'post /api/admin/posts': 201,
  'patch /api/admin/posts/1': 404,
  'delete /api/admin/posts/1?expectedVersion=1': 404,
  'post /api/admin/posts/1/publish': 404,
  'post /api/admin/posts/1/unpublish': 404,
  // M3-06: 작업본 저장·폐기·수정사항 발행. 빈 DB 라 1번 글이 없어 404 POST_NOT_FOUND 다.
  'put /api/admin/posts/1/draft': 404,
  'post /api/admin/posts/1/draft/publish': 404,
  [`delete /api/admin/posts/1/draft?draftId=${SAMPLE_UUID}&expectedVersion=1`]: 404,
  // M3-07: Featured·slug·예약 시각 즉시 반영. 빈 DB 라 1번 글이 없어 404 POST_NOT_FOUND 다.
  'patch /api/admin/posts/1/featured': 404,
  'post /api/admin/posts/1/slug': 404,
  'post /api/admin/posts/1/schedule': 404,
  // M3-11: 에디터 카테고리 선택용 조회. 빈 DB 라도 빈 배열로 200 이다.
  'get /api/admin/categories': 200,
  // M3-17: 카테고리 관리. 빈 DB 라 생성은 201, 1번 카테고리는 없어 수정·삭제는 404 CATEGORY_NOT_FOUND,
  // 순서는 서버 집합(빈 집합)과 달라 409 CATEGORY_ORDER_OUTDATED 다.
  'post /api/admin/categories': 201,
  'patch /api/admin/categories/order': 409,
  'patch /api/admin/categories/1': 404,
  'delete /api/admin/categories/1': 404,
  // M3-19: 공개 메뉴. 조회는 200(행이 없어도 4개 모두 활성), 활성 key 를 true 로 PATCH 하면 같은 값이라 200 이다.
  'get /api/admin/site-menus': 200,
  'patch /api/admin/site-menus/BLOG': 200,
  // M4-T2: 사이트 설정. 조회는 행이 없어도 200(SYSTEM), 행이 없을 때 SYSTEM 저장은 같은 값이라 200 이다.
  'get /api/admin/site-settings': 200,
  'patch /api/admin/site-settings': 200,
  // M4-02: 기술스택·경력·프로필. 빈 DB 라 조회는 200(프로필은 행이 없어 404 PROFILE_NOT_FOUND), 생성은 201,
  // 1번 행이 없어 수정·삭제는 404, 순서는 서버 집합(빈 집합)과 달라 409 *_ORDER_OUTDATED, 프로필 PUT 은 첫 저장이라 200 이다.
  'get /api/admin/tech-stacks': 200,
  'post /api/admin/tech-stacks': 201,
  'patch /api/admin/tech-stacks/1': 404,
  'delete /api/admin/tech-stacks/1': 404,
  'patch /api/admin/tech-stacks/order': 409,
  'get /api/admin/experiences': 200,
  'post /api/admin/experiences': 201,
  'patch /api/admin/experiences/1': 404,
  'delete /api/admin/experiences/1': 404,
  'patch /api/admin/experiences/order': 409,
  'get /api/admin/profile': 404,
  'put /api/admin/profile': 200,
  // M4-03: 프로젝트. 빈 DB 라 목록은 200, 생성은 201, 1번 행이 없어 상세·수정·삭제는 404,
  // 순서는 서버 집합(빈 집합)과 달라 409 PROJECT_ORDER_OUTDATED 다.
  'get /api/admin/projects': 200,
  'get /api/admin/projects/1': 404,
  'post /api/admin/projects': 201,
  'patch /api/admin/projects/1': 404,
  'delete /api/admin/projects/1': 404,
  'patch /api/admin/projects/order': 409,
  // M3-08: 미디어. 본문 없는 POST 는 파일이 없어 400 MEDIA_INVALID, 목록은 200, 없는 id 삭제는 404 MEDIA_NOT_FOUND 다.
  'post /api/admin/media': 400,
  'get /api/admin/media': 200,
  [`delete /api/admin/media/${SAMPLE_UUID}`]: 404,
};

/** 유효한 자격으로 가드를 통과한 요청이 받을 상태 코드(구현된 경로는 실제 응답, 아니면 501). */
export function statusAfterGuard([method, url]: RouteCall): number {
  return IMPLEMENTED_STATUS_AFTER_GUARD[`${method} ${url}`] ?? NOT_IMPLEMENTED_STATUS;
}

// @RefreshAuth 경로. 가드는 CSRF 만 검사하고, 쿠키 판정은 핸들러(M3-03 규약 2·4)가 한다.
export const REFRESH_AUTH_ROUTES: RouteCall[] = [
  ['post', '/api/auth/refresh', undefined],
  ['post', '/api/auth/logout', undefined],
  ['post', '/api/auth/logout?all=true', undefined],
];

export function pathOf(url: string): string {
  return url.split('?')[0] ?? url;
}
