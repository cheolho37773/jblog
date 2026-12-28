import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  freezeColorTransitions,
  pinTheme,
  waitForFonts,
  waitForTransitions,
  type Theme,
} from '../helpers/theme';
import {
  measurePortfolioInBrowser,
  type PortfolioKind,
  type PortfolioMetrics,
  type PortfolioOutput,
  type Rgb,
} from './measure-portfolio';
import { METRICS, type Metric, type Verdict } from './portfolio-metrics';
import {
  AUTHOR_TEXT,
  EXPERIENCE_TEXT,
  HOME_TEXT,
  prepareAuthor,
  prepareExperience,
  prepareHome,
} from './prepare-portfolio';

// M4-11 규약 1~4 / UI §11 4번 A 기준 + "M1 한시 대체 비교": 포트폴리오 유래 컴포넌트(ProfileHero·TechLogoRow·ExperienceItem·AuthorInfoBox)를
// 로컬 참고 스크린샷과 비교한다. 참고 이미지(docs/ui_design/references/)는 비공개라 없으면 건너뛴다. 그래서 CI에서는 돌지 않는다.
// 방법(navbar-footer.spec.ts·content.spec.ts와 같다): 전체 페이지 캡처를 참고 이미지 폭으로 축소해 같은 픽셀 분석으로 재고 ±2px(축소 기준), 색 ±3.
// 문구는 비교 대상이 아니므로 캡처 직전에 구현 화면의 문구만 원본과 같은 글로 바꾼다(prepare-portfolio.ts). 간격·글자 높이를 같은 글자로 비교하기 위해서다.
// 산출물(축소 캡처·측정값 JSON)은 git 무시 경로 docs/ui_design/references/_compare/ 에만 저장한다.

const REFERENCES_DIR = path.resolve(process.cwd(), '../docs/ui_design/references');
const OUTPUT_DIR = path.join(REFERENCES_DIR, '_compare');
const POSITION_TOLERANCE = 2;
const COLOR_TOLERANCE = 3;
const FIXTURE_HEIGHT = 1000;

interface Target {
  name: string;
  kind: PortfolioKind;
  theme: Theme;
  route: string;
  /** 구현 캡처 폭(= 원본 프레임 폭) */
  frameWidth: number;
  file: string;
  /** 참고 이미지 폭 */
  width: number;
  prepare: (page: Page) => Promise<void>;
}

const TARGETS: Target[] = [
  {
    name: 'home-dark',
    kind: 'home',
    theme: 'dark',
    route: '/dev/home-portfolio',
    frameWidth: 1440,
    file: 'portfolio-home.png',
    width: 1079,
    prepare: (page) => page.evaluate(prepareHome, HOME_TEXT),
  },
  {
    name: 'experience-dark',
    kind: 'experience',
    theme: 'dark',
    route: '/about',
    frameWidth: 1440,
    file: 'portfolio-home.png',
    width: 1079,
    prepare: (page) => page.evaluate(prepareExperience, EXPERIENCE_TEXT),
  },
  {
    name: 'author-light',
    kind: 'author',
    theme: 'light',
    route: '/about',
    frameWidth: 1920,
    file: 'blog-author-light.png',
    width: 1147,
    prepare: (page) => page.evaluate(prepareAuthor, AUTHOR_TEXT),
  },
];

type RowVerdict = '통과' | '차이' | Verdict;
interface Row {
  area: string;
  item: string;
  ref: string;
  impl: string;
  diff: string;
  verdict: RowVerdict;
  spec?: string;
  note?: string;
}

const rgb = (color: Rgb | null | undefined) => (color ? `rgb(${color.join(',')})` : '없음');
const round = (value: number) => Math.round(value * 10) / 10;
const numberText = (value: number | null) => (value === null ? '없음' : String(round(value)));

/** 허용 오차 안이면 통과, 밖이면 onDiff(없으면 차이). fixed는 측정값과 상관없이 고정한다. */
function judge(metric: Metric, within: boolean): RowVerdict {
  if (metric.fixed) return metric.fixed;
  if (within) return '통과';
  return metric.onDiff ?? '차이';
}

function colorRow(ref: PortfolioMetrics, impl: PortfolioMetrics, metric: Metric): Row {
  const refColor = ref.colors[metric.key] ?? null;
  const implColor = impl.colors[metric.key] ?? null;
  const diff =
    refColor && implColor ? Math.max(...refColor.map((v, i) => Math.abs(v - implColor[i]!))) : null;
  return {
    area: metric.area,
    item: metric.item,
    ref: rgb(refColor),
    impl: rgb(implColor),
    diff: diff === null ? '-' : String(diff),
    verdict: judge(metric, diff !== null && diff <= COLOR_TOLERANCE),
    spec: metric.spec,
    note: metric.note,
  };
}

