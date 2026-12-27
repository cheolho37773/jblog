import type { Metadata } from 'next';
import type { components } from '@/generated/api-types';
import { buildShareMetadata, DEFAULT_SHARE_IMAGE, SITE_NAME } from '@/lib/metadata/share-metadata';

type InternalPostDto = components['schemas']['InternalPostDto'];

/**
 * 글 상세 메타데이터 (프론트엔드 §6.3·§9). 주소는 상대 경로로 두고 루트 metadataBase가 절대 주소로 바꾼다.
 * title은 루트 템플릿(`%s | jblog`)이 붙고, og:title은 템플릿 없이 글 제목만 쓴다.
 * 커버가 없으면 사이트 기본 이미지를 쓰고 Twitter 카드는 언제나 `summary_large_image`다(글별 동적 OG 이미지는 M5).
 */
export function buildPostMetadata(post: InternalPostDto): Metadata {
  const title = post.seoTitle ?? post.title;
  const description = post.seoDescription ?? post.excerpt;
  const canonical = `/blog/${post.slug}`;
  const images = post.coverImageUrl ? [post.coverImageUrl] : [{ ...DEFAULT_SHARE_IMAGE }];
  const share = buildShareMetadata({ description, path: canonical });

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      ...share.openGraph,
      type: 'article',
      siteName: SITE_NAME,
      title,
      publishedTime: post.publishedAt,
      modifiedTime: post.updatedAt,
      images,
    },
    twitter: { ...share.twitter, title, images },
  };
}
