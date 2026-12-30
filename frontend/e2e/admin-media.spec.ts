import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { clickMenu } from './helpers/admin-nav';
import { ADMIN_MEDIA_PATH, ADMIN_MEDIA_SEED_PATH } from './fixtures/server';
import { FIXTURE_API_ORIGIN } from './helpers/post';

// M3-12c ① 선작성: 관리자 미디어 화면 /admin/media (prod 프로젝트, 픽스처 API, 프록시 주소).
// M4-U8a: 표(행·열 머리)가 카드 목록(ul "미디어 목록", 카드마다 li·h2 파일 이름)으로 바뀌었다. 조회·삭제·URL 조건 검사는 그대로다.
// 올리기·다운로드·크게 보기·배치는 admin-media-upload·admin-media-preview·admin-media-layout 스펙이 본다.
// 픽스처 API(e2e/fixtures/server.ts)의 미디어 흉내: GET은 kind·unused·page를 지키고, DELETE는 없는 id 404 MEDIA_NOT_FOUND,
// 사용처가 있으면 409 MEDIA_IN_USE(+usages), 그 밖은 204. 시험 도구 POST /__fixture/admin-media `{ count, prefix, kind?, usages? }`.
// 서버 메모리 목록을 다른 테스트 파일도 쓰므로(이미지 선택 창) 이 파일은 serial로 돌리고, 파일 이름은 테스트마다 고유하게 쓴다.
// 문서는 이 파일만 만들어서 쪽 넘김·마지막 쪽 검증은 문서 탭으로 한다.

test.describe.configure({ mode: 'serial' });

const MEDIA_UI_PATH = '/admin/media';
const POSTS_UI_PATH = '/admin/posts';
const ADMIN_TITLE = '관리자 | jblog';
const PAGE_SIZE = 20;
const MAX_SEED_COUNT = 200;
const BLOCKING_IMPACTS = ['serious', 'critical'];
const CSRF_HEADERS = { 'X-Requested-With': 'jblog' };
const MESSAGES = {
  copied: '주소를 복사했습니다.',
  copyFailed: '주소를 복사하지 못했습니다.',
  deleted: '파일을 삭제했습니다.',
  inUse: '사용 중인 파일이라 삭제할 수 없습니다. 아래 사용처에서 먼저 빼 주세요.',
  alreadyDeleted: '이미 삭제된 파일입니다.',
  deleteFailed: '파일을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  confirmTitle: '파일을 삭제할까요?',
} as const;

type Usage = { ownerType: string; ownerId: string; title?: string | null; postId?: number | null };
type MediaItem = { id: string; originalName: string; url: string; usageCount: number };
type MediaList = { items: MediaItem[]; page: number; totalItems: number; totalPages: number };

let nameSeq = 0;
/** 병렬 테스트와 겹치지 않는 파일 이름 접두(소문자·숫자·하이픈). */
const uniqueName = (label: string) =>
  `${label}-${Date.now().toString(36)}-${(nameSeq += 1)}-${Math.random().toString(36).slice(2, 6)}`;

async function signIn(context: BrowserContext, baseURL: string): Promise<void> {
  const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
}

interface SeedOptions {
  prefix: string;
  count: number;
  kind?: 'image' | 'document';
  usages?: Usage[];
}

