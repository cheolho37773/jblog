import { expect, test, type Page } from '@playwright/test';
import {
  collectFindings,
  collectFocusRingColors,
  fontTokenDeclarations,
  paletteOf,
  withoutShikiTokenColors,
} from '../helpers/rules';
import {
  freezeColorTransitions,
  pinTheme,
  THEMES,
  waitForFonts,
  type Theme,
} from '../helpers/theme';

// M1-05 규약 9 (UI §11 4번 B 기준): 렌더 결과의 색·폰트가 모두 §3 토큰에서 나왔는지 계산값으로 확인한다.
// 검사 함수·허용 목록(globals.css에서 읽음)은 helpers/rules.ts에 있다(M2-11에서 실제 페이지 검사와 같이 쓰려고 옮김).

const FRAME = { width: 1440, height: 900 };
const MOBILE_FRAME = { width: 375, height: 800 };

const MARKDOWN_ROUTE = '/dev/markdown';

async function open(page: Page, route: string, view: { theme: Theme; size: typeof FRAME }) {
  const { theme, size } = view;
  await pinTheme(page, theme);
  await freezeColorTransitions(page);
  await page.setViewportSize(size);
  await page.goto(route);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await waitForFonts(page);
}

for (const theme of THEMES) {
  const palette = paletteOf(theme);

  test.describe(`B 규칙 준수: ${theme}`, () => {
    test('globals.css에서 읽은 팔레트가 비어 있지 않다 (파싱 자체 점검)', () => {
      expect(palette.size).toBeGreaterThan(10);
      expect(fontTokenDeclarations()).toHaveLength(5);
    });

    test('대조: 토큰 밖 색·폰트를 넣으면 검사가 위반으로 잡는다', async ({ page }) => {
      await open(page, '/dev/components', { theme, size: FRAME });
      await page.evaluate(() => {
        const intruder = document.createElement('p');
        intruder.textContent = 'intruder';
        intruder.style.color = '#123456';
        intruder.style.fontFamily = 'Courier New';
        document.body.appendChild(intruder);
      });

      const properties = (await collectFindings(page, [...palette], fontTokenDeclarations())).map(
        (finding) => finding.property,
      );
      expect(properties).toContain('color');
      expect(properties).toContain('font-family');
    });

    test('대조: body 배경색에 토큰 밖 색을 주면 body가 위반으로 나온다', async ({ page }) => {
      await open(page, '/dev/components', { theme, size: FRAME });
      // body에 배경색 전환(transition)이 걸려 있어 바로 읽으면 이전 색이 나온다. 전환을 끄고 주입한다.
      await page.addStyleTag({
        content: 'body { background-color: #123456 !important; transition: none !important; }',
      });
      const findings = await collectFindings(page, [...palette], fontTokenDeclarations());
      expect(
        findings.some((f) => f.where.startsWith('body') && f.property === 'background-color'),
      ).toBe(true);
    });

    test('대조: body 의사 요소(::before)에 토큰 밖 색을 주면 body가 위반으로 나온다', async ({
      page,
    }) => {
      await open(page, '/dev/components', { theme, size: FRAME });
      await page.addStyleTag({ content: "body::before { content: ''; color: #123456; }" });

      const findings = await collectFindings(page, [...palette], fontTokenDeclarations());
      expect(
        findings.some(
          (f) =>
            f.where.startsWith('body') && f.where.endsWith('::before') && f.property === 'color',
        ),
      ).toBe(true);
    });

    for (const route of ['/', '/dev/components', '/dev/home-portfolio']) {
      test(`${route} 1440px: color·background·border·outline·font-family는 토큰·투명·폰트 토큰뿐이다`, async ({
        page,
      }) => {
        await open(page, route, { theme, size: FRAME });
        expect(await collectFindings(page, [...palette], fontTokenDeclarations())).toEqual([]);
      });

      test(`${route} 375px: 모바일 배치에서도 토큰·투명·폰트 토큰뿐이다`, async ({ page }) => {
        await open(page, route, { theme, size: MOBILE_FRAME });
        expect(await collectFindings(page, [...palette], fontTokenDeclarations())).toEqual([]);
      });
    }

    test(`${MARKDOWN_ROUTE} 1440px: 코드 블록 토큰 글자색(shiki)만 예외이고 나머지는 토큰 색이다`, async ({
      page,
    }) => {
      await open(page, MARKDOWN_ROUTE, { theme, size: FRAME });
      expect(
        withoutShikiTokenColors(await collectFindings(page, [...palette], fontTokenDeclarations())),
      ).toEqual([]);
    });

    test(`${MARKDOWN_ROUTE} 375px: 모바일 배치에서도 코드 블록 토큰 글자색만 예외이다`, async ({
      page,
    }) => {
      await open(page, MARKDOWN_ROUTE, { theme, size: MOBILE_FRAME });
      expect(
        withoutShikiTokenColors(await collectFindings(page, [...palette], fontTokenDeclarations())),
      ).toEqual([]);
    });

    test(`대조: ${MARKDOWN_ROUTE} 코드 블록 안이라도 토큰 밖 배경색·폰트는 예외가 아니다`, async ({
      page,
    }) => {
      await open(page, MARKDOWN_ROUTE, { theme, size: FRAME });
      await page.evaluate(() => {
        const token = document.querySelector('[data-testid="markdown-preview"] pre code span');
        if (!(token instanceof HTMLElement)) throw new Error('코드 토큰 span이 없다');
        token.style.backgroundColor = '#123456';
        token.style.fontFamily = 'Courier New';
      });
      const properties = withoutShikiTokenColors(
        await collectFindings(page, [...palette], fontTokenDeclarations()),
      ).map((finding) => finding.property);
      expect(properties).toContain('background-color');
      expect(properties).toContain('font-family');
    });

    test(`${MARKDOWN_ROUTE} 키보드 포커스 링(outline-color)은 토큰 색이다`, async ({ page }) => {
      await open(page, MARKDOWN_ROUTE, { theme, size: FRAME });
      expect(await collectFocusRingColors(page, palette)).toEqual([]);
    });

    test('/ 키보드 포커스 링(outline-color)은 토큰 색이다', async ({ page }) => {
      await open(page, '/', { theme, size: FRAME });
      expect(await collectFocusRingColors(page, palette)).toEqual([]);
    });

    test('/dev/components 키보드 포커스 링(outline-color)은 토큰 색이다', async ({ page }) => {
      await open(page, '/dev/components', { theme, size: FRAME });
      expect(await collectFocusRingColors(page, palette)).toEqual([]);
    });
  });
}
