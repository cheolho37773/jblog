import { describe, expect, it } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * FEAT-273 ① 선작성: 글 상세 메타데이터 (지시서 규약 6·7).
 * - 커버가 없으면 글별 공유 이미지(M5-05) + Twitter summary_large_image.
 * - 커버가 있으면 지금 그대로: 이미지 = 커버, 기본 이미지가 섞이지 않는다.
 * - og:title은 글 제목만(템플릿 없음), og:site_name은 jblog.
 * - canonical·title·description·article 시각은 그대로다.
 */

type Post = components['schemas']['InternalPostDto'];
type BuildMetadata = (post: Post) => {
  title?: unknown;
  description?: unknown;
  alternates?: { canonical?: unknown };
  openGraph?: Record<string, unknown>;
  twitter?: Record<string, unknown>;
};

async function load(): Promise<BuildMetadata> {
  const path = './post-metadata';
  const mod = (await import(/* @vite-ignore */ path)) as { buildPostMetadata: BuildMetadata };
  return mod.buildPostMetadata;
}

const SHARE_IMAGE_URL = /^\/blog\/dummy-post\/share-image\.png\?v=[0-9a-f]+$/;

const post: Post = {
  slug: 'dummy-post',
  title: '더미 글',
  excerpt: '더미 요약',
  contentMd: '본문',
  coverImageUrl: '/uploads/dummy-cover.png',
  seoTitle: null,
  seoDescription: null,
  category: null,
  tags: [],
  isFeatured: false,
  likeCount: 0,
  viewCount: 0,
  readingMinutes: 1,
  version: 1,
  publishedAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
} as Post;

const noCover: Post = { ...post, coverImageUrl: null };

/** 이미지 항목이 문자열이든 { url }이든 주소만 뽑는다. */
const urlsOf = (value: Record<string, unknown> | undefined): string[] =>
  [value?.images]
    .flat()
    .filter((item) => item !== undefined)
    .map((item) => (typeof item === 'string' ? item : (item as { url: string }).url));

describe('buildPostMetadata (FEAT-273)', () => {
  it('커버가 없으면 글별 공유 이미지를 og:image·twitter:image로 쓴다(크기·대체 텍스트 포함)', async () => {
    const { openGraph, twitter } = (await load())(noCover);

    const image = {
      url: expect.stringMatching(SHARE_IMAGE_URL),
      width: 1200,
      height: 630,
      alt: '더미 글',
    };
    expect(openGraph?.images).toEqual([image]);
    expect(twitter?.images).toEqual([image]);
  });

  it('커버가 없으면 Twitter 카드는 summary_large_image다(summary가 아니다)', async () => {
    const { twitter } = (await load())(noCover);

    expect(twitter?.card).toBe('summary_large_image');
  });

  it('커버가 없어도 og:title은 글 제목만, og:type은 article, 시각은 그대로다', async () => {
    const { openGraph } = (await load())(noCover);

    expect(openGraph).toMatchObject({
      type: 'article',
      title: '더미 글',
      url: '/blog/dummy-post',
      publishedTime: '2026-12-01T00:00:00.000Z',
      modifiedTime: '2026-12-02T00:00:00.000Z',
    });
  });

  it('커버가 있으면 이미지는 커버 하나이고 기본 이미지가 섞이지 않는다', async () => {
    const { openGraph, twitter } = (await load())(post);

    expect(urlsOf(openGraph)).toEqual(['/uploads/dummy-cover.png']);
    expect(urlsOf(twitter)).toEqual(['/uploads/dummy-cover.png']);
    expect(twitter?.card).toBe('summary_large_image');
  });

  it('글 상세에도 og:site_name jblog가 있다(커버 유무와 상관없다)', async () => {
    const build = await load();

    expect(build(post).openGraph?.siteName).toBe('jblog');
    expect(build(noCover).openGraph?.siteName).toBe('jblog');
  });

  it('회귀: title·description·canonical은 그대로다(SEO 값이 있으면 SEO 값)', async () => {
    const meta = (await load())({ ...post, seoTitle: 'SEO 제목', seoDescription: 'SEO 설명' });

    expect(meta.title).toBe('SEO 제목');
    expect(meta.description).toBe('SEO 설명');
    expect(meta.alternates?.canonical).toBe('/blog/dummy-post');
    expect(meta.openGraph).toMatchObject({ title: 'SEO 제목', description: 'SEO 설명' });
  });
});
