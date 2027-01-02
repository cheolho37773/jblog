import type { components } from '@/generated/api-types';
import { adminApi } from '@/lib/api/client';
import { collectPages } from '@/lib/api/collect-pages';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';

// 캐시 갱신 실패 이벤트 API 호출 (지시서 M3-12b3 규약 2·4). 모두 adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.

/** 캐시 갱신 조회 전체의 키. 재시도가 끝나면 이 키를 무효화해 배너와 대시보드가 함께 다시 조회한다. */
export const REVALIDATE_QUERY_KEY = ['admin', 'revalidate'] as const;
/** 실패 건수 쿼리 키. */
export const FAILED_COUNT_QUERY_KEY = [...REVALIDATE_QUERY_KEY, 'failed-count'] as const;
export const REFLECTION_QUERY_KEY = [...REVALIDATE_QUERY_KEY, 'reflection'] as const;

const COUNT_PAGE_SIZE = 1;
const MAX_PAGE_SIZE = 50;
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

type EventStatus = components['schemas']['RevalidateEventDto']['status'];

async function fetchEventPage(status: EventStatus, page: number, size: number) {
  const {
    data: eventPage,
    error,
    response,
  } = await adminApi.GET('/api/admin/revalidate/events', {
    params: { query: { status, page, size } },
  });
  if (!response.ok || eventPage === undefined) {
    throw new RevalidateApiError(response.status, errorCodeOf(error));
  }
  return eventPage;
}

export async function fetchFailedCount(): Promise<number> {
  const { totalItems } = await fetchEventPage('FAILED', FIRST_PAGE, COUNT_PAGE_SIZE);
  return totalItems;
}

/** 공개 사이트 반영 상태. lastDoneAt은 실패·대기가 없을 때만 조회하고, 완료 기록이 없으면 null이다(7일 뒤 지워진다). */
export interface ReflectionState {
  pendingCount: number;
  failedCount: number;
  lastDoneAt: string | null;
}

/** API는 만든 순서로 준다. 먼저 만든 이벤트를 나중에 재시도해 끝낼 수 있어, 모두 보고 가장 늦은 처리 시각을 고른다. */
async function fetchLastDoneAt(): Promise<string | null> {
  const { items } = await collectPages((page) => fetchEventPage('DONE', page, MAX_PAGE_SIZE));
  const processedTimes = items.flatMap(({ processedAt }) => (processedAt ? [processedAt] : []));
  // ISO 8601 UTC 글자라 글자 순서가 시각 순서다.
  return processedTimes.sort().at(-1) ?? null;
}

/**
 * 대기를 먼저 보고 실패를 나중에 본다. 그사이 대기하던 것이 실패로 바뀌면 이 순서라야 놓치지 않는다
 * (거꾸로 보면 둘 다 0으로 읽혀 "모두 반영됨"이 된다).
 */
export async function fetchReflectionState(): Promise<ReflectionState> {
  const { totalItems: pendingCount } = await fetchEventPage('PENDING', FIRST_PAGE, COUNT_PAGE_SIZE);
  const failedCount = await fetchFailedCount();
  const isSettled = pendingCount === 0 && failedCount === 0;
  return { pendingCount, failedCount, lastDoneAt: isSettled ? await fetchLastDoneAt() : null };
}

/** 모든 FAILED 이벤트의 id. */
export async function listFailedEventIds(): Promise<string[]> {
  const { items } = await collectPages((page) => fetchEventPage('FAILED', page, MAX_PAGE_SIZE));
  return items.map((item) => item.id);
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
