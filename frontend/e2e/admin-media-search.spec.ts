import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { ADMIN_MEDIA_PATH } from './fixtures/server';
import {
  BLOCKING_IMPACTS,
  CONTROL_SIZE,
  PX,
  rectOf,
  right,
  SIZES,
} from './helpers/admin-table-layout';
import {
  cardOf,
  cards,
  chooseViaButton,
  documentTab,
  fetchMedia,
  imageTab,
  mediaList,
  mockMediaList,
  openMedia,
  pinUploadedOnTop,
  pngFile,
  previewButton,
  seedMedia,
  signIn,
  uniqueName,
  uploadButton,
  COVER_PNG,
} from './helpers/media-library';
import { waitForFonts } from './helpers/theme';

// M4-U8d ① 선작성: 관리자 미디어 파일 이름 검색 (지시서 동작 규약 2~11, prod 프로젝트, 픽스처 API).
// 픽스처 GET /api/admin/media는 서버(M4-U8c)처럼 `q`(이름 부분 일치·대소문자 무시·NFC/NFD)를 걸러 준다.
// 다른 시험이 같은 서버 목록에 파일을 더하므로 시험마다 고유한 검색 토큰을 이름에 넣고, 그 토큰으로 검색해 내 파일만 본다.
// 배치 시험은 목록을 고정(mockMediaList)한다. 모든 폭 × 테마를 곱하지 않는다(폭 5개 × Light 한 번).
// 시각 회귀(기준 이미지)는 이 파일이 아니라 CI가 맡는다.

const NO_REQUEST_WAIT_MS = 700;
const LATE_RESPONSE_MS = 1_500;
const NO_RESULT = '검색 결과가 없습니다.';
const SEARCH_FIELD_WIDTH = 288;
const PAGE_SIZE = 20;
const DESKTOP = SIZES[0];
const LAPTOP = SIZES[1];
const TABLET = SIZES[2];
const NARROW = [SIZES[3], SIZES[4]] as const;

const searchField = (page: Page) =>
  page.getByRole('searchbox', { name: '파일 이름 검색', exact: true });
const searchForm = (page: Page) => page.locator('main').getByRole('search');
const unusedCheckbox = (page: Page) => page.getByRole('checkbox', { name: '미사용만' });
const unusedLabel = (page: Page) => page.locator('label', { hasText: '미사용만' });
const kindTabs = (page: Page) => page.getByRole('tablist', { name: '파일 종류' });
const noResult = (page: Page) => page.getByText(NO_RESULT, { exact: true });
const confirmDialog = (page: Page) => page.getByRole('dialog', { name: '파일을 삭제할까요?' });

const urlSearch = (page: Page) => new URL(page.url()).search;
const expectUrlSearch = (page: Page, expected: string) =>
  expect.poll(() => urlSearch(page), { message: '주소의 쿼리' }).toBe(expected);
const shownNames = (page: Page) => cards(page).getByRole('heading', { level: 2 }).allInnerTexts();
const expectShown = (page: Page, names: string[]) =>
  expect
    .poll(async () => [...(await shownNames(page))].sort(), { message: '보이는 카드' })
    .toEqual([...names].sort());

/** 페이지가 보낸 목록 조회(GET /api/admin/media)의 쿼리를 보낸 순서대로 모은다. */
function recordListQueries(page: Page): URLSearchParams[] {
  const queries: URLSearchParams[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === ADMIN_MEDIA_PATH) {
      queries.push(url.searchParams);
    }
  });
  return queries;
}

let tokens: string[] = [];
/** 이 시험만의 검색 토큰(소문자·숫자·하이픈). 끝에서 이 토큰이 든 파일을 지운다. */
function newToken(label: string): string {
  const token = uniqueName(`s-${label}`);
  tokens.push(token);
  return token;
}

/** 이름을 정해 실제 올리기 API로 파일을 만든다(시험 도구는 소문자·숫자·하이픈 이름만 받는다). */
async function uploadAs(context: BrowserContext, name: string): Promise<void> {
  const response = await context.request.post(ADMIN_MEDIA_PATH, {
    headers: { 'X-Requested-With': 'jblog' },
    multipart: { kind: 'image', file: { name, mimeType: 'image/png', buffer: COVER_PNG } },
  });
  expect(response.status(), `${name} 올리기`).toBe(201);
}