const FONT_RENDER_NOTE =
  '같은 글자의 폭 차이가 폰트 렌더링(자간·힌팅, UI §11 제외 항목) 범위 안이라 판정하지 않는다. 통과로 세지 않는다';

/** 같은 글자 폭 비교는 ±2px를 넘더라도 렌더링 범위 안이면 "원본 확인 불가"로 둔다(허용 오차를 늘려 통과시키지 않는다). */
function renderingRangeNote(metric: Metric, refValue: number, diff: number): string | null {
  if (metric.relTolerance === undefined) return null;
  if (Math.abs(diff) > Math.abs(refValue) * metric.relTolerance) return null;
  const percent = round((Math.abs(diff) / Math.abs(refValue)) * 100);
  return `${FONT_RENDER_NOTE} (원본 대비 ${percent}%)`;
}

function numberBase(metric: Metric, refValue: number | null, implValue: number | null): Row {
  const diff = refValue !== null && implValue !== null ? implValue - refValue : null;
  return {
    area: metric.area,
    item: metric.item,
    ref: numberText(refValue),
    impl: numberText(implValue),
    diff: diff === null ? '-' : numberText(diff),
    verdict: '차이',
    spec: metric.spec,
  };
}

function numberRow(ref: PortfolioMetrics, impl: PortfolioMetrics, metric: Metric): Row {
  const refValue = ref.numbers[metric.key] ?? null;
  const implValue = impl.numbers[metric.key] ?? null;
  const base = numberBase(metric, refValue, implValue);
  if (metric.fixed) return { ...base, verdict: metric.fixed, note: metric.note };
  if (refValue === null || implValue === null) {
    return { ...base, note: '한쪽에서 요소를 찾지 못함' };
  }
  const diff = implValue - refValue;
  if (Math.abs(diff) <= (metric.tolerance ?? POSITION_TOLERANCE)) {
    return { ...base, verdict: '통과', note: metric.note };
  }
  const renderingNote = renderingRangeNote(metric, refValue, diff);
  if (renderingNote) return { ...base, verdict: '원본 확인 불가', note: renderingNote };
  return { ...base, verdict: metric.onDiff ?? '차이', note: metric.note };
}

function rowsOf(output: PortfolioOutput, target: Target): Row[] {
  return METRICS[target.kind === 'home' ? 'home' : target.kind].map((metric) =>
    metric.mode === 'color'
      ? colorRow(output.ref, output.impl, metric)
      : numberRow(output.ref, output.impl, metric),
  );
}

/** 페이지를 열어 문구를 원본과 같게 바꾸고(필요하면 시험용 스타일을 더하고) 캡처해 측정한다. */
async function capture(page: Page, target: Target, injectedCss?: string): Promise<PortfolioOutput> {
  await pinTheme(page, target.theme);
  await freezeColorTransitions(page);
  await page.setViewportSize({ width: target.frameWidth, height: FIXTURE_HEIGHT });
  await page.goto(target.route);
  await expect(page.locator('html')).toHaveAttribute('data-theme', target.theme);
  await waitForFonts(page);
  await target.prepare(page);
  if (injectedCss) await page.addStyleTag({ content: injectedCss });
  await waitForFonts(page);
  await waitForTransitions(page);
  // 지연 로딩 이미지를 모두 불러 와 전체 페이지 캡처에 빈 칸이 없게 한다.
  await page.evaluate(() =>
    Promise.all(
      [...document.images].map((image) => {
        image.loading = 'eager';
        return image.decode().catch(() => undefined);
      }),
    ),
  );
  const shot = await page.screenshot({ fullPage: true, animations: 'disabled' });
  const reference = fs.readFileSync(path.join(REFERENCES_DIR, target.file));
  return page.evaluate(measurePortfolioInBrowser, {
    refB64: reference.toString('base64'),
    implB64: shot.toString('base64'),
    implWidth: target.frameWidth,
    targetWidth: target.width,
    kind: target.kind,
  });
}

function save(name: string, output: PortfolioOutput, rows: Row[]) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(OUTPUT_DIR, `portfolio-${name}-impl-reduced.png`),
    Buffer.from(output.implReducedB64, 'base64'),
  );
  fs.writeFileSync(
    path.join(OUTPUT_DIR, `portfolio-${name}-rows.json`),
    JSON.stringify({ ref: output.ref, impl: output.impl, rows }, null, 2),
  );
}

