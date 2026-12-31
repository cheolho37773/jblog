import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { ADMIN_MENU_LINK_LABELS, clickMenu, menuLink } from './helpers/admin-nav';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import {
  EXPERIENCES_API,
  FIXED_EXPERIENCES,
  FIXED_LOGO_URL,
  conflictBody,
  errorBody,
  makeExperience,
  mockExperienceApi,
  type MockExperience,
} from './helpers/experiences-mock';
import { freezeColorTransitions, pinTheme, THEMES } from './helpers/theme';

// M4-09 ① 선작성: 관리자 경력 화면 /admin/experiences (prod 프로젝트, 픽스처 API).
// 관리자 경력 API는 helpers/experiences-mock.ts가 page.route로 테스트마다 흉내 내므로 서버 메모리를 공유하지 않고 병렬로 돌려도 안전하다.
// 이미지 올리기(POST /api/admin/media)는 픽스처 서버가 받는다(/uploads/fixtures/ 주소를 돌려준다).
// 좌표·크기는 Linux 글꼴이 더 넓을 수 있어 여유를 두고, 재기 전에 대상을 화면 안으로 스크롤한다.
// 요청 중 상태는 응답을 늦춰(delayMs) 본다. 기준 이미지(시각 회귀)는 CI가 만든다.

const UI_PATH = '/admin/experiences';
const BLOCKING_IMPACTS = ['serious', 'critical'];
const CSRF_VALUE = 'jblog';
const SIZE_TOLERANCE = 2;
const LOGO_SIZE = 48;
const PREVIEW_SIZE = 48;
const WIDTHS = [375, 768, 1024, 1440, 1920];
const COVER_PNG = fs.readFileSync(path.join(__dirname, 'fixtures', 'assets', 'cover-indigo.png'));
const EN_DASH = '\u2013';

const TEXT = {
  loadFailed: '경력 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '경력이 없습니다.',
  guide: 'About의 경력 섹션에 이 순서대로 보입니다.',
  created: '경력을 추가했습니다.',
  saved: '경력을 저장했습니다.',
  deleted: '경력을 삭제했습니다.',
  badRequest: '입력한 내용을 확인해 주세요.',
  gone: '이미 삭제된 경력입니다.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  deleteFailed: '경력을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  deleteTitle: '경력을 삭제할까요?',
  orderOutdated: '그사이 경력 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  orderFailed: '순서를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  company: '회사는 1~100자로 입력해 주세요.',
  role: '직함은 1~100자로 입력해 주세요.',
  description: '설명은 1~5000자로 입력해 주세요.',
  media: 'http(s) 주소나 업로드한 파일 주소를 입력해 주세요.',
  startedOn: '시작일을 입력해 주세요.',
  endedOnRequired: '종료일을 입력하거나 현재 진행 중을 선택해 주세요.',
  endedOnBefore: '종료일은 시작일보다 빠를 수 없습니다.',
  periodHelp: '공개 화면에는 연.월만 보입니다.',
} as const;

/** 1 Alpha Labs Backend Developer(진행 중, 로고) · 2 Beta Works Developer · 3 Beta Works Intern · 4 Gamma Corp Tester. */
const base = (): MockExperience[] => [
  makeExperience(1, ['Alpha Labs', 'Backend Developer'], {
    startedOn: '2023-03-01',
    endedOn: null,
    logoUrl: FIXED_LOGO_URL,
  }),
  makeExperience(2, ['Beta Works', 'Developer'], {
    startedOn: '2021-09-01',
    endedOn: '2023-02-28',
  }),
  makeExperience(3, ['Beta Works', 'Intern'], { startedOn: '2020-01-01', endedOn: '2021-08-31' }),
  makeExperience(4, ['Gamma Corp', 'Tester'], { startedOn: '2019-05-10', endedOn: '2019-05-20' }),
];
const ROWS = [
  'Alpha Labs Backend Developer',
  'Beta Works Developer',
  'Beta Works Intern',
  'Gamma Corp Tester',
];

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

const table = (page: Page) => page.getByRole('table');
const rowNames = (page: Page): Promise<string[]> =>
  table(page)
    .getByRole('row')
    .evaluateAll((rows) =>
      // 칸 번호·칸 글자에 기대지 않고 "<회사> <직함> 편집" 버튼의 이름에서 읽는다(M4-U5: 회사·직함이 한 칸 두 줄).
      rows
        .slice(1)
        .map((row) =>
          (
            row.querySelector('button[aria-label$=" 편집"]')?.getAttribute('aria-label') ?? ''
          ).replace(/ 편집$/, ''),
        ),
    );