async function removeByToken(context: BrowserContext, token: string): Promise<void> {
  for (const kind of ['image', 'document']) {
    const items = await fetchMedia(
      context,
      `kind=${kind}&q=${encodeURIComponent(token)}&page=1&size=50`,
    );
    for (const item of items) {
      await context.request.delete(`${ADMIN_MEDIA_PATH}/${item.id}`, {
        headers: { 'X-Requested-With': 'jblog' },
      });
    }
  }
}

test.beforeEach(async ({ context, baseURL }) => {
  tokens = [];
  await signIn(context, baseURL!);
});

test.afterEach(async ({ context }) => {
  for (const token of tokens) await removeByToken(context, token);
});

// ───────────────────────── 주소와 요청 (규약 2·3) ─────────────────────────

test.describe('주소와 요청', () => {
  test('입력을 멈추면 300ms 뒤 주소에 q가 담기고 그 q로 한 번 조회한다. 목록은 이름이 맞는 파일만 남는다', async ({
    page,
    request,
  }) => {
    const token = newToken('type');
    await seedMedia(request, { prefix: `${token}-alpha`, count: 2 });
    await seedMedia(request, { prefix: `${token}-beta`, count: 1 });
    await openMedia(page);
    const queries = recordListQueries(page);

    await searchField(page).fill(`${token}-alpha`);
    expect(urlSearch(page), '입력 직후에는 아직 이동하지 않는다').toBe('');
    expect(queries.filter((query) => query.has('q'))).toHaveLength(0);

    await expectUrlSearch(page, `?q=${token}-alpha`);
    await expectShown(page, [`${token}-alpha-01.png`, `${token}-alpha-02.png`]);
    const searched = queries.filter((query) => query.get('q') === `${token}-alpha`);
    expect(searched).toHaveLength(1);
    expect(searched[0]!.get('page')).toBe('1');
    expect(searched[0]!.get('kind')).toBe('image');
  });

  test('Enter는 기다리지 않고 검색하며 같은 검색을 한 번 더 보내지 않는다', async ({
    page,
    request,
  }) => {
    const token = newToken('enter');
    await seedMedia(request, { prefix: `${token}-one`, count: 1 });
    await openMedia(page);
    const queries = recordListQueries(page);

    await searchField(page).fill(token);
    await searchField(page).press('Enter');

    await expectUrlSearch(page, `?q=${token}`);
    await expectShown(page, [`${token}-one-01.png`]);
    await page.waitForTimeout(NO_REQUEST_WAIT_MS);
    expect(queries.filter((query) => query.get('q') === token)).toHaveLength(1);
  });

  test('이름은 대소문자를 구분하지 않고 앞뒤 공백은 지우고 찾는다', async ({ page, request }) => {
    const token = newToken('case');
    await seedMedia(request, { prefix: `${token}-hero`, count: 1 });
    await openMedia(page);

    await searchField(page).fill(`  ${token.toUpperCase()}-HERO  `);
    await searchField(page).press('Enter');

    await expectUrlSearch(page, `?q=${encodeURIComponent(`${token.toUpperCase()}-HERO`)}`);
    await expectShown(page, [`${token}-hero-01.png`]);
  });

  test('검색하면 쪽 번호는 1쪽으로 가고, 쪽을 옮겨도 검색어가 유지된다', async ({
    page,
    request,
  }) => {
    const token = newToken('page');
    await seedMedia(request, { prefix: token, count: PAGE_SIZE + 3 });
    await openMedia(page, `?q=${token}&page=2`);
    await expect(cards(page)).toHaveCount(3);
    await expect(searchField(page)).toHaveValue(token);

    await searchField(page).fill(`${token}-0`);
    await searchField(page).press('Enter');
    await expectUrlSearch(page, `?q=${token}-0`);

    await searchField(page).fill(token);
    await searchField(page).press('Enter');
    await expectUrlSearch(page, `?q=${token}`);
    await expect(cards(page)).toHaveCount(PAGE_SIZE);
    await page.getByRole('button', { name: '다음' }).click();
    await expectUrlSearch(page, `?q=${token}&page=2`);
    await expect(cards(page)).toHaveCount(3);
  });

  test('검색 칸을 비우면 q가 주소에서 빠지고 전체 목록으로 돌아온다', async ({ page, request }) => {
    const token = newToken('clear');
    await seedMedia(request, { prefix: token, count: 1 });
    await openMedia(page, `?q=${token}`);
    await expectShown(page, [`${token}-01.png`]);

    await searchField(page).fill('');
    await searchField(page).press('Enter');

    await expectUrlSearch(page, '');
    await expect(cards(page).first()).toBeVisible();
    expect((await shownNames(page)).length).toBeGreaterThan(0);
  });

  test('결과가 없으면 "검색 결과가 없습니다."이고, "미사용만"과 함께여도 같다', async ({
    page,
  }) => {
    const token = newToken('none');
    await openMedia(page, `?q=${token}-없는-파일`);
    await expect(noResult(page)).toBeVisible();
    await expect(cards(page)).toHaveCount(0);

    await unusedCheckbox(page).check();
    await expectUrlSearch(page, `?unused=true&q=${encodeURIComponent(`${token}-없는-파일`)}`);
    await expect(noResult(page)).toBeVisible();
    await expect(page.getByText('사용하지 않는 파일이 없습니다.')).toHaveCount(0);
  });

  test('앞 검색의 응답이 늦게 와도 지금 검색어의 목록을 덮지 않는다', async ({ page, request }) => {
    const token = newToken('late');
    await seedMedia(request, { prefix: `${token}-slow`, count: 1 });
    await seedMedia(request, { prefix: `${token}-fast`, count: 1 });
    await page.route(
      (url) => url.pathname === ADMIN_MEDIA_PATH,
      async (route) => {
        const query = new URL(route.request().url()).searchParams;
        if (route.request().method() === 'GET' && query.get('q') === `${token}-slow`) {
          await new Promise((resolve) => setTimeout(resolve, LATE_RESPONSE_MS));
        }
        return route.continue();
      },
    );
    await openMedia(page);

    await searchField(page).fill(`${token}-slow`);
    await searchField(page).press('Enter');
    await expectUrlSearch(page, `?q=${token}-slow`);
    await searchField(page).fill(`${token}-fast`);
    await searchField(page).press('Enter');
    await expectUrlSearch(page, `?q=${token}-fast`);
    await expectShown(page, [`${token}-fast-01.png`]);

    await page.waitForTimeout(LATE_RESPONSE_MS + 300);
    await expectShown(page, [`${token}-fast-01.png`]);
    await expect(searchField(page)).toHaveValue(`${token}-fast`);
    expect(urlSearch(page)).toBe(`?q=${token}-fast`);
  });
});