const hasReference = (target: Target) => fs.existsSync(path.join(REFERENCES_DIR, target.file));

for (const target of TARGETS) {
  test.describe(`A 원본 비교 ${target.frameWidth} ${target.name}`, () => {
    test.skip(!hasReference(target), `참고 이미지(${target.file})가 없어 건너뛴다`);

    test(`${target.name} 위치·크기 ±${POSITION_TOLERANCE}px, 색 ±${COLOR_TOLERANCE}`, async ({
      page,
    }) => {
      const output = await capture(page, target);
      const rows = rowsOf(output, target);
      save(target.name, output, rows);
      const counts = new Map<RowVerdict, number>();
      for (const row of rows) counts.set(row.verdict, (counts.get(row.verdict) ?? 0) + 1);
      test.info().annotations.push({
        type: '판정 집계',
        description: [...counts].map(([verdict, count]) => `${verdict} ${count}`).join(', '),
      });
      for (const row of rows) {
        expect
          .soft(
            row.verdict,
            `${row.area} ${row.item}: 원본 ${row.ref} / 구현 ${row.impl} / 차이 ${row.diff}${
              row.spec ? ` / 기획서 ${row.spec}` : ''
            } ${row.note ?? ''}`,
          )
          .not.toBe('차이');
      }
    });
  });
}

// 비교 검사 자체 확인("거부"): 화면 파일은 고치지 않고 페이지에 스타일을 주입해 간격 4px·색 1개를 바꾸면 검사가 그 변화를 잡는지 본다.
// 측정값이 변화량만큼 움직이고(축소 비율 반영), 판정이 "차이"로 바뀌어야 한다.
interface Control {
  target: string;
  name: string;
  css: string;
  key: string;
  mode: 'number' | 'color';
  /** 주입한 변화(CSS px). number일 때 측정값이 이 값 × 축소 비율만큼 움직여야 한다 */
  shift?: number;
}

const CONTROLS: Control[] = [
  {
    target: 'home-dark',
    name: '기술 로고 줄을 아래로 4px 내리면 Eyebrow ↔ 로고 간격이 따라 움직이고 "차이"가 된다',
    css: 'main ul[aria-label="기술 스택"] { margin-top: 52px !important; }',
    key: 'tech.gap.eyebrowToLogos',
    mode: 'number',
    shift: 4,
  },
  {
    target: 'home-dark',
    name: 'CTA 채움 버튼 배경색 하나를 바꾸면 색 비교가 "차이"를 잡는다',
    css: 'main a.bg-strong { background-color: rgb(236, 236, 236) !important; }',
    key: 'hero.cta.solidFill',
    mode: 'color',
  },
  {
    target: 'experience-dark',
    name: '경력 항목 간격을 4px 키우면 설명 ↔ 다음 제목 간격이 따라 움직이고 "차이"가 된다',
    css: 'ol[aria-label="경력"] { row-gap: 52px !important; }',
    key: 'exp1.gap.descToNextTitle',
    mode: 'number',
    shift: 4,
  },
  {
    target: 'author-light',
    name: '소개문 위 간격을 6px 키우면 아바타 ↔ 소개문 간격이 따라 움직이고 "차이"가 된다',
    css: '[data-testid="author-info"] p { margin-top: 6px !important; }',
    key: 'author.gap.headToBio',
    mode: 'number',
    shift: 6,
  },
  {
    target: 'author-light',
    name: '작성자 소개 박스 배경색 하나를 바꾸면 색 비교가 "차이"를 잡는다',
    css: '[data-testid="author-info"] { background-color: rgb(236, 236, 238) !important; }',
    key: 'author.box.bg',
    mode: 'color',
  },
];

for (const control of CONTROLS) {
  const target = TARGETS.find((item) => item.name === control.target)!;
  test.describe(`검사 자체 확인 ${target.name}`, () => {
    test.skip(!hasReference(target), `참고 이미지(${target.file})가 없어 건너뛴다`);

    test(control.name, async ({ page }) => {
      const plain = await capture(page, target);
      const changed = await capture(page, target, control.css);
      const metric = METRICS[target.kind].find((item) => item.key === control.key)!;
      const plainRow = rowsOf(plain, target).find((row) => row.item === metric.item)!;
      const changedRow = rowsOf(changed, target).find((row) => row.item === metric.item)!;
      expect(plainRow.verdict, `주입 전 "${metric.item}"은 통과여야 한다`).toBe('통과');
      expect(changedRow.verdict, `주입 후 "${metric.item}"은 차이여야 한다`).toBe('차이');
      if (control.mode === 'number') {
        const scale = target.width / target.frameWidth;
        const moved =
          (changed.impl.numbers[control.key] ?? NaN) - (plain.impl.numbers[control.key] ?? NaN);
        expect(Math.abs(moved - control.shift! * scale)).toBeLessThanOrEqual(1);
      }
    });
  });
}