const polite = (page: Page) => page.locator('main section [aria-live="polite"]');
const dialogOf = (page: Page, title: string) => page.getByRole('dialog', { name: title });
const picker = (page: Page) => page.getByRole('dialog', { name: '이미지 선택' });
const field = (dialog: Locator, name: string) => dialog.getByRole('textbox', { name, exact: true });
const dateField = (dialog: Locator, name: string) => dialog.getByLabel(name, { exact: true });
const saveIn = (dialog: Locator) => dialog.getByRole('button', { name: '저장' });

async function openExperiences(page: Page) {
  await page.goto(UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '경력' })).toBeVisible();
  await expect(table(page)).toBeVisible();
}

async function openCreate(page: Page) {
  await page.getByRole('button', { name: '새 경력' }).click();
  const dialog = dialogOf(page, '새 경력');
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openEdit(page: Page, row: string) {
  await page.getByRole('button', { name: `${row} 편집` }).click();
  const dialog = dialogOf(page, '경력 편집');
  await expect(dialog).toBeVisible();
  return dialog;
}

async function fillCreate(
  dialog: Locator,
  values: { company?: string; role?: string; startedOn?: string; endedOn?: string } = {},
) {
  await field(dialog, '회사').fill(values.company ?? '새 회사');
  await field(dialog, '직함').fill(values.role ?? '새 직함');
  await dateField(dialog, '시작일').fill(values.startedOn ?? '2024-01-01');
  await dateField(dialog, '종료일').fill(values.endedOn ?? '2024-06-30');
  await field(dialog, '설명').fill('새 설명');
}

const widthOf = (page: Page) =>
  page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));

test.describe('메뉴·표', () => {
  test('관리자 메뉴 "경력"(About 그룹)으로 /admin/experiences에 가고 현재 위치가 표시된다(메뉴 10개)', async ({
    page,
  }) => {
    await mockExperienceApi(page, base());
    await page.goto('/admin/posts');
    const menu = page.getByRole('navigation', { name: '관리자 메뉴' });
    await expect(menu.getByRole('link', { includeHidden: true })).toHaveText([
      ...ADMIN_MENU_LINK_LABELS,
    ]);

    await clickMenu(page, 'About', '경력');

    await page.waitForURL((url) => url.pathname === UI_PATH);
    await expect(page.getByRole('heading', { level: 1, name: '경력' })).toBeVisible();
    await expect(menuLink(page, 'About', '경력')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText('준비 중입니다.')).toHaveCount(0);
  });

  test('로그인하지 않으면 로그인 화면으로 간다', async ({ browser }) => {
    const anonymous = await browser.newContext();
    const page = await anonymous.newPage();

    await page.goto(UI_PATH);

    await page.waitForURL((url) => url.pathname === '/admin/login');
    await anonymous.close();
  });

  test('표: 안내·열 머리·서버 순서·기간·로고·"로고 없음"·줄 이름 버튼', async ({ page }) => {
    await mockExperienceApi(page, base());
    await openExperiences(page);

    await expect(page.getByText(TEXT.guide)).toBeVisible();
    await expect(page.getByRole('button', { name: '새 경력' })).toBeVisible();
    await expect(table(page).getByRole('columnheader')).toHaveText([
      '순서',
      '회사와 직함',
      '기간',
      '작업',
    ]);
    expect(await rowNames(page)).toEqual(ROWS);
    await expect(table(page).getByText(`2023.03 ${EN_DASH} 진행 중`)).toBeVisible();
    await expect(table(page).getByText(`2021.09 ${EN_DASH} 2023.02`)).toBeVisible();
    await expect(table(page).getByText('2019.05', { exact: true })).toBeVisible();
    const logo = table(page).locator('tbody td:nth-child(2) img');
    await expect(logo).toHaveCount(1);
    await expect(logo).toHaveAttribute('alt', '');
    await expect(table(page).getByText('로고 없음')).toHaveCount(3);
    for (const row of ROWS) {
      for (const label of ['위로 이동', '아래로 이동', '편집', '삭제']) {
        await expect(page.getByRole('button', { name: `${row} ${label}` })).toHaveCount(1);
      }
    }
    await expect(page.getByRole('button', { name: 'Beta Works 편집' })).toHaveCount(0);
  });

  test('로고는 48px 상자(M4-U5 규약 6)이고 설명은 표에 없다', async ({ page }) => {
    await mockExperienceApi(page, base());
    await openExperiences(page);
    const logo = table(page).locator('tbody td:nth-child(2) img');
    await expect
      .poll(() =>
        logo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
      )
      .toBe(true);

    // 이미지가 상자를 채우든 상자 안에 들어가든, 이미지나 그 상자 중 하나가 48×48이다.
    const box = (await logo.boundingBox())!;
    const holder = (await logo.locator('xpath=..').boundingBox())!;
    const is48 = (rect: { width: number; height: number }) =>
      Math.abs(rect.width - LOGO_SIZE) <= SIZE_TOLERANCE &&
      Math.abs(rect.height - LOGO_SIZE) <= SIZE_TOLERANCE;
    expect(
      is48(box) || is48(holder),
      `이미지 ${box.width}×${box.height}, 상자 ${holder.width}×${holder.height}`,
    ).toBe(true);
    await expect(table(page).getByText('Alpha Labs Backend Developer 설명')).toHaveCount(0);
  });

  test('0개면 "경력이 없습니다.", 실패(500)면 안내를 보인다', async ({ page }) => {
    await mockExperienceApi(page, []);
    await page.goto(UI_PATH);
    await expect(page.getByText(TEXT.empty)).toBeVisible();

    const failing = await page.context().newPage();
    await mockExperienceApi(failing, base(), () => ({
      status: 500,
      body: errorBody(500, 'INTERNAL_ERROR'),
    }));
    await failing.goto(UI_PATH);
    await expect(failing.getByRole('alert').filter({ hasText: TEXT.loadFailed })).toBeVisible();
  });
});