// ───────────────────────── 한글·특수 문자 ─────────────────────────

test.describe('한글과 특수 문자', () => {
  test('조합형(NFC)으로 검색해도 풀린 형태(NFD)로 저장된 한글 이름을 찾는다(그 반대도)', async ({
    page,
    context,
  }) => {
    const token = newToken('kor');
    const nfd = `${token}-캐시-설정.png`.normalize('NFD');
    const nfc = `${token}-리액트-훅.png`.normalize('NFC');
    expect(nfd).not.toBe(nfd.normalize('NFC'));
    await uploadAs(context, nfd);
    await uploadAs(context, nfc);
    await openMedia(page);

    await searchField(page).fill(`${token}-캐시`.normalize('NFC'));
    await searchField(page).press('Enter');
    await expectShown(page, [nfd]);

    await searchField(page).fill(`${token}-리액트`.normalize('NFD'));
    await searchField(page).press('Enter');
    await expectShown(page, [nfc]);
  });

  test('%·&·#·공백이 든 검색어는 주소에서 깨지지 않고 그 글자 그대로 찾는다', async ({
    page,
    context,
  }) => {
    const token = newToken('sym');
    const odd = `${token}-100% & #1 a.png`;
    await uploadAs(context, odd);
    await uploadAs(context, `${token}-100xx.png`);
    await openMedia(page);
    const q = `${token}-100% & #1 a`;

    await searchField(page).fill(q);
    await searchField(page).press('Enter');

    await expectShown(page, [odd]);
    expect(new URL(page.url()).searchParams.getAll('q')).toEqual([q]);
    expect(new URL(page.url()).hash).toBe('');
    await page.reload();
    await expect(searchField(page)).toHaveValue(q);
    await expectShown(page, [odd]);
  });
});

