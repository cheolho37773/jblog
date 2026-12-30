import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  BLOCKING_IMPACTS,
  bottom,
  color,
  CONTROL_SIZE,
  expectStyles,
  lineCountOf,
  middleY,
  PX,
  rectOf,
  rgb,
  right,
  SIZES,
  sizeLabel,
  textRectOf,
  type Rect,
  type Size,
} from './helpers/admin-table-layout';
import {
  cardOf,
  cards,
  expectImageLoaded,
  mediaList,
  mockMediaList,
  openMedia,
  signIn,
  uniqueName,
} from './helpers/media-library';
import { freezeColorTransitions, pinTheme, waitForFonts, type Theme } from './helpers/theme';

// M4-U8a ① 선작성: 관리자 미디어 카드 목록의 배치 (지시서 동작 규약 1~3·18). prod 프로젝트, 픽스처 API.
// 모든 폭 × 테마를 곱하지 않는다: 배치는 폭 5개 × Light 한 테마, 색은 1440 Dark 한 번이다. 스크린샷 비교는 CI 기준 이미지가 맡는다.
// 요청·삭제·조건은 admin-media.spec.ts가, 올리기·다운로드는 admin-media-upload.spec.ts가, 크게 보기는 admin-media-preview.spec.ts가 본다.

const CARD_MIN_WIDTH = 300;
const CARD_GAP = 20;
const CARD_RADIUS = '12px';
const BORDER = 1;
const RATIO_16_9 = 16 / 9;
const RATIO_TOLERANCE = 0.03;
const TAG_HEIGHT = 26;
const TAG_DOT = 7;
const SHORT_COUNT = 7;
const LONG_RUN = 'x'.repeat(80);
const LIGHT: Theme = 'light';
const DARK: Theme = 'dark';
const DESKTOP = SIZES[0];
const INFO_COLORS = { light: ['#e5ecff', '#2c47c4'], dark: ['#262f58', '#adbcff'] } as const;

type TestFixtures = {
  page: Page;
  context: BrowserContext;
  baseURL: string | undefined;
};

interface Names {
  short: (index: number) => string;
  used: string;
  long: string;
  documents: string;
}

/**
 * 목록 앞쪽(최신순)이 [긴 이름, 사용 중, 짧은 이름 ×7]이 되도록 정해 둔 목록(page.route)을 준다.
 * 병렬로 도는 다른 시험이 같은 픽스처 서버에 파일을 더해 한 쪽(20개) 밖으로 밀리는 일이 없게 서버 목록을 쓰지 않는다.
 * 긴 이름이 맨 앞이라 열이 둘 이상인 폭에서는 짧은 이름 카드와 같은 줄에 놓여 "같은 줄 높이 같음"을 의미 있게 본다.
 */
async function mockNames(page: Page): Promise<Names> {
  const label = uniqueName('lay');
  const names: Names = {
    short: (index) => `${label}-${String(index).padStart(2, '0')}.png`,
    used: `${label}-used-01.png`,
    long: `${label}-${LONG_RUN}-01.png`,
    documents: `${label}-docs-01.pdf`,
  };
  const shorts = Array.from({ length: SHORT_COUNT }, (_, at) => ({
    originalName: names.short(SHORT_COUNT - at),
  }));
  await mockMediaList(page, [
    { originalName: names.long },
    { originalName: names.used, usageCount: 1 },
    ...shorts,
    {
      originalName: names.documents,
      kind: 'DOCUMENT',
      mimeType: 'application/pdf',
      url: '/uploads/fixtures/document-1.pdf',
      width: null,
      height: null,
    },
  ]);
  return names;
}

async function open(
  { page, context, baseURL }: TestFixtures,
  { size, theme = LIGHT, search = '' }: { size: Size; theme?: Theme; search?: string },
): Promise<Names> {
  await signIn(context, baseURL!);
  const names = await mockNames(page);
  await pinTheme(page, theme);
  await freezeColorTransitions(page);
  await page.setViewportSize({ width: size.width, height: size.height });
  await openMedia(page, search);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await waitForFonts(page);
  if (!search.includes('document')) {
    await expectImageLoaded(cardOf(page, names.used).locator('img'));
  }
  return names;
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `${label}: 가로로 넘치지 않는다`).toBeLessThanOrEqual(innerWidth);
}

