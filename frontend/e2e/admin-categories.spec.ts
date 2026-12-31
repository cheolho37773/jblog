import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { ADMIN_MENU_LINK_LABELS } from './helpers/admin-nav';
import { ADMIN_SEED_PATH } from './fixtures/server';
import {
  CATEGORIES_API,
  conflictBody,
  errorBody,
  makeCategory,
  mockCategoryApi,
  type MockCategory,
} from './helpers/categories-mock';
import { FIXTURE_API_ORIGIN } from './helpers/post';

// M3-18 ① 선작성: 관리자 카테고리 화면 /admin/categories (prod 프로젝트, 픽스처 API).
// 픽스처 서버의 GET /api/admin/categories는 에디터·시각 회귀가 쓰므로 바꾸지 않는다. 이 파일의 모든 테스트는
// page.route(helpers/categories-mock.ts)로 /api/admin/categories**를 흉내 내므로 서버 메모리를 공유하지 않고 병렬로 돌려도 안전하다.

const CATEGORIES_UI_PATH = '/admin/categories';
const BLOCKING_IMPACTS = ['serious', 'critical'];
const CSRF_VALUE = 'jblog';

const TEXT = {
  loadFailed: '카테고리 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '카테고리가 없습니다.',
  created: '카테고리를 만들었습니다.',
  saved: '카테고리를 저장했습니다.',
  deleted: '카테고리를 삭제했습니다.',
  turnedOn: '활성으로 바꿨습니다.',
  turnedOff: '비활성으로 바꿨습니다.',
  nameInvalid: '이름은 1~50자로 입력해 주세요.',
  slugInvalid: 'slug는 영문 소문자·숫자·하이픈(-)으로 100자까지 입력해 주세요.',
  nameTaken: '같은 이름의 카테고리가 있습니다.',
  orderOutdated: '그사이 카테고리 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  postsChanged: '그사이 글 수가 바뀌었습니다. 바뀐 수를 확인하고 다시 진행해 주세요.',
  offTitle: '카테고리를 비활성으로 바꿀까요?',
  deleteConfirmTitle: '카테고리를 삭제할까요?',
  pickerTitle: '카테고리 삭제',
  inactiveHint: '이 카테고리는 비활성이라 발행해도 공개 사이트에 보이지 않습니다.',
} as const;

/** 백엔드(글 3) · 프론트엔드(글 0) · 일상(비활성, 글 2, 작업본만 1) · 빈 분류(글 0) · DevOps(글 1). */
const base = (): MockCategory[] => [
  makeCategory(1, ['백엔드', 'backend'], { postCount: 3 }),
  makeCategory(2, ['프론트엔드', 'frontend']),
  makeCategory(3, ['일상', 'daily'], { isActive: false, postCount: 2, draftOnlyCount: 1 }),
  makeCategory(4, ['빈 분류', 'empty-one']),
  makeCategory(5, ['DevOps', 'devops'], { postCount: 1 }),
];

async function signIn(context: BrowserContext, baseURL: string): Promise<void> {
  const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
}

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

const table = (page: Page) => page.getByRole('table');
const rowOf = (page: Page, name: string) =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByText(name, { exact: true }) });
const rowNames = (page: Page): Promise<string[]> =>
  table(page)
    .getByRole('row')
    // 칸 번호·칸 글자에 기대지 않고 "<이름> 편집" 버튼의 이름에서 읽는다(M4-U5: 이름 칸이 이름+slug 두 줄).
    .evaluateAll((rows) =>
      rows
        .slice(1)
        .map((row) =>
          (
            row.querySelector('button[aria-label$=" 편집"]')?.getAttribute('aria-label') ?? ''
          ).replace(/ 편집$/, ''),
        ),
    );

async function openCategories(page: Page) {
  await page.goto(CATEGORIES_UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '카테고리' })).toBeVisible();
  await expect(table(page)).toBeVisible();
}