// ───────────────────────── 조건과 함께 쓰기·뒤로 가기 (규약 3·4) ─────────────────────────

test.describe('조건과 함께 쓰기', () => {
  test('탭·"미사용만"을 바꿔도 검색어가 유지되고 문서 탭에서는 문서만 찾는다', async ({ page }) => {
    const token = newToken('tabs');
    // 문서는 공유 서버 목록(다른 시험의 쪽 넘김 계산)에 더하지 않고 정해 둔 목록으로 본다. 걸러 주는 규칙은 서버와 같다.
    const document = {
      kind: 'DOCUMENT' as const,
      mimeType: 'application/pdf',
      width: null,
      height: null,
    };
    await mockMediaList(page, [
      { originalName: `${token}-free-01.png` },
      { originalName: `${token}-used-01.png`, usageCount: 1 },
      { originalName: `${token}-docfree-01.pdf`, ...document },
      { originalName: `${token}-docused-01.pdf`, usageCount: 1, ...document },
      { originalName: 'unrelated.png' },
    ]);
    await openMedia(page, `?q=${token}`);
    await expectShown(page, [`${token}-free-01.png`, `${token}-used-01.png`]);

    await unusedCheckbox(page).check();
    await expectUrlSearch(page, `?unused=true&q=${token}`);
    await expectShown(page, [`${token}-free-01.png`]);

    await documentTab(page).click();
    await expectUrlSearch(page, `?kind=document&unused=true&q=${token}`);
    await expectShown(page, [`${token}-docfree-01.pdf`]);
    await expect(searchField(page)).toHaveValue(token);

    await unusedCheckbox(page).uncheck();
    await expectUrlSearch(page, `?kind=document&q=${token}`);
    await expectShown(page, [`${token}-docfree-01.pdf`, `${token}-docused-01.pdf`]);

    await imageTab(page).click();
    await expectUrlSearch(page, `?q=${token}`);
  });

  test('글자를 치고 300ms 안에 탭이나 "미사용만"을 바꾸면 검색어가 바뀐 조건에 더해지고 되돌리지 않는다', async ({
    page,
  }) => {
    const token = newToken('quick');
    // 문서를 공유 서버 목록에 더하지 않도록 정해 둔 목록을 쓴다(걸러 주는 규칙은 서버와 같다).
    await mockMediaList(page, [
      { originalName: `${token}-img-01.png` },
      {
        originalName: `${token}-doc-01.pdf`,
        kind: 'DOCUMENT',
        mimeType: 'application/pdf',
        width: null,
        height: null,
      },
    ]);
    await openMedia(page);

    await searchField(page).fill(token);
    await documentTab(page).click();
    await expectUrlSearch(page, `?kind=document&q=${token}`);
    await page.waitForTimeout(NO_REQUEST_WAIT_MS);
    expect(urlSearch(page), '검색이 탭을 되돌리지 않는다').toBe(`?kind=document&q=${token}`);
    await expect(documentTab(page)).toHaveAttribute('aria-selected', 'true');
    await expectShown(page, [`${token}-doc-01.pdf`]);

    await searchField(page).fill(`${token}-doc`);
    await unusedCheckbox(page).check();
    await expectUrlSearch(page, `?kind=document&unused=true&q=${token}-doc`);
    await page.waitForTimeout(NO_REQUEST_WAIT_MS);
    expect(urlSearch(page)).toBe(`?kind=document&unused=true&q=${token}-doc`);
    await expect(unusedCheckbox(page)).toBeChecked();
  });

  test('새로고침·뒤로·앞으로 가기에서 검색 칸의 글자와 목록이 주소를 따른다', async ({
    page,
    request,
  }) => {
    const token = newToken('history');
    await seedMedia(request, { prefix: `${token}-aaa`, count: 1 });
    await seedMedia(request, { prefix: `${token}-bbb`, count: 1 });
    await openMedia(page);

    await searchField(page).fill(`${token}-aaa`);
    await searchField(page).press('Enter');
    await expectUrlSearch(page, `?q=${token}-aaa`);
    await searchField(page).fill(`${token}-bbb`);
    await searchField(page).press('Enter');
    await expectUrlSearch(page, `?q=${token}-bbb`);
    await expectShown(page, [`${token}-bbb-01.png`]);

    await page.goBack();
    await expectUrlSearch(page, `?q=${token}-aaa`);
    await expect(searchField(page)).toHaveValue(`${token}-aaa`);
    await expectShown(page, [`${token}-aaa-01.png`]);

    await page.goForward();
    await expectUrlSearch(page, `?q=${token}-bbb`);
    await expect(searchField(page)).toHaveValue(`${token}-bbb`);
    await expectShown(page, [`${token}-bbb-01.png`]);

    await page.goBack();
    await page.goBack();
    await expectUrlSearch(page, '');
    await expect(searchField(page)).toHaveValue('');

    await page.goForward();
    await page.reload();
    await expect(searchField(page)).toHaveValue(`${token}-aaa`);
    await expectShown(page, [`${token}-aaa-01.png`]);
  });
});

