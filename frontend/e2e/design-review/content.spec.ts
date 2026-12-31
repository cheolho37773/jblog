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
import { DESIGN_ARTICLE_SLUG } from '../fixtures/server';
import {
  measureContentInBrowser,
  type ContentOutput,
  type Kind,
  type Rgb,
} from './measure-content';
import { METRICS, type Metric, type Verdict } from './content-metrics';

// M2-11 규약 1~4 / UI §11 "M1 한시 대체 비교" (A 기준): 카드·본문을 로컬 참고 스크린샷과 비교한다.
// 참고 이미지(docs/ui_design/references/)는 비공개라 없으면 건너뛴다. 그래서 CI에서는 돌지 않는다.
// 방법(navbar-footer.spec.ts와 같다): 1920 전체 페이지 캡처를 참고 이미지 폭으로 축소 -> 양쪽을 같은 픽셀 분석으로 재고 ±2px(축소 기준), 색 ±3.
// 영역 좌표 찾기: 좌표를 하드코딩하지 않는다. 측정 함수가 배경과 다른 면·테두리 줄·잉크 줄을 찾아 상자를 얻고,
// 모든 값은 그 상자 기준 오프셋·크기로 비교한다(글 제목 줄 수가 달라도 위쪽 간격은 비교된다).
// 산출물(축소 캡처·측정값 JSON)은 git 무시 경로 docs/ui_design/references/_compare/ 에만 저장한다.

const REFERENCES_DIR = path.resolve(process.cwd(), '../docs/ui_design/references');
const OUTPUT_DIR = path.join(REFERENCES_DIR, '_compare');
const POSITION_TOLERANCE = 2;
const COLOR_TOLERANCE = 3;
const FRAME = { width: 1920, height: 1000 };

interface Target {
  name: string;
  kind: Kind;
  theme: Theme;
  route: string;
  file: string;
  width: number;
}

const TARGETS: Target[] = [
  {
    name: 'home-light',
    kind: 'home',
    theme: 'light',
    route: '/',
    file: 'blog-home-light.png',
    width: 1106,
  },
  {
    name: 'home-dark',
    kind: 'home',
    theme: 'dark',
    route: '/',
    file: 'blog-home-dark.png',
    width: 775,
  },
  {
    name: 'listing-light',
    kind: 'listing',
    theme: 'light',
    route: '/blog',
    file: 'blog-listing-light.png',
    width: 987,
  },
  {
    name: 'post-light',
    kind: 'post',
    theme: 'light',
    route: `/blog/${DESIGN_ARTICLE_SLUG}`,
    file: 'blog-single-post-light.png',
    width: 880,
  },
];

interface Row {
  area: string;
  item: string;
  ref: string;
  impl: string;
  diff: string;
  verdict: '통과' | '차이' | Verdict;
  note?: string;
}

const rgb = (color: Rgb | null | undefined) => (color ? `rgb(${color.join(',')})` : '없음');
const round = (value: number) => Math.round(value * 10) / 10;

function colorRow(output: ContentOutput, metric: Metric, override: Verdict | undefined): Row {
  const ref = output.ref.colors[metric.key] ?? null;
  const impl = output.impl.colors[metric.key] ?? null;
  const diff = ref && impl ? Math.max(...ref.map((c, i) => Math.abs(c - impl[i]!))) : null;
  const same = diff !== null && diff <= COLOR_TOLERANCE;
  return {
    area: metric.area,
    item: metric.item,
    ref: rgb(ref),
    impl: rgb(impl),
    diff: diff === null ? '-' : String(diff),
    verdict: override ?? (same ? '통과' : '차이'),
    note: metric.note,
  };
}

const numberText = (value: number | null) => (value === null ? '없음' : String(round(value)));
const diffOf = (ref: number | null, impl: number | null) =>
  ref !== null && impl !== null ? impl - ref : null;
const verdictOf = (diff: number | null, tolerance: number, override: Verdict | undefined) => {
  if (override) return override;
  return diff !== null && Math.abs(diff) <= tolerance ? '통과' : '차이';
};
const missingNote = (ref: number | null, impl: number | null) =>
  ref === null || impl === null ? '한쪽에서 요소를 찾지 못함' : undefined;

