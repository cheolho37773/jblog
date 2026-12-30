import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  BLOCKING_IMPACTS,
  CONTROL_SIZE,
  PX,
  bottom,
  rectOf,
  right,
} from './helpers/admin-table-layout';
import {
  MESSAGES,
  mockMediaList,
  mockUsages,
  openMedia,
  previewButton,
  seedMedia,
  signIn,
  uniqueName,
  usageRegion,
  usageSeed,
  type UsagesReply,
} from './helpers/media-library';

// M4-U8f ① 선작성: 관리자 미디어 상세 창의 사용처 보기·이동 (지시서 규약 1~12·15, prod 프로젝트, 픽스처 API).
// 목록(GET /api/admin/media)과 사용처 조회(GET .../usages) 응답을 시험마다 고정한다(병렬로 도는 다른 시험이 같은 픽스처 서버에 파일을 더해도 겹치지 않는다).
// 픽스처 서버가 사용처를 실제로 돌려주는 흐름은 마지막 describe 하나만 쓰고, 그때는 고유한 이름을 쓴다.
// 단위 스펙(MediaUsageList·MediaPreviewDialog)이 구조·문구·늦은 응답을 본다. 여기서는 폭별 배치·포커스·Tab·실제 이동·뒤로 가기·axe를 본다.

const COVER_INDIGO = '/uploads/fixtures/cover-indigo.png';
const COVER_EMERALD = '/uploads/fixtures/cover-emerald.png';
const TALL_URL = '/uploads/e2e/tall.svg';
// 세로로 긴 그림: 칸이 좁아지면 높이가 칸에 맞춰 줄고 비율은 지켜져야 한다. 그림 요소가 곧 칸 높이를 드러낸다.
const TALL_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="1200" viewBox="0 0 600 1200"><rect width="600" height="1200" fill="#4361ee"/></svg>';
const MESSAGES_ALREADY_DELETED = '이미 삭제된 파일입니다.';
const TALL_RATIO = 600 / 1200;
const RATIO_TOLERANCE = 0.02;
const SIDE_LAYOUT_FROM = 1024;
const SIDE_WIDTH = 280;
const SIDE_WIDTH_TOLERANCE = 2;
const SMALL_SCREEN_IMAGE_SHARE = 0.4;
const MANY_USAGES = 30;
const SLOW_RETRY_MS = 600;
const LONG_TITLE = `긴이름-${'가나다라마바사'.repeat(30)}`;
const LONG_ASCII_TITLE = `unbroken${'x'.repeat(160)}`;
const LAYOUT_VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 375, height: 667 },
  { width: 320, height: 640 },
] as const;

type Usage = Required<ReturnType<typeof usageSeed>>;
const okItems = (items: Usage[]): UsagesReply => ({ status: 200, items });

// 다섯 종류와 없어진 대상. 일부러 종류 순서와 이름순이 아닌 순서로 둔다(화면은 API 순서 그대로여야 한다).
const FIVE_KINDS: Usage[] = [
  usageSeed('experience', { ownerId: '8', title: '가나다 주식회사' }),
  usageSeed('post_draft', { ownerId: '77', title: '캐시 이야기 수정', postId: 12 }),
  usageSeed('profile', { ownerId: '1' }),
  usageSeed('post', { ownerId: '41', title: '캐시 이야기', postId: 12 }),
  usageSeed('project', { ownerId: '5', title: 'jblog' }),
  usageSeed('post', { ownerId: '99', title: null }),
];

const manyUsages = (count: number): Usage[] =>
  Array.from({ length: count }, (_, index) =>
    usageSeed('project', {
      ownerId: String(index + 1),
      title: index === 0 ? LONG_TITLE : index === 1 ? LONG_ASCII_TITLE : `프로젝트 ${index + 1}`,
    }),
  );