test.describe('생성', () => {
  test('값을 채워 저장하면 POST로 전체를 CSRF와 함께 보내고 표 맨 아래에 나타난다', async ({
    page,
  }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);
    const dialog = await openCreate(page);
    await fillCreate(dialog, { company: '새 회사', role: '새 직함' });
    await field(dialog, '로고 URL').fill('/uploads/2026/12/new.png');

    await saveIn(dialog).click();

    await expect(dialog).toBeHidden();
    await expect(polite(page).filter({ hasText: TEXT.created })).toBeVisible();
    expect((await rowNames(page)).at(-1)).toBe('새 회사 새 직함');
    const [call] = api.changes();
    expect(call!.method).toBe('POST');
    expect(call!.path).toBe(EXPERIENCES_API);
    expect(call!.headers['x-requested-with']).toBe(CSRF_VALUE);
    expect(call!.body).toEqual({
      company: '새 회사',
      role: '새 직함',
      startedOn: '2024-01-01',
      endedOn: '2024-06-30',
      logoUrl: '/uploads/2026/12/new.png',
      description: '새 설명',
    });
  });

  test('"현재 진행 중"을 켜면 종료일이 잠기고 비어 보이며 endedOn: null로 나가고, 끄면 입력했던 종료일이 돌아온다', async ({
    page,
  }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);
    const dialog = await openCreate(page);
    await fillCreate(dialog, { endedOn: '2024-06-30' });
    const current = dialog.getByRole('checkbox', { name: '현재 진행 중' });

    await current.check();
    await expect(dateField(dialog, '종료일')).toBeDisabled();
    await expect(dateField(dialog, '종료일')).toHaveValue('');
    await current.uncheck();
    await expect(dateField(dialog, '종료일')).toBeEnabled();
    await expect(dateField(dialog, '종료일')).toHaveValue('2024-06-30');
    await current.check();
    await saveIn(dialog).click();

    await expect(dialog).toBeHidden();
    expect(api.changes()[0]!.body?.endedOn ?? null).toBeNull();
    await expect(table(page).getByText(`2024.01 ${EN_DASH} 진행 중`)).toBeVisible();
  });

  test('시작일 도움말이 입력에 이어져 있고 필드 순서는 회사·직함·로고·시작일·종료일·현재 진행 중·설명이다', async ({
    page,
  }) => {
    await mockExperienceApi(page, base());
    await openExperiences(page);
    const dialog = await openCreate(page);

    await expect(dateField(dialog, '시작일')).toHaveAccessibleDescription(
      new RegExp(TEXT.periodHelp.replace('.', '\\.')),
    );
    const order = await dialog
      .locator('input, textarea')
      .evaluateAll((elements) =>
        elements.map(
          (element) => (element as HTMLInputElement).type || element.tagName.toLowerCase(),
        ),
      );
    expect(order.filter((type) => type !== 'file')).toEqual([
      'text',
      'text',
      'text',
      'date',
      'date',
      'checkbox',
      'textarea',
    ]);
  });

  test('빈 폼은 요청하지 않고 필드 아래 오류를 보이며 첫 오류 필드(회사)로 포커스가 간다', async ({
    page,
  }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);
    const dialog = await openCreate(page);

    await saveIn(dialog).click();

    await expect(dialog.getByText(TEXT.company)).toBeVisible();
    await expect(dialog.getByText(TEXT.role)).toBeVisible();
    await expect(dialog.getByText(TEXT.startedOn)).toBeVisible();
    await expect(dialog.getByText(TEXT.endedOnRequired)).toBeVisible();
    await expect(dialog.getByText(TEXT.description)).toBeVisible();
    await expect(field(dialog, '회사')).toHaveAttribute('aria-invalid', 'true');
    await expect(field(dialog, '회사')).toBeFocused();
    expect(api.changes()).toHaveLength(0);
    await field(dialog, '회사').fill('회사');
    await expect(dialog.getByText(TEXT.company)).toHaveCount(0);
    await expect(dialog.getByText(TEXT.role)).toBeVisible();
  });

  test('종료일 < 시작일·잘못된 로고 주소는 막고, 같은 날은 보낸다', async ({ page }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);
    const dialog = await openCreate(page);
    await fillCreate(dialog, { startedOn: '2024-06-30', endedOn: '2024-06-29' });
    await field(dialog, '로고 URL').fill('ftp://example.com/a.png');

    await saveIn(dialog).click();

    await expect(dialog.getByText(TEXT.endedOnBefore)).toBeVisible();
    await expect(dialog.getByText(TEXT.media)).toBeVisible();
    expect(api.changes()).toHaveLength(0);
    await dateField(dialog, '종료일').fill('2024-06-30');
    await expect(dialog.getByText(TEXT.endedOnBefore)).toHaveCount(0);
    await field(dialog, '로고 URL').fill('');
    await saveIn(dialog).click();
    await expect(dialog).toBeHidden();
    expect(api.changes()).toHaveLength(1);
  });

  test('두 번 눌러도 요청은 한 번이고 요청 중 "저장"은 잠긴다', async ({ page }) => {
    const api = await mockExperienceApi(page, base(), (call) =>
      call.method === 'POST'
        ? {
            status: 201,
            delayMs: 500,
            body: makeExperience(9, ['새 회사', '새 직함'], { sortOrder: 4 }),
          }
        : undefined,
    );
    await openExperiences(page);
    const dialog = await openCreate(page);
    await fillCreate(dialog);

    await saveIn(dialog).dblclick();

    await expect(saveIn(dialog)).toBeDisabled();
    await expect(dialog).toBeHidden();
    expect(api.changes()).toHaveLength(1);
  });

  test('400·5xx는 창 안 role="alert"로 알리고 입력을 유지한다', async ({ page }) => {
    let status = 400;
    await mockExperienceApi(page, base(), (call) =>
      call.method === 'POST'
        ? {
            status,
            body: errorBody(status, status === 400 ? 'VALIDATION_FAILED' : 'INTERNAL_ERROR'),
          }
        : undefined,
    );
    await openExperiences(page);
    const dialog = await openCreate(page);
    await fillCreate(dialog, { company: '유지될 회사' });

    await saveIn(dialog).click();
    await expect(dialog.getByRole('alert')).toHaveText(TEXT.badRequest);
    status = 500;
    await saveIn(dialog).click();

    await expect(dialog.getByRole('alert')).toHaveText(TEXT.saveFailed);
    await expect(field(dialog, '회사')).toHaveValue('유지될 회사');
    await expect(dialog).toBeVisible();
  });

  test('"취소"와 Esc는 요청 없이 닫고 포커스를 연 버튼으로 돌려준다', async ({ page }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);
    const opener = page.getByRole('button', { name: '새 경력' });

    await opener.click();
    await dialogOf(page, '새 경력').getByRole('button', { name: '취소' }).click();
    await expect(dialogOf(page, '새 경력')).toBeHidden();
    await expect(opener).toBeFocused();
    await opener.click();
    await page.keyboard.press('Escape');

    await expect(dialogOf(page, '새 경력')).toBeHidden();
    await expect(opener).toBeFocused();
    expect(api.changes()).toHaveLength(0);
  });
});