function numberRow(output: ContentOutput, metric: Metric, override: Verdict | undefined): Row {
  const ref = output.ref.numbers[metric.key] ?? null;
  const impl = output.impl.numbers[metric.key] ?? null;
  const diff = diffOf(ref, impl);
  return {
    area: metric.area,
    item: metric.item,
    ref: numberText(ref),
    impl: numberText(impl),
    diff: diff === null ? '-' : numberText(diff),
    verdict: verdictOf(diff, metric.tolerance ?? POSITION_TOLERANCE, override),
    note: metric.note ?? missingNote(ref, impl),
  };
}

function rowsOf(output: ContentOutput, target: Target): Row[] {
  return METRICS[target.kind].map((metric) => {
    const override =
      typeof metric.override === 'string' ? metric.override : metric.override?.[target.theme];
    return metric.mode === 'color'
      ? colorRow(output, metric, override)
      : numberRow(output, metric, override);
  });
}

async function capture(page: Page, target: Target): Promise<ContentOutput> {
  await pinTheme(page, target.theme);
  await freezeColorTransitions(page);
  await page.setViewportSize(FRAME);
  await page.goto(target.route);
  await expect(page.locator('html')).toHaveAttribute('data-theme', target.theme);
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
  return page.evaluate(measureContentInBrowser, {
    refB64: reference.toString('base64'),
    implB64: shot.toString('base64'),
    implWidth: FRAME.width,
    targetWidth: target.width,
    kind: target.kind,
    theme: target.theme,
  });
}

function save(name: string, output: ContentOutput, rows: Row[]) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(OUTPUT_DIR, `content-${name}-ref.png`),
    Buffer.from(output.refImageB64, 'base64'),
  );
  fs.writeFileSync(
    path.join(OUTPUT_DIR, `content-${name}-impl-reduced.png`),
    Buffer.from(output.implReducedB64, 'base64'),
  );
  fs.writeFileSync(
    path.join(OUTPUT_DIR, `content-${name}-rows.json`),
    JSON.stringify({ ref: output.ref, impl: output.impl, rows }, null, 2),
  );
}

for (const target of TARGETS) {
  test.describe(`A 원본 대체 비교 1920 ${target.name}`, () => {
    test.skip(
      !fs.existsSync(path.join(REFERENCES_DIR, target.file)),
      `참고 이미지(${target.file})가 없어 건너뛴다`,
    );

    test(`${target.name} 카드·본문 위치·크기 ±${POSITION_TOLERANCE}px, 색 ±${COLOR_TOLERANCE}`, async ({
      page,
    }) => {
      const output = await capture(page, target);
      const rows = rowsOf(output, target);
      save(target.name, output, rows);
      for (const row of rows) {
        expect
          .soft(
            row.verdict,
            `${row.area} ${row.item}: 원본 ${row.ref} / 구현 ${row.impl} / 차이 ${row.diff} ${row.note ?? ''}`,
          )
          .not.toBe('차이');
      }
    });
  });
}

// 구현 DOM 토큰 확인: 축소 이미지로 잴 수 없는 색(카드 테두리·본문 글자)은 DOM 계산값이 의도한 토큰 값과 같은지 본다.
// 토큰 값은 코드에 적지 않고, 토큰 CSS 변수를 꽂은 임시 요소의 계산값을 기대값으로 쓴다. 참고 이미지가 없어도 돈다.
const BORDER_VAR = '--color-border'; // UI §3 카드 테두리
const BODY_VAR = '--color-body'; // UI §3·§7.3 본문 글자

/** 토큰 CSS 변수를 해당 속성에 꽂은 임시 요소의 계산값(rgb 문자열). 현재 테마의 값이다. */
async function tokenValue(page: Page, variable: string, property: 'color' | 'borderTopColor') {
  return page.evaluate(
    ({ name, prop }) => {
      const probe = document.createElement('div');
      probe.style.cssText =
        prop === 'color'
          ? `color: var(${name})`
          : `border: 1px solid var(${name}); position: absolute`;
      document.body.appendChild(probe);
      const value = getComputedStyle(probe)[prop];
      probe.remove();
      return value;
    },
    { name: variable, prop: property },
  );
}

/** main 안 글 카드 링크 중 테두리가 있는 것(PostCardGrid)의 테두리색 목록 */
const gridCardBorders = (page: Page) =>
  page.locator('main article > a').evaluateAll((links) =>
    links
      .map((link) => getComputedStyle(link))
      .filter((style) => style.borderTopWidth === '1px')
      .map((style) => style.borderTopColor),
  );