/** 픽스처 서버에 파일을 더하고 만든 id(만든 순서)를 돌려준다. */
async function seedMedia(request: APIRequestContext, options: SeedOptions): Promise<string[]> {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_MEDIA_SEED_PATH}`, {
    data: options,
  });
  expect(response.status(), '시험 파일 만들기').toBe(201);
  return ((await response.json()) as { ids: string[] }).ids;
}

const nameOf = (prefix: string, index: number, extension: 'png' | 'pdf') =>
  `${prefix}-${String(index).padStart(2, '0')}.${extension}`;

/** 로그인한 컨텍스트로 프록시 경유 관리자 목록을 읽는다. */
async function fetchMediaList(context: BrowserContext, query: string): Promise<MediaList> {
  const response = await context.request.get(`${ADMIN_MEDIA_PATH}?${query}`);
  expect(response.status(), '관리자 미디어 목록').toBe(200);
  return (await response.json()) as MediaList;
}

interface MediaRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
}

/** 페이지가 보낸 /api/admin/media 요청(DELETE의 /{id} 포함)을 모은다. */
function recordMediaRequests(page: Page): MediaRequest[] {
  const calls: MediaRequest[] = [];
  page.on('request', (request: Request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith(ADMIN_MEDIA_PATH)) return;
    calls.push({
      method: request.method(),
      path: url.pathname,
      query: url.searchParams,
      headers: request.headers(),
    });
  });
  return calls;
}

const listRequests = (calls: MediaRequest[]) =>
  calls.filter((call) => call.method === 'GET' && call.path === ADMIN_MEDIA_PATH);
const deleteRequests = (calls: MediaRequest[]) => calls.filter((call) => call.method === 'DELETE');

/** 파일 이름(h2)이 있는 카드(li). 표 행 대신이다. */
const rowOf = (page: Page, name: string) =>
  page
    .getByRole('list', { name: '미디어 목록', exact: true })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });
const mediaListOf = (page: Page) => page.getByRole('list', { name: '미디어 목록', exact: true });
const allCards = (page: Page) =>
  page.getByRole('list', { name: '미디어 목록', exact: true }).getByRole('listitem');
const imageTab = (page: Page) => page.getByRole('tab', { name: '이미지', exact: true });
const documentTab = (page: Page) => page.getByRole('tab', { name: '문서', exact: true });
const unusedCheckbox = (page: Page) => page.getByRole('checkbox', { name: '미사용만' });
const confirmDialog = (page: Page) => page.getByRole('dialog', { name: MESSAGES.confirmTitle });

async function openMedia(page: Page, search = '') {
  await page.goto(`${MEDIA_UI_PATH}${search}`);
  await expect(page.getByRole('heading', { level: 1, name: '미디어' })).toBeVisible();
}

async function deleteViaUi(page: Page, name: string) {
  await rowOf(page, name)
    .getByRole('button', { name: `${name} 삭제` })
    .click();
  await confirmDialog(page).getByRole('button', { name: '확인' }).click();
}

const urlHas = (page: Page, expected: { pathname: string; search: string }) =>
  page.waitForURL((url) => url.pathname === expected.pathname && url.search === expected.search);

async function expectImageLoaded(image: Locator) {
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);
}

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

test.describe('메뉴·이미지 목록', () => {
  test('관리자 메뉴 "미디어"로 /admin/media에 가고, 이미지 탭 목록에 썸네일·이름·크기·사용처·업로드일이 보인다', async ({
    page,
    request,
  }) => {
    const prefix = uniqueName('list');
    await seedMedia(request, { prefix, count: 2 });
    await page.goto(POSTS_UI_PATH);

    const menu = page.getByRole('navigation', { name: '관리자 메뉴' });
    await clickMenu(page, '공통', '미디어');

    await page.waitForURL((url) => url.pathname === MEDIA_UI_PATH);
    await expect(page.getByRole('heading', { level: 1, name: '미디어' })).toBeVisible();
    await expect(menu.getByRole('link', { name: '미디어' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(menu.getByRole('link', { name: '글', exact: true })).not.toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(imageTab(page)).toHaveAttribute('aria-selected', 'true');
    const row = rowOf(page, nameOf(prefix, 2, 'png'));
    await expect(row).toBeVisible();
    // 카드 한 줄: "가로 × 세로 · 크기 · 올린 날짜"
    await expect(row).toContainText(/\d+ × \d+ · 2\.0 KB · \d{4}\. \d{1,2}\. \d{1,2}\./);
    await expect(row.getByText('미사용', { exact: true })).toBeVisible();
    await expectImageLoaded(row.locator('img'));
    expect(await row.locator('img').getAttribute('alt')).toBe('');
    await expect(
      row.getByRole('link', { name: `${nameOf(prefix, 2, 'png')} 다운로드` }),
    ).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(
      row.getByRole('button', { name: `${nameOf(prefix, 2, 'png')} 주소 복사` }),
    ).toBeVisible();
    await expect(
      row.getByRole('button', { name: `${nameOf(prefix, 2, 'png')} 삭제` }),
    ).toBeVisible();
  });

  test('잘못된 쿼리(kind=video·page=0·unused=yes)는 기본값으로 읽어 이미지 1쪽을 조회한다', async ({
    page,
    request,
  }) => {
    const prefix = uniqueName('bad');
    await seedMedia(request, { prefix, count: 1 });
    const calls = recordMediaRequests(page);

    await openMedia(page, '?kind=video&page=0&unused=yes');

    await expect(rowOf(page, nameOf(prefix, 1, 'png'))).toBeVisible();
    await expect(imageTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(unusedCheckbox(page)).not.toBeChecked();
    const query = listRequests(calls)[0]!.query;
    expect(query.get('kind')).toBe('image');
    expect(query.get('page')).toBe('1');
    expect(query.get('size')).toBe(String(PAGE_SIZE));
    expect(query.has('unused')).toBe(false);
  });
});

test.describe('문서 탭·미사용만·쪽 이동은 URL에 담긴다', () => {
  test('탭·쪽·미사용만이 주소에 반영되고 새로고침·뒤로 가기에서 유지되며 조건을 바꾸면 1쪽으로 간다', async ({
    page,
    request,
  }) => {
    const prefix = uniqueName('doc');
    await seedMedia(request, { prefix, count: 22, kind: 'document' });
    const usedPrefix = uniqueName('docused');
    await seedMedia(request, {
      prefix: usedPrefix,
      count: 1,
      kind: 'document',
      usages: [{ ownerType: 'post', ownerId: '1' }],
    });
    const usedName = nameOf(usedPrefix, 1, 'pdf');
    await openMedia(page);

    await documentTab(page).click();
    await urlHas(page, { pathname: MEDIA_UI_PATH, search: '?kind=document' });
    await expect(documentTab(page)).toHaveAttribute('aria-selected', 'true');
    // 가장 최근에 만든 사용 중 문서가 첫 쪽 맨 위, 문서 행에는 썸네일 대신 "PDF"가 보인다.
    const usedRow = rowOf(page, usedName);
    await expect(usedRow).toBeVisible();
    await expect(usedRow.getByText('PDF', { exact: true })).toBeVisible();
    await expect(usedRow.getByText('사용 1곳', { exact: true })).toBeVisible();
    await expect(usedRow.locator('img')).toHaveCount(0);

    await page.getByRole('button', { name: '다음' }).click();
    await urlHas(page, { pathname: MEDIA_UI_PATH, search: '?kind=document&page=2' });
    // 다른 시험이 같은 서버 메모리에 문서를 더할 수 있어 2쪽의 구체적인 파일 이름은 고정하지 않고, 화면에 나온 첫 행을 기준으로 삼는다.
    // 주소가 먼저 바뀌고 표에는 잠깐 1쪽이 남으므로, 1쪽 맨 위 문서가 사라진 뒤에 읽는다.
    await expect(rowOf(page, usedName)).toHaveCount(0);
    const secondPageFirstRow = allCards(page).first();
    await expect(secondPageFirstRow).toBeVisible();
    const secondPageFirstName = (
      await secondPageFirstRow.getByRole('heading', { level: 2 }).innerText()
    ).trim();

    await page.reload();
    await expect(documentTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(rowOf(page, secondPageFirstName)).toBeVisible();
    expect(new URL(page.url()).search).toBe('?kind=document&page=2');

    await page.goBack();
    await urlHas(page, { pathname: MEDIA_UI_PATH, search: '?kind=document' });
    await expect(rowOf(page, secondPageFirstName)).toHaveCount(0);
    await expect(allCards(page).first()).toBeVisible();

    await page.getByRole('button', { name: '다음' }).click();
    await urlHas(page, { pathname: MEDIA_UI_PATH, search: '?kind=document&page=2' });
    await unusedCheckbox(page).check();
    await urlHas(page, { pathname: MEDIA_UI_PATH, search: '?kind=document&unused=true' });
    // 미사용만 목록에는 사용 중인("N곳") 행이 하나도 없고 방금 만든 사용 중 문서도 없다.
    await expect(allCards(page).first()).toBeVisible();
    await expect(rowOf(page, usedName)).toHaveCount(0);
    await expect(allCards(page).filter({ hasText: /사용 \d+곳/ })).toHaveCount(0);

    await unusedCheckbox(page).uncheck();
    await urlHas(page, { pathname: MEDIA_UI_PATH, search: '?kind=document' });
    await imageTab(page).click();
    await urlHas(page, { pathname: MEDIA_UI_PATH, search: '' });
  });

  test('문서 요청은 kind=document&unused=true&page&size=20으로 나간다', async ({ page }) => {
    const calls = recordMediaRequests(page);

    await openMedia(page, '?kind=document&unused=true&page=1');

    await expect.poll(() => listRequests(calls).length).toBeGreaterThan(0);
    const query = listRequests(calls)[0]!.query;
    expect(query.get('kind')).toBe('document');
    expect(query.get('unused')).toBe('true');
    expect(query.get('page')).toBe('1');
    expect(query.get('size')).toBe(String(PAGE_SIZE));
  });
});

test.describe('주소 복사', () => {
  test('복사하면 API가 준 url이 클립보드에 들어가고 "주소를 복사했습니다."가 안내된다', async ({
    page,
    context,
    request,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const prefix = uniqueName('copy');
    await seedMedia(request, { prefix, count: 1 });
    const name = nameOf(prefix, 1, 'png');
    const listed = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === ADMIN_MEDIA_PATH &&
        response.request().method() === 'GET',
    );
    await openMedia(page);
    const { items } = (await (await listed).json()) as MediaList;
    const expectedUrl = items.find((item) => item.originalName === name)!.url;

    await rowOf(page, name)
      .getByRole('button', { name: `${name} 주소 복사` })
      .click();

    await expect(page.locator('[aria-live="polite"]', { hasText: MESSAGES.copied })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expectedUrl);
  });

  test('클립보드 쓰기가 거부되면 "주소를 복사하지 못했습니다."가 안내된다', async ({
    page,
    request,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
      });
    });
    const prefix = uniqueName('copyfail');
    await seedMedia(request, { prefix, count: 1 });
    const name = nameOf(prefix, 1, 'png');
    await openMedia(page);

    await rowOf(page, name)
      .getByRole('button', { name: `${name} 주소 복사` })
      .click();

    await expect(
      page.locator('[aria-live="polite"]', { hasText: MESSAGES.copyFailed }),
    ).toBeVisible();
  });
});

test.describe('삭제', () => {
  test('확인창에서 취소하면 요청이 없고, 확인하면 204 → 목록에서 사라지고 안내된다', async ({
    page,
    request,
  }) => {
    const prefix = uniqueName('del');
    const [targetId] = await seedMedia(request, { prefix, count: 1 });
    const name = nameOf(prefix, 1, 'png');
    const calls = recordMediaRequests(page);
    await openMedia(page);
    const row = rowOf(page, name);
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: `${name} 삭제` }).click();
    await expect(confirmDialog(page)).toBeVisible();
    await expect(
      confirmDialog(page).getByText(`"${name}"을(를) 삭제합니다. 되돌릴 수 없습니다.`),
    ).toBeVisible();
    await confirmDialog(page).getByRole('button', { name: '취소' }).click();
    await expect(confirmDialog(page)).toHaveCount(0);
    expect(deleteRequests(calls)).toHaveLength(0);
    await expect(row).toBeVisible();

    await deleteViaUi(page, name);

    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(rowOf(page, name)).toHaveCount(0);
    await expect(page.locator('[aria-live="polite"]', { hasText: MESSAGES.deleted })).toBeVisible();
    const deletes = deleteRequests(calls);
    expect(deletes).toHaveLength(1);
    expect(deletes[0]!.path).toBe(`${ADMIN_MEDIA_PATH}/${targetId}`);
    expect(deletes[0]!.headers['x-requested-with']).toBe('jblog');
  });

  // M4-U8f 규약 13: 번호("글 #12")로 적던 사용처를 없애고, alert는 안내 문구만 두고 그 아래에 사용처 조회의 이름 목록을 보인다.
  test('사용 중인 파일은 409로 거부되어 안내 아래에 사용처 이름 목록(글 링크)이 보이고 파일은 목록에 남는다', async ({
    page,
    request,
  }) => {
    const prefix = uniqueName('busy');
    await seedMedia(request, {
      prefix,
      count: 1,
      usages: [
        { ownerType: 'post', ownerId: '41', title: '캐시 이야기', postId: 12 },
        { ownerType: 'post_draft', ownerId: '77', title: '캐시 이야기 수정', postId: 12 },
      ],
    });
    const name = nameOf(prefix, 1, 'png');
    await openMedia(page);
    await expect(rowOf(page, name).getByText('사용 2곳', { exact: true })).toBeVisible();

    await deleteViaUi(page, name);

    const alert = page.getByRole('alert').filter({ hasText: MESSAGES.inUse });
    await expect(alert).toHaveText(MESSAGES.inUse);
    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(alert.getByRole('list')).toHaveCount(0);
    const usageList = page.getByRole('list', { name: '사용처', exact: true });
    await expect(usageList.getByRole('listitem')).toHaveText([
      /^글\s*캐시 이야기$/,
      /^수정본\s*캐시 이야기 수정$/,
    ]);
    await expect(usageList.getByRole('link', { name: '캐시 이야기', exact: true })).toHaveAttribute(
      'href',
      '/admin/posts/12',
    );
    await expect(
      usageList.getByRole('link', { name: '캐시 이야기 수정', exact: true }),
    ).toHaveAttribute('href', '/admin/posts/12');
    await expect(page.getByText(/글 #\d+/)).toHaveCount(0);
    await expect(rowOf(page, name)).toBeVisible();
  });

  test('문서 탭에서 409 안내가 뜬 뒤 뒤로 가기로 이미지 탭에 돌아오면 안내가 사라진다', async ({
    page,
    request,
  }) => {
    const prefix = uniqueName('backdoc');
    await seedMedia(request, {
      prefix,
      count: 1,
      kind: 'document',
      usages: [{ ownerType: 'post', ownerId: '12' }],
    });
    const name = nameOf(prefix, 1, 'pdf');
    await openMedia(page);
    await documentTab(page).click();
    await urlHas(page, { pathname: MEDIA_UI_PATH, search: '?kind=document' });
    await deleteViaUi(page, name);
    const alert = page.getByRole('alert').filter({ hasText: MESSAGES.inUse });
    await expect(alert).toBeVisible();

    await page.goBack();

    await urlHas(page, { pathname: MEDIA_UI_PATH, search: '' });
    await expect(imageTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText(MESSAGES.inUse)).toHaveCount(0);
  });

  test('이미 삭제된 파일(404)이면 "이미 삭제된 파일입니다."가 안내되고 목록이 갱신된다', async ({
    page,
    context,
    request,
  }) => {
    const prefix = uniqueName('ghost');
    const [targetId] = await seedMedia(request, { prefix, count: 1 });
    const name = nameOf(prefix, 1, 'png');
    await openMedia(page);
    await expect(rowOf(page, name)).toBeVisible();
    // 다른 곳에서 먼저 지운 것처럼 화면 밖에서 지운다.
    const removed = await context.request.delete(`${ADMIN_MEDIA_PATH}/${targetId}`, {
      headers: CSRF_HEADERS,
    });
    expect(removed.status()).toBe(204);

    await deleteViaUi(page, name);

    await expect(page.getByText(MESSAGES.alreadyDeleted)).toBeVisible();
    await expect(rowOf(page, name)).toHaveCount(0);
  });

  test('그 밖의 실패(500)는 "파일을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요."로 안내하고 파일은 남는다', async ({
    page,
    request,
  }) => {
    const prefix = uniqueName('boom');
    await seedMedia(request, { prefix, count: 1 });
    const name = nameOf(prefix, 1, 'png');
    await page.route(`**${ADMIN_MEDIA_PATH}/*`, (route) =>
      route.request().method() === 'DELETE'
        ? route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'x' }),
          })
        : route.continue(),
    );
    await openMedia(page);

    await deleteViaUi(page, name);

    await expect(page.getByText(MESSAGES.deleteFailed)).toBeVisible();
    await expect(rowOf(page, name)).toBeVisible();
  });

  test('마지막 쪽의 마지막 파일을 삭제하면 이전 쪽으로 이동한다', async ({
    page,
    context,
    request,
  }) => {
    // 같은 픽스처 서버에 다른 시험(PDF 올리기·이력서 올리기)이 병렬로 문서를 더할 수 있다. 그러면 "마지막 쪽에 정확히 하나"가
    // 깨지므로, 화면에 마지막 쪽 카드가 하나만 보이는 것까지 확인될 때까지 맞추기를 다시 한다(삭제 직전의 틈만 남는다).
    let lonely = '';
    let lastPage = 1;
    await expect(async () => {
      const before = await fetchMediaList(context, `kind=document&page=1&size=${PAGE_SIZE}`);
      // 새 파일을 더한 뒤 전체 개수가 20n+1이 되게 맞춘다(마지막 쪽에 파일이 정확히 하나).
      const toAdd = ((((1 - before.totalItems) % PAGE_SIZE) + PAGE_SIZE) % PAGE_SIZE) + PAGE_SIZE;
      expect(toAdd).toBeLessThanOrEqual(MAX_SEED_COUNT);
      await seedMedia(request, { prefix: uniqueName('last'), count: toAdd, kind: 'document' });
      lastPage = Math.ceil((before.totalItems + toAdd) / PAGE_SIZE);
      const last = await fetchMediaList(
        context,
        `kind=document&page=${lastPage}&size=${PAGE_SIZE}`,
      );
      expect(last.items).toHaveLength(1);
      lonely = last.items[0]!.originalName;
      await openMedia(page, `?kind=document&page=${lastPage}`);
      await expect(rowOf(page, lonely)).toBeVisible({ timeout: 2_000 });
      await expect(allCards(page)).toHaveCount(1, { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });

    await deleteViaUi(page, lonely);

    const previousSearch =
      lastPage - 1 > 1 ? `?kind=document&page=${lastPage - 1}` : '?kind=document';
    await urlHas(page, { pathname: MEDIA_UI_PATH, search: previousSearch });
    await expect(rowOf(page, lonely)).toHaveCount(0);
    await expect(page.getByText('업로드한 파일이 없습니다.')).toHaveCount(0);
    await expect(mediaListOf(page)).toBeVisible();
  });
});

test.describe('접근성', () => {
  test('axe: 이미지 탭·문서 탭 목록과 삭제 확인창에 serious·critical 위반이 없다', async ({
    page,
    request,
  }) => {
    const prefix = uniqueName('axe');
    await seedMedia(request, { prefix, count: 3 });
    await seedMedia(request, { prefix: `${prefix}d`, count: 2, kind: 'document' });
    const name = nameOf(prefix, 3, 'png');
    await openMedia(page);
    await expect(rowOf(page, name)).toBeVisible();
    await expectImageLoaded(rowOf(page, name).locator('img'));

    const imageResult = await new AxeBuilder({ page }).analyze();
    await documentTab(page).click();
    await expect(rowOf(page, nameOf(`${prefix}d`, 2, 'pdf'))).toBeVisible();
    // 주소가 바뀌면 Next가 <title>을 지우고 스트리밍으로 온 제목을 다시 넣는다. 그 틈에 검사하면 document-title 위반으로 잡힌다
    await expect(page).toHaveTitle(ADMIN_TITLE);
    const documentResult = await new AxeBuilder({ page }).analyze();
    await imageTab(page).click();
    await rowOf(page, name)
      .getByRole('button', { name: `${name} 삭제` })
      .click();
    await expect(confirmDialog(page)).toBeVisible();
    const dialogResult = await new AxeBuilder({ page }).analyze();

    for (const { violations } of [imageResult, documentResult, dialogResult]) {
      expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
    }
  });
});

test.describe('"미사용만" 체크 상태와 주소는 어긋나지 않는다', () => {
  test('빠르게 두 번 누르면 체크가 원래대로 돌아오고 주소에서 unused가 빠진다', async ({
    page,
  }) => {
    await openMedia(page, '?kind=document');
    const checkbox = unusedCheckbox(page);
    await expect(checkbox).not.toBeChecked();

    await checkbox.dblclick();

    await expect(checkbox).not.toBeChecked();
    await expect.poll(() => new URL(page.url()).search).toBe('?kind=document');
  });

  test('체크한 뒤 뒤로 가기·앞으로 가기를 해도 체크 상태가 주소와 같다', async ({ page }) => {
    await openMedia(page, '?kind=document');
    const checkbox = unusedCheckbox(page);

    await checkbox.check();
    await urlHas(page, { pathname: MEDIA_UI_PATH, search: '?kind=document&unused=true' });
    await expect(checkbox).toBeChecked();

    await page.goBack();
    await urlHas(page, { pathname: MEDIA_UI_PATH, search: '?kind=document' });
    await expect(checkbox).not.toBeChecked();

    await page.goForward();
    await urlHas(page, { pathname: MEDIA_UI_PATH, search: '?kind=document&unused=true' });
    await expect(checkbox).toBeChecked();
  });
});
