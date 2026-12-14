import type { MetadataRoute } from 'next';
import { postAbsoluteUrl } from '@/features/posts/lib/post-url';
import { loadAllPublishedPosts } from '@/features/posts/lib/syndication-api';
import { env } from '@/lib/env';

// projects 태그는 M4에서 프로젝트 항목을 채울 때 갱신이 바로 동작하도록 지금 붙여 둔다.
const SITEMAP_CACHE_TAGS = ['posts', 'projects'];

// 빌드 때 API를 부르지 않도록 요청 시 렌더로 만든다 (feed.xml/route.ts와 같은 이유·같은 캐시 동작).
export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = env.public.NEXT_PUBLIC_SITE_URL;
  const posts = await loadAllPublishedPosts(SITEMAP_CACHE_TAGS);
  return [
    { url: new URL('/', siteUrl).toString() },
    { url: new URL('/blog', siteUrl).toString() },
    ...posts.map((post) => ({
      url: postAbsoluteUrl(post.slug, siteUrl),
      lastModified: post.publishedAt,
    })),
  ];
}