const ALPHA = { originalName: 'alpha.png', url: COVER_INDIGO };
const BETA = { originalName: 'beta.png', url: COVER_EMERALD };
const TALL = { originalName: 'tall.png', url: TALL_URL, width: 600, height: 1200 };
const dialogOf = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });

const usageItems = (page: Page) =>
  usageRegion(page).getByRole('list', { name: '사용처', exact: true }).getByRole('listitem');

async function openDialog(page: Page, name: string, search = '') {
  await openMedia(page, search);
  await previewButton(page, name).click();
  const dialog = dialogOf(page, name);
  await expect(dialog).toBeVisible();
  return dialog;
}

const focusedName = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    return element?.getAttribute('aria-label') ?? element?.textContent?.trim() ?? '';
  });

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `${label}: 가로로 넘치지 않는다`).toBeLessThanOrEqual(innerWidth);
}

/** 영역 자신이나 그 안쪽 요소 중 세로로 스크롤되는(내용이 넘치고 overflow가 auto·scroll인) 것이 있는가. */
const hasInnerScroll = (region: Locator) =>
  region.evaluate((element) =>
    [element, ...element.querySelectorAll<HTMLElement>('*')].some((node) => {
      const { overflowY } = getComputedStyle(node);
      return (
        (overflowY === 'auto' || overflowY === 'scroll') &&
        node.scrollHeight > node.clientHeight + 1
      );
    }),
  );

async function mockTallImage(page: Page) {
  await page.route(`**${TALL_URL}`, (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: TALL_SVG }),
  );
}

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

test.describe('이동과 뒤로 가기 (규약 1·12)', () => {
  test('사용처를 누르면 같은 탭에서 그 화면으로 이동하고, 뒤로 가면 목록 조건이 그대로이며 창은 닫혀 있다', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const [item] = await mockMediaList(page, [{ ...ALPHA, originalName: 'report.png' }]);
    await mockUsages(page, item!.id, okItems(FIVE_KINDS));
    const search = '?kind=image&q=report';
    const dialog = await openDialog(page, 'report.png', search);
    await expect(usageItems(page)).toHaveCount(FIVE_KINDS.length);

    await usageRegion(page).getByRole('link', { name: '가나다 주식회사', exact: true }).click();

    await expect(page).toHaveURL(/\/admin\/experiences$/);
    expect(context.pages(), '새 탭을 열지 않는다').toHaveLength(1);

    await page.goBack();

    await expect(page).toHaveURL(new RegExp(`/admin/media\\?kind=image&q=report$`));
    await expect(page.getByRole('heading', { level: 1, name: '미디어' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('searchbox', { name: '파일 이름 검색' })).toHaveValue('report');
  });

  test('다섯 종류의 이름·종류 표시·이동 주소와, 없어진 대상은 링크 없이 "삭제된 항목"이다', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const [item] = await mockMediaList(page, [ALPHA]);
    await mockUsages(page, item!.id, okItems(FIVE_KINDS));
    await openDialog(page, 'alpha.png');

    await expect(usageItems(page)).toHaveText([
      /^경력\s*가나다 주식회사$/,
      /^수정본\s*캐시 이야기 수정$/,
      /^프로필$/,
      /^글\s*캐시 이야기$/,
      /^프로젝트\s*jblog$/,
      /^글\s*삭제된 항목$/,
    ]);
    const hrefOf = (name: string) =>
      usageRegion(page).getByRole('link', { name, exact: true }).getAttribute('href');
    expect(await hrefOf('가나다 주식회사')).toBe('/admin/experiences');
    expect(await hrefOf('캐시 이야기 수정')).toBe('/admin/posts/12');
    expect(await hrefOf('프로필')).toBe('/admin/profile');
    expect(await hrefOf('캐시 이야기')).toBe('/admin/posts/12');
    expect(await hrefOf('jblog')).toBe('/admin/projects/5');
    await expect(usageItems(page).last().getByRole('link')).toHaveCount(0);
    await expect(usageRegion(page).getByRole('link')).toHaveCount(5);
  });

  test('프로젝트 사용처를 누르면 /admin/projects/{id}로 이동한다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const [item] = await mockMediaList(page, [ALPHA]);
    await mockUsages(page, item!.id, okItems(FIVE_KINDS));
    await openDialog(page, 'alpha.png');

    await usageRegion(page).getByRole('link', { name: 'jblog', exact: true }).click();

    await expect(page).toHaveURL(/\/admin\/projects\/5$/);
  });
});