// 구현 DOM 토큰 확인: 축소 이미지로 잴 수 없거나(가는 글자·2px 테두리) 원본과 달라 기획서 토큰을 따르는 색은,
// DOM 계산값이 의도한 토큰과 같은지 단언한다. 토큰 값은 코드에 적지 않고 토큰 CSS 변수를 꽂은 임시 요소의 계산값을 기대값으로 쓴다.
// 참고 이미지가 없어도 돈다.
async function tokenColor(page: Page, variable: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement('div');
    probe.style.cssText = `color: var(${name}); position: absolute`;
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, variable);
}

/** 토큰 CSS 변수를 배경색에 꽂은 임시 요소의 계산값 */
async function tokenBackground(page: Page, variable: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement('div');
    probe.style.cssText = `background-color: var(${name}); position: absolute`;
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  }, variable);
}

const styleOf = (
  page: Page,
  selector: string,
  property: 'color' | 'backgroundColor' | 'borderTopColor',
) =>
  page
    .locator(selector)
    .first()
    .evaluate((node, prop) => getComputedStyle(node)[prop], property);

async function openPinned(page: Page, view: { route: string; theme: Theme; width: number }) {
  const { route, theme, width } = view;
  await pinTheme(page, theme);
  await freezeColorTransitions(page);
  await page.setViewportSize({ width, height: FIXTURE_HEIGHT });
  await page.goto(route);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await waitForFonts(page);
  await waitForTransitions(page);
}

test.describe('구현 DOM 토큰 포트폴리오 Dark', () => {
  test('ProfileHero·TechLogoRow 글자·버튼·로고 색은 토큰이다', async ({ page }) => {
    await openPinned(page, { route: '/dev/home-portfolio', theme: 'dark', width: 1440 });
    const strong = await tokenColor(page, '--color-strong');
    const body = await tokenColor(page, '--color-body');
    const muted = await tokenColor(page, '--color-muted');
    expect(await styleOf(page, 'main h1', 'color')).toBe(strong);
    expect(await styleOf(page, 'main h1 + p', 'color')).toBe(body);
    expect(await styleOf(page, 'main h2:text-is("Experience with")', 'color')).toBe(body);
    expect(await styleOf(page, 'ul[aria-label="기술 스택"] svg', 'color')).toBe(muted);
    expect(await styleOf(page, 'main a.bg-strong', 'backgroundColor')).toBe(strong);
    expect(await styleOf(page, 'main a.border-2', 'borderTopColor')).toBe(strong);
    expect(await styleOf(page, 'body', 'backgroundColor')).toBe(
      await tokenBackground(page, '--color-bg'),
    );
  });

  test('ExperienceItem 제목·기간·설명 색은 토큰이다', async ({ page }) => {
    await openPinned(page, { route: '/about', theme: 'dark', width: 1440 });
    const strong = await tokenColor(page, '--color-strong');
    const muted = await tokenColor(page, '--color-muted');
    expect(await styleOf(page, 'ol[aria-label="경력"] li h3', 'color')).toBe(strong);
    expect(await styleOf(page, 'ol[aria-label="경력"] li span.shrink-0', 'color')).toBe(muted);
    expect(await styleOf(page, 'ol[aria-label="경력"] li p', 'color')).toBe(muted);
  });
});

test.describe('구현 DOM 토큰 포트폴리오 AuthorInfoBox Light', () => {
  test('AuthorInfoBox 이름·직함·소개문·배경·버튼 색은 토큰이다', async ({ page }) => {
    await openPinned(page, { route: '/about', theme: 'light', width: 1920 });
    const box = '[data-testid="author-info"]';
    expect(await styleOf(page, `${box} h1`, 'color')).toBe(
      await tokenColor(page, '--color-strong'),
    );
    expect(await styleOf(page, `${box} span.block`, 'color')).toBe(
      await tokenColor(page, '--color-muted'),
    );
    expect(await styleOf(page, `${box} p`, 'color')).toBe(await tokenColor(page, '--color-body'));
    expect(await styleOf(page, box, 'backgroundColor')).toBe(
      await tokenBackground(page, '--color-bg-subtle'),
    );
    expect(await styleOf(page, `${box} ul a`, 'backgroundColor')).toBe(
      await tokenBackground(page, '--color-icon-button-bg'),
    );
  });
});

