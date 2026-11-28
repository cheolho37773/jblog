import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { pinTheme, waitForFonts, waitForTransitions, type Theme } from '../helpers/theme';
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
        if (row.verdict === '보류') {
          test.info().annotations.push({
            type: 'deferred',
            description: `보류 - ${row.area} ${row.item}: 원본 ${row.ref} / 구현 ${row.impl} / ${row.note ?? ''}`,
          });
        }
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