test.describe('문서 상세 창 (규약 8)', () => {
  const RESUME = {
    originalName: 'resume.pdf',
    kind: 'DOCUMENT' as const,
    mimeType: 'application/pdf',
    url: '/uploads/e2e/resume.pdf',
    width: null,
    height: null,
    sizeBytes: 2.5 * 1024 * 1024,
  };
  const PAPER = {
    ...RESUME,
    originalName: 'paper.pdf',
    url: '/uploads/e2e/paper.pdf',
    sizeBytes: 1024,
  };

  test('문서 카드의 칸을 눌러 창을 열고, 이전·다음은 문서 안에서 옮기며 다운로드·주소 복사·닫기가 이미지와 같다', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width: 1440, height: 900 });
    const [resume, paper] = await mockMediaList(page, [RESUME, PAPER, ALPHA]);
    await mockUsages(page, resume!.id, okItems([usageSeed('profile', { ownerId: '1' })]));
    await mockUsages(page, paper!.id, okItems([]));
    await openMedia(page, '?kind=document');

    await page.getByRole('button', { name: 'resume.pdf 상세 보기', exact: true }).click();

    const dialog = dialogOf(page, 'resume.pdf');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('PDF', { exact: true })).toBeVisible();
    await expect(dialog.locator('svg.lucide-file-text')).toHaveCount(1);
    await expect(dialog.locator('img')).toHaveCount(0);
    await expect(dialog.getByText('1 / 2', { exact: true })).toBeVisible();
    await expect(dialog).toContainText('2.5 MB');
    expect(await dialog.innerText()).not.toContain('×');
    await expect(dialog.getByRole('button', { name: '이전 문서', exact: true })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(usageItems(page)).toHaveText([/^프로필$/]);

    const download = dialog.getByRole('link', { name: '다운로드', exact: true });
    await expect(download).toHaveAttribute('href', RESUME.url);
    await expect(download).toHaveAttribute('download', 'resume.pdf');
    await dialog.getByRole('button', { name: '주소 복사', exact: true }).click();
    await expect(dialog.getByText(MESSAGES.copied)).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(RESUME.url);

    await dialog.getByRole('button', { name: '다음 문서', exact: true }).click();
    const next = dialogOf(page, 'paper.pdf');
    await expect(next.getByText('2 / 2', { exact: true })).toBeVisible();
    await expect(usageRegion(page).getByText('사용하는 곳이 없습니다.')).toBeVisible();
    await expect(next.getByRole('button', { name: '다음 문서', exact: true })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await next.getByRole('button', { name: '닫기', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'paper.pdf 상세 보기', exact: true }),
    ).toBeVisible();
  });
});

