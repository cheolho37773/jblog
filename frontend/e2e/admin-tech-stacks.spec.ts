import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { ADMIN_MENU_LINK_LABELS, clickMenu, menuLink } from './helpers/admin-nav';
import { freezeColorTransitions, pinTheme, THEMES } from './helpers/theme';
import {
  FIXED_TECH_STACKS,
  TECH_STACKS_API,
  conflictBody,
  errorBody,
  makeTechStack,
  mockTechStackApi,
  type MockTechStack,
} from './helpers/tech-stacks-mock';

// M4-08a ① 선작성: 관리자 기술스택 화면 (prod 프로젝트, 픽스처 API).
// M4-09c: 이 파일은 About 화면 /admin/tech-stacks/about(h1 "About 기술스택", scope=ABOUT)이다. 프로젝트 화면은 admin-tech-stacks-project.spec.ts에서 본다.
// About에는 "프로젝트 수" 열과 삭제 확인의 프로젝트 문구가 없다(규약 9). 조회는 ?scope=ABOUT, 생성·순서 변경은 본문 scope "ABOUT"을 항상 보낸다(규약 8).
// 관리자 API는 helpers/tech-stacks-mock.ts가 page.route로 테스트마다 흉내 내므로 서버 메모리를 공유하지 않고 병렬로 돌려도 안전하다.
// 로고 검색·조회는 서버 액션이라 흉내 내지 않고 실제 서버 액션을 쓴다(요청 쿠키 jb_at을 같은 더미 값으로 서명해 넣는다).
// 좌표·크기는 Linux 글꼴이 더 넓을 수 있어 여유를 두고, 재기 전에 대상을 화면 안으로 스크롤한다.

const UI_PATH = '/admin/tech-stacks/about';
const BLOCKING_IMPACTS = ['serious', 'critical'];
const CSRF_VALUE = 'jblog';
const LOGO_SIZE = 24;
const SIZE_TOLERANCE = 1.5;
const LOGO_TIMEOUT_MS = 15_000;

const TEXT = {
  loadFailed: '기술스택 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '기술스택이 없습니다.',
  created: '기술을 추가했습니다.',
  saved: '기술을 저장했습니다.',
  deleted: '기술을 삭제했습니다.',
  hidden: 'Home에서 숨겼습니다.',
  shown: 'Home에 보이도록 바꿨습니다.',
  homeFailed: 'Home 노출을 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  nameInvalid: '이름은 1~50자로 입력해 주세요.',
  iconInvalid:
    '아이콘 키는 영문 소문자·숫자로 100자까지 입력해 주세요. 아래에서 로고를 골라도 됩니다.',
  nameTaken: '같은 이름의 기술이 있습니다.',
  slugTaken: '이미 쓰는 slug입니다.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  gone: '이미 삭제된 기술입니다.',
  orderOutdated: '그사이 기술스택 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  orderFailed: '순서를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  deleteFailed: '기술을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  deleteTitle: '기술을 삭제할까요?',
  noMatch: '맞는 로고가 없습니다. 이대로 저장하면 공개 화면에는 이름이 글자로 보입니다.',
  menuNotice: 'Home의 기술 로고 섹션은 메뉴 설정에서 켜야 보입니다.',
} as const;

/** TypeScript(프로젝트 3) · React · Java(로고 없음, Home 숨김, 프로젝트 1) · Node.js · Docker. */
const base = (): MockTechStack[] => [
  makeTechStack(1, ['TypeScript', 'typescript', 'typescript'], { projectCount: 3 }),
  makeTechStack(2, ['React', 'react', 'react']),
  makeTechStack(3, ['Java', 'java', 'java'], { showOnHome: false, projectCount: 1 }),
  makeTechStack(4, ['Node.js', 'nodejs', 'nodedotjs']),
  makeTechStack(5, ['Docker', 'docker', 'docker']),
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
    .evaluateAll((rows) =>
      // 칸 번호·칸 글자에 기대지 않고 "<이름> 편집" 버튼의 이름에서 읽는다(M4-U5: 기술 칸이 로고 상자+이름+slug).
      rows
        .slice(1)
        .map((row) =>
          (
            row.querySelector('button[aria-label$=" 편집"]')?.getAttribute('aria-label') ?? ''
          ).replace(/ 편집$/, ''),
        ),
    );

async function openTechStacks(page: Page) {
  await page.goto(UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: 'About 기술스택' })).toBeVisible();
  await expect(table(page)).toBeVisible();
}