async function rectsOfCards(page: Page): Promise<Rect[]> {
  return cards(page).evaluateAll((elements) =>
    elements.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );
}

/** 줄(같은 y)별로 묶는다. 카드는 위에서 아래, 왼쪽에서 오른쪽 순서다. */
function rowsOf(rects: Rect[]): number[][] {
  const rows = new Map<number, number[]>();
  rects.forEach((rect, index) => {
    const key = Math.round(rect.y);
    rows.set(key, [...(rows.get(key) ?? []), index]);
  });
  return [...rows.values()];
}

/** 카드의 맨 위 미리보기 칸(첫 자식). */
const previewOf = (card: ReturnType<typeof cardOf>) => card.locator(':scope > *').first();
const deleteOf = (card: ReturnType<typeof cardOf>) => card.getByRole('button', { name: /삭제$/ });

for (const size of SIZES) {
  test.describe(`관리자 미디어 카드 ${sizeLabel(size)} ${LIGHT}`, () => {
    test('제목 줄(규약 1): h1 text-admin-title과 안내, 주 버튼 "이미지 올리기"(Upload)가 같은 줄 오른쪽에 있다', async ({
      page,
      context,
      baseURL,
    }) => {
      await open({ page, context, baseURL }, { size });

      const heading = page.getByRole('heading', { level: 1, name: '미디어', exact: true });
      await expectStyles(
        heading,
        {
          'font-size': '26px',
          'font-weight': '700',
          'line-height': '34px',
          color: color('strong', LIGHT),
        },
        'h1',
      );
      const guide = page.getByText('파일을 이 화면에 끌어 놓아도 올라갑니다.');
      const upload = page.getByRole('button', { name: '이미지 올리기', exact: true });
      await expectStyles(
        upload,
        {
          'background-color': color('primaryStrong', LIGHT),
          color: color('onPrimary', LIGHT),
          'border-top-left-radius': '8px',
        },
        '주 버튼',
      );
      await expect(upload.locator('svg[aria-hidden="true"]')).toHaveCount(1);
      const title = await textRectOf(heading, '미디어');
      const [h1, hint, button] = [await rectOf(heading), await rectOf(guide), await rectOf(upload)];

      expect(hint.y, '안내는 h1 아래').toBeGreaterThanOrEqual(bottom(h1) - PX);
      expect(Math.abs(hint.x - h1.x), '왼쪽 맞춤').toBeLessThanOrEqual(PX);
      expect(button.height, '버튼 높이').toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
      expect(button.x, '버튼은 제목 글자 오른쪽').toBeGreaterThanOrEqual(right(title) - PX);
      expect(button.y, '버튼은 안내 줄 아래로 내려가지 않는다').toBeLessThan(bottom(h1));
      expect(Math.abs(middleY(button) - middleY(h1)), '같은 줄').toBeLessThanOrEqual(CONTROL_SIZE);
      expect(right(button), '화면 안').toBeLessThanOrEqual(size.width);
      await expectNoHorizontalOverflow(page, '목록');
    });

    test('열 배치(규약 2): 열 최소 폭 300·간격 20, 300이 안 되는 폭은 한 열이고 넘치지 않는다', async ({
      page,
      context,
      baseURL,
    }) => {
      await open({ page, context, baseURL }, { size });

      const grid = await rectOf(mediaList(page));
      const rects = await rectsOfCards(page);
      const columns = new Set(rects.map((rect) => Math.round(rect.x)));
      const expectedColumns = Math.max(
        1,
        Math.floor((grid.width + CARD_GAP) / (CARD_MIN_WIDTH + CARD_GAP)),
      );

      expect(rects.length).toBeGreaterThanOrEqual(SHORT_COUNT + 2);
      expect(columns.size, '열 수').toBe(Math.min(expectedColumns, rects.length));
      if (size.width === 1440) expect(columns.size, '1440(메뉴 펼침)은 3열').toBe(3);
      if (size.width <= 375) expect(columns.size, '좁은 화면은 한 열').toBe(1);
      for (const rect of rects) {
        if (grid.width >= CARD_MIN_WIDTH) {
          expect(rect.width, '카드 최소 폭').toBeGreaterThanOrEqual(CARD_MIN_WIDTH - PX);
        }
        expect(rect.x, '카드가 목록 왼쪽 안').toBeGreaterThanOrEqual(grid.x - PX);
        expect(right(rect), '카드가 목록 오른쪽 안').toBeLessThanOrEqual(right(grid) + PX);
        expect(Math.abs(rect.width - rects[0]!.width), '카드 폭이 모두 같다').toBeLessThanOrEqual(
          PX,
        );
      }
      const rows = rowsOf(rects);
      const [first] = rows;
      for (const [left, next] of first!
        .slice(0, -1)
        .map((index, at) => [index, first![at + 1]!] as const)) {
        expect(
          Math.abs(rects[next!]!.x - right(rects[left]!) - CARD_GAP),
          '가로 간격',
        ).toBeLessThanOrEqual(PX);
      }
      for (let at = 1; at < rows.length; at += 1) {
        const above = rects[rows[at - 1]![0]!]!;
        const below = rects[rows[at]![0]!]!;
        expect(Math.abs(below.y - bottom(above) - CARD_GAP), '세로 간격').toBeLessThanOrEqual(PX);
      }
      await expectNoHorizontalOverflow(page, '목록');
    });

    test('카드(규약 3): 1px admin-line·radius 12, 위 16:9 미리보기는 카드 폭 전체, 아래에 이름 → 메타 → 작업 줄(사용처 왼쪽, 아이콘 오른쪽)', async ({
      page,
      context,
      baseURL,
    }) => {
      const names = await open({ page, context, baseURL }, { size });
      const card = cardOf(page, names.used);

      await expectStyles(
        card,
        {
          'border-top-width': '1px',
          'border-top-color': color('adminLine', LIGHT),
          'border-top-left-radius': CARD_RADIUS,
          'background-color': color('surface', LIGHT),
        },
        '카드',
      );
      const box = await rectOf(card);
      const preview = await rectOf(previewOf(card));
      const image = card.locator('img');
      await expectStyles(image, { 'object-fit': 'cover' }, '미리보기 이미지');
      await expect(image).toHaveAttribute('alt', '');
      await expect(image).toHaveAttribute('loading', 'lazy');
      expect(
        Math.abs(preview.width - (box.width - BORDER * 2)),
        '카드 폭 전체',
      ).toBeLessThanOrEqual(PX);
      expect(Math.abs(preview.width / preview.height - RATIO_16_9), '16:9').toBeLessThanOrEqual(
        RATIO_TOLERANCE,
      );
      expect(preview.y - box.y, '미리보기는 카드 맨 위').toBeLessThanOrEqual(BORDER + PX);

      const title = await rectOf(card.getByRole('heading', { level: 2 }));
      const meta = await rectOf(card.getByText(/ × .* · .* KB · /));
      const tagLocator = card.getByText('사용 1곳', { exact: true });
      const tag = await rectOf(tagLocator);
      const download = await rectOf(card.getByRole('link', { name: /다운로드$/ }));
      const copy = await rectOf(card.getByRole('button', { name: /주소 복사$/ }));
      const remove = await rectOf(deleteOf(card));
      expect(title.y, '이름이 미리보기 아래').toBeGreaterThanOrEqual(bottom(preview) - PX);
      expect(meta.y, '메타가 이름 아래').toBeGreaterThanOrEqual(bottom(title) - PX);
      expect(tag.y, '작업 줄이 메타 아래').toBeGreaterThanOrEqual(bottom(meta) - PX);
      expect(right(tag), '사용처는 아이콘 왼쪽').toBeLessThanOrEqual(download.x + PX);
      expect(download.x, '다운로드 → 주소 복사 → 삭제 순서').toBeLessThan(copy.x);
      expect(copy.x).toBeLessThan(remove.x);
      expect(right(remove), '아이콘은 카드 오른쪽').toBeGreaterThan(box.x + box.width / 2);
      expect(right(remove), '카드 안').toBeLessThanOrEqual(right(box) + PX);
      expect(Math.abs(middleY(tag) - middleY(remove)), '같은 줄').toBeLessThanOrEqual(CONTROL_SIZE);
    });

    test('사용처 표시(규약 3): "사용 N곳"은 info·"미사용"은 neutral, 높이 26에 점이 없다', async ({
      page,
      context,
      baseURL,
    }) => {
      const names = await open({ page, context, baseURL }, { size });
      const used = cardOf(page, names.used).getByText('사용 1곳', { exact: true });
      const unused = cardOf(page, names.short(1)).getByText('미사용', { exact: true });

      await expectStyles(
        used,
        {
          'background-color': rgb(INFO_COLORS.light[0]),
          color: rgb(INFO_COLORS.light[1]),
        },
        '사용 N곳',
      );
      expect((await rectOf(used)).height, '높이 26').toBeCloseTo(TAG_HEIGHT, 0);
      expect((await rectOf(unused)).height, '높이 26').toBeCloseTo(TAG_HEIGHT, 0);
      for (const tag of [used, unused]) {
        const hasDot = await tag.evaluate(
          (element, dot) =>
            [...element.querySelectorAll('*')].some((child) => {
              const { width, height } = child.getBoundingClientRect();
              return Math.abs(width - dot) < 0.6 && Math.abs(height - dot) < 0.6;
            }),
          TAG_DOT,
        );
        expect(hasDot, '점 없음').toBe(false);
      }
    });

    test('같은 줄의 카드는 높이가 같고 작업 줄은 카드 바닥에 맞는다(긴 이름 카드와 짧은 이름 카드)', async ({
      page,
      context,
      baseURL,
    }) => {
      const names = await open({ page, context, baseURL }, { size });

      const rects = await rectsOfCards(page);
      const rows = rowsOf(rects);
      const first = rows[0]!;
      for (const row of rows) {
        const heights = row.map((index) => rects[index]!.height);
        expect(Math.max(...heights) - Math.min(...heights), '같은 줄 높이').toBeLessThanOrEqual(PX);
      }
      const all = await cards(page).all();
      const gapsToBottom = await Promise.all(
        first.map(async (index) => {
          const remove = await rectOf(deleteOf(all[index]!));
          return bottom(rects[index]!) - bottom(remove);
        }),
      );
      expect(
        Math.max(...gapsToBottom) - Math.min(...gapsToBottom),
        '작업 줄이 바닥에 맞는다',
      ).toBeLessThanOrEqual(PX);
      if (first.length >= 2) {
        const longLines = await lineCountOf(
          cardOf(page, names.long).getByRole('heading', { level: 2 }),
        );
        expect(longLines, '긴 이름은 줄을 바꿔 두 줄 이상').toBeGreaterThanOrEqual(2);
        const shortLines = await lineCountOf(
          cardOf(page, names.short(SHORT_COUNT)).getByRole('heading', { level: 2 }),
        );
        expect(shortLines, '짧은 이름은 한 줄').toBe(1);
      }
    });

    test('긴 파일 이름은 줄바꿈하고 카드·화면 밖으로 넘치지 않는다', async ({
      page,
      context,
      baseURL,
    }) => {
      const names = await open({ page, context, baseURL }, { size });
      const card = cardOf(page, names.long);

      const heading = await rectOf(card.getByRole('heading', { level: 2 }));
      const box = await rectOf(card);
      expect(
        await lineCountOf(card.getByRole('heading', { level: 2 })),
        '두 줄 이상',
      ).toBeGreaterThanOrEqual(2);
      expect(right(heading), '이름이 카드 안').toBeLessThanOrEqual(right(box) + PX);
      expect(right(box), '카드가 화면 안').toBeLessThanOrEqual(size.width);
      await expectNoHorizontalOverflow(page, '긴 이름');
    });

    test('문서 카드(규약 3): 같은 16:9 칸에 FileText와 "PDF", 가로·세로 없는 메타', async ({
      page,
      context,
      baseURL,
    }) => {
      const names = await open({ page, context, baseURL }, { size, search: '?kind=document' });
      const card = cardOf(page, names.documents);

      await expect(card).toBeVisible();
      await expect(card.locator('img')).toHaveCount(0);
      await expect(card.getByText('PDF', { exact: true })).toBeVisible();
      await expect(card.locator('svg.lucide-file-text')).toHaveCount(1);
      await expect(card.getByRole('button', { name: /크게 보기$/ })).toHaveCount(0);
      // M4-U8f 규약 8: 예전에는 누를 수 없는 칸이었다. 이제 같은 칸이 "<이름> 상세 보기" 버튼이다(크기·위치는 그대로).
      await expect(
        card.getByRole('button', { name: `${names.documents} 상세 보기`, exact: true }),
      ).toHaveCount(1);
      const preview = await rectOf(previewOf(card));
      const box = await rectOf(card);
      expect(Math.abs(preview.width / preview.height - RATIO_16_9), '16:9').toBeLessThanOrEqual(
        RATIO_TOLERANCE,
      );
      expect(
        Math.abs(preview.width - (box.width - BORDER * 2)),
        '카드 폭 전체',
      ).toBeLessThanOrEqual(PX);
      expect(await card.innerText()).not.toContain('×');
      await expectNoHorizontalOverflow(page, '문서 목록');
    });

    test('터치 영역 44(규약 18): 탭·미사용만·올리기·카드의 아이콘 버튼', async ({
      page,
      context,
      baseURL,
    }) => {
      const names = await open({ page, context, baseURL }, { size });
      const card = cardOf(page, names.used);

      const targets = {
        '이미지 탭': page.getByRole('tab', { name: '이미지', exact: true }),
        '문서 탭': page.getByRole('tab', { name: '문서', exact: true }),
        미사용만: page.locator('label', { hasText: '미사용만' }),
        올리기: page.getByRole('button', { name: '이미지 올리기', exact: true }),
        다운로드: card.getByRole('link', { name: /다운로드$/ }),
        '주소 복사': card.getByRole('button', { name: /주소 복사$/ }),
        삭제: deleteOf(card),
        '크게 보기': card.getByRole('button', { name: /크게 보기$/ }),
      };
      for (const [label, locator] of Object.entries(targets)) {
        const rect = await rectOf(locator);
        expect(rect.height, `${label} 높이`).toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
        if (label !== '미사용만')
          expect(rect.width, `${label} 폭`).toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
      }
    });
  });
}