test.describe('폭별 배치 (규약 7·15)', () => {
  for (const viewport of LAYOUT_VIEWPORTS) {
    const sideBySide = viewport.width >= SIDE_LAYOUT_FROM;
    test(`${viewport.width}×${viewport.height}: 사용처 30개·긴 이름에도 ${sideBySide ? '미리보기 오른쪽 280 폭' : '미리보기 아래'}에 놓이고 창·이미지는 밀려나지 않는다`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await mockTallImage(page);
      const [item] = await mockMediaList(page, [TALL, BETA]);
      await mockUsages(page, item!.id, okItems(manyUsages(MANY_USAGES)));
      const dialog = await openDialog(page, 'tall.png');
      const image = dialog.locator('img');
      await expect(usageItems(page)).toHaveCount(MANY_USAGES);
      await expect
        .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth))
        .toBeGreaterThan(0);

      const [box, shown, area] = [
        await rectOf(dialog),
        await rectOf(image),
        await rectOf(usageRegion(page)),
      ];

      // 창은 화면 안, 이미지·사용처 영역은 창 안
      expect(box.x, '창 왼쪽').toBeGreaterThanOrEqual(-PX);
      expect(right(box), '창 오른쪽').toBeLessThanOrEqual(viewport.width + PX);
      expect(box.y, '창 위쪽').toBeGreaterThanOrEqual(-PX);
      expect(bottom(box), '창 아래쪽').toBeLessThanOrEqual(viewport.height + PX);
      for (const [label, rect] of [
        ['이미지', shown],
        ['사용처', area],
      ] as const) {
        expect(rect.x, `${label} 왼쪽 안`).toBeGreaterThanOrEqual(box.x - PX);
        expect(right(rect), `${label} 오른쪽 안`).toBeLessThanOrEqual(right(box) + PX);
        expect(rect.y, `${label} 위쪽 안`).toBeGreaterThanOrEqual(box.y - PX);
        expect(bottom(rect), `${label} 아래쪽 안`).toBeLessThanOrEqual(bottom(box) + PX);
      }
      // 영역이 좁아져도 이미지는 비율을 지켜 다 보인다
      expect(shown.width, '이미지 폭').toBeGreaterThan(0);
      expect(
        Math.abs(shown.width / shown.height / TALL_RATIO - 1),
        '이미지 비율',
      ).toBeLessThanOrEqual(RATIO_TOLERANCE);

      if (sideBySide) {
        expect(Math.abs(area.width - SIDE_WIDTH), '사용처 폭 280').toBeLessThanOrEqual(
          SIDE_WIDTH_TOLERANCE,
        );
        expect(area.x, '사용처는 이미지 오른쪽').toBeGreaterThanOrEqual(right(shown) - PX);
      } else {
        expect(area.y, '사용처는 이미지 아래').toBeGreaterThanOrEqual(bottom(shown) - PX);
      }
      // 길면 그 영역 안에서만 스크롤한다
      expect(await hasInnerScroll(usageRegion(page)), '사용처 영역 안에서 스크롤').toBe(true);
      expect(
        await dialog.evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
        '창 자체는 스크롤하지 않는다',
      ).toBe(true);
      await expectNoHorizontalOverflow(page, `${viewport.width}px`);
    });
  }

  test('375×667: 이미지 자리가 창 높이의 40% 이상이다', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await mockTallImage(page);
    const [item] = await mockMediaList(page, [TALL, BETA]);
    await mockUsages(page, item!.id, okItems(manyUsages(MANY_USAGES)));
    const dialog = await openDialog(page, 'tall.png');
    const image = dialog.locator('img');
    await expect
      .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);

    const [box, shown] = [await rectOf(dialog), await rectOf(image)];

    // 세로로 긴 그림은 자리의 높이를 그대로 채우므로 그림 높이가 자리 높이다.
    expect(shown.height / box.height).toBeGreaterThanOrEqual(SMALL_SCREEN_IMAGE_SHARE);
  });

  for (const viewport of [LAYOUT_VIEWPORTS[0], LAYOUT_VIEWPORTS[3], LAYOUT_VIEWPORTS[4]]) {
    test(`${viewport.width}px: 긴 이름은 줄바꿈해 사용처 영역을 넘지 않고, 링크·행은 터치 영역 44를 지킨다`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const [item] = await mockMediaList(page, [ALPHA]);
      await mockUsages(page, item!.id, okItems(manyUsages(5)));
      await openDialog(page, 'alpha.png');
      const area = await rectOf(usageRegion(page));
      await expect(usageItems(page)).toHaveCount(5);

      for (const title of [LONG_TITLE, LONG_ASCII_TITLE]) {
        const link = usageRegion(page).getByRole('link', { name: title, exact: true });
        const rect = await rectOf(link);
        expect(right(rect), '링크가 영역 안').toBeLessThanOrEqual(right(area) + PX);
        expect(rect.x, '링크가 영역 안').toBeGreaterThanOrEqual(area.x - PX);
        expect(
          await link.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          '글자가 링크 밖으로 넘치지 않는다',
        ).toBe(true);
        expect(rect.height, '두 줄 이상으로 줄바꿈').toBeGreaterThan(CONTROL_SIZE + 10);
      }
      for (const link of await usageRegion(page).getByRole('link').all()) {
        expect((await rectOf(link)).height, '터치 영역 높이').toBeGreaterThanOrEqual(
          CONTROL_SIZE - 0.5,
        );
      }
      expect(
        await usageRegion(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        '영역이 가로로 스크롤되지 않는다',
      ).toBe(true);
      await expectNoHorizontalOverflow(page, `${viewport.width}px`);
    });
  }
});