// 규약(M4-11 ③): UI §11 "포트폴리오 컴포넌트의 의도된 차이" 표의 항목은 원본 비교에서 "의도된 차이"로 넘어간다.
// 그러면 구현이 기획서 값에서 벗어나도 원본 비교는 잡지 못하므로, 기획서 값은 여기서 직접 단언한다.
// (아바타 200·간격 40·810 폭·CTA 64는 components/home-portfolio.spec.ts, 경력 제목 20·섹션 제목 32·제목행↔설명 16은 about.spec.ts,
//  색 토큰은 위 "구현 DOM 토큰", 그라디언트 색 토큰은 components/dev-components.spec.ts가 이미 단언한다.)
const AVATAR_GRADIENT_ANGLE = '90deg';
const EYEBROW_FONT_SIZE = 20;
const EYEBROW_LETTER_SPACING_EM = 0.2;
const EXPERIENCE_LOGO_SIZE = 24;
const EXPERIENCE_LOGO_GAP = 12;
const EXPERIENCE_TITLE_OFFSET = EXPERIENCE_LOGO_SIZE + EXPERIENCE_LOGO_GAP;
const BOX_TOLERANCE = 0.5;

test.describe('의도된 차이 항목은 구현이 기획서 값을 지킨다', () => {
  test('Hero 아바타 원 그라디언트는 90deg이고 Eyebrow는 20px·자간 0.2em이다', async ({ page }) => {
    await openPinned(page, { route: '/dev/home-portfolio', theme: 'dark', width: 1440 });

    // 아바타에서 위로 올라가며 처음 만나는 그라디언트 배경이 그라디언트 원이다
    const avatarBackground = await page.locator('main h1').evaluate((h1) => {
      let node: Element | null | undefined = h1.parentElement?.querySelector('img, [role="img"]');
      while (node && node !== h1.parentElement) {
        const image = getComputedStyle(node).backgroundImage;
        if (image !== 'none') return image;
        node = node.parentElement;
      }
      return '';
    });
    expect(avatarBackground).toContain(`linear-gradient(${AVATAR_GRADIENT_ANGLE}`);

    const eyebrow = await page.locator('main h2:text-is("Experience with")').evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        fontSize: parseFloat(style.fontSize),
        letterSpacing: parseFloat(style.letterSpacing),
      };
    });
    expect(eyebrow.fontSize).toBe(EYEBROW_FONT_SIZE);
    expect(eyebrow.letterSpacing).toBeCloseTo(EYEBROW_FONT_SIZE * EYEBROW_LETTER_SPACING_EM, 1);
  });

  test('경력 항목은 로고 24 + 간격 12 = 36px 뒤에서 제목이 시작하고 목록은 810px다', async ({
    page,
  }) => {
    await openPinned(page, { route: '/about', theme: 'dark', width: 1440 });

    const measured = await page.locator('ol[aria-label="경력"]').evaluate((list, logoSize) => {
      const item = [...list.querySelectorAll('li')].find((li) => li.querySelector('img'));
      if (!item) return null;
      const logo = item.querySelector('img')!.getBoundingClientRect();
      const title = item.querySelector('h3')!.getBoundingClientRect();
      const description = item.querySelector('p')!.getBoundingClientRect();
      return {
        logoWidth: logo.width,
        logoHeight: logo.height,
        titleOffset: title.left - description.left,
        listWidth: list.getBoundingClientRect().width,
        logoSize,
      };
    }, EXPERIENCE_LOGO_SIZE);

    expect(measured, '로고가 있는 경력 항목').not.toBeNull();
    expect(Math.abs(measured!.logoWidth - EXPERIENCE_LOGO_SIZE)).toBeLessThanOrEqual(BOX_TOLERANCE);
    expect(Math.abs(measured!.logoHeight - EXPERIENCE_LOGO_SIZE)).toBeLessThanOrEqual(
      BOX_TOLERANCE,
    );
    expect(Math.abs(measured!.titleOffset - EXPERIENCE_TITLE_OFFSET)).toBeLessThanOrEqual(
      BOX_TOLERANCE,
    );
    expect(Math.abs(measured!.listWidth - 810)).toBeLessThanOrEqual(BOX_TOLERANCE);
  });
});
