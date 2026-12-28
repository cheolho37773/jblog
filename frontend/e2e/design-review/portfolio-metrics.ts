// M4-11 규약 2·3: 포트폴리오 A 대상 비교 항목 표. measure-portfolio.ts가 돌려주는 값의 키마다 이름과 판정 방식을 정한다.
// 판정(규약 3): 허용 오차 안이면 "통과". 밖이면 기본 "차이"(= 수정 대상, 검사가 실패한다).
// onDiff는 허용 오차를 벗어났을 때만 쓰는 판정이고, 근거를 note에 적는다.
//   - 의도된 차이: UI 기획서 §6·§7·§11에 적힌 근거가 있을 때만. 포트폴리오 유래 항목은 §11 "포트폴리오 컴포넌트의 의도된 차이" 표(2026-12-28 G2)가 근거다.
//     이 판정은 원본과 다른 값을 허용하므로, 구현이 기획서 값을 지키는지는 portfolio.spec.ts 끝의 "기획서 값을 지킨다"와
//     components/home-portfolio.spec.ts·about.spec.ts의 기존 단언이 따로 잡는다.
// fixed는 측정값과 상관없이 고정하는 "원본 확인 불가"다(이유 필수).

export type Verdict = '의도된 차이' | '원본 확인 불가';
export type PortfolioKey = 'home' | 'experience' | 'author';

export interface Metric {
  key: string;
  area: string;
  item: string;
  mode: 'number' | 'color';
  /** 위치·크기 허용 오차(축소 픽셀). 기본 2 */
  tolerance?: number;
  /** 같은 글자 폭 비교용: ±2px를 넘어도 원본 값의 이 비율 안이면 폰트 렌더링 차이로 보고 "원본 확인 불가"로 둔다(통과로 세지 않는다. UI §11 "폰트 렌더링 차이는 제외") */
  relTolerance?: number;
  onDiff?: Verdict;
  fixed?: Verdict;
  /** 기획서에 적힌 값(의도된 차이일 때 보고용) */
  spec?: string;
  note?: string;
}

// 표를 한 줄씩 읽게 하려고 key·영역·이름·추가 정보를 한 번에 받는다(표 입력용 도우미라 매개변수 4개를 허용한다)
// eslint-disable-next-line max-params
const n = (key: string, area: string, item: string, extra: Partial<Metric> = {}): Metric => ({
  key,
  area,
  item,
  mode: 'number',
  ...extra,
});
// eslint-disable-next-line max-params
const c = (key: string, area: string, item: string, extra: Partial<Metric> = {}): Metric => ({
  key,
  area,
  item,
  mode: 'color',
  ...extra,
});

const FONT_RENDER = 0.05; // 같은 글자 폭: 폰트 렌더링(자간·힌팅) 차이 허용 5%
const CENTER_NOTE =
  '원본은 가운데 정렬이 아니라 한쪽으로 치우쳐 있다(Figma 레이아웃). 구현은 가운데 정렬(§11 의도된 차이 표 "가로 위치")';
const BG_NOTE =
  '원본 배경 #161513(§3.2 "Background Color")은 "사용 안 함 → --color-bg"로 적혀 있다. 구현은 토큰 --color-bg(Dark #181A2A)';
const TEXT_COLOR_NOTE_BODY =
  '원본 #C5C5C5(§3.2 "Secondary Text")는 "사용 안 함 → --color-text-body"로 적혀 있다. 구현은 토큰(Dark #BABABF)';
const TEXT_COLOR_NOTE_MUTED =
  '원본 #8491A0(§3.2 "Light Grey")는 "사용 안 함 → --color-text-muted"로 적혀 있다. 구현은 토큰(Dark #97989F)';

const HERO = 'ProfileHero';
const TECH = 'TechLogoRow';
const EXP_HEAD = 'Experience 섹션 제목(참고)';
const EXP = 'ExperienceItem';
const AUTHOR = 'AuthorInfoBox';

