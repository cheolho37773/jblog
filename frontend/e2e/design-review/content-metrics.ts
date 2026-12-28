// M2-11: 카드·본문 비교 항목 표. measure-content.ts가 돌려주는 값의 키마다 이름과 판정 방식을 정한다.
// override는 측정값과 상관없이 판정을 고정한다. 데이터 차이·의도된 차이·원본 확인 불가에만 쓰고, 이유를 note에 적는다(규약 3·4·9).

export type Verdict = '데이터 차이' | '의도된 차이' | '원본 확인 불가';
export type Theme = 'light' | 'dark';
export type Kind = 'home' | 'listing' | 'post';

export interface Metric {
  key: string;
  area: string;
  item: string;
  mode: 'number' | 'color';
  tolerance?: number;
  /** 판정을 고정한다. 테마별로 다르게 둘 수 있다. */
  override?: Verdict | Partial<Record<'light' | 'dark', Verdict>>;
  note?: string;
}

const RADIUS_NOTE =
  '축소한 사진 모서리로는 반지름을 잴 수 없다(같은 방법으로도 원본이 ±4px 흔들림). 구현 값은 DOM으로 확인: UI §3 radius 12(카드·이미지)·6(썸네일)';
const AVATAR_NOTE =
  '원본은 작성자 아바타가 있는 줄이라 줄 높이가 다르다. 아바타·이름 대신 날짜+읽는 시간(M2-06, UI §5.3)은 의도된 차이';
const BORDER_NOTE =
  '테두리는 1px라 축소 이미지에서 이웃 픽셀과 섞여 원래 색을 잴 수 없다. 구현 값은 DOM 계산값이 --color-border 토큰과 같은지 단언한다(content.spec.ts "구현 DOM 토큰")';
const BODY_COLOR_NOTE =
  '본문 글자는 획이 가늘어 축소하면 배경과 섞여 가장 진한 픽셀도 토큰 색과 어긋난다. 구현 값은 DOM 계산값이 --color-body 토큰과 같은지 단언한다(content.spec.ts "구현 DOM 토큰")';
const ACCENT_NOTE = '강조색 채운 배경 #4B6BFB→#4361EE는 UI §11 의도된 차이 목록';

const n = (key: string, area: string, item: string): Metric => ({
  key,
  area,
  item,
  mode: 'number',
});
const c = (key: string, area: string, item: string): Metric => ({
  key,
  area,
  item,
  mode: 'color',
});
/** 판정을 고정하는 항목(override·note)을 덧붙인다. */
const withExtra = (metric: Metric, extra: Partial<Metric>): Metric => ({ ...metric, ...extra });

/** 3열 카드 격자(Home Latest, /blog 격자)는 같은 컴포넌트라 같은 항목 목록을 쓴다. */
const gridMetrics = (tag: string, area: string): Metric[] => [
  n(`${tag}.card1.w`, area, '카드 1 폭'),
  n(`${tag}.card3.w`, area, '카드 3 폭'),
  n(`${tag}.cardPitch`, area, '카드 간격(카드 1 왼쪽 → 카드 2 왼쪽, = 폭 + gap)'),
  n(`${tag}.rowGap`, area, '카드 아래 → 다음 줄 카드 위 간격'),
  n(`${tag}.image.offsetX`, area, '이미지 왼쪽 안쪽 여백'),
  n(`${tag}.image.offsetRight`, area, '이미지 오른쪽 안쪽 여백'),
  n(`${tag}.image.offsetY`, area, '이미지 위쪽 안쪽 여백'),
  n(`${tag}.image.w`, area, '이미지 폭'),
  n(`${tag}.image.h`, area, '이미지 높이'),
  withExtra(n(`${tag}.image.radius`, area, '이미지 radius 추정'), {
    override: '원본 확인 불가',
    note: RADIUS_NOTE,
  }),
  n(`${tag}.badge.offsetX`, area, '배지 왼쪽 위치(카드 기준)'),
  n(`${tag}.badge.offsetY`, area, '이미지 아래 → 배지 위 간격'),
  n(`${tag}.badge.h`, area, '배지 높이'),
  n(`${tag}.title.offsetX`, area, '제목 왼쪽 위치(카드 기준)'),
  n(`${tag}.title.gapFromBadge`, area, '배지 아래 → 제목 첫 줄 위 간격'),
  n(`${tag}.meta.offsetX`, area, '메타 줄 왼쪽 위치(카드 기준)'),
  withExtra(n(`${tag}.meta.centerFromBottom`, area, '메타 줄 가운데 → 카드 아래 끝'), {
    override: '의도된 차이',
    note: `${AVATAR_NOTE}. 원본은 36px 아바타 줄(가운데가 위쪽으로 6px 더 올라감)이라 구현보다 약 6px 크다(축소 ±1 흔들림 포함). 구현의 실제 값 37px(border 1 + padding 16 + 내용 padding 8 + 줄 높이 24의 절반 12, UI §5.4)은 content.spec.ts "구현 DOM 간격"이 단언한다`,
  }),
  c(`${tag}.cardBg`, area, '카드 배경색'),
  withExtra(c(`${tag}.cardBorder`, area, '카드 테두리색'), {
    override: '원본 확인 불가',
    note: BORDER_NOTE,
  }),
  c(`${tag}.badgeBg`, area, '배지(soft) 배경색'),
  c(`${tag}.titleColor`, area, '제목 글자색(가장 진한 픽셀)'),
];

