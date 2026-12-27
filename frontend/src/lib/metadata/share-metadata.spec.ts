import { describe, expect, it } from 'vitest';

/**
 * FEAT-273 ① 선작성: 링크 공유용 기본값 (지시서 규약 2·3).
 * 계약: lib/metadata/share-metadata.ts
 *   SITE_NAME = 'jblog', SITE_DESCRIPTION = '개발자 Jason의 기술 블로그',
 *   DEFAULT_SHARE_IMAGE = { url: '/og-default.png', width: 1200, height: 630, alt: 'jblog — 개발자 Jason의 기술 블로그' },
 *   buildShareMetadata({ title?, description?, path? }): { openGraph, twitter }
 *   title이 있으면 `<title> | jblog`, 없으면 `jblog`. path가 없으면 og:url 없음.
 * 구현 파일이 없는 동안에는 동적 import로 이 파일만 실패하게 한다(다른 테스트의 컴파일을 깨지 않는다).
 */

type ShareImage = { url: string; width: number; height: number; alt: string };
type ShareMetadata = {
  openGraph?: Record<string, unknown>;
  twitter?: Record<string, unknown>;
};
type ShareModule = {
  SITE_NAME: string;
  SITE_DESCRIPTION: string;
  DEFAULT_SHARE_IMAGE: ShareImage;
  buildShareMetadata: (input: {
    title?: string;
    description?: string;
    path?: string;
  }) => ShareMetadata;
};

async function load(): Promise<ShareModule> {
  const path = './share-metadata';
  return (await import(/* @vite-ignore */ path)) as ShareModule;
}

/** images는 객체 하나여도 배열이어도 같은 뜻이라 배열로 편다. */
const imagesOf = (value: Record<string, unknown> | undefined): unknown[] =>
  [value?.images].flat().filter((item) => item !== undefined);

const SITE_DESCRIPTION = '개발자 Jason의 기술 블로그';

describe('링크 공유용 상수', () => {
  it('사이트 이름은 jblog, 설명은 "개발자 Jason의 기술 블로그"다', async () => {
    const mod = await load();

    expect(mod.SITE_NAME).toBe('jblog');
    expect(mod.SITE_DESCRIPTION).toBe(SITE_DESCRIPTION);
  });

  it('기본 이미지는 /og-default.png, 1200×630, 대체 텍스트 "jblog — 개발자 Jason의 기술 블로그"다', async () => {
    const { DEFAULT_SHARE_IMAGE } = await load();

    expect(DEFAULT_SHARE_IMAGE).toEqual({
      url: '/og-default.png',
      width: 1200,
      height: 630,
      alt: 'jblog — 개발자 Jason의 기술 블로그',
    });
  });
});

describe('buildShareMetadata', () => {
  it('아무것도 주지 않으면 제목 jblog·사이트 설명·website·기본 이미지 하나다', async () => {
    const { buildShareMetadata, DEFAULT_SHARE_IMAGE } = await load();

    const { openGraph } = buildShareMetadata({});

    expect(openGraph).toMatchObject({
      type: 'website',
      siteName: 'jblog',
      title: 'jblog',
      description: SITE_DESCRIPTION,
    });
    expect(imagesOf(openGraph)).toEqual([DEFAULT_SHARE_IMAGE]);
  });

  it('path가 없으면 og:url을 내지 않는다', async () => {
    const { buildShareMetadata } = await load();

    expect(buildShareMetadata({}).openGraph?.url).toBeUndefined();
    expect(buildShareMetadata({ title: 'Blog' }).openGraph?.url).toBeUndefined();
  });

  it('title을 주면 og:title은 "<title> | jblog"다', async () => {
    const { buildShareMetadata } = await load();

    expect(buildShareMetadata({ title: 'Blog' }).openGraph?.title).toBe('Blog | jblog');
    expect(buildShareMetadata({ title: '#Next.js · Blog' }).openGraph?.title).toBe(
      '#Next.js · Blog | jblog',
    );
  });

  it('path를 주면 og:url로 그대로 쓴다', async () => {
    const { buildShareMetadata } = await load();

    expect(
      buildShareMetadata({ title: 'Blog', path: '/blog?category=backend' }).openGraph?.url,
    ).toBe('/blog?category=backend');
  });

  it('description을 주면 사이트 설명 대신 쓴다', async () => {
    const { buildShareMetadata } = await load();

    const { openGraph } = buildShareMetadata({ title: 'About', description: '더미 소개' });

    expect(openGraph?.description).toBe('더미 소개');
  });

  it('Twitter 카드는 summary_large_image다', async () => {
    const { buildShareMetadata } = await load();

    expect(buildShareMetadata({}).twitter).toMatchObject({ card: 'summary_large_image' });
    expect(buildShareMetadata({ title: 'Blog', path: '/blog' }).twitter).toMatchObject({
      card: 'summary_large_image',
    });
  });

  it('호출마다 새 객체를 돌려준다(한 호출의 변경이 다른 페이지에 새지 않는다)', async () => {
    const { buildShareMetadata } = await load();

    const first = buildShareMetadata({});
    (first.openGraph as Record<string, unknown>).title = '바뀜';

    expect(buildShareMetadata({}).openGraph?.title).toBe('jblog');
  });

  // 검증 단계 추가: 제목은 치환 문자열이 아니라 그대로 들어간다.
  it.each(['$&', '$$', "$'", '$`', '가격 $& 표'])(
    '제목 "%s"의 $ 기호가 치환되지 않는다',
    async (title) => {
      const { buildShareMetadata } = await load();

      const { openGraph, twitter } = buildShareMetadata({ title });

      expect(openGraph?.title).toBe(`${title} | jblog`);
      expect(twitter?.title).toBe(`${title} | jblog`);
    },
  );

  it('Twitter 제목·설명·이미지는 og와 같다(기본값과 직접 지정 모두)', async () => {
    const { buildShareMetadata } = await load();

    for (const input of [{}, { title: 'About', description: '더미 소개', path: '/about' }]) {
      const { openGraph, twitter } = buildShareMetadata(input);
      expect(twitter?.title).toBe(openGraph?.title);
      expect(twitter?.description).toBe(openGraph?.description);
      expect(imagesOf(twitter)).toEqual(imagesOf(openGraph));
      expect(imagesOf(twitter)).toHaveLength(1);
    }
  });
});
