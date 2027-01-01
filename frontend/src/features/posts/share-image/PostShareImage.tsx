import type { CSSProperties } from 'react';
import { SITE_DESCRIPTION } from '@/lib/metadata/share-metadata';

/**
 * globals.css Dark 토큰과 같은 값. next/og는 CSS 변수를 읽지 못해 값을 옮겨 적는다.
 * 공유 이미지는 보는 사람의 테마를 알 수 없어 기본 공유 이미지(og-default.png)처럼 항상 어둡다.
 */
/* eslint-disable jblog/no-hex-color -- next/og는 CSS 변수를 읽지 못한다. 토큰과 같은지는 시험이 확인한다 */
export const SHARE_IMAGE_COLORS = {
  background: '#181a2a',
  title: '#ffffff',
  tagline: '#bababf',
  badge: '#4361ee',
  badgeText: '#ffffff',
} as const;
/* eslint-enable jblog/no-hex-color */

const LOGO_WIDTH = 199;
const LOGO_HEIGHT = 64;
/** 이 길이까지는 큰 글자로 그려도 세 줄을 넘지 않는다. */
const SHORT_TITLE_LENGTH = 32;
const TITLE_FONT_SIZE = 68;
const LONG_TITLE_FONT_SIZE = 56;
const TITLE_MAX_LINES = 3;
/** 가장 큰 글자로 그려도 한 줄(1056px)에 들어가는 단어 길이. */
const LONG_WORD_LENGTH = 16;

/** 한글은 단어 단위로 줄을 바꾸되, 한 줄보다 긴 단어는 그림 밖으로 나가지 않게 글자 단위로 나눈다. */
const wordBreakOf = (title: string) =>
  title.split(' ').some((word) => [...word].length > LONG_WORD_LENGTH) ? 'break-word' : 'keep-all';

/**
 * 제목 길이에 맞춘 글자 크기와 줄바꿈. 짧으면 마지막 줄에 한 글자만 남지 않게 줄 길이를 고르고, 길면 세 줄에서 자른다.
 * 둘을 함께 쓰지 않는다: next/og가 말줄임표 없이 뒷글자를 버린다.
 */
export function titleLayoutOf(title: string): CSSProperties {
  const wordBreak = wordBreakOf(title);
  if ([...title].length <= SHORT_TITLE_LENGTH) {
    return { fontSize: TITLE_FONT_SIZE, wordBreak, textWrap: 'balance' };
  }
  return { fontSize: LONG_TITLE_FONT_SIZE, wordBreak, lineClamp: TITLE_MAX_LINES };
}

type PostShareImageProps = { title: string; categoryName: string; logoSrc: string };

/** 글별 공유 이미지 (프론트 §9, 시안 A). next/og가 그리므로 Tailwind 대신 인라인 스타일만 쓴다. */
export function PostShareImage({ title, categoryName, logoSrc }: PostShareImageProps) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        width: '100%',
        height: '100%',
        padding: 72,
        background: SHARE_IMAGE_COLORS.background,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
        {categoryName && (
          <div
            style={{
              display: 'block',
              maxWidth: '100%',
              lineClamp: 1,
              marginBottom: 32,
              padding: '10px 22px',
              borderRadius: 12,
              background: SHARE_IMAGE_COLORS.badge,
              color: SHARE_IMAGE_COLORS.badgeText,
              fontSize: 28,
              fontWeight: 500,
            }}
          >
            {categoryName}
          </div>
        )}
        <div
          style={{
            display: 'block',
            maxWidth: '100%',
            ...titleLayoutOf(title),
            color: SHARE_IMAGE_COLORS.title,
            fontWeight: 700,
            lineHeight: 1.3,
            letterSpacing: '-0.02em',
          }}
        >
          {title}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- next/og는 일반 img만 그린다 */}
        <img src={logoSrc} width={LOGO_WIDTH} height={LOGO_HEIGHT} alt="" />
        <div style={{ color: SHARE_IMAGE_COLORS.tagline, fontSize: 28, fontWeight: 500 }}>
          {SITE_DESCRIPTION}
        </div>
      </div>
    </div>
  );
}
