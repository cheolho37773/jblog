import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';

// 캐시 갱신 실패 이벤트 API 호출 (지시서 M3-12b3 규약 2·4). 모두 adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.

/** 실패 건수 쿼리 키. 재시도가 끝나면 이 키를 무효화해 다시 조회한다. */
export const FAILED_COUNT_QUERY_KEY = ['admin', 'revalidate', 'failed-count'] as const;

const FAILED_STATUS = 'FAILED';
const COUNT_PAGE_SIZE = 1;
const ID_PAGE_SIZE = 50;
const FIRST_PAGE = 1;
const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;

/** 캐시 갱신 API 실패. 401이면 adminApi가 이미 로그인 페이지로 보내는 중이다. */
export class RevalidateApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`캐시 갱신 API 요청 실패: ${status}${code ? ` ${code}` : ''}`);
    this.name = 'RevalidateApiError';
  }

  get isSignedOut(): boolean {
    return this.status === HTTP_UNAUTHORIZED;
  }
}

function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { code } = error as { code?: unknown };
  return typeof code === 'string' ? code : undefined;
}

async function fetchFailedPage(page: number, size: number) {
  const {
    data: eventPage,
    error,
    response,
  } = await adminApi.GET('/api/admin/revalidate/events', {
    params: { query: { status: FAILED_STATUS, page, size } },
  });
  if (!response.ok || eventPage === undefined) {
    throw new RevalidateApiError(response.status, errorCodeOf(error));
  }
  return eventPage;
}

export async function fetchFailedCount(): Promise<number> {
  const { totalItems } = await fetchFailedPage(FIRST_PAGE, COUNT_PAGE_SIZE);
  return totalItems;
}

/** 모든 FAILED 이벤트의 id. totalPages만큼 쪽을 차례로 돈다. */
export async function listFailedEventIds(): Promise<string[]> {
  const first = await fetchFailedPage(FIRST_PAGE, ID_PAGE_SIZE);
  const ids = first.items.map((item) => item.id);
  for (let page = FIRST_PAGE + 1; page <= first.totalPages; page += 1) {
    const next = await fetchFailedPage(page, ID_PAGE_SIZE);
    ids.push(...next.items.map((item) => item.id));
  }
  return ids;
}

/** 한 이벤트를 PENDING으로 되돌린다. 404(이미 처리됨·없음)는 'gone'으로 돌려준다. */
export async function retryEvent(id: string): Promise<'retried' | 'gone'> {
  const { error, response } = await adminApi.POST('/api/admin/revalidate/events/{id}/retry', {
    params: { header: CSRF_HEADERS, path: { id } },
  });
  if (response.ok) return 'retried';
  if (response.status === HTTP_NOT_FOUND) return 'gone';
  throw new RevalidateApiError(response.status, errorCodeOf(error));
}
