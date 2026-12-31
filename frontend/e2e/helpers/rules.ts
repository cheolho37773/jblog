import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { Theme } from './theme';

// M1-05 규약 9 (UI §11 4번 B 기준): 렌더 결과의 색·폰트가 모두 §3 토큰에서 나왔는지 계산값으로 확인한다.
// 허용 목록은 하드코딩하지 않고 globals.css에서 읽는다. 토큰이 바뀌면 허용 목록도 따라간다.
// 허용: 해당 테마 팔레트(화면 안에서 data-theme으로 테마를 고정한 부분은 그 테마의 팔레트만) · 양 테마 공통 색 · 투명 · 폰트 토큰(글꼴 목록). currentColor는 계산값이 글자색이라 글자색 검사로 덮인다.
// 간격·높이 규칙은 spec-values*.spec.ts가 맡는다.

const GLOBALS_CSS = path.resolve(process.cwd(), 'src/app/globals.css');
const TRANSPARENT = 'rgba(0, 0, 0, 0)';
const COLOR_PROPERTIES = [
  'color',
  'background-color',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'outline-color',
] as const;
const PSEUDO_ELEMENTS = ['::before', '::after', '::marker', '::placeholder'] as const;
const FOCUS_TAB_PRESSES = 40;

const css = fs.readFileSync(GLOBALS_CSS, 'utf8');

/** `#rrggbb`·`rgba(r, g, b, a)` 토큰 값을 브라우저 계산값 표기(`rgb(r, g, b)`·`rgba(r, g, b, a)`)로 바꾼다. */
function toComputedNotation(value: string): string {
  const hex = value.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex?.[1]) {
    const n = parseInt(hex[1], 16);
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
  }
  const rgba = value.trim().match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/);
  if (rgba) return `rgba(${rgba[1]}, ${rgba[2]}, ${rgba[3]}, ${rgba[4]})`;
  throw new Error(`알 수 없는 색 표기: ${value}`);
}

function literalColorsIn(block: string, namePattern: RegExp): string[] {
  const colors: string[] = [];
  for (const match of block.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    const name = match[1] ?? '';
    const value = match[2] ?? '';
    if (!namePattern.test(name) || value.includes('var(')) continue;
    // 그라디언트는 단색 속성(color·background-color 등)에 쓰이지 않고, stop 색을 팔레트에 넣으면 허용 목록만 넓어진다.
    if (name.startsWith('gradient-')) continue;
    colors.push(toComputedNotation(value));
  }
  return colors;
}

function themeBlock(selector: RegExp): string {
  const match = css.match(selector);
  if (!match) throw new Error(`globals.css에서 테마 블록을 찾지 못했다: ${selector}`);
  return match[1] ?? '';
}

/** `@theme { --color-primary: #… }`처럼 양 테마에서 값이 같은 색 (var()를 쓰지 않는 --color-*) */
function commonColors(): string[] {
  return literalColorsIn(css, /^color-/);
}

export function paletteOf(theme: Theme): Set<string> {
  const selector =
    theme === 'light'
      ? /:root,\s*\[data-theme='light'\]\s*\{([^}]*)\}/
      : /\[data-theme='dark'\]\s*\{([^}]*)\}/;
  const colors = literalColorsIn(themeBlock(selector), /.*/);
  return new Set([TRANSPARENT, ...colors, ...commonColors()]);
}

/** globals.css의 `--font-*: …;` 목록(폰트 토큰)을 그대로 모은다. 브라우저 계산값과 비교하려고 페이지 안에서 풀어 쓴다. */
export function fontTokenDeclarations(): string[] {
  return [...css.matchAll(/--font-(?:sans|serif|jakarta|display|mono):\s*([^;]+);/g)].map((match) =>
    (match[1] ?? '').trim(),
  );
}

export interface Finding {
  where: string;
  property: string;
  value: string;
  /** 코드 블록(pre) 안의 요소인지. shiki 토큰 색 예외 판단에만 쓴다. */
  insideCode?: boolean;
}

/**
 * M2-05: 코드 블록(pre) 안의 글자색(color)만 예외로 둔다.
 * 근거: 토큰 색은 shiki가 github-light·github-dark-dimmed 테마에서 만든 생성물이라 jblog §3 토큰이 아니다(지시서 규약 4).
 * 예외 범위는 좁다: pre 안의 `color`만이며, 배경·테두리·outline·폰트는 코드 블록 안에서도 토큰 검사를 그대로 받는다.
 * 코드 블록 배경이 code-bg 토큰인지는 markdown-preview.spec.ts가 따로 확인한다.
 */
