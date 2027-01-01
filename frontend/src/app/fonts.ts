import localFont from 'next/font/local';
import '../assets/fonts/work-sans/subsets.css';
import '../assets/fonts/source-serif-4/subsets.css';
import '../assets/fonts/plus-jakarta-sans/subsets.css';
import '../assets/fonts/poppins/subsets.css';
import '../assets/fonts/jetbrains-mono/subsets.css';
import '../assets/fonts/pretendard/subsets.css';

// 프론트엔드 §2: 필요한 weight만 로드하고 CSS 변수로 노출한다 (Tailwind @theme가 참조).
// 글꼴 파일은 저장소에 두고 빌드 때 받지 않는다: 같은 요청에도 Google이 가끔 다른 파일을 준다 (Issue #115, scripts/fetch-fonts.mjs).
// 여기서는 라틴 조각만 선언하고, 나머지 글자 범위는 같은 이름(변수 이름)으로 subsets.css가 선언한다.
// 미리 받기(preload)는 모두 끈다: 첫 화면을 그리는 CSS·커버 그림과 회선을 나눠 써서 늦춘다 (M5-02). 그동안은 크기를 맞춘 대체 글꼴로 보인다.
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
  preload: false,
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
  preload: false,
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
  preload: false,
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
  preload: false,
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
  preload: false,
});

// 한글 fallback (프론트엔드 §5.1-a). 글자 범위별 조각으로 나눠 실제로 쓰인 범위만 내려받는다(전체 파일은 2MB).
// 출처: npm pretendard 1.3.9의 공식 분할본 + 거기에 없는 글자의 보충 조각(scripts/fetch-pretendard.mjs), 라이선스 OFL 1.1.
const pretendard = localFont({
  src: [{ path: '../assets/fonts/pretendard/part-91.woff2', weight: '45 920', style: 'normal' }],
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0020-0022, U+0027-002A, U+002C-003B, U+003F, U+0041-005D, U+0061-007B, U+007D, U+00A0-00A1, U+00AB, U+00AD-00AE, U+00B7, U+00BB, U+00BF, U+2013-2014, U+201C-201D, U+2122, U+AC00, U+ACE0, U+AE30, U+B2E4, U+B85C, U+B9AC, U+C0AC, U+C2A4, U+C2DC, U+C774, U+C778, U+C9C0, U+D558',
    },
  ],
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
