import { useQuery } from '@tanstack/react-query';
import { collectPages } from '@/lib/api/collect-pages';
import { LIST_QUERY_KEY } from './list-query';
import { fetchPostList, type AdminPostSummary, type PostListStatus } from './post-api';

// 대시보드의 글 조회와 순서 (지시서 M5-04 규약 4~6). 글 수는 각 상태 조회의 totalItems로 얻는다.

export const MAX_ROWS = 5;
const COUNT_ONLY = 1;
/** API가 허용하는 가장 큰 값. */
const API_MAX_SIZE = 50;

/**
 * 서버의 순서(글의 수정일)로 앞에서 몇 개만 받으면 되는 상태.
 * 편집 중은 작업본을 저장해도 글의 수정일이 그대로이고 예약은 공개 시각 순서가 필요해, 모두 받은 뒤 다시 정렬한다.
 */
const LEADING_SIZES: Partial<Record<PostListStatus, number>> = {
  all: COUNT_ONLY,
  published: COUNT_ONLY,
  draft: MAX_ROWS,
};

type DashboardPosts = { items: AdminPostSummary[]; totalItems: number };

function fetchDashboardPosts(status: PostListStatus): Promise<DashboardPosts> {
  const leadingSize = LEADING_SIZES[status];
  if (leadingSize) return fetchPostList({ status, q: '', page: 1, size: leadingSize });
  return collectPages((page) => fetchPostList({ status, q: '', page, size: API_MAX_SIZE }));
}

/** 같은 상태를 여러 카드가 불러도 요청은 한 번이다(같은 키). */
export function useDashboardPosts(status: PostListStatus) {
  return useQuery({
    queryKey: [...LIST_QUERY_KEY, 'dashboard', status],
    queryFn: () => fetchDashboardPosts(status),
  });
}

/** 마지막으로 저장한 시각. 작업본을 저장해도 글의 updatedAt은 그대로라 작업본의 시각을 먼저 본다. */
export const lastSavedAt = (post: AdminPostSummary) => post.draftUpdatedAt ?? post.updatedAt;

const timeOf = (isoText: string) => new Date(isoText).getTime();

export function recentWork(drafts: AdminPostSummary[], editing: AdminPostSummary[]) {
  return [...drafts, ...editing]
    .sort((a, b) => timeOf(lastSavedAt(b)) - timeOf(lastSavedAt(a)))
    .slice(0, MAX_ROWS);
}

export type ScheduledPost = AdminPostSummary & { publishedAt: string };

export function upcomingPosts(scheduled: AdminPostSummary[]): ScheduledPost[] {
  return scheduled
    .filter((post): post is ScheduledPost => post.publishedAt !== null)
    .sort((a, b) => timeOf(a.publishedAt) - timeOf(b.publishedAt))
    .slice(0, MAX_ROWS);
}