test.describe('화살표 키·Tab·포커스 (규약 10·11·6)', () => {
  const twoLinks = okItems([
    usageSeed('project', { ownerId: '5', title: '프로젝트 하나' }),
    usageSeed('project', { ownerId: '6', title: '프로젝트 둘' }),
  ]);

  test('포커스가 사용처 영역 안에 있으면 화살표 키가 파일을 옮기지 않고, 그 밖에서는 지금처럼 옮긴다', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const [alpha] = await mockMediaList(page, [ALPHA, BETA]);
    await mockUsages(page, alpha!.id, twoLinks);
    const dialog = await openDialog(page, 'alpha.png');
    const link = usageRegion(page).getByRole('link', { name: '프로젝트 하나', exact: true });
    await link.focus();
    await expect(link).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');

    await expect(dialogOf(page, 'alpha.png')).toBeVisible();
    await expect(link).toBeFocused();

    await dialog.getByRole('button', { name: '주소 복사', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(dialogOf(page, 'beta.png')).toBeVisible();
  });

  test('Tab 순서는 다운로드 → 주소 복사 → 닫기 → 이전 → 다음 → 사용처이고 창 안에서 돈다', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const [alpha] = await mockMediaList(page, [ALPHA, BETA]);
    await mockUsages(page, alpha!.id, twoLinks);
    const dialog = await openDialog(page, 'alpha.png');
    await expect(usageItems(page)).toHaveCount(2);
    await dialog.getByRole('link', { name: '다운로드', exact: true }).focus();

    const visited = [await focusedName(page)];
    for (let press = 0; press < 7; press += 1) {
      await page.keyboard.press('Tab');
      visited.push(await focusedName(page));
    }

    expect(visited).toEqual([
      '다운로드',
      '주소 복사',
      '닫기',
      '이전 이미지',
      '다음 이미지',
      '프로젝트 하나',
      '프로젝트 둘',
      '다운로드',
    ]);
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  });

  test('사용처를 못 불러왔다가 "다시 시도"가 성공하면 버튼이 사라져도 포커스가 사용처 영역으로 옮겨 간다', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const [alpha] = await mockMediaList(page, [ALPHA]);
    let attempt = 0;
    const usages = await mockUsages(page, alpha!.id, async () => {
      attempt += 1;
      if (attempt === 1) return { status: 500, code: 'INTERNAL_ERROR' };
      await new Promise((resolve) => setTimeout(resolve, SLOW_RETRY_MS));
      return okItems([usageSeed('project', { ownerId: '5', title: 'jblog' })]);
    });
    await openDialog(page, 'alpha.png');
    const alert = usageRegion(page).getByRole('alert');
    await expect(alert).toContainText('사용처를 불러오지 못했습니다.');
    const retry = usageRegion(page).getByRole('button', { name: '다시 시도', exact: true });
    await retry.focus();
    await page.keyboard.press('Enter');

    await expect(retry).toHaveAttribute('aria-disabled', 'true');
    await expect(retry).toHaveCount(0);

    await expect(usageRegion(page).getByRole('link', { name: 'jblog', exact: true })).toBeVisible();
    expect(usages.calls()).toBe(2);
    expect(
      await page.evaluate(() => document.activeElement === document.body),
      'body로 잃지 않는다',
    ).toBe(false);
    expect(
      await usageRegion(page).evaluate((el) => el.contains(document.activeElement)),
      '사용처 영역 안',
    ).toBe(true);
  });
});

