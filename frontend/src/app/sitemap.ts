import type { MetadataRoute } from 'next';
import { postAbsoluteUrl } from '@/features/posts/lib/post-url';
import { loadAllPublishedPosts } from '@/features/posts/lib/syndication-api';
import { loadProjects } from '@/features/projects/lib/project-list-api';
import { projectAbsoluteUrl } from '@/features/projects/lib/project-url';
import { env } from '@/lib/env';

// 글과 프로젝트는 각자의 태그로 받아, 한쪽 변경이 다른 쪽 캐시를 건드리지 않게 한다.
const POST_CACHE_TAGS = ['posts'];

// 빌드 때 API를 부르지 않도록 요청 시 렌더로 만든다 (feed.xml/route.ts와 같은 이유·같은 캐시 동작).
export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = env.public.NEXT_PUBLIC_SITE_URL;
  // 하나라도 실패하면 일부만 담지 않고 오류로 끝낸다(Promise.all).
  const [posts, projects] = await Promise.all([
    loadAllPublishedPosts(POST_CACHE_TAGS),
    loadProjects(),
  ]);
  return [
    { url: new URL('/', siteUrl).toString() },
    { url: new URL('/blog', siteUrl).toString() },
    { url: new URL('/projects', siteUrl).toString() },
    ...posts.map((post) => ({
      url: postAbsoluteUrl(post.slug, siteUrl),
      lastModified: post.publishedAt,
    })),
    // 목록 응답에 수정 시각이 없어 lastModified를 넣지 않는다
    ...projects.map((project) => ({ url: projectAbsoluteUrl(project.slug, siteUrl) })),
  ];
}
