import localFont from 'next/font/local';
import '../assets/fonts/work-sans/subsets.css';
import '../assets/fonts/source-serif-4/subsets.css';
import '../assets/fonts/plus-jakarta-sans/subsets.css';
import '../assets/fonts/poppins/subsets.css';
import '../assets/fonts/jetbrains-mono/subsets.css';

// 프론트엔드 §2: 필요한 weight만 로드하고 CSS 변수로 노출한다 (Tailwind @theme가 참조).
// 글꼴 파일은 저장소에 두고 빌드 때 받지 않는다: 같은 요청에도 Google이 가끔 다른 파일을 준다 (Issue #115, scripts/fetch-fonts.mjs).
// 여기서는 미리 받을 라틴 조각만 선언하고, 나머지 글자 범위는 같은 이름(변수 이름)으로 subsets.css가 선언한다.
// next/font는 값을 빌드 때 읽으므로 unicode-range를 상수로 뽑을 수 없다.
const workSans = localFont({
  src: [
    { path: '../assets/fonts/work-sans/latin.woff2', weight: '400', style: 'normal' },
    { path: '../assets/fonts/work-sans/latin.woff2', weight: '500', style: 'normal' },
    { path: '../assets/fonts/work-sans/latin.woff2', weight: '600', style: 'normal' },
    { path: '../assets/fonts/work-sans/latin.woff2', weight: '700', style: 'normal' },
  ],
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
  variable: '--font-work-sans',
});

const sourceSerif = localFont({
  src: [
    { path: '../assets/fonts/source-serif-4/latin-400.woff2', weight: '400', style: 'normal' },
    {
      path: '../assets/fonts/source-serif-4/latin-italic-400.woff2',
      weight: '400',
      style: 'italic',
    },
  ],
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
  variable: '--font-source-serif',
  adjustFontFallback: 'Times New Roman',
});

const plusJakarta = localFont({
  src: [
    { path: '../assets/fonts/plus-jakarta-sans/latin.woff2', weight: '400', style: 'normal' },
    { path: '../assets/fonts/plus-jakarta-sans/latin.woff2', weight: '600', style: 'normal' },
    { path: '../assets/fonts/plus-jakarta-sans/latin.woff2', weight: '700', style: 'normal' },
  ],
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
  variable: '--font-plus-jakarta',
});

const poppins = localFont({
  src: [
    { path: '../assets/fonts/poppins/latin-400.woff2', weight: '400', style: 'normal' },
    { path: '../assets/fonts/poppins/latin-500.woff2', weight: '500', style: 'normal' },
    { path: '../assets/fonts/poppins/latin-600.woff2', weight: '600', style: 'normal' },
    { path: '../assets/fonts/poppins/latin-700.woff2', weight: '700', style: 'normal' },
  ],
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
  variable: '--font-poppins',
});

const jetbrainsMono = localFont({
  src: [{ path: '../assets/fonts/jetbrains-mono/latin-400.woff2', weight: '400', style: 'normal' }],
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
  variable: '--font-jetbrains-mono',
});

// 한글 fallback (프론트엔드 §5.1-a). 영문 폰트에 없는 글자(한글)가 나올 때만 내려받도록 preload를 끈다.
// 출처: github.com/orioncactus/pretendard v1.3.9 (web/variable/woff2), 라이선스 OFL 1.1: public/fonts/Pretendard-OFL-LICENSE.txt
const pretendard = localFont({
  src: '../../public/fonts/PretendardVariable.woff2',
  weight: '45 920',
  variable: '--font-pretendard',
  display: 'swap',
  preload: false,
});

export const fontVariableClassNames = [
  workSans,
  sourceSerif,
  plusJakarta,
  poppins,
  jetbrainsMono,
  pretendard,
]
  .map((font) => font.variable)
  .join(' ');