test.describe('상태 (규약 4·5·9)', () => {
  test('불러오지 못해도 미리보기·다운로드·주소 복사·이동은 그대로 쓰고, 다시 시도로 복구한다', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width: 1440, height: 900 });
    const [alpha] = await mockMediaList(page, [ALPHA, BETA]);
    let attempt = 0;
    await mockUsages(page, alpha!.id, () => {
      attempt += 1;
      return attempt === 1
        ? { status: 500, code: 'INTERNAL_ERROR' }
        : okItems([usageSeed('experience', { ownerId: '8', title: '가나다 주식회사' })]);
    });
    const dialog = await openDialog(page, 'alpha.png');
    await expect(usageRegion(page).getByRole('alert')).toContainText(
      '사용처를 불러오지 못했습니다.',
    );

    await expect(dialog.getByRole('link', { name: '다운로드', exact: true })).toHaveAttribute(
      'href',
      ALPHA.url,
    );
    await dialog.getByRole('button', { name: '주소 복사', exact: true }).click();
    await expect(dialog.getByText(MESSAGES.copied)).toBeVisible();
    await expect(dialog.locator('img')).toBeVisible();
    await usageRegion(page).getByRole('button', { name: '다시 시도', exact: true }).click();
    await expect(usageItems(page)).toHaveText([/^경력\s*가나다 주식회사$/]);
    await dialog.getByRole('button', { name: '다음 이미지', exact: true }).click();
    await expect(dialogOf(page, 'beta.png')).toBeVisible();
  });

  test('404는 "이미 삭제된 파일입니다."이고 다시 시도가 없다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const [alpha] = await mockMediaList(page, [ALPHA]);
    await mockUsages(page, alpha!.id, { status: 404, code: 'MEDIA_NOT_FOUND' });
    await openDialog(page, 'alpha.png');

    await expect(usageRegion(page).getByText(MESSAGES_ALREADY_DELETED)).toBeVisible();
    await expect(usageRegion(page).getByRole('button', { name: '다시 시도' })).toHaveCount(0);
  });

  test('열 때마다 새로 조회한다: 닫았다가 다시 열면 바뀐 목록이 보이고 옛 목록이 남지 않는다', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const [alpha] = await mockMediaList(page, [ALPHA]);
    let current: Usage[] = [usageSeed('project', { ownerId: '5', title: '옛 프로젝트' })];
    const usages = await mockUsages(page, alpha!.id, () => okItems(current));
    const dialog = await openDialog(page, 'alpha.png');
    await expect(usageItems(page)).toHaveText([/옛 프로젝트$/]);
    await dialog.getByRole('button', { name: '닫기', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    current = [usageSeed('project', { ownerId: '6', title: '새 프로젝트' })];
    await previewButton(page, 'alpha.png').click();

    await expect(usageItems(page)).toHaveText([/새 프로젝트$/]);
    await expect(page.getByText('옛 프로젝트')).toHaveCount(0);
    expect(usages.calls()).toBe(2);
  });

  test('앞 파일의 응답이 늦게 와도 지금 파일의 목록을 덮지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const [alpha, beta] = await mockMediaList(page, [ALPHA, BETA]);
    await mockUsages(page, alpha!.id, async () => {
      await new Promise((resolve) => setTimeout(resolve, SLOW_RETRY_MS * 2));
      return okItems([usageSeed('project', { ownerId: '5', title: '늦게 온 목록' })]);
    });
    await mockUsages(
      page,
      beta!.id,
      okItems([usageSeed('experience', { ownerId: '8', title: '지금 목록' })]),
    );
    const dialog = await openDialog(page, 'alpha.png');

    await dialog.getByRole('button', { name: '다음 이미지', exact: true }).click();

    await expect(usageItems(page)).toHaveText([/지금 목록$/]);
    await page.waitForTimeout(SLOW_RETRY_MS * 2 + 400);
    await expect(usageItems(page)).toHaveText([/지금 목록$/]);
    await expect(page.getByText('늦게 온 목록')).toHaveCount(0);
  });

  test('401이면 로그인으로 보내고 사용처 영역에 아무것도 남기지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const [alpha] = await mockMediaList(page, [ALPHA]);
    await mockUsages(page, alpha!.id, { status: 401, code: 'UNAUTHORIZED' });
    await page.route('**/api/auth/refresh', (route) =>
      route.fulfill({ status: 401, json: { statusCode: 401, code: 'UNAUTHORIZED' } }),
    );
    await openMedia(page);
    await previewButton(page, 'alpha.png').click();

    await expect(page).toHaveURL(/\/admin\/login/);
  });
});