export const METRICS: Record<Kind, Metric[]> = {
  home: [
    n('hero.w', 'FeaturedHero', '이미지 폭'),
    n('hero.h', 'FeaturedHero', '이미지 높이'),
    n('hero.center', 'FeaturedHero', '이미지 가운데 x(화면 중앙 기준)'),
    withExtra(n('hero.radius', 'FeaturedHero', '이미지 radius 추정'), {
      override: '원본 확인 불가',
      note: RADIUS_NOTE,
    }),
    n('heroCard.offsetX', 'FeaturedHero', '카드 왼쪽 위치(이미지 기준)'),
    n('heroCard.w', 'FeaturedHero', '카드 폭'),
    n('heroCard.offsetY', 'FeaturedHero', '카드 위쪽 위치(이미지 기준)'),
    withExtra(n('heroCard.radius', 'FeaturedHero', '카드 radius 추정'), {
      override: '원본 확인 불가',
      note: RADIUS_NOTE,
    }),
    n('heroCard.badge.offsetX', 'FeaturedHero', '배지 왼쪽 안쪽 여백'),
    n('heroCard.badge.offsetY', 'FeaturedHero', '배지 위쪽 안쪽 여백'),
    n('heroCard.badge.h', 'FeaturedHero', '배지 높이'),
    n('heroCard.title.offsetX', 'FeaturedHero', '제목 왼쪽 위치(카드 기준)'),
    n('heroCard.title.gapFromBadge', 'FeaturedHero', '배지 아래 → 제목 첫 줄 위 간격'),
    n('heroCard.meta.offsetX', 'FeaturedHero', '메타 줄 왼쪽 위치(카드 기준)'),
    withExtra(
      n('heroCard.meta.centerFromBottom', 'FeaturedHero', '메타 줄 가운데 → 카드 아래 끝'),
      {
        override: '의도된 차이',
        note: AVATAR_NOTE,
      },
    ),
    c('heroCard.bg', 'FeaturedHero', '카드 배경색'),
    withExtra(c('heroCard.border', 'FeaturedHero', '카드 테두리색'), {
      override: '원본 확인 불가',
      note: `${BORDER_NOTE}. 카드는 이미지 위에 떠 있어 바깥 색이 사진·그림자와 섞인다(측정 안 함)`,
    }),
    c('heroCard.titleColor', 'FeaturedHero', '제목 글자색(가장 진한 픽셀)'),
    withExtra(c('heroCard.badgeBg', 'FeaturedHero', '배지 배경색'), {
      override: '의도된 차이',
      note: ACCENT_NOTE,
    }),
    n('latest.heading.x0', 'Latest', '"Latest Post" 제목 왼쪽 위치'),
    n('latest.gapFromHeading', 'Latest', '제목 아래 → 첫 카드 위 간격'),
    ...gridMetrics('latest', 'Latest 카드'),
    n('viewAll.w', 'Latest', 'View All Post 버튼 폭'),
    n('viewAll.h', 'Latest', 'View All Post 버튼 높이'),
    n('viewAll.gapFromGrid', 'Latest', '마지막 줄 카드 아래 → 버튼 위 간격'),
    n('viewAll.centerX', 'Latest', '버튼 가운데 x(화면 중앙 기준)'),
  ],
  listing: [
    n('overlay.w', 'Overlay', '이미지 폭'),
    n('overlay.h', 'Overlay', '이미지 높이'),
    n('overlay.center', 'Overlay', '이미지 가운데 x(화면 중앙 기준)'),
    withExtra(n('overlay.radius', 'Overlay', 'radius 추정'), {
      override: '원본 확인 불가',
      note: RADIUS_NOTE,
    }),
    n('overlay.badge.offsetX', 'Overlay', '배지 왼쪽 위치'),
    withExtra(n('overlay.badge.bottomFromBottom', 'Overlay', '배지 아래 → 이미지 아래 끝'), {
      override: '데이터 차이',
      note: '원본 제목은 2줄, 구현 픽스처는 1줄이라 배지에서 아래 끝까지 길이가 다르다(제목 줄 수 = 데이터, 규약 3). 메타 줄·제목 간격은 따로 비교한다',
    }),
    n('overlay.badge.h', 'Overlay', '배지 높이'),
    n('overlay.title.offsetX', 'Overlay', '제목 왼쪽 위치'),
    n('overlay.title.gapFromBadge', 'Overlay', '배지 아래 → 제목 첫 줄 위 간격'),
    n('overlay.meta.offsetX', 'Overlay', '메타 줄 왼쪽 위치'),
    withExtra(c('overlay.badgeBg', 'Overlay', '배지 배경색'), {
      override: '의도된 차이',
      note: ACCENT_NOTE,
    }),
    withExtra(n('overlay.meta.centerFromBottom', 'Overlay', '메타 줄 가운데 → 이미지 아래 끝'), {
      override: '의도된 차이',
      note: AVATAR_NOTE,
    }),
    n('grid.gapFromOverlay', 'Overlay', '이미지 아래 → 첫 줄 카드 위 간격'),
    ...gridMetrics('grid', '격자 카드'),
    n('loadMore.w', '격자', 'Load More 버튼 폭'),
    n('loadMore.h', '격자', 'Load More 버튼 높이'),
    n('loadMore.gapFromGrid', '격자', '마지막 줄 카드 아래 → 버튼 위 간격'),
    n('loadMore.centerX', '격자', '버튼 가운데 x(화면 중앙 기준)'),
  ],
  post: [
    n('cover.w', 'Article', '커버 폭'),
    n('cover.h', 'Article', '커버 높이'),
    withExtra(n('cover.radius', 'Article', '커버 radius 추정'), {
      override: '원본 확인 불가',
      note: RADIUS_NOTE,
    }),
    n('column.center', 'Article', '본문 열 가운데 x(화면 중앙 기준)'),
    n('badge.x0', 'Article', '배지 왼쪽(열 기준)'),
    n('badge.h', 'Article', '배지 높이'),
    withExtra(c('badge.bg', 'Article', '배지 배경색'), {
      override: '의도된 차이',
      note: ACCENT_NOTE,
    }),
    n('h1.x0', 'Article', 'h1 왼쪽(열 기준)'),
    n('h1.gapFromBadge', 'Article', '배지 아래 → h1 첫 줄 위 간격'),
    c('h1.color', 'Article', 'h1 글자색(가장 진한 픽셀)'),
    n('meta.x0', 'Article', 'AuthorMeta 왼쪽(열 기준)'),
    withExtra(n('meta.gapFromH1', 'Article', 'h1 마지막 줄 아래 → 메타 줄 위'), {
      override: '데이터 차이',
      note: '원본 h1 마지막 줄 Changing의 g 내려긋기(descender)가 한글 제목에는 없다. DOM 간격은 UI §7.3과 같다',
    }),
    n('meta.centerToCover', 'Article', '메타 줄 가운데 → 커버 위'),
    n('body.firstLine.gapFromCover', 'Article', '커버 아래 → 본문 첫 줄 위'),
    n('body.x0', 'Article', '본문 왼쪽(열 기준)'),
    withExtra(c('body.p.color', 'Article', '본문 p 글자색(가장 진한 픽셀)'), {
      override: '원본 확인 불가',
      note: BODY_COLOR_NOTE,
    }),
    n('body.linePitch', 'Article', '본문 p 줄 간격(줄 위 → 다음 줄 위)'),
    n('body.paragraphPitch', 'Article', '본문 문단 간격(문단 첫 줄 사이)'),
    n('h2.x0', 'Article', 'h2 왼쪽(열 기준)'),
    n('h2.gapFromPrev', 'Article', '이전 줄 아래 → h2 위 간격'),
    withExtra(n('h2.gapToNext', 'Article', 'h2 아래 → 다음 줄 위 간격'), {
      override: '데이터 차이',
      note: '글자 종류(영문 h2 ↔ 한글 h2, 영문 serif ↔ Noto Serif KR 첫 줄) 잉크 높이 차이. 구현 DOM은 h2와 본문 gap 16(UI §7.3)과 같다',
    }),
    c('h2.color', 'Article', 'h2 글자색(가장 진한 픽셀)'),
    n('quote.w', 'Quote', '인용문 상자 폭'),
    n('quote.h', 'Quote', '인용문 상자 높이'),
    n('quote.offsetX', 'Quote', '인용문 왼쪽(열 기준)'),
    withExtra(n('quote.radius', 'Quote', '인용문 radius 추정'), {
      override: '원본 확인 불가',
      note: RADIUS_NOTE,
    }),
    n('quote.gapFromPrev', 'Quote', '이전 줄 아래 → 인용문 위 간격'),
    n('quote.gapToNext', 'Quote', '인용문 아래 → 다음 요소 위 간격'),
    n('quote.text.offsetX', 'Quote', '인용 글자 왼쪽 안쪽 여백'),
    n('quote.text.offsetY', 'Quote', '인용 글자 위쪽 안쪽 여백'),
    c('quote.bg', 'Quote', '인용문 배경색'),
    n('bodyImage.w', 'Article', '본문 이미지 폭'),
    withExtra(n('bodyImage.h', 'Article', '본문 이미지 높이'), {
      override: '데이터 차이',
      note: '본문 이미지 높이는 이미지 원본 비율을 따른다. 픽스처 이미지와 원본 사진의 비율이 다르다(폭은 같다)',
    }),
    n('bodyImage.offsetX', 'Article', '본문 이미지 왼쪽(열 기준)'),
    withExtra(n('bodyImage.radius', 'Article', '본문 이미지 radius 추정'), {
      override: '원본 확인 불가',
      note: RADIUS_NOTE,
    }),
    n('bodyImage.gapFromPrev', 'Article', '이전 요소 아래 → 본문 이미지 위 간격'),
  ],
};