test.describe('관리자 미디어 카드 색', () => {
  test('1440 Dark: 카드 선·배경, 제목, 사용처 색이 Dark 토큰이다', async ({
    page,
    context,
    baseURL,
  }) => {
    const names = await open({ page, context, baseURL }, { size: DESKTOP, theme: DARK });
    const card = cardOf(page, names.used);

    await expectStyles(
      card,
      {
        'border-top-color': color('adminLine', DARK),
        'background-color': color('surface', DARK),
      },
      'Dark 카드',
    );
    await expectStyles(
      page.getByRole('heading', { level: 1, name: '미디어', exact: true }),
      { color: color('strong', DARK) },
      'Dark h1',
    );
    await expectStyles(
      card.getByText('사용 1곳', { exact: true }),
      { 'background-color': rgb(INFO_COLORS.dark[0]), color: rgb(INFO_COLORS.dark[1]) },
      'Dark 사용처',
    );
  });
});

test.describe('관리자 미디어 카드 접근성', () => {
  for (const size of [DESKTOP, SIZES[4]]) {
    test(`axe ${sizeLabel(size)}: 카드 목록에 serious·critical 위반이 없다`, async ({
      page,
      context,
      baseURL,
    }) => {
      await open({ page, context, baseURL }, { size });

      const result = await new AxeBuilder({ page }).analyze();

      expect(result.violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual(
        [],
      );
    });
  }
});
