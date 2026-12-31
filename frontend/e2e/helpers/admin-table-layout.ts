import { expect, type Locator, type Page } from '@playwright/test';
import { adminScreens, type AdminScreenKey } from './admin';
import { freezeColorTransitions, pinTheme, waitForFonts, type Theme } from './theme';

// M4-U5 ① 선작성: 관리자 표 화면(카테고리·기술스택·경력)의 레이아웃 검사가 같이 쓰는 도구.
// 색·크기·위치는 계산된 값으로 읽는다(스크린샷 비교는 CI 기준 이미지가 맡는다). 값의 근거는 지시서 동작 규약과 UI 기획서 §3.3·§5.10·§7.8이다.

export const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 375, height: 800 },
  { width: 320, height: 640 },
] as const;
export type Size = (typeof SIZES)[number];
export const sizeLabel = (size: Size) => `${size.width}px`;

export const PINNED_FROM_WIDTH = 768;
export const PX = 1.5;
export const CONTROL_SIZE = 44;
export const TRANSPARENT = 'rgba(0, 0, 0, 0)';
export const BLOCKING_IMPACTS = ['serious', 'critical'];

// 토큰 값(globals.css, §3.3·§3.3-a). 계산값은 rgb()로 나오므로 hex를 바꿔 비교한다.
export const COLORS = {
  strong: { light: '#181a2a', dark: '#ffffff' },
  body: { light: '#3b3c4a', dark: '#bababf' },
  muted: { light: '#696a75', dark: '#97989f' },
  adminLine: { light: '#ebeae8', dark: '#242535' },
  bgSubtle: { light: '#f6f6f7', dark: '#242535' },
  surface: { light: '#ffffff', dark: '#181a2a' },
  borderStrong: { light: '#dcdddf', dark: '#3b3c4a' },
  primaryText: { light: '#4361ee', dark: '#7b93ff' },
  primaryStrong: { light: '#4361ee', dark: '#4361ee' },
  onPrimary: { light: '#ffffff', dark: '#ffffff' },
} satisfies Record<string, Record<Theme, string>>;
export const STATUS_COLORS = {
  success: { light: ['#e4f5ea', '#17633a'], dark: ['#17362a', '#8fe0b0'] },
  neutral: { light: ['#eeedeb', '#4a4b59'], dark: ['#2d3043', '#c5c7d3'] },
  warning: { light: ['#fdf0d5', '#7d4a00'], dark: ['#3b2e14', '#f7cf82'] },
  draft: { light: ['#efeafd', '#5636b8'], dark: ['#2f2850', '#c7b6ff'] },
  danger: { light: ['#fde8e8', '#a31616'], dark: ['#40222a', '#ffaaaa'] },
} satisfies Record<string, Record<Theme, [string, string]>>;

export const rgb = (hex: string) => {
  const value = parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
};
export const color = (token: keyof typeof COLORS, theme: Theme) => rgb(COLORS[token][theme]);
export const status = (tone: keyof typeof STATUS_COLORS, theme: Theme) => {
  const [background, text] = STATUS_COLORS[tone][theme];
  return { background: rgb(background), text: rgb(text) };
};

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export const right = (rect: Rect) => rect.x + rect.width;
export const bottom = (rect: Rect) => rect.y + rect.height;
export const middleY = (rect: Rect) => rect.y + rect.height / 2;

export async function rectOf(locator: Locator): Promise<Rect> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('요소가 화면에 그려지지 않았다');
  return box;
}

/** 계산된 스타일이 기대와 같은지 한 번에 본다(어긋난 속성을 모두 보이려고 객체로 비교). */
export async function expectStyles(
  locator: Locator,
  expected: Record<string, string>,
  label: string,
) {
  const actual = await locator.evaluate(
    (element, properties) =>
      Object.fromEntries(
        properties.map((name) => [name, getComputedStyle(element).getPropertyValue(name)]),
      ),
    Object.keys(expected),
  );
  expect(actual, label).toEqual(expected);
}

/** 요소 안에서 그 글자로 시작하는 글자 조각의 위치(감싸는 상자가 아니라 글자 자체). */
export async function textRectOf(locator: Locator, startsWith: string): Promise<Rect> {
  return locator.evaluate((element, prefix) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!walker.currentNode.textContent?.trim().startsWith(prefix)) continue;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x, y, width, height };
    }
    throw new Error(`"${prefix}"로 시작하는 글자가 없다`);
  }, startsWith);
}

/** 요소 안의 글자가 차지한 줄 수(글자 조각의 세로 위치 갈래). 줄 높이가 normal이어도 잴 수 있다. */
export async function lineCountOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const tops = new Set(
      Array.from(range.getClientRects()).map((rect) => Math.round(rect.top / 4)),
    );
    return tops.size;
  });
}

export interface OpenOptions {
  size: Size;
  theme: Theme;
}
export interface Fixtures {
  page: Page;
  context: Parameters<ReturnType<typeof adminScreens>[number]['open']>[0]['context'];
  request: Parameters<ReturnType<typeof adminScreens>[number]['open']>[0]['request'];
  baseURL: string;
}

/** 관리자 화면(고정 목록)을 그 폭·테마로 열고 다 그려질 때까지 기다린다. */
export async function openAdminScreen(
  key: AdminScreenKey,
  { page, context, request, baseURL }: Fixtures,
  { size, theme }: OpenOptions,
) {
  const screen = adminScreens('visual').find((candidate) => candidate.key === key)!;
  await pinTheme(page, theme);
  await freezeColorTransitions(page);
  await page.setViewportSize({ width: size.width, height: size.height });
  await screen.open({ page, context, request, baseURL });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await waitForFonts(page);
}

export const tableOf = (page: Page) => page.getByRole('table');
export const tableWrapperOf = (page: Page) => tableOf(page).locator('xpath=..');
export const rowByName = (page: Page, name: string) =>
  tableOf(page)
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: `${name} 편집`, exact: true }) });
export const cellOf = (row: Locator, index: number) => row.getByRole('cell').nth(index);

export const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface InnerBox {
  rect: Rect;
  backgroundColor: string;
  borderWidth: string;
  borderColor: string;
  radius: string;
  /** 상자 안 아이콘(svg)의 상자와 클래스. 없으면 null. */
  icon: { rect: Rect; className: string; ariaHidden: string | null } | null;
}

/**
 * 칸 안에서 크기가 size×size(오차 1px)인 첫 요소(버튼 제외)를 찾아 모양을 돌려준다. 없으면 null.
 * 기술 로고 상자(44)·경력 로고(48)를 구조에 기대지 않고 크기로 찾는다.
 */
export async function findSquareIn(cell: Locator, size: number): Promise<InnerBox | null> {
  return cell.evaluate((root, target) => {
    const candidates = Array.from(root.querySelectorAll<HTMLElement>('*')).filter((element) => {
      if (element.closest('button')) return false;
      const rect = element.getBoundingClientRect();
      return Math.abs(rect.width - target) <= 1 && Math.abs(rect.height - target) <= 1;
    });
    const box = candidates[0];
    if (!box) return null;
    const style = getComputedStyle(box);
    const toRect = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    const svg = box.matches('svg') ? box : box.querySelector('svg');
    return {
      rect: toRect(box),
      backgroundColor: style.backgroundColor,
      borderWidth: style.borderTopWidth,
      borderColor: style.borderTopColor,
      radius: style.borderTopLeftRadius,
      icon: svg
        ? {
            rect: toRect(svg),
            className: svg.getAttribute('class') ?? '',
            ariaHidden: svg.getAttribute('aria-hidden'),
          }
        : null,
    };
  }, size);
}