test.describe('편집', () => {
  test('회사만 바꾸면 회사만 보낸다(같은 회사 두 개 중 고른 줄의 id로)', async ({ page }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);

    const dialog = await openEdit(page, 'Beta Works Intern');
    await expect(field(dialog, '직함')).toHaveValue('Intern');
    await field(dialog, '회사').fill('Beta Works 2');
    await saveIn(dialog).click();

    await expect(dialog).toBeHidden();
    await expect(polite(page).filter({ hasText: TEXT.saved })).toBeVisible();
    const [call] = api.changes();
    expect(call!.method).toBe('PATCH');
    expect(call!.path).toBe(`${EXPERIENCES_API}/3`);
    expect(call!.body).toEqual({ company: 'Beta Works 2' });
    expect(await rowNames(page)).toContain('Beta Works 2 Intern');
  });

  test('끝난 경력을 진행 중으로 바꾸면 endedOn: null만, 진행 중이던 경력을 끄고 날짜를 넣으면 endedOn만 보낸다', async ({
    page,
  }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);

    const first = await openEdit(page, 'Beta Works Developer');
    await first.getByRole('checkbox', { name: '현재 진행 중' }).check();
    await saveIn(first).click();
    await expect(first).toBeHidden();
    const second = await openEdit(page, 'Alpha Labs Backend Developer');
    await expect(second.getByRole('checkbox', { name: '현재 진행 중' })).toBeChecked();
    await second.getByRole('checkbox', { name: '현재 진행 중' }).uncheck();
    await dateField(second, '종료일').fill('2024-12-31');
    await saveIn(second).click();
    await expect(second).toBeHidden();

    expect(api.changes().map((call) => [call.path, call.body])).toEqual([
      [`${EXPERIENCES_API}/2`, { endedOn: null }],
      [`${EXPERIENCES_API}/1`, { endedOn: '2024-12-31' }],
    ]);
  });

  test('로고를 지우면 logoUrl: null만 보내고, 바뀐 것이 없으면 요청 없이 닫는다', async ({
    page,
  }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);

    const same = await openEdit(page, 'Beta Works Developer');
    await saveIn(same).click();
    await expect(same).toBeHidden();
    expect(api.changes()).toHaveLength(0);
    const dialog = await openEdit(page, 'Alpha Labs Backend Developer');
    await expect(dialog.getByRole('img', { name: '로고 미리보기' })).toBeVisible();
    await dialog.getByRole('button', { name: '로고 지우기' }).click();
    await expect(dialog.getByRole('img', { name: '로고 미리보기' })).toHaveCount(0);
    await expect(dialog.getByText('로고를 넣지 않으면 공개 화면에 글자만 보입니다.')).toBeVisible();
    await saveIn(dialog).click();

    await expect(dialog).toBeHidden();
    expect(api.changes()[0]!.body).toEqual({ logoUrl: null });
  });

  test('저장된 종료일보다 늦은 시작일은 보내기 전에 막는다', async ({ page }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);
    const dialog = await openEdit(page, 'Beta Works Developer');

    await dateField(dialog, '시작일').fill('2024-01-01');
    await saveIn(dialog).click();

    await expect(dialog.getByText(TEXT.endedOnBefore)).toBeVisible();
    expect(api.changes()).toHaveLength(0);
  });

  test('404: 창을 닫고 "이미 삭제된 경력입니다."를 알리며 목록을 다시 불러온다', async ({
    page,
  }) => {
    const api = await mockExperienceApi(page, base(), (call) =>
      call.method === 'PATCH'
        ? { status: 404, body: errorBody(404, 'EXPERIENCE_NOT_FOUND') }
        : undefined,
    );
    await openExperiences(page);
    const dialog = await openEdit(page, 'Beta Works Developer');
    await field(dialog, '직함').fill('Lead');

    await saveIn(dialog).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByRole('alert').filter({ hasText: TEXT.gone })).toBeVisible();
    await expect.poll(() => api.calls.filter((call) => call.method === 'GET').length).toBe(2);
  });

  test('요청 중 닫은 창의 늦은 응답은 그 사이 연 새 창을 닫거나 바꾸지 않는다', async ({
    page,
  }) => {
    await mockExperienceApi(page, base(), (call) =>
      call.method === 'PATCH'
        ? {
            status: 200,
            delayMs: 800,
            body: { ...base()[1]!, role: 'Lead' },
          }
        : undefined,
    );
    await openExperiences(page);
    const edit = await openEdit(page, 'Beta Works Developer');
    await field(edit, '직함').fill('Lead');
    await saveIn(edit).click();
    await edit.getByRole('button', { name: '취소' }).click();
    await expect(edit).toBeHidden();
    const create = await openCreate(page);
    await field(create, '회사').fill('입력 중인 회사');

    await expect(polite(page).filter({ hasText: TEXT.saved })).toBeVisible();

    await expect(create).toBeVisible();
    await expect(field(create, '회사')).toHaveValue('입력 중인 회사');
    await expect(create.getByRole('alert')).toHaveCount(0);
  });
});