const polite = (page: Page) => page.locator('[aria-live="polite"]');
const formDialog = (page: Page, title: string) => page.getByRole('dialog', { name: title });
const pickerDelete = (page: Page) =>
  formDialog(page, TEXT.pickerTitle).getByRole('button', { name: '삭제', exact: true });

async function openPicker(page: Page, name: string) {
  await page.getByRole('button', { name: `${name} 삭제` }).click();
  await expect(formDialog(page, TEXT.pickerTitle)).toBeVisible();
}

test.describe('메뉴·표', () => {
  test('관리자 메뉴는 그룹 5개·링크 10개(글 → 카테고리 → 프로젝트 → 기술스택 → 프로필 → 경력 → 기술스택 → 미디어 → 메뉴 설정 → 보안 설정)이고 "카테고리"로 /admin/categories에 간다', async ({
    page,
  }) => {
    await mockCategoryApi(page, base());
    await page.goto('/admin/posts');
    const menu = page.getByRole('navigation', { name: '관리자 메뉴' });
    await expect(menu.getByRole('link', { includeHidden: true })).toHaveText([
      ...ADMIN_MENU_LINK_LABELS,
    ]);

    await menu.getByRole('link', { name: '카테고리' }).click();

    await page.waitForURL((url) => url.pathname === CATEGORIES_UI_PATH);
    await expect(page.getByRole('heading', { level: 1, name: '카테고리' })).toBeVisible();
    await expect(menu.getByRole('link', { name: '카테고리' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(menu.getByRole('link', { name: '글', exact: true })).not.toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('표: 열 머리·서버 순서·이름 칸의 slug·글 칸의 "N개 · 작업본만 N개"·활성 스위치가 보인다 (M4-U5)', async ({
    page,
  }) => {
    await mockCategoryApi(page, base());

    await openCategories(page);

    await expect(table(page).getByRole('columnheader')).toHaveText([
      '순서',
      '이름',
      '글',
      '활성',
      '작업',
    ]);
    expect(await rowNames(page)).toEqual(['백엔드', '프론트엔드', '일상', '빈 분류', 'DevOps']);
    await expect(rowOf(page, '백엔드')).toContainText('backend');
    await expect(rowOf(page, '일상').getByRole('cell').nth(2)).toHaveText('2개 · 작업본만 1개');
    await expect(rowOf(page, '백엔드').getByRole('cell').nth(2)).toHaveText('3개');
    await expect(
      page.getByText('공개 사이트에 이 순서대로 보입니다.', { exact: true }),
    ).toBeVisible();
    await expect(rowOf(page, '백엔드')).not.toContainText('작업본만');
    await expect(page.getByRole('switch', { name: '백엔드 활성' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByRole('switch', { name: '일상 활성' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  test('목록 요청은 쿠키·쿼리 없이 한 번 나간다', async ({ page }) => {
    const api = await mockCategoryApi(page, base());

    await openCategories(page);

    const lists = api.calls.filter((call) => call.method === 'GET');
    expect(lists).toHaveLength(1);
    expect([...lists[0]!.query.keys()]).toEqual([]);
  });

  test('목록이 비면 "카테고리가 없습니다."를 보인다', async ({ page }) => {
    await mockCategoryApi(page, []);
    await page.goto(CATEGORIES_UI_PATH);

    await expect(page.getByText(TEXT.empty)).toBeVisible();
    await expect(page.getByRole('button', { name: '새 카테고리' })).toBeVisible();
  });

  test('목록 요청이 500이면 role="alert"로 실패를 알린다', async ({ page }) => {
    await mockCategoryApi(page, base(), (call) =>
      call.method === 'GET' ? { status: 500, body: errorBody(500, 'INTERNAL_ERROR') } : undefined,
    );
    await page.goto(CATEGORIES_UI_PATH);

    await expect(page.getByRole('alert').filter({ hasText: TEXT.loadFailed })).toBeVisible();
  });
});

test.describe('생성·편집', () => {
  test('새 카테고리(slug 비움): 대화상자가 닫히고 안내가 나오며 새 행이 보인다. 요청에 CSRF 헤더가 있고 slug는 없다', async ({
    page,
  }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);

    await page.getByRole('button', { name: '새 카테고리' }).click();
    const dialog = formDialog(page, '새 카테고리');
    await expect(dialog.getByRole('checkbox', { name: '활성' })).toBeChecked();
    await expect(dialog).toContainText('비우면 이름으로 만듭니다');
    await dialog.getByRole('textbox', { name: '이름' }).fill('  새 분류  ');
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog).toBeHidden();
    await expect(polite(page).filter({ hasText: TEXT.created })).toBeVisible();
    await expect(rowOf(page, '새 분류')).toBeVisible();
    const [call] = api.changes();
    expect(call!.method).toBe('POST');
    expect(call!.body).toEqual({ name: '새 분류', isActive: true });
    expect(call!.headers['x-requested-with']).toBe(CSRF_VALUE);
  });

  test('새 카테고리: slug 직접 입력·비활성으로 만들기', async ({ page }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);

    await page.getByRole('button', { name: '새 카테고리' }).click();
    const dialog = formDialog(page, '새 카테고리');
    await dialog.getByRole('textbox', { name: '이름' }).fill('숨김 분류');
    await dialog.getByRole('textbox', { name: 'slug' }).fill('hidden-one');
    await dialog.getByRole('checkbox', { name: '활성' }).uncheck();
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog).toBeHidden();
    expect(api.changes()[0]!.body).toEqual({
      name: '숨김 분류',
      slug: 'hidden-one',
      isActive: false,
    });
    await expect(page.getByRole('switch', { name: '숨김 분류 활성' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  test('입력 검사: 이름 빈 값·slug 형식 오류는 요청 없이 필드에 오류를 보인다', async ({
    page,
  }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);
    await page.getByRole('button', { name: '새 카테고리' }).click();
    const dialog = formDialog(page, '새 카테고리');

    await dialog.getByRole('button', { name: '저장' }).click();
    await expect(dialog.getByText(TEXT.nameInvalid)).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: '이름' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await dialog.getByRole('textbox', { name: '이름' }).fill('이름');
    await dialog.getByRole('textbox', { name: 'slug' }).fill('Bad Slug');
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog.getByText(TEXT.slugInvalid)).toBeVisible();
    expect(api.changes()).toHaveLength(0);
  });

  test('409 이름 중복: 이름 필드 오류를 보이고 대화상자를 유지한다', async ({ page }) => {
    await mockCategoryApi(page, base(), (call) =>
      call.method === 'POST'
        ? { status: 409, body: conflictBody('CATEGORY_NAME_TAKEN') }
        : undefined,
    );
    await openCategories(page);
    await page.getByRole('button', { name: '새 카테고리' }).click();
    const dialog = formDialog(page, '새 카테고리');

    await dialog.getByRole('textbox', { name: '이름' }).fill('백엔드');
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog.getByText(TEXT.nameTaken)).toBeVisible();
    await expect(dialog).toBeVisible();
  });

  test('편집: 이름만 바꾸면 이름만 보낸다', async ({ page }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);

    await page.getByRole('button', { name: '백엔드 편집' }).click();
    const dialog = formDialog(page, '카테고리 편집');
    await expect(dialog.getByRole('textbox', { name: '이름' })).toHaveValue('백엔드');
    await expect(dialog.getByRole('textbox', { name: 'slug' })).toHaveValue('backend');
    await dialog.getByRole('textbox', { name: '이름' }).fill('서버');
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog).toBeHidden();
    await expect(polite(page).filter({ hasText: TEXT.saved })).toBeVisible();
    await expect(rowOf(page, '서버')).toBeVisible();
    const [call] = api.changes();
    expect(call!.method).toBe('PATCH');
    expect(call!.path).toBe(`${CATEGORIES_API}/1`);
    expect(call!.body).toEqual({ name: '서버' });
  });

  test('편집: 바뀐 것이 없으면 요청 없이 닫고, slug를 비우면 막는다', async ({ page }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);
    await page.getByRole('button', { name: '백엔드 편집' }).click();
    const dialog = formDialog(page, '카테고리 편집');

    await dialog.getByRole('textbox', { name: 'slug' }).fill('');
    await dialog.getByRole('button', { name: '저장' }).click();
    await expect(dialog.getByText('slug를 입력해 주세요.')).toBeVisible();
    await dialog.getByRole('textbox', { name: 'slug' }).fill('backend');
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog).toBeHidden();
    expect(api.changes()).toHaveLength(0);
  });

  test('"취소"와 Esc는 요청 없이 닫고 포커스를 연 버튼으로 돌려준다', async ({ page }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);
    const opener = page.getByRole('button', { name: '새 카테고리' });

    await opener.click();
    await formDialog(page, '새 카테고리').getByRole('button', { name: '취소' }).click();
    await expect(formDialog(page, '새 카테고리')).toBeHidden();
    await expect(opener).toBeFocused();

    await opener.click();
    await expect(formDialog(page, '새 카테고리')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(formDialog(page, '새 카테고리')).toBeHidden();
    await expect(opener).toBeFocused();
    expect(api.changes()).toHaveLength(0);
  });
});

test.describe('순서 바꾸기', () => {
  test('첫 행 "위로"와 끝 행 "아래로"는 비활성이다', async ({ page }) => {
    await mockCategoryApi(page, base());
    await openCategories(page);

    await expect(page.getByRole('button', { name: '백엔드 위로 이동' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'DevOps 아래로 이동' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '일상 위로 이동' })).toBeEnabled();
  });

  test('키보드(Enter)로 위로 이동: ids 전체를 보내고 표가 바뀌며 포커스가 같은 방향 버튼에 남는다', async ({
    page,
  }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);
    const up = page.getByRole('button', { name: '일상 위로 이동' });

    await up.focus();
    await page.keyboard.press('Enter');

    await expect
      .poll(async () => rowNames(page))
      .toEqual(['백엔드', '일상', '프론트엔드', '빈 분류', 'DevOps']);
    expect(api.changes()[0]!.path).toBe(`${CATEGORIES_API}/order`);
    expect(api.changes()[0]!.body).toEqual({ ids: [1, 3, 2, 4, 5] });
    await expect(page.getByRole('button', { name: '일상 위로 이동' })).toBeFocused();
  });

  test('맨 위까지 올리면 포커스가 같은 행의 "아래로" 버튼으로 간다', async ({ page }) => {
    await mockCategoryApi(page, base());
    await openCategories(page);

    await page.getByRole('button', { name: '프론트엔드 위로 이동' }).click();

    await expect.poll(async () => (await rowNames(page))[0]).toBe('프론트엔드');
    await expect(page.getByRole('button', { name: '프론트엔드 아래로 이동' })).toBeFocused();
  });

  test('409 CATEGORY_ORDER_OUTDATED: 응답 목록으로 바꾸고 안내한다', async ({ page }) => {
    const latest = [
      makeCategory(9, ['새로 생긴 분류', 'fresh']),
      makeCategory(1, ['백엔드', 'backend']),
    ];
    await mockCategoryApi(page, base(), (call) =>
      call.path === `${CATEGORIES_API}/order`
        ? { status: 409, body: conflictBody('CATEGORY_ORDER_OUTDATED', { categories: latest }) }
        : undefined,
    );
    await openCategories(page);

    await page.getByRole('button', { name: '일상 위로 이동' }).click();

    await expect(page.getByRole('alert').filter({ hasText: TEXT.orderOutdated })).toBeVisible();
    await expect.poll(async () => rowNames(page)).toEqual(['새로 생긴 분류', '백엔드']);
  });
});

test.describe('활성 스위치', () => {
  test('켜기는 바로, 글이 없는 카테고리 끄기도 바로 요청한다', async ({ page }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);

    await page.getByRole('switch', { name: '일상 활성' }).click();
    await expect(polite(page).filter({ hasText: TEXT.turnedOn })).toBeVisible();
    await page.getByRole('switch', { name: '프론트엔드 활성' }).click();
    await expect(polite(page).filter({ hasText: TEXT.turnedOff })).toBeVisible();

    expect(api.changes().map((call) => [call.path, call.body])).toEqual([
      [`${CATEGORIES_API}/3`, { isActive: true }],
      [`${CATEGORIES_API}/2`, { isActive: false }],
    ]);
  });

  test('글이 있는 카테고리 끄기: 확인창 취소는 요청 없음, 확인하면 반영된다', async ({ page }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);
    const toggle = page.getByRole('switch', { name: '백엔드 활성' });

    await toggle.click();
    const dialog = formDialog(page, TEXT.offTitle);
    await expect(dialog).toContainText(
      '글 3개가 공개 사이트에서 숨겨집니다. 다시 켜면 돌아옵니다.',
    );
    await dialog.getByRole('button', { name: '취소' }).click();
    await expect(dialog).toBeHidden();
    expect(api.changes()).toHaveLength(0);
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    await toggle.click();
    await formDialog(page, TEXT.offTitle).getByRole('button', { name: '확인' }).click();

    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(polite(page).filter({ hasText: TEXT.turnedOff })).toBeVisible();
    expect(api.changes()[0]!.body).toEqual({ isActive: false });
  });
});

test.describe('삭제', () => {
  test('참조가 없으면 확인 한 번으로 쿼리 없는 DELETE를 보내고 행이 사라진다', async ({ page }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);

    await page.getByRole('button', { name: '빈 분류 삭제' }).click();
    const dialog = formDialog(page, TEXT.deleteConfirmTitle);
    await expect(dialog).toContainText('"빈 분류" 카테고리를 삭제합니다. 되돌릴 수 없습니다.');
    await dialog.getByRole('button', { name: '확인' }).click();

    await expect(polite(page).filter({ hasText: TEXT.deleted })).toBeVisible();
    await expect(table(page).getByText('빈 분류', { exact: true })).toHaveCount(0);
    const [call] = api.changes();
    expect(call!.method).toBe('DELETE');
    expect(call!.path).toBe(`${CATEGORIES_API}/4`);
    expect([...call!.query.keys()]).toEqual([]);
  });

  test('확인창에서 취소하면 요청이 없다', async ({ page }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);

    await page.getByRole('button', { name: '빈 분류 삭제' }).click();
    await formDialog(page, TEXT.deleteConfirmTitle).getByRole('button', { name: '취소' }).click();

    await expect(formDialog(page, TEXT.deleteConfirmTitle)).toBeHidden();
    expect(api.changes()).toHaveLength(0);
  });

  test('409 CATEGORY_HAS_POSTS: 그사이 글이 생기면 응답 수로 글 처리 선택 창을 연다', async ({
    page,
  }) => {
    await mockCategoryApi(page, base(), (call) =>
      call.method === 'DELETE' && !call.query.has('postAction')
        ? {
            status: 409,
            body: conflictBody('CATEGORY_HAS_POSTS', { postCount: 4, draftOnlyCount: 0 }),
          }
        : undefined,
    );
    await openCategories(page);

    await page.getByRole('button', { name: '빈 분류 삭제' }).click();
    await formDialog(page, TEXT.deleteConfirmTitle).getByRole('button', { name: '확인' }).click();

    await expect(formDialog(page, TEXT.pickerTitle)).toContainText(
      '"빈 분류"에 글 4개가 있습니다.',
    );
  });

  test('글이 있으면 선택 창: 기본 선택 없음, 선택 전 "삭제" 비활성, UNSET은 postAction=UNSET', async ({
    page,
  }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);

    await openPicker(page, '백엔드');
    const dialog = formDialog(page, TEXT.pickerTitle);
    await expect(dialog).toContainText('"백엔드"에 글 3개가 있습니다.');
    await expect(dialog.getByRole('group', { name: '글 처리' }).getByRole('radio')).toHaveCount(3);
    for (const radio of await dialog.getByRole('radio').all())
      await expect(radio).not.toBeChecked();
    await expect(pickerDelete(page)).toBeDisabled();
    await dialog.getByRole('radio', { name: '카테고리 없음으로' }).check();
    await pickerDelete(page).click();

    await expect(dialog).toBeHidden();
    const [call] = api.changes();
    expect(call!.path).toBe(`${CATEGORIES_API}/1`);
    expect(Object.fromEntries(call!.query)).toEqual({ postAction: 'UNSET' });
  });

  test('MOVE: 대상(자기 제외·비활성 표시)을 고르면 postAction=MOVE&targetCategoryId로 보낸다', async ({
    page,
  }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);
    await openPicker(page, '백엔드');
    const dialog = formDialog(page, TEXT.pickerTitle);

    await dialog.getByRole('radio', { name: '다른 카테고리로 이동' }).check();
    const select = dialog.getByRole('combobox', { name: '옮길 카테고리' });
    await expect(select.getByRole('option')).toHaveText([
      '선택하세요',
      '프론트엔드',
      '일상 (비활성)',
      '빈 분류',
      'DevOps',
    ]);
    await expect(pickerDelete(page)).toBeDisabled();
    await select.selectOption({ label: '프론트엔드' });
    await pickerDelete(page).click();

    await expect(dialog).toBeHidden();
    expect(Object.fromEntries(api.changes()[0]!.query)).toEqual({
      postAction: 'MOVE',
      targetCategoryId: '2',
    });
  });

  test('DELETE_POSTS: 경고·이름 입력, 이름이 다르면(대소문자·공백) 비활성, 같으면 expectedPostCount로 보낸다', async ({
    page,
  }) => {
    const api = await mockCategoryApi(page, base());
    await openCategories(page);
    await openPicker(page, 'DevOps');
    const dialog = formDialog(page, TEXT.pickerTitle);

    await dialog.getByRole('radio', { name: '글까지 삭제' }).check();
    await expect(dialog.getByText('글 1개가 함께 삭제됩니다. 되돌릴 수 없습니다.')).toBeVisible();
    const input = dialog.getByRole('textbox', { name: '확인을 위해 카테고리 이름을 입력하세요' });
    for (const wrong of ['devops', 'DevOps ', ' DevOps', 'DevO']) {
      await input.fill(wrong);
      await expect(pickerDelete(page), wrong).toBeDisabled();
    }
    await input.fill('DevOps');
    await expect(pickerDelete(page)).toBeEnabled();
    await pickerDelete(page).click();

    await expect(dialog).toBeHidden();
    expect(Object.fromEntries(api.changes()[0]!.query)).toEqual({
      postAction: 'DELETE_POSTS',
      expectedPostCount: '1',
    });
  });

  test('409 CATEGORY_POSTS_CHANGED: 창을 유지하고 새 수를 보이며 이름 입력을 비운다', async ({
    page,
  }) => {
    await mockCategoryApi(page, base(), (call) =>
      call.method === 'DELETE'
        ? {
            status: 409,
            body: conflictBody('CATEGORY_POSTS_CHANGED', { postCount: 6, draftOnlyCount: 0 }),
          }
        : undefined,
    );
    await openCategories(page);
    await openPicker(page, '백엔드');
    const dialog = formDialog(page, TEXT.pickerTitle);
    await dialog.getByRole('radio', { name: '글까지 삭제' }).check();
    const input = dialog.getByRole('textbox', { name: '확인을 위해 카테고리 이름을 입력하세요' });
    await input.fill('백엔드');

    await pickerDelete(page).click();

    await expect(dialog.getByRole('alert')).toHaveText(TEXT.postsChanged);
    await expect(dialog).toContainText('"백엔드"에 글 6개가 있습니다.');
    await expect(dialog.getByText('글 6개가 함께 삭제됩니다. 되돌릴 수 없습니다.')).toBeVisible();
    await expect(input).toHaveValue('');
    await expect(dialog.getByRole('radio', { name: '글까지 삭제' })).toBeChecked();
    await expect(pickerDelete(page)).toBeDisabled();
  });

  test('404면 "이미 삭제된 카테고리입니다."를 알리고 창을 닫는다', async ({ page }) => {
    await mockCategoryApi(page, base(), (call) =>
      call.method === 'DELETE'
        ? { status: 404, body: errorBody(404, 'CATEGORY_NOT_FOUND') }
        : undefined,
    );
    await openCategories(page);

    await page.getByRole('button', { name: '빈 분류 삭제' }).click();
    await formDialog(page, TEXT.deleteConfirmTitle).getByRole('button', { name: '확인' }).click();

    await expect(
      page.getByRole('alert').filter({ hasText: '이미 삭제된 카테고리입니다.' }),
    ).toBeVisible();
    await expect(formDialog(page, TEXT.deleteConfirmTitle)).toBeHidden();
  });
});