export const withoutShikiTokenColors = (findings: Finding[]) =>
  findings.filter((finding) => !(finding.insideCode && finding.property === 'color'));

export async function collectFindings(
  page: Page,
  palette: string[],
  fontDeclarations: string[],
): Promise<Finding[]> {
  return page.evaluate(
    ({ palette, pinnedPalettes, fontDeclarations, colorProps, pseudos }) => {
      const screenColors = new Set(palette);
      const pinnedColors = new Map(
        Object.entries(pinnedPalettes).map(([theme, colors]) => [theme, new Set(colors)]),
      );
      /** M4-U9a 규약 6: 테마 그림처럼 화면 테마와 상관없이 색을 고정한 부분은 고정한 테마의 토큰으로 검사한다. */
      const allowedColorsFor = (element: Element) => {
        const pinnedTheme = element.closest('body [data-theme]')?.getAttribute('data-theme');
        return pinnedColors.get(pinnedTheme ?? '') ?? screenColors;
      };
      const probe = document.createElement('span');
      document.body.appendChild(probe);
      const allowedFonts = new Set(
        fontDeclarations.map((declaration) => {
          probe.style.fontFamily = declaration;
          return getComputedStyle(probe).fontFamily;
        }),
      );
      probe.remove();

      const describe = (element: Element) => {
        const id = element.id ? `#${element.id}` : '';
        const testId = element.closest('[data-testid]')?.getAttribute('data-testid') ?? '';
        return `${element.tagName.toLowerCase()}${id}.${String(element.getAttribute('class') ?? '')
          .split(/\s+/)
          .slice(0, 4)
          .join('.')} @${testId}`;
      };

      const findings: Finding[] = [];
      const seen = new Set<string>();
      const record = (
        element: Element,
        label: string,
        found: { property: string; value: string },
      ) => {
        const { property, value } = found;
        const key = `${property}|${value}|${label}`;
        if (seen.has(key)) return;
        seen.add(key);
        findings.push({
          where: `${describe(element)}${label}`,
          property,
          value,
          insideCode: element.closest('pre') !== null,
        });
      };

      const check = (element: Element, pseudo: string | null) => {
        const style = getComputedStyle(element, pseudo);
        const label = pseudo ?? '';
        const allowedColors = allowedColorsFor(element);
        for (const property of colorProps) {
          const value = style.getPropertyValue(property);
          if (!allowedColors.has(value)) record(element, label, { property, value });
        }
        const family = style.fontFamily;
        if (!allowedFonts.has(family))
          record(element, label, { property: 'font-family', value: family });
      };

      const skipped = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'META', 'LINK']);
      // body 자체(와 의사 요소)도 수집한다. querySelectorAll('*')은 body의 자손만 돌려준다.
      for (const element of [
        document.documentElement,
        document.body,
        ...document.body.querySelectorAll('*'),
      ]) {
        if (skipped.has(element.tagName)) continue;
        check(element, null);
        for (const pseudo of pseudos) {
          if (pseudo === '::placeholder' && !['INPUT', 'TEXTAREA'].includes(element.tagName))
            continue;
          // pre 안 코드 토큰 span에는 ::marker가 실재하지 않는데(목록 항목이 아님),
          // 계산값은 currentColor(shiki 글자색)로 읽혀 위반처럼 보인다. 검사할 대상이 없으므로 건너뛴다.
          if (pseudo === '::marker' && element.closest('pre') !== null) continue;
          check(element, pseudo);
        }
      }
      return findings;
    },
    {
      palette,
      pinnedPalettes: { light: [...paletteOf('light')], dark: [...paletteOf('dark')] },
      fontDeclarations,
      colorProps: [...COLOR_PROPERTIES],
      pseudos: [...PSEUDO_ELEMENTS],
    },
  );
}

/** Tab으로 포커스를 옮겨 가며 포커스 링(outline-color)도 모은다. 포커스 상태는 평소 계산값에 없다. */
export async function collectFocusRingColors(page: Page, palette: Set<string>): Promise<Finding[]> {
  const findings: Finding[] = [];
  for (let press = 0; press < FOCUS_TAB_PRESSES; press += 1) {
    await page.keyboard.press('Tab');
    const state = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body) return null;
      const style = getComputedStyle(element);
      return {
        where: `${element.tagName.toLowerCase()}[${element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 20) ?? ''}]`,
        outline: style.outlineColor,
        outlineStyle: style.outlineStyle,
      };
    });
    if (state && state.outlineStyle !== 'none' && !palette.has(state.outline)) {
      findings.push({
        where: `포커스 ${state.where}`,
        property: 'outline-color',
        value: state.outline,
      });
    }
  }
  return findings;
}
