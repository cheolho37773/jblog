import type { PostListStatus } from './post-api';

// 글 목록의 조건(상태 탭·검색어·페이지)과 URL 쿼리 사이의 변환 (지시서 M3-11 규약 2).
// 조건을 URL에 담아 새로고침·뒤로 가기에서 그대로 유지한다. 기본값(전체·빈 검색어·1쪽)은 주소에 쓰지 않는다.

export interface ListQuery {
  status: PostListStatus;
  q: string;
  page: number;
}

export const LIST_TABS: ReadonlyArray<{ status: PostListStatus; label: string }> = [
  { status: 'all', label: '전체' },
  { status: 'published', label: '발행' },
  { status: 'draft', label: '초안' },
  { status: 'scheduled', label: '예약' },
  { status: 'editing', label: '편집 중' },
];

/** 글 목록 조회 키의 앞부분. 글을 바꾼 뒤 이 키를 무효화하면 목록과 대시보드가 함께 다시 조회한다. */
export const LIST_QUERY_KEY = ['admin', 'posts', 'list'] as const;

const STATUSES = new Set<string>(LIST_TABS.map((tab) => tab.status));
const FIRST_PAGE = 1;
export const LIST_PATH = '/admin/posts';

type ReadableParams = { get(name: string): string | null };

function pageOf(raw: string | null): number {
  const page = Number(raw);
  return Number.isInteger(page) && page >= FIRST_PAGE ? page : FIRST_PAGE;
}

/** URL 쿼리를 조건으로 읽는다. 모르는 값은 기본값으로 둔다(주소를 손으로 고쳐도 화면이 깨지지 않게). */
export function readListQuery(params: ReadableParams): ListQuery {
  const status = params.get('status') ?? 'all';
  return {
    status: STATUSES.has(status) ? (status as PostListStatus) : 'all',
    q: params.get('q')?.trim() ?? '',
    page: pageOf(params.get('page')),
  };
}

export function listHref({ status, q, page }: ListQuery): string {
  const params = new URLSearchParams();
  if (status !== 'all') params.set('status', status);
  if (q) params.set('q', q);
  if (page > FIRST_PAGE) params.set('page', String(page));
  const search = params.toString();
  return search ? `${LIST_PATH}?${search}` : LIST_PATH;
}
