import localFont from 'next/font/local';
import '../../assets/fonts/noto-serif-kr/subsets.css';

// 글 상세 본문의 한글 서체 (프론트엔드 §5.1-a). 루트 layout이 아니라 Prose(본문 컨테이너)에서만 불러온다:
// 이 모듈을 import하는 페이지에서만 @font-face가 생겨 다른 페이지는 내려받지 않는다.
// 한글은 유니코드 범위별 조각으로 나뉘어(subsets.css) 실제 쓰인 글자 범위만 받는다. 미리 받는 것은 라틴뿐이다.
// adjustFontFallback은 폰트가 로딩되기 전 fallback의 글자 크기를 맞춰 로딩 전후 레이아웃 흔들림을 줄인다.
export const notoSerifKr = localFont({
  src: [
    { path: '../../assets/fonts/noto-serif-kr/latin.woff2', weight: '400', style: 'normal' },
    { path: '../../assets/fonts/noto-serif-kr/latin.woff2', weight: '700', style: 'normal' },
  ],
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
  variable: '--font-noto-serif-kr',
  adjustFontFallback: 'Times New Roman',
});