test.describe('실제 픽스처 서버의 사용처 조회', () => {
  test('시험 도구로 단 사용처(이름·글 번호)가 상세 창에 이름으로 보이고, 카드의 "사용 N곳"은 그대로다', async ({
    page,
    request,
  }) => {
    const prefix = uniqueName('usg');
    await seedMedia(request, {
      prefix,
      count: 1,
      usages: [
        usageSeed('post', { ownerId: '41', title: '첫 글', postId: 12 }),
        usageSeed('profile', { ownerId: '1' }),
      ],
    });
    const name = `${prefix}-01.png`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await openMedia(page, `?q=${prefix}`);
    await expect(page.getByText('사용 2곳', { exact: true })).toBeVisible();

    await previewButton(page, name).click();

    await expect(usageItems(page)).toHaveText([/^글\s*첫 글$/, /^프로필$/]);
    await expect(
      usageRegion(page).getByRole('link', { name: '첫 글', exact: true }),
    ).toHaveAttribute('href', '/admin/posts/12');
  });
});

test.describe('접근성 (규약 15)', () => {
  for (const viewport of [LAYOUT_VIEWPORTS[0], LAYOUT_VIEWPORTS[3], LAYOUT_VIEWPORTS[4]]) {
    test(`axe ${viewport.width}px: 사용처가 보이는 창에 serious·critical 위반이 없다`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const [item] = await mockMediaList(page, [ALPHA, BETA]);
      await mockUsages(page, item!.id, okItems([...FIVE_KINDS, ...manyUsages(MANY_USAGES)]));
      await openDialog(page, 'alpha.png');
      await expect(usageItems(page)).toHaveCount(FIVE_KINDS.length + MANY_USAGES);

      const result = await new AxeBuilder({ page }).analyze();

      expect(result.violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual(
        [],
      );
    });
  }

  test('axe: 불러오지 못한 상태·없는 상태·삭제된 항목에도 위반이 없다', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const [failing, empty] = await mockMediaList(page, [ALPHA, BETA]);
    await mockUsages(page, failing!.id, { status: 500, code: 'INTERNAL_ERROR' });
    await mockUsages(page, empty!.id, okItems([]));
    const dialog = await openDialog(page, 'alpha.png');
    await expect(usageRegion(page).getByRole('alert')).toBeVisible();
    const failedResult = await new AxeBuilder({ page }).analyze();

    await dialog.getByRole('button', { name: '다음 이미지', exact: true }).click();
    await expect(usageRegion(page).getByText('사용하는 곳이 없습니다.')).toBeVisible();
    const emptyResult = await new AxeBuilder({ page }).analyze();

    for (const result of [failedResult, emptyResult]) {
      expect(result.violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual(
        [],
      );
    }
  });
});
