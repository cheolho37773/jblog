import 'server-only';
import type { components } from '@/generated/api-types';
import { createServerApi } from '@/lib/api/server';

type PostSummaryDto = components['schemas']['PostSummaryDto'];

const FIRST_PAGE = 1;
export const FEED_POST_COUNT = 20;
export const SITEMAP_PAGE_SIZE = 50;

// 조회 실패(4xx 포함)를 빈 결과로 바꾸지 않고 오류로 끝낸다. 5xx·네트워크 오류는 createServerApi가 이미 던진다.
async function fetchPostPage(cacheTags: string[], page: number, size: number) {
  const result = await createServerApi(cacheTags).GET('/api/posts', {
    params: { query: { page, size } },
  });
  if (result.data === undefined) throw new Error('글 목록 조회 실패');
  return result.data;
}

/** RSS용: 최근 발행 글. */
export async function loadRecentPosts(): Promise<PostSummaryDto[]> {
  const page = await fetchPostPage(['posts'], FIRST_PAGE, FEED_POST_COUNT);
  return page.items;
}

/** 사이트맵용: 발행 글 전체. 일부 페이지만 담지 않도록 하나라도 실패하면 던진다. */
export async function loadAllPublishedPosts(cacheTags: string[]): Promise<PostSummaryDto[]> {
  const first = await fetchPostPage(cacheTags, FIRST_PAGE, SITEMAP_PAGE_SIZE);
  const restPageNumbers = Array.from(
    { length: Math.max(0, first.totalPages - FIRST_PAGE) },
    (_, index) => FIRST_PAGE + 1 + index,
  );
  const restPages = await Promise.all(
    restPageNumbers.map((page) => fetchPostPage(cacheTags, page, SITEMAP_PAGE_SIZE)),
  );
  return [first, ...restPages].flatMap((page) => page.items);
}