const polite = (page: Page) => page.locator('[aria-live="polite"]');
const formDialog = (page: Page, title: string) => page.getByRole('dialog', { name: title });
const nameField = (dialog: ReturnType<Page['locator']>) =>
  dialog.getByRole('textbox', { name: '이름' });
const iconField = (dialog: ReturnType<Page['locator']>) => dialog.getByLabel('아이콘 키');
const resultButton = (dialog: ReturnType<Page['locator']>, title: string) =>
  dialog
    .getByRole('group', { name: '로고 검색 결과' })
    .getByRole('button', { name: `${title} 로고 선택`, exact: true });

async function openCreate(page: Page) {
  await page.getByRole('button', { name: '새 기술' }).click();
  const dialog = formDialog(page, '새 기술');
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe('메뉴·표', () => {
  test('관리자 메뉴 그룹 5개·링크 10개와 현재 위치: About 그룹의 "기술스택"으로 /admin/tech-stacks/about에 간다', async ({
    page,
  }) => {
    await mockTechStackApi(page, base());
    await page.goto('/admin/posts');
    const menu = page.getByRole('navigation', { name: '관리자 메뉴' });
    await expect(menu.getByRole('link', { includeHidden: true })).toHaveText([
      ...ADMIN_MENU_LINK_LABELS,
    ]);
    await expect(menuLink(page, '블로그', '글')).toHaveAttribute('aria-current', 'page');

    await clickMenu(page, 'About', '기술스택');

    await page.waitForURL((url) => url.pathname === UI_PATH);
    await expect(page.getByRole('heading', { level: 1, name: 'About 기술스택' })).toBeVisible();
    await expect(menuLink(page, 'About', '기술스택')).toHaveAttribute('aria-current', 'page');
    await expect(menuLink(page, '프로젝트', '기술스택')).not.toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(menuLink(page, '블로그', '글')).not.toHaveAttribute('aria-current', 'page');
  });

  test('표: 열 머리(프로젝트 수 없음)·서버 순서·slug·Home 노출 스위치와 표 위 고정 안내(메뉴 설정 링크)가 보인다', async ({
    page,
  }) => {
    await mockTechStackApi(page, base());

    await openTechStacks(page);

    await expect(table(page).getByRole('columnheader')).toHaveText([
      '순서',
      '기술',
      'Home 노출',
      '작업',
    ]);
    expect(await rowNames(page)).toEqual(['TypeScript', 'React', 'Java', 'Node.js', 'Docker']);
    await expect(rowOf(page, 'TypeScript')).toContainText('typescript');
    await expect(rowOf(page, 'TypeScript').getByRole('cell')).toHaveCount(4);
    await expect(table(page).getByText('프로젝트 수')).toHaveCount(0);
    await expect(page.getByRole('switch', { name: 'TypeScript Home 노출' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByRole('switch', { name: 'Java Home 노출' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    const notice = page.getByText(TEXT.menuNotice);
    await expect(notice).toBeVisible();
    await expect(notice.getByRole('link', { name: '메뉴 설정' })).toHaveAttribute(
      'href',
      '/admin/settings/menus',
    );
  });

  test('로고 상자: 로고는 24px·currentColor·aria-hidden이고 로고가 없는 행은 Box 아이콘과 slug 뒤 " · 로고 없음"이다 (M4-U5 규약 4·5)', async ({
    page,
  }) => {
    await mockTechStackApi(page, base());
    await openTechStacks(page);

    const logo = rowOf(page, 'React').locator('td').nth(1).locator('svg');
    await expect(logo).toHaveCount(1, { timeout: LOGO_TIMEOUT_MS });
    await logo.scrollIntoViewIfNeeded();
    const box = (await logo.boundingBox())!;
    expect(Math.abs(box.width - LOGO_SIZE)).toBeLessThanOrEqual(SIZE_TOLERANCE);
    expect(Math.abs(box.height - LOGO_SIZE)).toBeLessThanOrEqual(SIZE_TOLERANCE);
    await expect(logo).toHaveAttribute('aria-hidden', 'true');
    const colors = await logo.evaluate((element) => {
      const style = getComputedStyle(element);
      return { fill: style.fill, color: style.color };
    });
    expect(colors.fill).toBe(colors.color);
    const noLogo = rowOf(page, 'Java').locator('td').nth(1);
    await expect(noLogo).toContainText('java · 로고 없음');
    await expect(noLogo.locator('svg')).toHaveCount(1);
    await expect(noLogo.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  test('목록 요청은 ?scope=ABOUT만 달아 한 번 나가고 프로젝트 목록은 부르지 않는다 (규약 8)', async ({
    page,
  }) => {
    const api = await mockTechStackApi(page, base());

    await openTechStacks(page);

    const lists = api.calls.filter((call) => call.method === 'GET');
    expect(lists).toHaveLength(1);
    expect([...lists[0]!.query.entries()]).toEqual([['scope', 'ABOUT']]);
    expect(api.calls.every((call) => call.scope === 'ABOUT')).toBe(true);
  });

  test('목록이 비면 "기술스택이 없습니다."를 보이고 "새 기술"은 그대로 있다', async ({ page }) => {
    await mockTechStackApi(page, []);
    await page.goto(UI_PATH);

    await expect(page.getByText(TEXT.empty)).toBeVisible();
    await expect(page.getByRole('button', { name: '새 기술' })).toBeVisible();
  });

  test('목록 요청이 500이면 role="alert"로 실패를 알린다', async ({ page }) => {
    await mockTechStackApi(page, base(), (call) =>
      call.method === 'GET' ? { status: 500, body: errorBody(500, 'INTERNAL_ERROR') } : undefined,
    );
    await page.goto(UI_PATH);

    await expect(page.getByRole('alert').filter({ hasText: TEXT.loadFailed })).toBeVisible();
  });

  test('로그인 쿠키가 없으면 로그인 화면으로 간다', async ({ browser }) => {
    const anonymous = await browser.newContext();
    const page = await anonymous.newPage();

    await page.goto(UI_PATH);

    await page.waitForURL((url) => url.pathname === '/admin/login');
    await expect(page.getByRole('heading', { level: 1, name: '관리자 로그인' })).toBeVisible();
    await anonymous.close();
  });
});

test.describe('생성 (실제 로고 검색)', () => {
  test('아이콘 키를 입력하면 검색해 결과를 보이고, 고르면 키가 채워지며 포커스가 그 버튼에 남는다', async ({
    page,
  }) => {
    await mockTechStackApi(page, base());
    await openTechStacks(page);
    const dialog = await openCreate(page);

    await iconField(dialog).fill('react');

    const choice = resultButton(dialog, 'React');
    await expect(choice).toBeVisible();
    await expect(resultButton(dialog, 'React Router')).toBeVisible();
    await expect(choice.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    await resultButton(dialog, 'React Router').click();
    await expect(iconField(dialog)).toHaveValue('reactrouter');
    await expect(resultButton(dialog, 'React Router')).toHaveAttribute('aria-pressed', 'true');
    await expect(resultButton(dialog, 'React Router')).toBeFocused();
    await expect(choice).toBeVisible();
  });

  test('"nodejs"·"node.js"로 검색해도 Node.js가 나오고, 형식에 안 맞는 "node.js" 그대로는 저장이 막힌다', async ({
    page,
  }) => {
    const api = await mockTechStackApi(page, base());
    await openTechStacks(page);
    const dialog = await openCreate(page);
    await nameField(dialog).fill('Node 별칭');

    await iconField(dialog).fill('nodejs');
    await expect(resultButton(dialog, 'Node.js')).toBeVisible();
    await iconField(dialog).fill('node.js');
    await expect(resultButton(dialog, 'Node.js')).toBeVisible();
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog.getByText(TEXT.iconInvalid)).toBeVisible();
    expect(api.changes()).toHaveLength(0);
    await resultButton(dialog, 'Node.js').click();
    await expect(iconField(dialog)).toHaveValue('nodedotjs');
  });

  test('검색 결과는 최대 12개이고 정확히 맞는 키는 입력 아래에 로고와 제목을 미리 보인다', async ({
    page,
  }) => {
    await mockTechStackApi(page, base());
    await openTechStacks(page);
    const dialog = await openCreate(page);

    await iconField(dialog).fill('a');
    await expect(dialog.getByRole('group', { name: '로고 검색 결과' })).toBeVisible();
    expect(
      await dialog.getByRole('group', { name: '로고 검색 결과' }).getByRole('button').count(),
    ).toBeLessThanOrEqual(12);

    await iconField(dialog).fill('typescript');
    const group = dialog.getByRole('group', { name: '로고 검색 결과' });
    await expect(resultButton(dialog, 'TypeScript')).toBeVisible();
    // 결과 버튼 안의 제목이 아니라 입력 아래 미리보기의 제목을 찾는다.
    const preview = dialog.locator(
      'xpath=.//*[normalize-space(text())="TypeScript"][not(ancestor::button)]',
    );
    await expect(preview.first()).toBeVisible();
    await expect(group).toBeVisible();
  });

  test('로고가 없는 키(java)는 안내(aria-live="polite")를 보이고 그대로 저장된다', async ({
    page,
  }) => {
    const api = await mockTechStackApi(page, base());
    await openTechStacks(page);
    const dialog = await openCreate(page);
    await nameField(dialog).fill('Java 17');

    await iconField(dialog).fill('java');

    const message = dialog.getByText(TEXT.noMatch);
    await expect(message).toBeVisible();
    await expect(
      message.locator('xpath=ancestor-or-self::*[@aria-live="polite"]').first(),
    ).toBeAttached();
    await dialog.getByRole('button', { name: '저장' }).click();
    await expect(dialog).toBeHidden();
    expect(api.changes()[0]!.body).toMatchObject({ name: 'Java 17', iconKey: 'java' });
  });

  test('새 기술(slug 비움): 닫히고 안내가 나오며 새 행이 보이고, 요청에 CSRF 헤더가 있으며 slug는 없다', async ({
    page,
  }) => {
    const api = await mockTechStackApi(page, base());
    await openTechStacks(page);

    const dialog = await openCreate(page);
    await expect(dialog.getByRole('checkbox', { name: 'Home 노출' })).toBeChecked();
    await expect(dialog).toContainText('비우면 이름으로 만듭니다');
    await nameField(dialog).fill('  Rust  ');
    await iconField(dialog).fill('rust');
    await resultButton(dialog, 'Rust').click();
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog).toBeHidden();
    await expect(polite(page).filter({ hasText: TEXT.created })).toBeVisible();
    await expect(rowOf(page, 'Rust')).toBeVisible();
    const [call] = api.changes();
    expect(call!.method).toBe('POST');
    expect(call!.body).toEqual({
      name: 'Rust',
      iconKey: 'rust',
      showOnHome: true,
      scope: 'ABOUT',
    });
    expect(call!.headers['x-requested-with']).toBe(CSRF_VALUE);
  });

  test('입력 검사: 이름 빈 값·아이콘 키 형식 오류는 요청 없이 필드에 오류를 보인다', async ({
    page,
  }) => {
    const api = await mockTechStackApi(page, base());
    await openTechStacks(page);
    const dialog = await openCreate(page);

    await dialog.getByRole('button', { name: '저장' }).click();
    await expect(dialog.getByText(TEXT.nameInvalid)).toBeVisible();
    await expect(nameField(dialog)).toHaveAttribute('aria-invalid', 'true');
    await expect(iconField(dialog)).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByText(TEXT.iconInvalid)).toBeVisible();

    expect(api.changes()).toHaveLength(0);
  });

  test('409 이름 중복·slug 중복은 각 필드 오류로 보이고 창을 유지한다', async ({ page }) => {
    let code = 'TECH_STACK_NAME_TAKEN';
    await mockTechStackApi(page, base(), (call) =>
      call.method === 'POST' ? { status: 409, body: conflictBody(code) } : undefined,
    );
    await openTechStacks(page);
    const dialog = await openCreate(page);
    await nameField(dialog).fill('React');
    await iconField(dialog).fill('react');

    await dialog.getByRole('button', { name: '저장' }).click();
    await expect(dialog.getByText(TEXT.nameTaken)).toBeVisible();
    code = 'TECH_STACK_SLUG_TAKEN';
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog.getByText(TEXT.slugTaken)).toBeVisible();
    await expect(dialog).toBeVisible();
  });

  test('5xx는 창 안 role="alert"로 알리고 창을 유지한다', async ({ page }) => {
    await mockTechStackApi(page, base(), (call) =>
      call.method === 'POST' ? { status: 500, body: errorBody(500, 'INTERNAL_ERROR') } : undefined,
    );
    await openTechStacks(page);
    const dialog = await openCreate(page);
    await nameField(dialog).fill('실패할 기술');
    await iconField(dialog).fill('rust');

    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog.getByRole('alert')).toHaveText(TEXT.saveFailed);
    await expect(dialog).toBeVisible();
  });

  test('"취소"와 Esc는 요청 없이 닫고 포커스를 연 버튼으로 돌려준다', async ({ page }) => {
    const api = await mockTechStackApi(page, base());
    await openTechStacks(page);
    const opener = page.getByRole('button', { name: '새 기술' });

    await opener.click();
    await formDialog(page, '새 기술').getByRole('button', { name: '취소' }).click();
    await expect(formDialog(page, '새 기술')).toBeHidden();
    await expect(opener).toBeFocused();

    await opener.click();
    await expect(formDialog(page, '새 기술')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(formDialog(page, '새 기술')).toBeHidden();
    await expect(opener).toBeFocused();
    expect(api.changes()).toHaveLength(0);
  });
});

test.describe('편집', () => {
  test('이름만 바꾸면 이름만 보낸다', async ({ page }) => {
    const api = await mockTechStackApi(page, base());
    await openTechStacks(page);

    await page.getByRole('button', { name: 'React 편집' }).click();
    const dialog = formDialog(page, '기술 편집');
    await expect(nameField(dialog)).toHaveValue('React');
    await expect(dialog.getByRole('textbox', { name: 'slug' })).toHaveValue('react');
    await expect(iconField(dialog)).toHaveValue('react');
    await nameField(dialog).fill('React 19');
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog).toBeHidden();
    await expect(polite(page).filter({ hasText: TEXT.saved })).toBeVisible();
    await expect(rowOf(page, 'React 19')).toBeVisible();
    const [call] = api.changes();
    expect(call!.method).toBe('PATCH');
    expect(call!.path).toBe(`${TECH_STACKS_API}/2`);
    expect(call!.body).toEqual({ name: 'React 19' });
  });

  test('바뀐 것이 없으면 요청 없이 닫고, slug를 비우면 막는다', async ({ page }) => {
    const api = await mockTechStackApi(page, base());
    await openTechStacks(page);
    await page.getByRole('button', { name: 'React 편집' }).click();
    const dialog = formDialog(page, '기술 편집');

    await dialog.getByRole('textbox', { name: 'slug' }).fill('');
    await dialog.getByRole('button', { name: '저장' }).click();
    await expect(dialog.getByText('slug를 입력해 주세요.')).toBeVisible();
    await dialog.getByRole('textbox', { name: 'slug' }).fill('react');
    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog).toBeHidden();
    expect(api.changes()).toHaveLength(0);
  });

  test('404: 창을 닫고 "이미 삭제된 기술입니다."를 알린다', async ({ page }) => {
    await mockTechStackApi(page, base(), (call) =>
      call.method === 'PATCH'
        ? { status: 404, body: errorBody(404, 'TECH_STACK_NOT_FOUND') }
        : undefined,
    );
    await openTechStacks(page);
    await page.getByRole('button', { name: 'React 편집' }).click();
    const dialog = formDialog(page, '기술 편집');
    await nameField(dialog).fill('React 19');

    await dialog.getByRole('button', { name: '저장' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByRole('alert').filter({ hasText: TEXT.gone })).toBeVisible();
  });
});

test.describe('Home 노출 스위치', () => {
  test('확인창 없이 바로 켜고 끄며 안내를 보인다', async ({ page }) => {
    const api = await mockTechStackApi(page, base());
    await openTechStacks(page);

    await page.getByRole('switch', { name: 'Java Home 노출' }).click();
    await expect(polite(page).filter({ hasText: TEXT.shown })).toBeVisible();
    await page.getByRole('switch', { name: 'React Home 노출' }).click();
    await expect(polite(page).filter({ hasText: TEXT.hidden })).toBeVisible();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(api.changes().map((call) => [call.path, call.body])).toEqual([
      [`${TECH_STACKS_API}/3`, { showOnHome: true }],
      [`${TECH_STACKS_API}/2`, { showOnHome: false }],
    ]);
  });

  test('실패(500)는 role="alert"로 알리고 스위치는 그대로다', async ({ page }) => {
    await mockTechStackApi(page, base(), (call) =>
      call.method === 'PATCH' ? { status: 500, body: errorBody(500, 'INTERNAL_ERROR') } : undefined,
    );
    await openTechStacks(page);

    await page.getByRole('switch', { name: 'React Home 노출' }).click();

    await expect(page.getByRole('alert').filter({ hasText: TEXT.homeFailed })).toBeVisible();
    await expect(page.getByRole('switch', { name: 'React Home 노출' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });
});

test.describe('순서 바꾸기', () => {
  test('첫 행 "위로"와 끝 행 "아래로"는 비활성이다', async ({ page }) => {
    await mockTechStackApi(page, base());
    await openTechStacks(page);

    await expect(page.getByRole('button', { name: 'TypeScript 위로 이동' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Docker 아래로 이동' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Java 위로 이동' })).toBeEnabled();
  });

  test('키보드(Enter)로 위로 이동: ids 전체를 보내고 표가 바뀌며 포커스가 같은 방향 버튼에 남는다', async ({
    page,
  }) => {
    const api = await mockTechStackApi(page, base());
    await openTechStacks(page);
    const up = page.getByRole('button', { name: 'Java 위로 이동' });

    await up.focus();
    await page.keyboard.press('Enter');

    await expect
      .poll(async () => rowNames(page))
      .toEqual(['TypeScript', 'Java', 'React', 'Node.js', 'Docker']);
    expect(api.changes()[0]!.path).toBe(`${TECH_STACKS_API}/order`);
    expect(api.changes()[0]!.body).toEqual({ ids: [1, 3, 2, 4, 5], scope: 'ABOUT' });
    await expect(page.getByRole('button', { name: 'Java 위로 이동' })).toBeFocused();
  });

  test('맨 위까지 올리면 포커스가 같은 행의 "아래로" 버튼으로 간다', async ({ page }) => {
    await mockTechStackApi(page, base());
    await openTechStacks(page);

    await page.getByRole('button', { name: 'React 위로 이동' }).click();

    await expect.poll(async () => (await rowNames(page))[0]).toBe('React');
    await expect(page.getByRole('button', { name: 'React 아래로 이동' })).toBeFocused();
  });

  test('409 TECH_STACK_ORDER_OUTDATED: 응답 items로 바꾸고 안내한다', async ({ page }) => {
    const latest = [
      makeTechStack(9, ['새로 생긴 기술', 'fresh', 'rust']),
      makeTechStack(1, ['TypeScript', 'typescript', 'typescript']),
    ];
    await mockTechStackApi(page, base(), (call) =>
      call.path === `${TECH_STACKS_API}/order`
        ? { status: 409, body: conflictBody('TECH_STACK_ORDER_OUTDATED', { items: latest }) }
        : undefined,
    );
    await openTechStacks(page);

    await page.getByRole('button', { name: 'Java 위로 이동' }).click();

    await expect(page.getByRole('alert').filter({ hasText: TEXT.orderOutdated })).toBeVisible();
    await expect.poll(async () => rowNames(page)).toEqual(['새로 생긴 기술', 'TypeScript']);
  });

  test('그 밖의 실패(500)는 안내만 하고 표는 그대로다', async ({ page }) => {
    await mockTechStackApi(page, base(), (call) =>
      call.path === `${TECH_STACKS_API}/order`
        ? { status: 500, body: errorBody(500, 'INTERNAL_ERROR') }
        : undefined,
    );
    await openTechStacks(page);

    await page.getByRole('button', { name: 'Java 위로 이동' }).click();

    await expect(page.getByRole('alert').filter({ hasText: TEXT.orderFailed })).toBeVisible();
    expect(await rowNames(page)).toEqual(['TypeScript', 'React', 'Java', 'Node.js', 'Docker']);
  });
});

test.describe('삭제', () => {
  test('About 화면의 삭제 확인에는 프로젝트 수가 있어도 프로젝트 문구가 없고, 확인하면 지워진다', async ({
    page,
  }) => {
    const api = await mockTechStackApi(page, base());
    await openTechStacks(page);

    await page.getByRole('button', { name: 'TypeScript 삭제' }).click();
    const dialog = formDialog(page, TEXT.deleteTitle);
    await expect(dialog).toContainText('"TypeScript" 기술을 삭제합니다. 되돌릴 수 없습니다.');
    await expect(dialog).not.toContainText('빠집니다');
    await dialog.getByRole('button', { name: '취소' }).click();
    await expect(dialog).toBeHidden();
    expect(api.changes()).toHaveLength(0);
    await page.getByRole('button', { name: 'TypeScript 삭제' }).click();
    await formDialog(page, TEXT.deleteTitle).getByRole('button', { name: '확인' }).click();

    await expect(rowOf(page, 'TypeScript')).toHaveCount(0);
    await expect(polite(page).filter({ hasText: TEXT.deleted })).toBeVisible();
    expect(api.changes()[0]!.method).toBe('DELETE');
    expect(api.changes()[0]!.path).toBe(`${TECH_STACKS_API}/1`);
    expect(api.changes()[0]!.headers['x-requested-with']).toBe(CSRF_VALUE);
  });

  test('프로젝트가 없는 기술의 설명에는 영향 문장이 없다', async ({ page }) => {
    await mockTechStackApi(page, base());
    await openTechStacks(page);

    await page.getByRole('button', { name: 'React 삭제' }).click();

    await expect(formDialog(page, TEXT.deleteTitle)).toContainText(
      '"React" 기술을 삭제합니다. 되돌릴 수 없습니다.',
    );
    await expect(formDialog(page, TEXT.deleteTitle)).not.toContainText('빠집니다');
  });

  test('404: 닫고 "이미 삭제된 기술입니다."를 알리며 목록을 다시 불러온다', async ({ page }) => {
    const api = await mockTechStackApi(page, base(), (call) =>
      call.method === 'DELETE'
        ? { status: 404, body: errorBody(404, 'TECH_STACK_NOT_FOUND') }
        : undefined,
    );
    await openTechStacks(page);

    await page.getByRole('button', { name: 'React 삭제' }).click();
    await formDialog(page, TEXT.deleteTitle).getByRole('button', { name: '확인' }).click();

    await expect(page.getByRole('alert').filter({ hasText: TEXT.gone })).toBeVisible();
    await expect.poll(() => api.calls.filter((call) => call.method === 'GET').length).toBe(2);
  });

  test('500: 안내를 보이고 행은 남는다', async ({ page }) => {
    await mockTechStackApi(page, base(), (call) =>
      call.method === 'DELETE'
        ? { status: 500, body: errorBody(500, 'INTERNAL_ERROR') }
        : undefined,
    );
    await openTechStacks(page);

    await page.getByRole('button', { name: 'React 삭제' }).click();
    await formDialog(page, TEXT.deleteTitle).getByRole('button', { name: '확인' }).click();

    await expect(page.getByRole('alert').filter({ hasText: TEXT.deleteFailed })).toBeVisible();
    await expect(rowOf(page, 'React')).toHaveCount(1);
  });
});

test.describe('접근성: 창을 연 상태 포함 (Light·Dark)', () => {
  for (const theme of THEMES) {
    test(`axe(${theme}): 목록·새 기술(검색 결과·로고 없음 안내)·편집·삭제 확인창에 serious·critical 위반이 없다`, async ({
      page,
    }) => {
      await pinTheme(page, theme);
      await freezeColorTransitions(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await mockTechStackApi(page, [...FIXED_TECH_STACKS]);
      await openTechStacks(page);
      // 로고 4개 + 로고가 없는 줄의 Box 아이콘 1개(M4-U5)
      await expect(table(page).locator('tbody td:nth-child(2) svg')).toHaveCount(5, {
        timeout: LOGO_TIMEOUT_MS,
      });
      const list = await new AxeBuilder({ page }).analyze();

      const create = await openCreate(page);
      await nameField(create).fill('접근성 확인');
      await iconField(create).fill('react');
      await expect(resultButton(create, 'React')).toBeVisible();
      const withResults = await new AxeBuilder({ page }).analyze();
      await iconField(create).fill('java');
      await expect(create.getByText(TEXT.noMatch)).toBeVisible();
      const noMatch = await new AxeBuilder({ page }).analyze();
      await create.getByRole('button', { name: '취소' }).click();
      await expect(create).toBeHidden();

      await page.getByRole('button', { name: 'React 편집' }).click();
      await expect(formDialog(page, '기술 편집')).toBeVisible();
      const edit = await new AxeBuilder({ page }).analyze();
      await formDialog(page, '기술 편집').getByRole('button', { name: '취소' }).click();

      await page.getByRole('button', { name: 'TypeScript 삭제' }).click();
      await expect(formDialog(page, TEXT.deleteTitle)).toBeVisible();
      const confirm = await new AxeBuilder({ page }).analyze();

      for (const { violations } of [list, withResults, noMatch, edit, confirm]) {
        expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
      }
    });
  }

  test('375px 새 기술 창(검색 결과 12개): 화면 안에 들어가고 페이지가 가로로 넘치지 않는다', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await mockTechStackApi(page, [...FIXED_TECH_STACKS]);
    await openTechStacks(page);
    const dialog = await openCreate(page);

    await iconField(dialog).fill('a');
    await expect(dialog.getByRole('group', { name: '로고 검색 결과' })).toBeVisible();
    await expect(
      dialog.getByRole('group', { name: '로고 검색 결과' }).getByRole('button').first(),
    ).toBeVisible();

    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    const box = (await dialog.boundingBox())!;
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    expect(box.x).toBeGreaterThanOrEqual(-SIZE_TOLERANCE);
    expect(box.x + box.width).toBeLessThanOrEqual(metrics.innerWidth + SIZE_TOLERANCE);
  });
});