test.describe('이미지 선택 창 (로고)', () => {
  test('고르면 URL이 채워지고 선택 창만 닫히며 경력 창과 입력은 그대로다', async ({ page }) => {
    await mockExperienceApi(page, base());
    await openExperiences(page);
    const dialog = await openCreate(page);
    await field(dialog, '회사').fill('입력 중인 회사');
    const opener = dialog.getByRole('group', { name: '로고' }).getByRole('button', {
      name: '이미지 선택',
    });
    await opener.click();
    await expect(picker(page)).toBeVisible();

    await picker(page)
      .locator('input[type="file"]')
      .setInputFiles({
        name: `logo-${Date.now().toString(36)}.png`,
        mimeType: 'image/png',
        buffer: COVER_PNG,
      });

    await expect(picker(page)).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(field(dialog, '로고 URL')).toHaveValue(/^\/uploads\//);
    await expect(field(dialog, '회사')).toHaveValue('입력 중인 회사');
    const preview = dialog.getByRole('img', { name: '로고 미리보기' });
    await expect(preview).toBeVisible();
    await expect
      .poll(() =>
        preview.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
      )
      .toBe(true);
    const box = (await preview.boundingBox())!;
    expect(Math.abs(box.width - PREVIEW_SIZE)).toBeLessThanOrEqual(SIZE_TOLERANCE);
    expect(Math.abs(box.height - PREVIEW_SIZE)).toBeLessThanOrEqual(SIZE_TOLERANCE);
  });

  test('선택 창의 Esc는 선택 창만 닫고 경력 창·입력은 그대로이며 요청이 없다', async ({ page }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);
    const dialog = await openCreate(page);
    await fillCreate(dialog, { company: '지켜질 회사' });
    const opener = dialog.getByRole('group', { name: '로고' }).getByRole('button', {
      name: '이미지 선택',
    });
    await opener.click();
    await expect(picker(page)).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(picker(page)).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(field(dialog, '회사')).toHaveValue('지켜질 회사');
    expect(api.changes()).toHaveLength(0);
  });

  test('선택 창 안에서 Enter로 "닫기"를 눌러도 경력 폼을 제출하지 않고, 경력 창의 Esc는 그 뒤에야 경력 창을 닫는다', async ({
    page,
  }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);
    const dialog = await openCreate(page);
    await fillCreate(dialog, { company: '지켜질 회사' });
    await dialog
      .getByRole('group', { name: '로고' })
      .getByRole('button', { name: '이미지 선택' })
      .click();
    await expect(picker(page)).toBeVisible();

    await picker(page).getByRole('button', { name: '닫기' }).focus();
    await page.keyboard.press('Enter');

    await expect(picker(page)).toBeHidden();
    await expect(dialog).toBeVisible();
    expect(api.changes()).toHaveLength(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(api.changes()).toHaveLength(0);
  });

  test('로고 입력에서 Enter는 폼 제출이다(선택 창 밖의 대조군)', async ({ page }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);
    const dialog = await openCreate(page);
    await fillCreate(dialog);

    await field(dialog, '로고 URL').press('Enter');

    await expect(dialog).toBeHidden();
    expect(api.changes()).toHaveLength(1);
  });
});