const experienceItem = (index: number): Metric[] => {
  const k = `exp${index}`;
  const label = `항목 ${index}`;
  return [
    n(`${k}.title.offsetX`, EXP, `${label} 제목 왼쪽 위치(설명 왼쪽 기준, 로고+간격)`, {
      onDiff: '의도된 차이',
      spec: '로고 24 + gap 12 = 36px (§6.4)',
      note: '원본은 약 51px(축소 37~40). 원본 로고 글자(ink)는 22~25(축소)라 로고 칸이 24보다 크다',
    }),
    n(`${k}.title.w`, EXP, `${label} 제목 글자 폭(같은 글자)`, {
      relTolerance: FONT_RENDER,
      onDiff: '의도된 차이',
      spec: 'Title/exp Poppins 600 20/28 (§3.5, "추정")',
      note: '같은 글자인데 원본이 약 9% 넓다 → 원본 글자 크기가 약 22px로 보인다',
    }),
    n(`${k}.title.h`, EXP, `${label} 제목 글자 높이(같은 글자)`),
    n(`${k}.gap.titleToDesc`, EXP, `${label} 제목 아래 → 설명 첫 줄 위`, {
      onDiff: '의도된 차이',
      spec: '제목행 ↔ 설명 gap 16px (§6.4)',
      note: '원본이 약 5~6px 크다(축소 20~21 대 16)',
    }),
    n(`${k}.desc.lines`, EXP, `${label} 설명 줄 수(원본과 같은 줄바꿈으로 넣음)`, { tolerance: 0 }),
    n(`${k}.desc.pitch`, EXP, `${label} 설명 줄 간격(Body/exp 14/22)`),
    n(`${k}.desc.maxW`, EXP, `${label} 설명 가장 긴 줄 폭(같은 글자)`, {
      relTolerance: FONT_RENDER,
    }),
    n(`${k}.period.w`, EXP, `${label} 기간 글자 폭(같은 글자)`, { relTolerance: FONT_RENDER }),
    n(`${k}.period.h`, EXP, `${label} 기간 글자 높이(같은 글자)`),
    n(`${k}.period.centerYOffset`, EXP, `${label} 기간 세로 가운데 − 제목 가운데`),
    n(`${k}.list.left`, EXP, `${label} 목록 왼쪽 끝(설명 왼쪽 위치)`, {
      onDiff: '의도된 차이',
      spec: '섹션·리스트 810px 가운데 (§6, §6.4)',
      note: '원본 목록이 구현보다 안쪽(약 2~3 축소 픽셀)이고 오른쪽도 더 안쪽이라 폭이 약 800px다',
    }),
    n(`${k}.list.width`, EXP, `${label} 목록 폭(설명 왼쪽 → 기간 오른쪽 끝)`, {
      onDiff: '의도된 차이',
      spec: '리스트 810px (§6.4)',
      note: '원본 측정 약 800px(축소 597~599). 구현은 810px(축소 607)',
    }),
    ...(index < 3
      ? [n(`${k}.gap.descToNextTitle`, EXP, `${label} 설명 아래 → 다음 항목 제목 위(항목 간격 48)`)]
      : []),
  ];
};