test.describe('접근성', () => {
  test('axe: 목록·새 카테고리 대화상자·글 처리 선택 창에 serious·critical 위반이 없다', async ({
    page,
  }) => {
    await mockCategoryApi(page, base());
    await openCategories(page);
    const list = await new AxeBuilder({ page }).analyze();

    await page.getByRole('button', { name: '새 카테고리' }).click();
    await expect(formDialog(page, '새 카테고리')).toBeVisible();
    const create = await new AxeBuilder({ page }).analyze();
    await formDialog(page, '새 카테고리').getByRole('button', { name: '취소' }).click();

    await openPicker(page, '백엔드');
    await formDialog(page, TEXT.pickerTitle).getByRole('radio', { name: '글까지 삭제' }).check();
    const picker = await new AxeBuilder({ page }).analyze();

    for (const { violations } of [list, create, picker]) {
      expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
    }
  });
});

test.describe('에디터의 비활성 카테고리 (규약 16)', () => {
  const editorCategories = (): MockCategory[] => [
    makeCategory(1, ['숨은 분류', 'hidden-cat'], { isActive: false }),
    makeCategory(2, ['보이는 분류', 'visible-cat']),
  ];

  async function openSeededEditor(page: Page, request: APIRequestContext) {
    const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
      data: { state: 'PUBLISHED', withDraft: false },
    });
    expect(response.status(), '시험 글 만들기').toBe(201);
    const id = ((await response.json()) as { post: { id: number } }).post.id;
    await page.goto(`/admin/posts/${id}`);
    await expect(page.getByRole('combobox', { name: '카테고리' })).toBeVisible();
  }

  test('비활성 카테고리는 옵션에 "(비활성)"이 붙고, 고르면 안내가 보이며 select와 이어진다', async ({
    page,
    request,
  }) => {
    await mockCategoryApi(page, editorCategories());
    await openSeededEditor(page, request);
    const select = page.getByRole('combobox', { name: '카테고리' });

    await expect(select.getByRole('option')).toHaveText([
      '카테고리 없음',
      '숨은 분류 (비활성)',
      '보이는 분류',
    ]);
    await select.selectOption({ label: '보이는 분류' });
    await expect(page.getByText(TEXT.inactiveHint)).toHaveCount(0);
    await select.selectOption({ label: '숨은 분류 (비활성)' });

    const hint = page.getByText(TEXT.inactiveHint);
    await expect(hint).toBeVisible();
    const hintId = await hint.getAttribute('id');
    expect(hintId).toBeTruthy();
    expect((await select.getAttribute('aria-describedby'))?.split(/\s+/)).toContain(hintId);
  });
});