test.describe('순서 바꾸기', () => {
  test('첫 줄 "위로"와 끝 줄 "아래로"는 비활성이다', async ({ page }) => {
    await mockExperienceApi(page, base());
    await openExperiences(page);

    await expect(page.getByRole('button', { name: `${ROWS[0]} 위로 이동` })).toBeDisabled();
    await expect(page.getByRole('button', { name: `${ROWS[3]} 아래로 이동` })).toBeDisabled();
    await expect(page.getByRole('button', { name: `${ROWS[1]} 위로 이동` })).toBeEnabled();
  });

  test('키보드(Enter)로 위로 이동: ids 전체를 보내고 표가 바뀌며 포커스가 같은 방향 버튼에 남는다', async ({
    page,
  }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);
    const up = page.getByRole('button', { name: 'Beta Works Intern 위로 이동' });

    await up.focus();
    await page.keyboard.press('Enter');

    await expect.poll(() => rowNames(page)).toEqual([ROWS[0], ROWS[2], ROWS[1], ROWS[3]]);
    expect(api.changes()[0]!.path).toBe(`${EXPERIENCES_API}/order`);
    expect(api.changes()[0]!.body).toEqual({ ids: [1, 3, 2, 4] });
    await expect(page.getByRole('button', { name: 'Beta Works Intern 위로 이동' })).toBeFocused();
  });

  test('맨 위까지 올리면 포커스가 같은 줄의 "아래로" 버튼으로 간다', async ({ page }) => {
    await mockExperienceApi(page, base());
    await openExperiences(page);

    await page.getByRole('button', { name: 'Beta Works Developer 위로 이동' }).click();

    await expect.poll(async () => (await rowNames(page))[0]).toBe('Beta Works Developer');
    await expect(
      page.getByRole('button', { name: 'Beta Works Developer 아래로 이동' }),
    ).toBeFocused();
  });

  test('409 EXPERIENCE_ORDER_OUTDATED: 응답 items로 바꾸고 안내한다', async ({ page }) => {
    const latest = [
      makeExperience(9, ['새로 생긴 회사', '새 직함']),
      makeExperience(1, ['Alpha Labs', 'Backend Developer']),
    ];
    // 실제 서버처럼 409의 items와 뒤따르는 재조회가 같은 최신 목록을 준다(규약 15).
    // 재조회는 늦춰서, 표가 재조회 전에 이미 items로 바뀌는지 본다.
    let outdated = false;
    const api = await mockExperienceApi(page, base(), (call) => {
      if (call.path === `${EXPERIENCES_API}/order`) {
        outdated = true;
        return { status: 409, body: conflictBody('EXPERIENCE_ORDER_OUTDATED', { items: latest }) };
      }
      return outdated && call.method === 'GET'
        ? { status: 200, body: latest, delayMs: 1500 }
        : undefined;
    });
    await openExperiences(page);

    await page.getByRole('button', { name: 'Beta Works Developer 위로 이동' }).click();

    await expect(page.getByRole('alert').filter({ hasText: TEXT.orderOutdated })).toBeVisible();
    await expect
      .poll(() => rowNames(page))
      .toEqual(['새로 생긴 회사 새 직함', 'Alpha Labs Backend Developer']);
    // 409 뒤에도 다시 불러오고, 그 결과도 같은 목록이다.
    await expect.poll(() => api.calls.filter((call) => call.method === 'GET').length).toBe(2);
    await expect
      .poll(() => rowNames(page), { timeout: 4000 })
      .toEqual(['새로 생긴 회사 새 직함', 'Alpha Labs Backend Developer']);
  });

  test('그 밖의 실패(500)는 안내만 하고 표는 그대로다', async ({ page }) => {
    await mockExperienceApi(page, base(), (call) =>
      call.path === `${EXPERIENCES_API}/order`
        ? { status: 500, body: errorBody(500, 'INTERNAL_ERROR') }
        : undefined,
    );
    await openExperiences(page);

    await page.getByRole('button', { name: 'Beta Works Developer 위로 이동' }).click();

    await expect(page.getByRole('alert').filter({ hasText: TEXT.orderFailed })).toBeVisible();
    expect(await rowNames(page)).toEqual(ROWS);
  });
});