export const METRICS: Record<PortfolioKey, Metric[]> = {
  home: [
    n('hero.avatar.w', HERO, '아바타 가로 지름', {
      onDiff: '의도된 차이',
      spec: '원 ≈200px: 그라디언트 원 200 + 아바타 184 (§6.1)',
      note: '원본 보이는 원 지름 약 213px(축소 160~161)',
    }),
    n('hero.avatar.h', HERO, '아바타 세로 지름', {
      onDiff: '의도된 차이',
      spec: '원 ≈200px (§6.1)',
      note: '원본 약 213px(축소 160)',
    }),
    n('hero.avatar.ring', HERO, '그라디언트 원 두께·방향', {
      fixed: '원본 확인 불가',
      spec: '그라디언트 원 200 안에 아바타 184 → 8px 테두리, --gradient-primary 90deg (§6.1, §3.4)',
      note: '원본 아바타 이미지(투명 배경 일러스트)가 그라디언트 원 위에 겹쳐 원 두께를 읽을 수 없다. 보이는 부분은 대각선(약 135°) 그라디언트로 보여 기획서의 90deg와 다를 수 있다. §11 의도된 차이 표가 "90deg 유지"로 정했고, 구현의 90deg는 portfolio.spec.ts 끝의 "기획서 값을 지킨다"가 단언한다',
    }),
    n('hero.avatar.centerOffset', HERO, '아바타 가운데 − 섹션 가운데', {
      onDiff: '의도된 차이',
      note: CENTER_NOTE + ' (원본 아바타가 약 6px 왼쪽)',
    }),
    n('hero.gap.avatarToHeadline', HERO, '아바타 아래 → 헤드라인 첫 줄 위(같은 글자)', {
      onDiff: '의도된 차이',
      spec: '아바타 아래 ~41px, 아바타 원 200px 기준 (§6.1)',
      note: '원본 원이 더 크고(213) 간격도 크다(약 52px). 구현은 원 200 + 간격 40',
    }),
    n('hero.headline.line1.h', HERO, '헤드라인 1줄 글자 높이(같은 글자)'),
    n('hero.headline.line1.w', HERO, '헤드라인 1줄 글자 폭(같은 글자)', {
      relTolerance: FONT_RENDER,
    }),
    n('hero.headline.line2.w', HERO, '헤드라인 2줄 글자 폭(같은 글자)', {
      relTolerance: FONT_RENDER,
    }),
    n('hero.headline.pitch', HERO, '헤드라인 줄 간격(1줄 아래 → 2줄 아래, 기준선)'),
    n('hero.headline.center1', HERO, '헤드라인 1줄 가운데 − 섹션 가운데'),
    n('hero.headline.center2', HERO, '헤드라인 2줄 가운데 − 섹션 가운데'),
    n('hero.gap.headlineToIntro', HERO, '헤드라인 아래 → 소개문 첫 줄 위(같은 글자)'),
    n('hero.intro.lines', HERO, '소개문 줄 수(원본과 같은 줄바꿈으로 넣음)', { tolerance: 0 }),
    n('hero.intro.pitch', HERO, '소개문 줄 간격(Body/intro 18/27)'),
    n('hero.intro.maxW', HERO, '소개문 가장 긴 줄 폭(같은 글자)', { relTolerance: FONT_RENDER }),
    n('hero.intro.center', HERO, '소개문 가운데 − 섹션 가운데'),
    n('hero.gap.introToButtons', HERO, '소개문 아래 → CTA 버튼 위'),
    n('hero.cta.h', HERO, 'CTA 버튼 높이', {
      spec: '버튼 모양·크기는 원본 그대로, 417×64 (§6.1)',
      note: '원본 약 64~65px. Hero CTA만 64px(h-16)로 맞췄다(2026-12-28 G2). 다른 화면의 pill 버튼은 52px 그대로',
    }),
    n('hero.cta.solid.h', HERO, 'CTA 채움 버튼 높이', { spec: '64px (§6.1)' }),
    n('hero.cta.gap', HERO, 'CTA 두 버튼 사이 간격(gap 16)'),
    n('hero.cta.center', HERO, 'CTA 두 버튼 묶음 가운데 − 섹션 가운데', {
      onDiff: '의도된 차이',
      note: CENTER_NOTE + ' (원본 묶음이 약 14px 왼쪽)',
    }),
    c('hero.cta.solidFill', HERO, 'CTA 채움 버튼 배경색'),
    c('hero.cta.outlineBorder', HERO, 'CTA 외곽선 버튼 테두리색', {
      fixed: '원본 확인 불가',
      note: '테두리 2px는 축소하면 한두 픽셀로 번져 원래 색을 잴 수 없다(같은 방법으로 원본 226, 구현 241)',
    }),
    c('hero.headline.color', HERO, '헤드라인 글자색'),
    c('hero.headline.gradientStart', HERO, '강조 단어(about it!) 그라디언트 왼쪽 끝 색'),
    c('hero.headline.gradientEnd', HERO, '강조 단어 그라디언트 오른쪽 끝 색', {
      onDiff: '의도된 차이',
      spec: '--gradient-primary 90deg #FF8660 → #B348D8 ("추정", §3.4)',
      note: '원본 끝 색이 더 파랗다(약 #9B34FE). §11 의도된 차이 표(#B348D8 유지). 토큰 색은 components/dev-components.spec.ts가 단언한다',
    }),
    c('hero.intro.color', HERO, '소개문 글자색(가장 진한 픽셀)', {
      onDiff: '의도된 차이',
      note: TEXT_COLOR_NOTE_BODY,
    }),
    c('page.bg', HERO, '페이지 배경색', { onDiff: '의도된 차이', note: BG_NOTE }),

    n('tech.gap.buttonsToEyebrow', TECH, 'CTA 아래 → Eyebrow 위(보조 링크를 감춘 상태)', {
      note: '구현의 Hero 보조 링크(§6.1 추가 요소)는 원본에 없어 감추고 잰다',
    }),
    n('tech.eyebrow.w', TECH, 'Eyebrow(EXPERIENCE WITH) 폭(같은 글자)', {
      relTolerance: FONT_RENDER,
      onDiff: '의도된 차이',
      spec: 'Label/eyebrow 20/30, letter-spacing 0.2em, 원본 레이어 208×30 (§3.5)',
      note: '원본 폭 약 206px(축소 154) = 기획서 레이어 208과 같다. 구현은 0.2em을 적용해 약 224px(축소 168). 기획서의 자간 0.2em과 레이어 폭 208이 서로 맞지 않는다',
    }),
    n('tech.eyebrow.h', TECH, 'Eyebrow 글자 높이'),
    n('tech.eyebrow.center', TECH, 'Eyebrow 가운데 − 섹션 가운데', {
      onDiff: '의도된 차이',
      note: CENTER_NOTE + ' (원본이 약 6px 왼쪽, 자간 끝 여백 영향 포함 가능)',
    }),
    c('tech.eyebrow.color', TECH, 'Eyebrow 글자색(가장 진한 픽셀)', {
      onDiff: '의도된 차이',
      note: TEXT_COLOR_NOTE_BODY,
    }),
    n(
      'tech.gap.eyebrowToLogos',
      TECH,
      'Eyebrow 가운데 → 로고 줄 가운데(= 간격 48 + 글자·로고 높이)',
    ),
    n('tech.logos.count', TECH, '로고 개수', { tolerance: 0 }),
    n('tech.logos.h', TECH, '로고 줄 높이(로고 42)'),
    n('tech.logos.pitch', TECH, '로고 사이 간격(가운데 → 가운데 평균, gap 60 + 42)'),
    n('tech.logos.center', TECH, '로고 줄 가운데 − 섹션 가운데'),
    c('tech.logo.color', TECH, '첫 로고(사각형 JS·TS) 채움 색', {
      onDiff: '의도된 차이',
      spec: '단색 SVG currentColor = --color-text-muted (§6.2)',
      note: '원본 로고가 훨씬 밝은 회색(약 #DBDBDA). 구현은 muted(Dark #97989F)',
    }),
  ],
  experience: [
    n('exp.items.count', EXP, '비교한 항목 수', { tolerance: 0 }),
    n('exp.heading.w', EXP_HEAD, 'EXPERIENCE 제목 폭(같은 글자)', {
      relTolerance: FONT_RENDER,
      onDiff: '의도된 차이',
      spec: 'Display/section Poppins 700 32/36 ("추정": 원본 레이어 높이 36, §3.5)',
      note: '원본 폭이 약 11% 넓다 → 원본 글자 크기가 약 36px로 보인다',
    }),
    n('exp.heading.h', EXP_HEAD, 'EXPERIENCE 제목 글자 높이', {
      onDiff: '의도된 차이',
      spec: '32/36 (§3.5)',
      note: '폭과 같은 원인(원본 글자가 큼)',
    }),
    n('exp.heading.center', EXP_HEAD, 'EXPERIENCE 제목 가운데 − 섹션 가운데'),
    n('exp.gap.headingToFirstTitle', EXP_HEAD, '제목 아래 → 첫 항목 제목 위(gap ≈56)'),
    n('exp.logo.size', EXP, '회사 로고 크기(24)', {
      fixed: '원본 확인 불가',
      spec: '로고 24px (§6.4)',
      note: '원본 로고 이미지(Google·Apple·Meta)와 구현 대체 이미지의 모양이 달라 보이는 부분(ink) 크기로는 로고 칸 크기를 알 수 없다. 원본 로고 ink는 22~25(축소)로 24px(축소 18)보다 크다. 제목 왼쪽 위치 항목 참고',
    }),
    ...experienceItem(1),
    ...experienceItem(2),
    ...experienceItem(3),
    c('exp.title.color', EXP, '항목 제목 글자색'),
    c('exp.period.color', EXP, '기간 글자색(가장 진한 픽셀)', {
      onDiff: '의도된 차이',
      note: TEXT_COLOR_NOTE_MUTED,
    }),
    c('exp.desc.color', EXP, '설명 글자색(가장 진한 픽셀)', {
      onDiff: '의도된 차이',
      note: TEXT_COLOR_NOTE_MUTED,
    }),
    c('page.bg', EXP, '페이지 배경색', { onDiff: '의도된 차이', note: BG_NOTE }),
  ],
  author: [
    n('author.box.x0', AUTHOR, '박스 왼쪽 위치'),
    n('author.box.w', AUTHOR, '박스 폭(1216)'),
    n('author.box.h', AUTHOR, '박스 높이(같은 글자로 넣은 소개문 4줄 + 버튼 4개 기준)'),
    n('author.box.centerOffset', AUTHOR, '박스 가운데 − 페이지 가운데'),
    n('author.box.y0', AUTHOR, '박스 위 위치(Navbar 아래 간격)', {
      onDiff: '의도된 차이',
      note: 'UI §7.5 배치(2026-12-26 M4-07a): Navbar 아래 32px. 원본 블로그 Home은 24px라 구현이 약 8px 낮다',
    }),
    n('author.box.radius', AUTHOR, '박스 radius(12)', {
      fixed: '원본 확인 불가',
      spec: 'radius 12 (§6.6, §3.6)',
      note: '축소한 사진 모서리로는 반지름을 잴 수 없다(M2-11과 같은 이유). 구현 값은 규칙 준수·DOM 검사가 확인한다',
    }),
    n('author.avatar.d', AUTHOR, '아바타 지름(64)'),
    n('author.avatar.offsetTop', AUTHOR, '박스 위 → 아바타 위(padding 48)'),
    n('author.avatar.textGap', AUTHOR, '아바타 → 이름 글자 왼쪽(gap 16)'),
    n('author.headRow.center', AUTHOR, '아바타+이름 묶음 가운데 − 박스 가운데'),
    n('author.name.h', AUTHOR, '이름 글자 높이(같은 글자)'),
    n('author.gap.nameToTitle', AUTHOR, '이름 아래 → 직함 위'),
    n('author.textBlock.centerYOffset', AUTHOR, '이름+직함 세로 가운데 − 아바타 가운데'),
    n('author.gap.headToBio', AUTHOR, '아바타 아래 → 소개문 첫 줄 위(gap 24)'),
    n('author.bio.lines', AUTHOR, '소개문 줄 수(원본과 같은 줄바꿈으로 넣음)', { tolerance: 0 }),
    n('author.bio.pitch', AUTHOR, '소개문 줄 간격(b3 18/26)'),
    n('author.bio.center', AUTHOR, '소개문 가운데 − 박스 가운데'),
    n('author.social.count', AUTHOR, '소셜 버튼 개수(원본과 같게 4개만 남김)', { tolerance: 0 }),
    n('author.social.btn.w', AUTHOR, '소셜 버튼 폭(32)'),
    n('author.social.btn.h', AUTHOR, '소셜 버튼 높이(32)'),
    n('author.social.gap', AUTHOR, '소셜 버튼 사이 간격(gap 8)'),
    n('author.social.center', AUTHOR, '소셜 버튼 묶음 가운데 − 박스 가운데'),
    n('author.gap.bioToSocial', AUTHOR, '소개문 아래 → 소셜 버튼 위(gap 24)'),
    n('author.gap.socialToBottom', AUTHOR, '소셜 버튼 아래 → 박스 아래(padding 48)'),
    c('author.box.bg', AUTHOR, '박스 배경색'),
    c('author.name.color', AUTHOR, '이름 글자색(가장 진한 픽셀)'),
    c('author.social.btn.bg', AUTHOR, '소셜 버튼 배경색'),
    c('author.title.color', AUTHOR, '직함 글자색(#696A75)', {
      fixed: '원본 확인 불가',
      note: '14px 가는 글자라 원본 이미지의 가장 진한 픽셀이 글자색까지 닿지 않는다(원본 131, 구현 106 = 토큰 #696A75 근처). 구현 값은 DOM 계산값이 토큰과 같은지 단언한다(portfolio.spec.ts "구현 DOM 토큰")',
    }),
    c('author.bio.color', AUTHOR, '소개문 글자색(가장 진한 픽셀, --color-text-body)'),
  ],
};
