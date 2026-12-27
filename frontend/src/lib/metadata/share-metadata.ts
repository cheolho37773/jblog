import type { Metadata } from 'next';

export const SITE_NAME = 'jblog';
export const SITE_DESCRIPTION = '개발자 Jason의 기술 블로그';

/** Next `title.template` 형식. 탭 제목(루트 layout)과 공유 제목(og:title)이 같은 문자열을 쓰게 한 곳에 둔다. */
export const TITLE_TEMPLATE = `%s | ${SITE_NAME}`;

/** 글·프로젝트처럼 자기 이미지가 없을 때 쓰는 공유 이미지. 주소는 상대 경로고 루트 metadataBase가 절대 주소로 바꾼다. */
export const DEFAULT_SHARE_IMAGE = {
  url: '/og-default.png',
  width: 1200,
  height: 630,
  alt: `${SITE_NAME} — ${SITE_DESCRIPTION}`,
} as const;

type ShareMetadataInput = {
  /** 페이지 제목. 있으면 `<제목> | jblog`, 없으면 사이트 이름만 쓴다. */
  title?: string;
  description?: string;
  /** og:url. 상대 경로로 주면 metadataBase가 절대 주소로 바꾼다. 없으면 og:url을 내지 않는다. */
  path?: string;
};

/**
 * 링크 공유(Open Graph·Twitter) 기본 묶음. Next는 하위 페이지의 `openGraph`가 상위를 통째로 덮으므로,
 * 자기 openGraph를 정하는 페이지는 이 함수로 사이트 이름·기본 이미지를 다시 넣는다.
 * 호출마다 새 객체를 돌려줘서 호출한 쪽이 값을 덮어써도 다른 페이지에 새지 않는다.
 */
export function buildShareMetadata({
  title,
  description = SITE_DESCRIPTION,
  path,
}: ShareMetadataInput): Pick<Metadata, 'openGraph' | 'twitter'> {
  // 함수로 바꿔 넣는다. 문자열로 넣으면 제목 속 `$&` 같은 글자가 치환 기호로 풀린다.
  const shareTitle = title ? TITLE_TEMPLATE.replace('%s', () => title) : SITE_NAME;

  return {
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      title: shareTitle,
      description,
      ...(path !== undefined && { url: path }),
      images: [{ ...DEFAULT_SHARE_IMAGE }],
    },
    twitter: {
      card: 'summary_large_image',
      title: shareTitle,
      description,
      images: [{ ...DEFAULT_SHARE_IMAGE }],
    },
  };
}