test.describe('삭제', () => {
  test('확인창에 "<회사> <직함>"이 적히고, 확인하면 고른 줄만 지워진다', async ({ page }) => {
    const api = await mockExperienceApi(page, base());
    await openExperiences(page);

    await page.getByRole('button', { name: 'Beta Works Intern 삭제' }).click();
    const dialog = dialogOf(page, TEXT.deleteTitle);
    await expect(dialog).toContainText(
      '"Beta Works Intern" 경력을 삭제합니다. 되돌릴 수 없습니다.',
    );
    await dialog.getByRole('button', { name: '취소' }).click();
    expect(api.changes()).toHaveLength(0);
    await page.getByRole('button', { name: 'Beta Works Intern 삭제' }).click();
    await dialogOf(page, TEXT.deleteTitle).getByRole('button', { name: '확인' }).click();

    await expect(polite(page).filter({ hasText: TEXT.deleted })).toBeVisible();
    expect(await rowNames(page)).toEqual([ROWS[0], ROWS[1], ROWS[3]]);
    expect(api.changes()[0]!.method).toBe('DELETE');
    expect(api.changes()[0]!.path).toBe(`${EXPERIENCES_API}/3`);
    expect(api.changes()[0]!.headers['x-requested-with']).toBe(CSRF_VALUE);
  });

  test('404는 닫고 "이미 삭제된 경력입니다."를 알리고, 500은 안내를 보이며 줄이 남는다', async ({
    page,
  }) => {
    let status = 404;
    await mockExperienceApi(page, base(), (call) =>
      call.method === 'DELETE'
        ? {
            status,
            body: errorBody(status, status === 404 ? 'EXPERIENCE_NOT_FOUND' : 'INTERNAL_ERROR'),
          }
        : undefined,
    );
    await openExperiences(page);
    await page.getByRole('button', { name: 'Beta Works Intern 삭제' }).click();
    await dialogOf(page, TEXT.deleteTitle).getByRole('button', { name: '확인' }).click();
    await expect(page.getByRole('alert').filter({ hasText: TEXT.gone })).toBeVisible();

    status = 500;
    await page.getByRole('button', { name: 'Beta Works Intern 삭제' }).click();
    await dialogOf(page, TEXT.deleteTitle).getByRole('button', { name: '확인' }).click();

    await expect(page.getByRole('alert').filter({ hasText: TEXT.deleteFailed })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Beta Works Intern 삭제' })).toBeVisible();
  });
});

test.describe('접근성·반응형 (고정 목록)', () => {
  for (const theme of THEMES) {
    test(`axe(${theme}): 목록·새 경력(빈 폼·오류 상태)·편집(로고 미리보기)·삭제 확인창에 serious·critical 위반이 없다`, async ({
      page,
    }) => {
      await pinTheme(page, theme);
      await freezeColorTransitions(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await mockExperienceApi(page, [...FIXED_EXPERIENCES]);
      await openExperiences(page);
      const list = await new AxeBuilder({ page }).analyze();

      const create = await openCreate(page);
      const empty = await new AxeBuilder({ page }).analyze();
      await saveIn(create).click();
      await expect(create.getByText(TEXT.company)).toBeVisible();
      const errors = await new AxeBuilder({ page }).analyze();
      await create.getByRole('button', { name: '취소' }).click();
      await expect(create).toBeHidden();

      const edit = await openEdit(page, 'Alpha Labs Backend Developer');
      await expect(edit.getByRole('img', { name: '로고 미리보기' })).toBeVisible();
      const editing = await new AxeBuilder({ page }).analyze();
      await edit.getByRole('button', { name: '취소' }).click();

      await page.getByRole('button', { name: 'Beta Works Intern 삭제' }).click();
      await expect(dialogOf(page, TEXT.deleteTitle)).toBeVisible();
      const confirm = await new AxeBuilder({ page }).analyze();

      for (const { violations } of [list, empty, errors, editing, confirm]) {
        expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
      }
    });
  }

  test('375px: 오류 상태로 긴 창에서도 "저장"까지 스크롤해 누를 수 있고 페이지가 가로로 넘치지 않는다', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 640 });
    const api = await mockExperienceApi(page, [...FIXED_EXPERIENCES]);
    await openExperiences(page);
    const dialog = await openCreate(page);
    await saveIn(dialog).click();
    await expect(dialog.getByText(TEXT.company)).toBeVisible();

    const metrics = await widthOf(page);
    const box = (await dialog.boundingBox())!;
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    expect(box.x).toBeGreaterThanOrEqual(-SIZE_TOLERANCE);
    expect(box.x + box.width).toBeLessThanOrEqual(metrics.innerWidth + SIZE_TOLERANCE);
    expect(box.y + box.height).toBeLessThanOrEqual(640 + SIZE_TOLERANCE);
    await fillCreate(dialog);
    await saveIn(dialog).scrollIntoViewIfNeeded();
    await expect(saveIn(dialog)).toBeInViewport();
    await saveIn(dialog).click();
    await expect(dialog).toBeHidden();
    expect(api.changes()).toHaveLength(1);
  });

  for (const width of WIDTHS) {
    test(`${width}px: 목록과 열린 창 모두 페이지가 가로로 넘치지 않고, 표는 표 안에서만 가로 스크롤한다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockExperienceApi(page, [...FIXED_EXPERIENCES]);
      await openExperiences(page);
      const listMetrics = await widthOf(page);
      await openCreate(page);
      const dialogMetrics = await widthOf(page);

      expect(listMetrics.scrollWidth).toBeLessThanOrEqual(listMetrics.innerWidth);
      expect(dialogMetrics.scrollWidth).toBeLessThanOrEqual(dialogMetrics.innerWidth);
    });
  }
});
