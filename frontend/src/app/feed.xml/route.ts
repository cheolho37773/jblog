import { buildRssFeed } from '@/features/posts/lib/rss-feed';
import { loadRecentPosts } from '@/features/posts/lib/syndication-api';
import { env } from '@/lib/env';

const RSS_CONTENT_TYPE = 'application/rss+xml; charset=utf-8';

// 빌드 때 API를 부르지 않도록 요청 시 렌더로 만든다.
// force-dynamic은 fetch 옵션이 없는 호출만 no-store로 바꾼다. createServerApi는 revalidate·태그를
// 명시하므로 데이터 캐시가 유지되고, 태그 무효화로 갱신된다 (patch-fetch의 noFetchConfigAndForceDynamic).
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const posts = await loadRecentPosts();
  return new Response(buildRssFeed(posts, env.public.NEXT_PUBLIC_SITE_URL), {
    headers: { 'Content-Type': RSS_CONTENT_TYPE },
  });
}