/** FeaturedHero 카드: 링크의 직계 자식 중 테두리가 있는 상자의 테두리색 */
const heroCardBorders = (page: Page) =>
  page.locator('main article > a > div').evaluateAll((boxes) =>
    boxes
      .map((box) => getComputedStyle(box))
      .filter((style) => style.borderTopWidth === '1px')
      .map((style) => style.borderTopColor),
  );

for (const target of TARGETS) {
  test.describe(`구현 DOM 토큰 ${target.name}`, () => {
    test.beforeEach(async ({ page }) => {
      await pinTheme(page, target.theme);
      await freezeColorTransitions(page);
      await page.setViewportSize(FRAME);
      await page.goto(target.route);
      await expect(page.locator('html')).toHaveAttribute('data-theme', target.theme);
      await waitForFonts(page);
      await waitForTransitions(page);
    });

    if (target.kind !== 'post') {
      test(`${target.name} 글 카드 테두리색은 --color-border 토큰이다`, async ({ page }) => {
        const expected = await tokenValue(page, BORDER_VAR, 'borderTopColor');
        const grid = await gridCardBorders(page);
        expect(grid.length, 'PostCardGrid 카드를 찾지 못함').toBeGreaterThan(0);
        for (const color of grid) expect(color).toBe(expected);
      });
    }

    if (target.kind === 'home') {
      test(`${target.name} FeaturedHero 카드 테두리색은 --color-border 토큰이다`, async ({
        page,
      }) => {
        const expected = await tokenValue(page, BORDER_VAR, 'borderTopColor');
        const hero = await heroCardBorders(page);
        expect(hero.length, 'FeaturedHero 카드를 찾지 못함').toBe(1);
        expect(hero[0]).toBe(expected);
      });
    }

    if (target.kind === 'post') {
      test(`${target.name} Article 본문 p 글자색은 --color-body 토큰이다`, async ({ page }) => {
        const expected = await tokenValue(page, BODY_VAR, 'color');
        const colors = await page
          .locator('[data-testid="post-body"] > p')
          .evaluateAll((items) => items.map((item) => getComputedStyle(item).color));
        expect(colors.length, '본문 p를 찾지 못함').toBeGreaterThan(0);
        for (const color of colors) expect(color).toBe(expected);
      });
    }
  });
}

// 격자 카드의 "메타 줄 가운데 → 카드 아래 끝"은 원본의 아바타 줄 때문에 원본 비교에서 "의도된 차이"로 넘긴다(content-metrics.ts).
// 그러면 구현이 UI §5.4 값에서 벗어나도 원본 비교는 잡지 못하므로 실제 값을 여기서 단언한다.
// 값 = border 1 + 카드 padding 16 + Content padding 8 + 메타 줄(24)의 절반 12. 원본 비교가 재는 첫 카드(제목이 짧아 줄 수가 같은 쪽)를 본다.
const GRID_META_CENTER_FROM_BOTTOM = 1 + 16 + 8 + 12;
const GRID_BOX_TOLERANCE = 0.5;

for (const target of TARGETS.filter((item) => item.kind === 'home' || item.kind === 'listing')) {
  test(`구현 DOM 간격 ${target.name}: 격자 카드 메타 줄 가운데는 카드 아래 끝에서 ${GRID_META_CENTER_FROM_BOTTOM}px다(UI §5.4)`, async ({
    page,
  }) => {
    await pinTheme(page, target.theme);
    await page.setViewportSize(FRAME);
    await page.goto(target.route);
    await waitForFonts(page);

    const distances = await page.locator('main article > a').evaluateAll((links) =>
      links
        .filter((link) => getComputedStyle(link).borderTopWidth === '1px')
        .slice(0, 1)
        .map((link) => {
          const meta = link.querySelector('time');
          if (!meta) return null;
          const card = link.getBoundingClientRect();
          const line = meta.getBoundingClientRect();
          return card.bottom - (line.top + line.bottom) / 2;
        }),
    );
    expect(distances.length, 'PostCardGrid 카드를 찾지 못함').toBeGreaterThan(0);
    for (const distance of distances) {
      expect(Math.abs((distance ?? NaN) - GRID_META_CENTER_FROM_BOTTOM)).toBeLessThanOrEqual(
        GRID_BOX_TOLERANCE,
      );
    }
  });
}
