// 풀스택 E2E 공용 헬퍼 (M3-E 규약 6, M3-13이 재사용한다).
// 모든 호출은 프록시(baseURL)를 거친다. 진짜 백엔드(NODE_ENV=test)와 PostgreSQL이 상대다.
import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';

export const RESET_PATH = '/api/test-support/reset';
export const JOBS_RUN_PATH = '/api/test-support/jobs/run';
export const FAILED_EVENTS_PATH = '/api/test-support/revalidate/failed';
export const TEST_SESSION_PATH = '/api/test-auth/session';
export const ME_PATH = '/api/auth/me';

// 상태를 바꾸는 API 요청에 백엔드가 요구하는 CSRF 방어 헤더.
export const CSRF_HEADERS = { 'X-Requested-With': 'jblog' } as const;

const NO_CONTENT = 204;
const OK = 200;
const CREATED = 201;

// reset이 심는 시드(backend/src/modules/test-support/test-support.seed.ts)와 같은 값.
export const SEED = {
  publishedFirst: { slug: 'fs-published-first', title: 'FS 발행 글 하나' },
  publishedSecond: { slug: 'fs-published-second', title: 'FS 발행 글 둘' },
  draft: { slug: 'fs-draft', title: 'FS 초안' },
} as const;

export interface JobsRunResult {
  scheduled: number;
  processed: number;
}

/** 콘텐츠·인증·outbox를 비우고 최소 시드만 남긴다. 이전 세션 쿠키는 무효가 된다. */
export async function resetFullstackData(request: APIRequestContext): Promise<void> {
  const response = await request.post(RESET_PATH, { headers: CSRF_HEADERS });
  expect(response.status(), 'reset 응답').toBe(NO_CONTENT);
}

/** 예약 발행 감지 → outbox 처리를 한 번씩 돌리고 결과를 돌려준다(처리 완료를 결정적으로 기다릴 때). */
export async function runBackendJobs(request: APIRequestContext): Promise<JobsRunResult> {
  const response = await request.post(JOBS_RUN_PATH, { headers: CSRF_HEADERS });
  expect(response.status(), 'jobs/run 응답').toBe(OK);
  return (await response.json()) as JobsRunResult;
}

/**
 * 테스트 관리자 세션을 만든다. 쿠키(jb_at·jb_rt)는 request(또는 context.request)의 저장소에 담겨
 * 같은 컨텍스트의 이후 호출·페이지에 쓰인다. reset은 세션을 지우므로 reset 뒤에 불러야 한다.
 */
export async function loginAsTestAdmin(request: APIRequestContext): Promise<APIResponse> {
  const response = await request.post(TEST_SESSION_PATH, { headers: CSRF_HEADERS, data: {} });
  expect(response.status(), '테스트 로그인 응답').toBe(NO_CONTENT);
  return response;
}

/**
 * 시험 경로로 FAILED 캐시 갱신 이벤트를 count건 만든다(관리자 화면의 실패 배너 시나리오용). 만든 이벤트 id를 돌려준다.
 * reset이 이 이벤트도 지우므로 테스트 사이에 남지 않는다.
 */
export async function createFailedRevalidateEvents(
  request: APIRequestContext,
  count: number,
): Promise<string[]> {
  const response = await request.post(FAILED_EVENTS_PATH, {
    headers: CSRF_HEADERS,
    data: { count },
  });
  expect(response.status(), '실패 이벤트 만들기 응답').toBe(CREATED);
  return ((await response.json()) as { ids: string[] }).ids;
}
