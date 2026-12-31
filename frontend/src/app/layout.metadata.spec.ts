import { describe, expect, it, vi } from 'vitest';

/**
 * FEAT-273 ① 선작성: 루트 기본값 (지시서 규약 2·3).
 * 루트 layout의 metadata가 설명·openGraph·twitter 기본값을 갖는다. 따로 정하지 않은 페이지(검색·404)는 이 값을 상속한다.
 * 기존 값(metadataBase, title 템플릿)은 그대로다. 글꼴·CSS·환경은 이 검사와 상관없어 가짜로 둔다.
 */

vi.mock('./fonts', () => ({ fontVariableClassNames: '' }));
vi.mock('./globals.css', () => ({}));
vi.mock('@/lib/env', () => ({
  env: { public: { NEXT_PUBLIC_SITE_URL: 'http://localhost:3100' }, server: {} },
}));

type RootMetadata = {
  metadataBase?: URL;
  title?: { default?: string; template?: string };
  description?: unknown;
  openGraph?: Record<string, unknown>;
  twitter?: Record<string, unknown>;
};

async function loadMetadata(): Promise<RootMetadata> {
  const path = './layout';
  const mod = (await import(/* @vite-ignore */ path)) as { metadata: RootMetadata };
  return mod.metadata;
}

describe('루트 layout metadata (FEAT-273)', () => {
  it('설명 기본값은 "개발자 Jason의 기술 블로그"다', async () => {
    expect((await loadMetadata()).description).toBe('개발자 Jason의 기술 블로그');
  });

  it('openGraph 기본값: website·siteName jblog·제목 jblog·같은 설명·기본 이미지(1200×630)', async () => {
    const { openGraph } = await loadMetadata();

    expect(openGraph).toMatchObject({
      type: 'website',
      siteName: 'jblog',
      title: 'jblog',
      description: '개발자 Jason의 기술 블로그',
    });
    const images = [openGraph?.images].flat();
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ url: '/og-default.png', width: 1200, height: 630 });
  });

  it('twitter 기본값은 summary_large_image다', async () => {
    expect((await loadMetadata()).twitter).toMatchObject({ card: 'summary_large_image' });
  });

  it('회귀: metadataBase와 title 템플릿은 그대로다', async () => {
    const meta = await loadMetadata();

    expect(meta.metadataBase?.href).toBe('http://localhost:3100/');
    expect(meta.title).toEqual({ default: 'jblog', template: '%s | jblog' });
  });
});