// ───────────────────────── 검색 결과에서의 동작 (규약 7·8·11) ─────────────────────────

test.describe('검색 결과에서도 같은 동작', () => {
  test('크게 보기의 이전·다음은 보고 있는 결과 안에서만 움직이고, 삭제하면 검색어는 그대로 목록이 줄어든다', async ({
    page,
    request,
  }) => {
    const token = newToken('view');
    await seedMedia(request, { prefix: `${token}-mine`, count: 3 });
    await seedMedia(request, { prefix: `${token}-zeta`, count: 1 });
    await openMedia(page, `?q=${token}-mine`);
    await expectShown(page, [
      `${token}-mine-01.png`,
      `${token}-mine-02.png`,
      `${token}-mine-03.png`,
    ]);

    await previewButton(page, `${token}-mine-02.png`).click();
    const dialog = page.getByRole('dialog', { name: `${token}-mine-02.png`, exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('2 / 3', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: '다음 이미지' }).click();
    // 목록은 최신순(03, 02, 01)이라 02의 다음은 01이고 마지막이다.
    const last = page.getByRole('dialog', { name: `${token}-mine-01.png`, exact: true });
    await expect(last).toBeVisible();
    await expect(last.getByText('3 / 3', { exact: true })).toBeVisible();
    await expect(last.getByRole('button', { name: '다음 이미지' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await cardOf(page, `${token}-mine-02.png`)
      .getByRole('button', { name: `${token}-mine-02.png 삭제` })
      .click();
    await confirmDialog(page).getByRole('button', { name: '확인' }).click();

    await expectShown(page, [`${token}-mine-01.png`, `${token}-mine-03.png`]);
    expect(urlSearch(page)).toBe(`?q=${token}-mine`);
    await expect(searchField(page)).toHaveValue(`${token}-mine`);
    await expect(
      page.locator('[aria-live="polite"]', { hasText: '파일을 삭제했습니다.' }),
    ).toBeVisible();

    await searchField(page).fill(`${token}-zeta`);
    await searchField(page).press('Enter');
    await expect(
      page.locator('[aria-live="polite"]', { hasText: '파일을 삭제했습니다.' }),
    ).toHaveCount(0);
  });

  test('검색 중에 올리면 검색어가 지워지고 1쪽에서 올린 파일이 보인다("미사용만"은 유지)', async ({
    page,
    request,
  }) => {
    const token = newToken('up');
    await seedMedia(request, { prefix: `${token}-old`, count: 2 });
    const uploaded = `${token}-new-upload.png`;
    await pinUploadedOnTop(page);
    await openMedia(page, `?unused=true&q=${token}-old`);
    await expectShown(page, [`${token}-old-01.png`, `${token}-old-02.png`]);

    await chooseViaButton(page, [pngFile(uploaded)]);

    await expectUrlSearch(page, '?unused=true');
    await expect(searchField(page)).toHaveValue('');
    await expect(cardOf(page, uploaded)).toBeVisible();
    await expect(
      page.locator('[aria-live="polite"]', { hasText: '1개를 올렸습니다.' }),
    ).toBeVisible();
  });

  test('올리기가 모두 실패하면 검색어와 검색 칸을 그대로 두고 실패 안내는 검색해도 남는다', async ({
    page,
    request,
  }) => {
    const token = newToken('fail');
    await seedMedia(request, { prefix: `${token}-old`, count: 2 });
    await openMedia(page, `?q=${token}-old`);
    await expectShown(page, [`${token}-old-01.png`, `${token}-old-02.png`]);

    // 픽스처는 파일 이름에 invalid가 든 올리기를 400 MEDIA_INVALID로 거부한다.
    await chooseViaButton(page, [pngFile(`${token}-invalid.png`)]);

    const failure = page.getByRole('alert').filter({ hasText: '올리지 못한 파일' });
    await expect(failure).toBeVisible();
    expect(urlSearch(page)).toBe(`?q=${token}-old`);
    await expect(searchField(page)).toHaveValue(`${token}-old`);

    await searchField(page).fill(`${token}-old-01`);
    await searchField(page).press('Enter');
    await expectShown(page, [`${token}-old-01.png`]);
    await expect(failure).toBeVisible();
  });
});

// ───────────────────────── 배치·포커스 (규약 10) ─────────────────────────

async function openFixed(
  page: Page,
  size: { width: number; height: number },
  { search = '', names = ['layout-a.png', 'layout-b.png'] } = {},
) {
  await mockMediaList(
    page,
    names.map((originalName) => ({ originalName })),
  );
  await page.setViewportSize(size);
  await openMedia(page, search);
  await waitForFonts(page);
  await expect(cards(page).first()).toBeVisible();
}

async function layoutOf(page: Page) {
  return {
    tabs: await rectOf(kindTabs(page)),
    unused: await rectOf(unusedLabel(page)),
    search: await rectOf(searchForm(page)),
    upload: await rectOf(uploadButton(page)),
  };
}

const centerY = (rect: { y: number; height: number }) => rect.y + rect.height / 2;
const bottomOf = (rect: { y: number; height: number }) => rect.y + rect.height;

test.describe('배치', () => {
  for (const size of [DESKTOP, LAPTOP]) {
    test(`${size.width}px: 탭·"미사용만"·검색 칸이 한 줄이고 검색 칸은 폭 288로 오른쪽 끝에 있다`, async ({
      page,
    }) => {
      await openFixed(page, size);
      const { tabs, unused, search, upload } = await layoutOf(page);

      expect(Math.abs(centerY(tabs) - centerY(search)), '같은 줄').toBeLessThanOrEqual(PX * 2);
      expect(Math.abs(centerY(unused) - centerY(search)), '같은 줄').toBeLessThanOrEqual(PX * 2);
      expect(unused.x, '"미사용만"은 탭 오른쪽').toBeGreaterThanOrEqual(right(tabs) - PX);
      expect(search.x, '검색 칸은 "미사용만" 오른쪽').toBeGreaterThanOrEqual(right(unused) - PX);
      expect(Math.abs(search.width - SEARCH_FIELD_WIDTH)).toBeLessThanOrEqual(PX);
      expect(Math.abs(right(search) - right(upload)), '오른쪽 끝').toBeLessThanOrEqual(PX);
    });
  }

  test('768px: 탭과 "미사용만"은 한 줄이고 검색 칸은 아랫줄에서 전체 폭을 쓴다', async ({
    page,
  }) => {
    await openFixed(page, TABLET);
    const { tabs, unused, search, upload } = await layoutOf(page);

    expect(
      Math.abs(centerY(tabs) - centerY(unused)),
      '탭과 "미사용만"은 한 줄',
    ).toBeLessThanOrEqual(PX * 2);
    expect(search.y, '검색 칸은 아랫줄').toBeGreaterThanOrEqual(bottomOf(tabs) - PX);
    expect(search.y).toBeGreaterThanOrEqual(bottomOf(unused) - PX);
    expect(Math.abs(search.x - tabs.x), '왼쪽 끝').toBeLessThanOrEqual(PX);
    expect(Math.abs(right(search) - right(upload)), '전체 폭(오른쪽 끝)').toBeLessThanOrEqual(PX);
    expect(search.width).toBeGreaterThan(SEARCH_FIELD_WIDTH);
  });

  for (const size of NARROW) {
    test(`${size.width}px: 탭 → "미사용만" → 검색 칸 세 줄이고 검색 칸은 전체 폭이다`, async ({
      page,
    }) => {
      await openFixed(page, size);
      const { tabs, unused, search, upload } = await layoutOf(page);

      expect(unused.y, '"미사용만"은 탭 아래').toBeGreaterThanOrEqual(bottomOf(tabs) - PX);
      expect(search.y, '검색 칸은 "미사용만" 아래').toBeGreaterThanOrEqual(bottomOf(unused) - PX);
      expect(Math.abs(search.x - tabs.x)).toBeLessThanOrEqual(PX);
      expect(Math.abs(right(search) - right(upload))).toBeLessThanOrEqual(PX);
    });
  }

  for (const size of SIZES) {
    test(`${size.width}px: 가로로 넘치지 않고 검색 칸의 터치 영역이 44 이상이다`, async ({
      page,
    }) => {
      await openFixed(page, size, { search: '?q=layout' });

      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
      const input = await rectOf(searchField(page));
      expect(input.height).toBeGreaterThanOrEqual(CONTROL_SIZE - 0.5);
      const form = await rectOf(searchForm(page));
      expect(right(form)).toBeLessThanOrEqual(innerWidth);
    });
  }

  test('긴 검색어를 넣어도 320px에서 화면이 넘치지 않는다', async ({ page }) => {
    const longQuery = '가'.repeat(120);
    // 고정 목록에 그 검색어가 든 이름의 파일이 있어야 카드가 보인다.
    await openFixed(page, SIZES[4], { search: `?q=${longQuery}`, names: [`${longQuery}.png`] });

    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  });
});

test.describe('포커스 순서', () => {
  test('탭(이미지·문서) → "미사용만" → 검색 칸 순서로 Tab이 움직이고 마지막 뒤에는 카드의 버튼이 온다', async ({
    page,
  }) => {
    await openFixed(page, DESKTOP);

    await imageTab(page).focus();
    await page.keyboard.press('Tab');
    await expect(documentTab(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(unusedCheckbox(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(searchField(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(mediaList(page).locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Shift+Tab');
    await expect(searchField(page)).toBeFocused();
  });

  test('좁은 폭(375px)에서도 같은 순서다', async ({ page }) => {
    await openFixed(page, SIZES[3]);

    await imageTab(page).focus();
    await page.keyboard.press('Tab');
    await expect(documentTab(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(unusedCheckbox(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(searchField(page)).toBeFocused();
  });

  test('검색 칸에서 글자를 치는 동안 포커스를 잃지 않는다(주소·목록이 바뀌어도)', async ({
    page,
    request,
  }) => {
    const token = newToken('focus');
    await seedMedia(request, { prefix: token, count: 2 });
    await openMedia(page);

    await searchField(page).click();
    await page.keyboard.type(token, { delay: 20 });
    await expectUrlSearch(page, `?q=${token}`);
    await expectShown(page, [`${token}-01.png`, `${token}-02.png`]);

    await expect(searchField(page)).toBeFocused();
    await expect(searchField(page)).toHaveValue(token);
  });
});

// ───────────────────────── 접근성 ─────────────────────────

test.describe('접근성', () => {
  for (const size of [DESKTOP, SIZES[4]]) {
    test(`axe ${size.width}px: 검색 결과와 결과 없음에 serious·critical 위반이 없다`, async ({
      page,
    }) => {
      await openFixed(page, size, { search: '?q=layout' });
      await expect(searchField(page)).toBeVisible();
      const withResults = await new AxeBuilder({ page }).analyze();
      expect(
        withResults.violations.filter((violation) =>
          BLOCKING_IMPACTS.includes(violation.impact ?? ''),
        ),
      ).toEqual([]);

      await page.goto('/admin/media?q=%EC%97%86%EB%8A%94-%ED%8C%8C%EC%9D%BC');
      await expect(noResult(page)).toBeVisible();
      const empty = await new AxeBuilder({ page }).analyze();
      expect(
        empty.violations.filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? '')),
      ).toEqual([]);
    });
  }
});
