import type { components } from '@/generated/api-types';
import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';

// 캐시 갱신 실패 이벤트 API 호출 (지시서 M3-12b3 규약 2·4). 모두 adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.

/** 캐시 갱신 조회 전체의 키. 재시도가 끝나면 이 키를 무효화해 배너와 대시보드가 함께 다시 조회한다. */
export const REVALIDATE_QUERY_KEY = ['admin', 'revalidate'] as const;
/** 실패 건수 쿼리 키. */
export const FAILED_COUNT_QUERY_KEY = [...REVALIDATE_QUERY_KEY, 'failed-count'] as const;
export const REFLECTION_QUERY_KEY = [...REVALIDATE_QUERY_KEY, 'reflection'] as const;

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

/** 공개 사이트 반영 상태. lastDoneAt은 완료 기록이 없으면 null이다(완료 기록은 7일 뒤 지워진다). */
export interface ReflectionState {
  pendingCount: number;
  failedCount: number;
  lastDoneAt: string | null;
}

/**
 * 대기를 먼저 보고 실패를 나중에 본다. 그사이 대기하던 것이 실패로 바뀌면 이 순서라야 놓치지 않는다
 * (거꾸로 보면 둘 다 0으로 읽혀 "모두 반영됨"이 된다).
 */
export async function fetchReflectionState(): Promise<ReflectionState> {
  const pending = await fetchEventPage('PENDING', FIRST_PAGE, COUNT_PAGE_SIZE);
  const [failed, done] = await Promise.all([
    fetchEventPage('FAILED', FIRST_PAGE, COUNT_PAGE_SIZE),
    fetchEventPage('DONE', FIRST_PAGE, COUNT_PAGE_SIZE),
  ]);
  return {
    pendingCount: pending.totalItems,
    failedCount: failed.totalItems,
    lastDoneAt: done.items[0]?.processedAt ?? null,
  };
}

/** 모든 FAILED 이벤트의 id. totalPages만큼 쪽을 차례로 돈다. */
export async function listFailedEventIds(): Promise<string[]> {
  const first = await fetchEventPage('FAILED', FIRST_PAGE, ID_PAGE_SIZE);
  const ids = first.items.map((item) => item.id);
  for (let page = FIRST_PAGE + 1; page <= first.totalPages; page += 1) {
    const next = await fetchEventPage('FAILED', page, ID_PAGE_SIZE);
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
