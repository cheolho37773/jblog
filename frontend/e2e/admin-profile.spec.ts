import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { clickMenu, menuLink } from './helpers/admin-nav';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { freezeColorTransitions, pinTheme, THEMES } from './helpers/theme';
import {
  FIXED_AVATAR_URL,
  FIXED_PROFILE,
  errorBody,
  makeProfile,
  mockProfileApi,
  type MockProfile,
} from './helpers/profile-mock';

// M4-08b ① 선작성: 관리자 프로필 화면 /admin/profile (prod 프로젝트, 픽스처 API).
// 관리자 프로필 API는 helpers/profile-mock.ts가 page.route로 테스트마다 흉내 내므로 서버 메모리를 공유하지 않고 병렬로 돌려도 안전하다.
// 이미지·PDF 올리기(POST /api/admin/media)는 픽스처 서버가 받는다: 파일 이름에 `too-large`면 413, `invalid`면 400, 그 밖은 201.
// 픽스처는 문서도 이미지 모양(kind IMAGE, /uploads/fixtures/ 주소)으로 돌려주므로 여기서는 "올린 뒤 URL이 채워진다"까지만 본다.
// 좌표·크기는 Linux 글꼴이 더 넓을 수 있어 여유를 두고, 재기 전에 대상을 화면 안으로 스크롤한다.
// 요청 중 상태는 응답을 늦추거나 붙잡아(gate) 본다. 버튼 잠김은 요청이 끝난 뒤에도 풀린 것으로만 확인한다(응답을 기준으로 기다린다).

const UI_PATH = '/admin/profile';
const BLOCKING_IMPACTS = ['serious', 'critical'];
const SIZE_TOLERANCE = 2;
const AVATAR_SIZE = 88;
const TWO_FIELD_MIN_INNER_WIDTH = 480;
const TEN_MB = 10 * 1024 * 1024;
const COVER_PNG = fs.readFileSync(path.join(__dirname, 'fixtures', 'assets', 'cover-indigo.png'));

const TEXT = {
  loadFailed: '프로필을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  notFound: '아직 프로필이 없습니다. 저장하면 공개 화면에 표시됩니다.',
  headlineHelp: '**글자**처럼 별표 두 개로 감싸면 강조됩니다. 줄바꿈도 그대로 보입니다.',
  introHelp: 'Home과 About의 Hero, Footer 소개에 보입니다.',
  bioHelp: 'About 본문과 글 하단 작성자 소개에 보입니다.',
  avatarEmpty: '이미지를 넣지 않으면 이름 첫 글자가 보입니다.',
  resumeHelp:
    '10MB 이하 PDF를 올리거나 외부 주소를 입력하세요. 비우면 공개 화면에 이력서 링크가 보이지 않습니다.',
  unchanged: '바뀐 내용이 없습니다.',
  saved: '프로필을 저장했습니다.',
  saveBadRequest: '입력한 내용을 확인해 주세요.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  pdfUploaded: 'PDF를 올렸습니다. 저장해야 공개 화면에 반영됩니다.',
  pdfType: 'PDF 파일만 올릴 수 있습니다.',
  pdfSize: '10MB 이하 PDF만 올릴 수 있습니다.',
  pdfFailed: 'PDF를 올리지 못했습니다. 다시 시도해 주세요.',
  socialLimit: '소셜 링크는 10개까지 넣을 수 있습니다.',
  name: '이름은 1~50자로 입력해 주세요.',
  title: '직함은 1~100자로 입력해 주세요.',
  email: '이메일 주소를 확인해 주세요.',
  media: 'http(s) 주소나 업로드한 파일 주소를 입력해 주세요.',
  link: 'http(s) 주소를 입력해 주세요.',
} as const;

const LINKS: MockProfile['socialLinks'] = [
  { type: 'github', url: 'https://github.com/example' },
  { type: 'linkedin', url: 'https://www.linkedin.com/in/example' },
  { type: 'website', url: 'https://example.com' },
];
const base = (extra: Partial<MockProfile> = {}): MockProfile =>
  makeProfile({ socialLinks: LINKS.map((link) => ({ ...link })), ...extra });

let nameSeq = 0;
/** 병렬 테스트와 겹치지 않는 파일 이름. */
const uniqueName = (label: string, extension = 'pdf') =>
  `${label}-${Date.now().toString(36)}-${(nameSeq += 1)}.${extension}`;

async function signIn(context: BrowserContext, baseURL: string): Promise<void> {
  const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
}

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const saveButton = (page: Page) => page.getByRole('button', { name: /^저장( 중…)?$/ });
// AdminShell의 캐시 갱신 실패 배너도 빈 polite·alert 영역을 갖는다. 프로필 화면(main 안의 section)의 안내만 고른다.
// M4-U8b: 배너의 라이브 영역은 div, 이 화면의 안내(Notices)는 p다. 배너의 빈 alert는 걸러 낸다.
const polite = (page: Page) => page.locator('main p[aria-live="polite"]');
const screenAlerts = (page: Page) => page.locator('main p[role="alert"]:not(:empty)');
const group = (page: Page, name: string) => page.getByRole('group', { name });
// M4-U8b: 이름이 "N번째 링크 URL" → "N번째 링크 주소"로 바뀌었다(보이는 라벨 "주소").
const linkUrl = (page: Page, n: number) =>
  page.getByRole('textbox', { name: `${n}번째 링크 주소` });
// 아바타 카드의 미리보기만(Home 소개 영역 미리보기의 그림과 섞이지 않게).
const avatarImage = (page: Page) =>
  group(page, '아바타').getByRole('img', { name: '아바타 미리보기' });
const linkKind = (page: Page, n: number) =>
  page.getByRole('combobox', { name: `${n}번째 링크 종류` });
const linkRemove = (page: Page, n: number) =>
  page.getByRole('button', { name: `${n}번째 링크 삭제` });

async function openProfile(page: Page) {
  await page.goto(UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '프로필' })).toBeVisible();
  await expect(field(page, '이름')).toBeVisible();
}

const boxOf = async (locator: Locator) => {
  await locator.scrollIntoViewIfNeeded();
  return (await locator.boundingBox())!;
};

/** 응답을 풀 때까지 붙잡는 미디어 업로드 가로채기. 붙잡은 동안 화면의 "올리는 중" 상태를 본다. */
async function gateMediaUpload(page: Page) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/admin/media', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await gate;
    return route.continue();
  });
  return release;
}

test.describe('메뉴·불러오기', () => {
  test('관리자 메뉴 10개 중 About 그룹의 "프로필"로 /admin/profile에 가고 현재 위치가 표시된다', async ({
    page,
  }) => {
    await mockProfileApi(page, base());
    await page.goto('/admin/posts');
    const menu = page.getByRole('navigation', { name: '관리자 메뉴' });

    await clickMenu(page, 'About', '프로필');

    await page.waitForURL((url) => url.pathname === UI_PATH);
    await expect(page.getByRole('heading', { level: 1, name: '프로필' })).toBeVisible();
    await expect(menuLink(page, 'About', '프로필')).toHaveAttribute('aria-current', 'page');
    await expect(menu.getByRole('link', { includeHidden: true })).toHaveCount(11);
  });

  test('불러온 값이 폼에 채워지고 "준비 중입니다."는 없다', async ({ page }) => {
    await mockProfileApi(
      page,
      base({ avatarUrl: FIXED_AVATAR_URL, resumeUrl: 'https://example.com/r.pdf' }),
    );

    await openProfile(page);

    await expect(field(page, '이름')).toHaveValue('Example Kim');
    await expect(field(page, '직함')).toHaveValue('Backend Developer');
    await expect(field(page, 'Hero 헤드라인')).toHaveValue(/Example Kim.*\n백엔드/s);
    await expect(field(page, '소개문')).toHaveValue(/소개문입니다/);
    await expect(field(page, 'Bio')).toHaveValue(/Bio입니다/);
    await expect(field(page, '이메일')).toHaveValue('dev@example.com');
    await expect(field(page, '아바타 URL')).toHaveValue(FIXED_AVATAR_URL);
    await expect(field(page, '이력서 URL')).toHaveValue('https://example.com/r.pdf');
    await expect(linkUrl(page, 3)).toHaveValue('https://example.com');
    await expect(page.getByText('준비 중입니다.')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(saveButton(page)).toHaveCount(1);
  });

  test('필드 순서와 도움말(규약 3): 아바타 URL·이름·직함·이메일·헤드라인·소개문·Bio·소셜 링크·이력서 URL 순이고 도움말이 보인다', async ({
    page,
  }) => {
    await mockProfileApi(page, base());

    await openProfile(page);

    // 스크롤하면 좌표가 뒤섞이므로 화면 좌표 대신 문서(DOM) 순서로 본다.
    const labels = await page
      .locator('main')
      .getByRole('textbox')
      .evaluateAll((elements) =>
        elements.map((element) => (element as HTMLInputElement).labels?.[0]?.textContent?.trim()),
      );
    expect(labels).toEqual([
      '아바타 URL',
      '이름',
      '직함',
      '이메일',
      'Hero 헤드라인',
      '소개문',
      'Bio',
      '1번째 링크 주소',
      '2번째 링크 주소',
      '3번째 링크 주소',
      '이력서 URL',
    ]);
    for (const help of [TEXT.headlineHelp, TEXT.introHelp, TEXT.bioHelp, TEXT.resumeHelp]) {
      await expect(page.getByText(help)).toBeVisible();
    }
    await expect(field(page, 'Hero 헤드라인')).toHaveAttribute('aria-describedby', /.+/);
  });

  test('프로필이 아직 없으면(404) 빈 폼과 안내를 보이고 저장하면 안내가 사라진다', async ({
    page,
  }) => {
    const api = await mockProfileApi(page, null);
    await openProfile(page);

    await expect(page.getByText(TEXT.notFound)).toBeVisible();
    await expect(screenAlerts(page)).toHaveCount(0);
    await expect(field(page, '이름')).toHaveValue('');
    await field(page, '이름').fill('Example Park');
    await field(page, '직함').fill('Platform Engineer');
    await field(page, 'Hero 헤드라인').fill('**첫** 입력\n두 줄');
    await field(page, '소개문').fill('첫 소개문');
    await field(page, 'Bio').fill('첫 Bio');
    await field(page, '이메일').fill('park@example.com');
    await saveButton(page).click();

    await expect(polite(page)).toHaveText(TEXT.saved);
    await expect(page.getByText(TEXT.notFound)).toHaveCount(0);
    expect(api.saves()).toHaveLength(1);
    expect(api.saves()[0]!.body).toEqual({
      name: 'Example Park',
      title: 'Platform Engineer',
      headline: '**첫** 입력\n두 줄',
      intro: '첫 소개문',
      bio: '첫 Bio',
      email: 'park@example.com',
      avatarUrl: null,
      resumeUrl: null,
      socialLinks: [],
    });
    expect(api.saves()[0]!.headers['x-requested-with']).toBe('jblog');
  });

  test('불러오기가 실패하면 alert만 보이고 폼도 저장 버튼도 없다(빈 폼 저장으로 덮어쓸 수 없다)', async ({
    page,
  }) => {
    const api = await mockProfileApi(page, base(), (call) =>
      call.method === 'GET' ? { status: 500, body: errorBody(500, 'INTERNAL_ERROR') } : undefined,
    );
    await page.goto(UI_PATH);

    await expect(page.getByRole('alert').filter({ hasText: TEXT.loadFailed })).toBeVisible();
    await expect(field(page, '이름')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^저장/ })).toHaveCount(0);
    expect(api.saves()).toEqual([]);
  });

  test('불러오는 동안 안내(status)만 보이고 폼은 없다', async ({ page }) => {
    await mockProfileApi(page, base(), (call) =>
      call.method === 'GET' ? { status: 200, body: base(), delayMs: 1_500 } : undefined,
    );
    await page.goto(UI_PATH);

    await expect(
      page.getByRole('status').filter({ hasText: '프로필을 불러오고 있습니다…' }),
    ).toBeVisible();
    await expect(field(page, '이름')).toHaveCount(0);
    await expect(field(page, '이름')).toBeVisible({ timeout: 10_000 });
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

test.describe('검사·저장', () => {
  test('잘못된 값은 요청하지 않고 필드 아래 오류를 보이며 첫 오류 필드로 포커스가 간다', async ({
    page,
  }) => {
    const api = await mockProfileApi(page, base());
    await openProfile(page);

    await field(page, '직함').fill('   ');
    await field(page, '이메일').fill('not-an-email');
    await field(page, '아바타 URL').fill('ftp://example.com/a.png');
    await saveButton(page).click();

    // M4-U8b 규약 7: 첫 오류는 화면 순서(아바타 URL → 이름 → 직함 → 이메일 …)를 따른다.
    await expect(field(page, '아바타 URL')).toBeFocused();
    for (const [name, message] of [
      ['직함', TEXT.title],
      ['이메일', TEXT.email],
      ['아바타 URL', TEXT.media],
    ] as const) {
      const input = field(page, name);
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByText(message, { exact: true })).toBeVisible();
      const described = await input.getAttribute('aria-describedby');
      expect(described, `${name} aria-describedby`).toBeTruthy();
      // boxOf는 요소마다 스크롤하므로 두 위치의 기준이 달라진다. 입력칸으로 한 번만 스크롤하고 함께 잰다.
      const inputBox = await boxOf(input);
      const messageBox = await page.getByText(message, { exact: true }).boundingBox();
      expect(messageBox, `${name} 오류 문구 위치`).not.toBeNull();
      expect(messageBox!.y).toBeGreaterThanOrEqual(inputBox.y + inputBox.height - SIZE_TOLERANCE);
    }
    expect(api.saves()).toEqual([]);

    await field(page, '직함').fill('고친 직함');
    await expect(field(page, '직함')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(TEXT.title, { exact: true })).toHaveCount(0);
    await expect(field(page, '이메일')).toHaveAttribute('aria-invalid', 'true');

    await field(page, '아바타 URL').fill('');
    await saveButton(page).click();
    await expect(field(page, '이메일')).toBeFocused();
  });

  test('앞뒤 공백은 빼고 전체를 PUT한다(바뀐 필드가 하나여도 전체)', async ({ page }) => {
    const api = await mockProfileApi(page, base());
    await openProfile(page);

    await field(page, '직함').fill('  Staff Engineer  ');
    await saveButton(page).click();

    await expect(polite(page)).toHaveText(TEXT.saved);
    expect(api.saves()).toHaveLength(1);
    expect(api.saves()[0]!.body).toMatchObject({
      name: 'Example Kim',
      title: 'Staff Engineer',
      email: 'dev@example.com',
      avatarUrl: null,
      resumeUrl: null,
      socialLinks: LINKS,
    });
  });

  test('바뀐 것이 없으면 요청하지 않고 "바뀐 내용이 없습니다."를 알린다', async ({ page }) => {
    const api = await mockProfileApi(page, base());
    await openProfile(page);

    await saveButton(page).click();

    await expect(polite(page)).toHaveText(TEXT.unchanged);
    expect(api.saves()).toEqual([]);
  });

  test('저장 중에는 "저장 중…"으로 잠기고 두 번 눌러도 요청은 1개이며, 끝나면 풀린다', async ({
    page,
  }) => {
    const api = await mockProfileApi(page, base(), (call) =>
      call.method === 'PUT'
        ? {
            status: 200,
            body: { ...(call.body as object), updatedAt: '2026-12-26T09:00:00.000Z' },
            delayMs: 1_200,
          }
        : undefined,
    );
    await openProfile(page);
    await field(page, '직함').fill('Staff Engineer');

    await page.evaluate(() => {
      const target = [...document.querySelectorAll('button')].find(
        (b) => b.textContent === '저장',
      )!;
      target.click();
      target.click();
    });

    const pending = page.getByRole('button', { name: '저장 중…' });
    await expect(pending).toBeVisible();
    await expect(pending).toBeDisabled();
    await expect(page.getByRole('button', { name: 'PDF 올리기' })).toBeDisabled();
    await expect(field(page, '이름')).toBeEnabled();
    await expect(page.getByRole('button', { name: '저장', exact: true })).toBeVisible({
      timeout: 10_000,
    });
    await expect(polite(page)).toHaveText(TEXT.saved);
    expect(api.saves()).toHaveLength(1);
  });

  test('저장하는 동안 고친 필드는 그대로 남는다', async ({ page }) => {
    await mockProfileApi(page, base(), (call) =>
      call.method === 'PUT'
        ? {
            status: 200,
            body: {
              ...(call.body as object),
              name: '서버가 다듬은 이름',
              updatedAt: '2026-12-26T09:00:00.000Z',
            },
            delayMs: 1_200,
          }
        : undefined,
    );
    await openProfile(page);
    await field(page, '이름').fill('Example Lee');
    await field(page, '직함').fill('저장 시작 때 직함');
    await saveButton(page).click();
    await expect(page.getByRole('button', { name: '저장 중…' })).toBeVisible();

    await field(page, '직함').fill('저장 중에 고친 직함');

    await expect(polite(page)).toHaveText(TEXT.saved, { timeout: 10_000 });
    await expect(field(page, '직함')).toHaveValue('저장 중에 고친 직함');
    await expect(field(page, '이름')).toHaveValue('서버가 다듬은 이름');
  });

  for (const [status, message] of [
    [400, TEXT.saveBadRequest],
    [500, TEXT.saveFailed],
  ] as const) {
    test(`서버가 ${status}로 거부하면 alert를 보이고 입력을 유지하며 다시 저장할 수 있다`, async ({
      page,
    }) => {
      let fail = true;
      const api = await mockProfileApi(page, base(), (call) =>
        call.method === 'PUT' && fail
          ? {
              status,
              body: errorBody(status, status === 400 ? 'VALIDATION_FAILED' : 'INTERNAL_ERROR'),
            }
          : undefined,
      );
      await openProfile(page);
      await field(page, '직함').fill('유지될 직함');

      await saveButton(page).click();

      await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible();
      await expect(field(page, '직함')).toHaveValue('유지될 직함');
      fail = false;
      await saveButton(page).click();
      await expect(polite(page)).toHaveText(TEXT.saved);
      await expect(screenAlerts(page)).toHaveCount(0);
      expect(api.saves()).toHaveLength(2);
    });
  }

  test('저장 중 401이면 로그인 화면으로 가고 오류 안내는 없다', async ({ page }) => {
    await mockProfileApi(page, base(), (call) =>
      call.method === 'PUT' ? { status: 401, body: errorBody(401, 'UNAUTHORIZED') } : undefined,
    );
    await openProfile(page);
    await field(page, '직함').fill('유지될 직함');

    await saveButton(page).click();

    await page.waitForURL((url) => url.pathname === '/admin/login');
    await expect(page.getByRole('alert').filter({ hasText: TEXT.saveFailed })).toHaveCount(0);
  });
});

test.describe('이탈 경고', () => {
  test('바뀐 것이 없으면 창을 닫을 때 beforeunload 확인이 뜨지 않는다', async ({ page }) => {
    await mockProfileApi(page, base());
    await openProfile(page);
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });

    await page.close({ runBeforeUnload: true });
    await expect.poll(() => page.isClosed()).toBe(true);
    expect(dialogs).toEqual([]);
  });

  test('바뀐 값이 있으면 beforeunload 확인이 뜬다', async ({ page }) => {
    await mockProfileApi(page, base());
    await openProfile(page);
    await field(page, 'Bio').fill('저장하지 않은 Bio');
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });

    await page.close({ runBeforeUnload: true });

    await expect.poll(() => dialogs).toEqual(['beforeunload']);
    expect(page.isClosed()).toBe(false);
  });

  test('저장된 뒤에는 막지 않는다', async ({ page }) => {
    await mockProfileApi(page, base());
    await openProfile(page);
    await field(page, 'Bio').fill('저장할 Bio');
    await saveButton(page).click();
    await expect(polite(page)).toHaveText(TEXT.saved);
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });

    await page.close({ runBeforeUnload: true });

    await expect.poll(() => page.isClosed()).toBe(true);
    expect(dialogs).toEqual([]);
  });

  test('앱 안 메뉴 이동은 막지 않는다', async ({ page }) => {
    await mockProfileApi(page, base());
    await openProfile(page);
    await field(page, 'Bio').fill('저장하지 않은 Bio');
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });

    // M4-09c: 미디어는 접혀 있는 "공통" 그룹에 있으므로 펼쳐서 누른다.
    await clickMenu(page, '공통', '미디어');

    await page.waitForURL((url) => url.pathname === '/admin/media');
    expect(dialogs).toEqual([]);
  });
});

test.describe('아바타', () => {
  test('값이 없으면 안내와 점선 원만, 있으면 88px 원형 미리보기를 보인다', async ({ page }) => {
    await mockProfileApi(page, base());
    await openProfile(page);
    const avatar = group(page, '아바타');

    await expect(avatar.getByText(TEXT.avatarEmpty)).toBeVisible();
    await expect(avatarImage(page)).toHaveCount(0);
    // 규약 4: 값이 없으면 같은 크기(88)의 점선 원이 자리를 잡는다.
    const empty = await boxOf(avatar.locator('[class*="border-dashed"]'));
    expect(Math.abs(empty.width - AVATAR_SIZE)).toBeLessThanOrEqual(SIZE_TOLERANCE);
    expect(Math.abs(empty.height - AVATAR_SIZE)).toBeLessThanOrEqual(SIZE_TOLERANCE);
    await expect(avatar.getByRole('button', { name: '아바타 지우기' })).toBeDisabled();
    await field(page, '아바타 URL').fill(FIXED_AVATAR_URL);

    const preview = avatarImage(page);
    await expect(preview).toBeVisible();
    await expect
      .poll(() =>
        preview.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
      )
      .toBe(true);
    const box = await boxOf(preview);
    expect(Math.abs(box.width - AVATAR_SIZE)).toBeLessThanOrEqual(SIZE_TOLERANCE);
    expect(Math.abs(box.height - AVATAR_SIZE)).toBeLessThanOrEqual(SIZE_TOLERANCE);
    const radius = await preview.evaluate(
      (element) => getComputedStyle(element).borderTopLeftRadius,
    );
    expect(radius === '50%' || parseFloat(radius) >= AVATAR_SIZE / 2 - SIZE_TOLERANCE).toBe(true);
    await expect(avatar.getByText(TEXT.avatarEmpty)).toHaveCount(0);
  });

  test('주소를 한 글자씩 입력하는 도중 잘못된 값이면 이미지를 그리지 않고 화면이 깨지지 않는다', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await mockProfileApi(page, base());
    await openProfile(page);
    const failedImages: string[] = [];
    page.on('requestfailed', (request) => {
      if (request.resourceType() === 'image') failedImages.push(request.url());
    });

    const input = field(page, '아바타 URL');
    await input.click();
    await page.keyboard.type('https:/', { delay: 5 });
    await expect(avatarImage(page)).toHaveCount(0);
    await input.fill('javascript:alert(1)');
    await expect(avatarImage(page)).toHaveCount(0);
    await input.fill('/uploads/');
    await expect(avatarImage(page)).toHaveCount(0);

    await expect(page.getByRole('heading', { level: 1, name: '프로필' })).toBeVisible();
    expect(errors).toEqual([]);
    expect(failedImages).toEqual([]);
  });

  test('"아바타 지우기"는 값과 미리보기를 지우고 저장하면 null로 나간다', async ({ page }) => {
    const api = await mockProfileApi(page, base({ avatarUrl: FIXED_AVATAR_URL }));
    await openProfile(page);

    await group(page, '아바타').getByRole('button', { name: '아바타 지우기' }).click();

    await expect(field(page, '아바타 URL')).toHaveValue('');
    await expect(avatarImage(page)).toHaveCount(0);
    // M4-U7 규약 12: 지운 뒤 꺼진 버튼에 포커스가 남지 않고 "이미지 선택"으로 간다.
    await expect(group(page, '아바타').getByRole('button', { name: '이미지 선택' })).toBeFocused();
    await saveButton(page).click();
    await expect(polite(page)).toHaveText(TEXT.saved);
    expect(api.saves()[0]!.body).toMatchObject({ avatarUrl: null });
  });

  test('"이미지 선택" 창에서 이미지를 올리면 URL이 채워지고 창이 닫히며 Esc로도 닫힌다', async ({
    page,
  }) => {
    await mockProfileApi(page, base());
    await openProfile(page);
    const opener = group(page, '아바타').getByRole('button', { name: '이미지 선택' });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: '이미지 선택' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(field(page, '아바타 URL')).toHaveValue('');

    await opener.click();
    await dialog.locator('input[type="file"]').setInputFiles({
      name: uniqueName('avatar', 'png'),
      mimeType: 'image/png',
      buffer: COVER_PNG,
    });

    await expect(dialog).toBeHidden();
    await expect(field(page, '아바타 URL')).toHaveValue(/^\/uploads\//);
    await expect(avatarImage(page)).toBeVisible();
  });
});

test.describe('이력서·PDF 올리기', () => {
  test('외부 주소를 입력하면 새 탭 링크가 생기고 지우면 null로 나간다', async ({ page }) => {
    const api = await mockProfileApi(page, base());
    await openProfile(page);
    const resume = group(page, '이력서');
    await expect(resume.getByRole('link', { name: /^이력서 열기/ })).toHaveCount(0);
    await expect(resume.getByRole('button', { name: '이력서 지우기' })).toHaveCount(0);

    await field(page, '이력서 URL').fill('https://drive.example.com/resume');

    const link = resume.getByRole('link', { name: /^이력서 열기/ });
    await expect(link).toHaveAttribute('href', 'https://drive.example.com/resume');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await field(page, '이력서 URL').fill('javascript:alert(1)');
    await expect(resume.getByRole('link', { name: /^이력서 열기/ })).toHaveCount(0);
    await field(page, '이력서 URL').fill('https://drive.example.com/resume');
    await saveButton(page).click();
    await expect(polite(page)).toHaveText(TEXT.saved);
    expect(api.saves()[0]!.body).toMatchObject({ resumeUrl: 'https://drive.example.com/resume' });

    await resume.getByRole('button', { name: '이력서 지우기' }).click();
    await expect(field(page, '이력서 URL')).toHaveValue('');
    // 규약 6: 지운 뒤 포커스는 "PDF 올리기"로 간다.
    await expect(resume.getByRole('button', { name: 'PDF 올리기' })).toBeFocused();
    await saveButton(page).click();
    await expect(polite(page)).toHaveText(TEXT.saved);
    expect(api.saves()[1]!.body).toMatchObject({ resumeUrl: null });
  });

  test('PDF를 올리면 URL이 채워지고 안내가 나오며, 저장해야 반영된다', async ({ page }) => {
    const api = await mockProfileApi(page, base());
    await openProfile(page);
    const resume = group(page, '이력서');

    await page.locator('input[type="file"]').setInputFiles({
      name: uniqueName('resume'),
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 example'),
    });

    await expect(polite(page)).toHaveText(TEXT.pdfUploaded);
    await expect(field(page, '이력서 URL')).toHaveValue(/^\/uploads\//);
    await expect(resume.getByRole('link', { name: /^이력서 열기/ })).toBeVisible();
    expect(api.saves()).toEqual([]);
    const uploaded = await field(page, '이력서 URL').inputValue();
    await saveButton(page).click();
    await expect(polite(page)).toHaveText(TEXT.saved);
    expect(api.saves()[0]!.body).toMatchObject({ resumeUrl: uploaded });
  });

  test('올리는 중에는 버튼이 "올리는 중…"이고 이력서 칸과 "저장"이 잠기며, 끝나면 풀린다', async ({
    page,
  }) => {
    await mockProfileApi(page, base({ resumeUrl: 'https://example.com/old.pdf' }));
    await openProfile(page);
    const release = await gateMediaUpload(page);
    await field(page, '이름').fill('Example Lee');

    await page.locator('input[type="file"]').setInputFiles({
      name: uniqueName('slow'),
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 example'),
    });

    const resume = group(page, '이력서');
    await expect(resume.getByRole('button', { name: '올리는 중…' })).toBeDisabled();
    await expect(field(page, '이력서 URL')).toBeDisabled();
    await expect(resume.getByRole('button', { name: '이력서 지우기' })).toBeDisabled();
    await expect(saveButton(page)).toBeDisabled();
    release();
    await expect(polite(page)).toHaveText(TEXT.pdfUploaded);
    await expect(saveButton(page)).toBeEnabled();
    await expect(field(page, '이력서 URL')).toBeEnabled();
    await expect(resume.getByRole('button', { name: 'PDF 올리기' })).toBeEnabled();
  });

  test('올리기 전에 형식(PDF 아님)과 크기(10MB 초과)를 거르고 요청하지 않는다', async ({
    page,
  }) => {
    await mockProfileApi(page, base({ resumeUrl: 'https://example.com/old.pdf' }));
    await openProfile(page);
    const uploads: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/admin/media') {
        uploads.push(request.url());
      }
    });

    await page.locator('input[type="file"]').setInputFiles({
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: COVER_PNG,
    });
    await expect(page.getByRole('alert').filter({ hasText: TEXT.pdfType })).toBeVisible();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'big.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.alloc(TEN_MB + 1),
    });

    await expect(page.getByRole('alert').filter({ hasText: TEXT.pdfSize })).toBeVisible();
    await expect(field(page, '이력서 URL')).toHaveValue('https://example.com/old.pdf');
    expect(uploads).toEqual([]);
  });

  test('딱 10MB는 올린다', async ({ page }) => {
    await mockProfileApi(page, base());
    await openProfile(page);

    await page.locator('input[type="file"]').setInputFiles({
      name: uniqueName('edge'),
      mimeType: 'application/pdf',
      buffer: Buffer.alloc(TEN_MB),
    });

    await expect(polite(page)).toHaveText(TEXT.pdfUploaded, { timeout: 30_000 });
  });

  for (const [mark, message] of [
    ['invalid', TEXT.pdfType],
    ['too-large', TEXT.pdfSize],
  ] as const) {
    test(`서버가 거부하면(파일 이름 ${mark}) alert "${message}"를 보이고 이전 값을 유지한다`, async ({
      page,
    }) => {
      await mockProfileApi(page, base({ resumeUrl: 'https://example.com/old.pdf' }));
      await openProfile(page);

      await page.locator('input[type="file"]').setInputFiles({
        name: uniqueName(mark),
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4 example'),
      });

      await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible();
      await expect(field(page, '이력서 URL')).toHaveValue('https://example.com/old.pdf');
      await expect(saveButton(page)).toBeEnabled();
    });
  }

  test('서버 5xx면 "PDF를 올리지 못했습니다. 다시 시도해 주세요."를 알린다', async ({ page }) => {
    await mockProfileApi(page, base());
    await openProfile(page);
    await page.route('**/api/admin/media', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify(errorBody(503, 'UNAVAILABLE')),
          })
        : route.continue(),
    );

    await page.locator('input[type="file"]').setInputFiles({
      name: uniqueName('down'),
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 example'),
    });

    await expect(page.getByRole('alert').filter({ hasText: TEXT.pdfFailed })).toBeVisible();
  });
});

test.describe('소셜 링크', () => {
  test('줄마다 종류·주소·삭제가 있고 "링크 추가"는 GitHub·빈 주소 줄을 더하며 포커스가 새 줄 종류로 간다', async ({
    page,
  }) => {
    await mockProfileApi(page, base());
    await openProfile(page);
    const links = group(page, '소셜 링크');
    await expect(links.getByRole('combobox')).toHaveCount(3);
    await expect(linkKind(page, 1)).toHaveValue('github');
    await expect(linkKind(page, 3)).toHaveValue('website');
    await expect(links.getByRole('button', { name: /위로|아래로|이동/ })).toHaveCount(0);

    await links.getByRole('button', { name: '링크 추가' }).click();

    await expect(linkKind(page, 4)).toHaveValue('github');
    await expect(linkUrl(page, 4)).toHaveValue('');
    await expect(linkKind(page, 4)).toBeFocused();
  });

  test('종류 선택 상자의 다섯 항목', async ({ page }) => {
    await mockProfileApi(page, base());
    await openProfile(page);

    await expect(linkKind(page, 1).getByRole('option')).toHaveText([
      'GitHub',
      'LinkedIn',
      'X',
      'YouTube',
      '웹사이트',
    ]);
  });

  test('10개면 "링크 추가"가 잠기고 안내가 보이며 하나 지우면 풀린다', async ({ page }) => {
    await mockProfileApi(page, base({ socialLinks: [] }));
    await openProfile(page);
    const add = group(page, '소셜 링크').getByRole('button', { name: '링크 추가' });
    for (let count = 0; count < 10; count += 1) await add.click();

    await expect(linkUrl(page, 10)).toBeVisible();
    await expect(add).toBeDisabled();
    await expect(page.getByText(TEXT.socialLimit)).toBeVisible();
    await linkRemove(page, 4).click();
    await expect(add).toBeEnabled();
    await expect(page.getByText(TEXT.socialLimit)).toHaveCount(0);
  });

  test('삭제하면 그 자리의 삭제 버튼에 포커스가 가고, 마지막 줄·하나뿐인 줄의 규칙도 따른다', async ({
    page,
  }) => {
    await mockProfileApi(page, base());
    await openProfile(page);

    await linkRemove(page, 2).click();
    await expect(linkRemove(page, 2)).toBeFocused();
    await expect(linkUrl(page, 2)).toHaveValue('https://example.com');
    await linkRemove(page, 2).click();
    await expect(linkRemove(page, 1)).toBeFocused();
    await linkRemove(page, 1).click();

    await expect(page.getByRole('textbox', { name: /번째 링크 주소/ })).toHaveCount(0);
    await expect(group(page, '소셜 링크').getByRole('button', { name: '링크 추가' })).toBeFocused();
  });

  test('저장하면 줄 순서대로 나가고 같은 종류도 여러 개 가능하다', async ({ page }) => {
    const api = await mockProfileApi(page, base());
    await openProfile(page);

    await linkKind(page, 3).selectOption('github');
    await linkUrl(page, 3).fill('https://github.com/second');
    await group(page, '소셜 링크').getByRole('button', { name: '링크 추가' }).click();
    await linkKind(page, 4).selectOption('youtube');
    await linkUrl(page, 4).fill('https://www.youtube.com/@example');
    await saveButton(page).click();

    await expect(polite(page)).toHaveText(TEXT.saved);
    expect(api.saves()[0]!.body).toMatchObject({
      socialLinks: [
        LINKS[0],
        LINKS[1],
        { type: 'github', url: 'https://github.com/second' },
        { type: 'youtube', url: 'https://www.youtube.com/@example' },
      ],
    });
  });

  test('잘못된 줄의 오류는 그 줄에만 보이고, 위의 줄을 지워도 오류가 다른 줄로 번지지 않는다', async ({
    page,
  }) => {
    const api = await mockProfileApi(page, base());
    await openProfile(page);
    await linkUrl(page, 2).fill('/uploads/not-a-link.png');
    await saveButton(page).click();

    await expect(linkUrl(page, 2)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(TEXT.link, { exact: true })).toBeVisible();
    await expect(linkUrl(page, 2)).toBeFocused();
    await expect(linkUrl(page, 1)).not.toHaveAttribute('aria-invalid', 'true');
    await expect(linkUrl(page, 3)).not.toHaveAttribute('aria-invalid', 'true');
    expect(api.saves()).toEqual([]);

    await linkRemove(page, 1).click();

    await expect(linkUrl(page, 1)).toHaveValue('/uploads/not-a-link.png');
    await expect(linkUrl(page, 1)).toHaveAttribute('aria-invalid', 'true');
    await expect(linkUrl(page, 2)).toHaveValue('https://example.com');
    await expect(linkUrl(page, 2)).not.toHaveAttribute('aria-invalid', 'true');
  });
});

test.describe('접근성 (Light·Dark)', () => {
  for (const theme of THEMES) {
    test(`axe(${theme}): 기본 상태·오류 표시 상태·이미지 선택 창에 serious·critical 위반이 없다`, async ({
      page,
    }) => {
      await pinTheme(page, theme);
      await freezeColorTransitions(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await mockProfileApi(page, { ...FIXED_PROFILE });
      await openProfile(page);
      const normal = await new AxeBuilder({ page }).analyze();

      await field(page, '이름').fill('');
      await field(page, '이메일').fill('x');
      await field(page, '아바타 URL').fill('ftp://example.com/a.png');
      await linkUrl(page, 1).fill('');
      await saveButton(page).click();
      // 첫 오류는 화면 순서: 아바타 URL이 먼저다(M4-U8b 규약 7).
      await expect(field(page, '아바타 URL')).toBeFocused();
      await expect(page.getByText(TEXT.link, { exact: true })).toBeVisible();
      const withErrors = await new AxeBuilder({ page }).analyze();

      await field(page, '이름').fill('Example Kim');
      await field(page, '이메일').fill('dev@example.com');
      await field(page, '아바타 URL').fill('');
      await linkUrl(page, 1).fill('https://github.com/example');
      await group(page, '아바타').getByRole('button', { name: '이미지 선택' }).click();
      await expect(page.getByRole('dialog', { name: '이미지 선택' })).toBeVisible();
      const withPicker = await new AxeBuilder({ page }).analyze();

      for (const { violations } of [normal, withErrors, withPicker]) {
        expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''))).toEqual([]);
      }
    });
  }
});

test.describe('배치 (넘침·이름/직함 열 수)', () => {
  for (const width of [375, 768, 1024, 1440, 1920]) {
    test(`${width}px: 페이지가 가로로 넘치지 않고 소셜 링크 줄이 화면 안에 있다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockProfileApi(page, { ...FIXED_PROFILE });
      await openProfile(page);
      // 오류 표시 상태(긴 문구가 추가된 상태)에서도 넘치지 않아야 한다.
      await field(page, '이름').fill('');
      await field(page, '이메일').fill('x');
      await linkUrl(page, 1).fill('');
      await saveButton(page).click();
      await expect(page.getByText(TEXT.name, { exact: true })).toBeVisible();

      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));

      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
      // M4-U8b 규약 2: 폼 최대 폭(max-w-2xl)은 없다. 어느 입력도 화면 밖으로 나가지 않는다.
      for (const control of [
        field(page, 'Bio'),
        linkKind(page, 1),
        linkUrl(page, 1),
        linkRemove(page, 1),
      ]) {
        const box = await boxOf(control);
        expect(box.x + box.width, '입력이 화면 안에 있다').toBeLessThanOrEqual(
          width + SIZE_TOLERANCE,
        );
      }
    });
  }

  for (const width of [375, 768, 1024, 1440, 1920]) {
    test(`${width}px: 이름·직함은 "기본 정보" 카드 안쪽 폭이 480 이상일 때만 나란히 놓인다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockProfileApi(page, base());
      await openProfile(page);

      const inner = await page.evaluate((labels) => {
        const input = [...document.querySelectorAll('input')].find(
          (element) => element.labels?.[0]?.textContent?.trim() === labels,
        )!;
        const heading = [...document.querySelectorAll('h2')].find(
          (element) => element.textContent?.trim() === '기본 정보',
        )!;
        let card: HTMLElement | null = input.parentElement;
        while (card && !card.contains(heading)) card = card.parentElement;
        const style = getComputedStyle(card!);
        const edge = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
        return (
          card!.getBoundingClientRect().width -
          edge('padding-left') -
          edge('padding-right') -
          edge('border-left-width') -
          edge('border-right-width')
        );
      }, '이름');
      test.skip(
        Math.abs(inner - TWO_FIELD_MIN_INNER_WIDTH) <= SIZE_TOLERANCE,
        '경계값은 반올림 때문에 판정하지 않는다',
      );
      const name = await boxOf(field(page, '이름'));
      const title = await boxOf(field(page, '직함'));

      if (inner >= TWO_FIELD_MIN_INNER_WIDTH) {
        expect(title.x).toBeGreaterThan(name.x + name.width - SIZE_TOLERANCE);
        expect(Math.abs(title.y - name.y)).toBeLessThanOrEqual(SIZE_TOLERANCE);
      } else {
        expect(title.y).toBeGreaterThan(name.y + name.height - SIZE_TOLERANCE);
        expect(Math.abs(title.x - name.x)).toBeLessThanOrEqual(SIZE_TOLERANCE);
      }
    });
  }
});

test.describe('키보드 (독립 검증 보충. 한국어 입력기 조합 중 Enter는 CDP로 실제 입력기를 흉내 낼 수 없어 자동 검사에서 뺐다)', () => {
  /** 지금 포커스가 있는 요소의 이름(라벨·aria-label·글자). */
  const focusedName = (page: Page) =>
    page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null;
      if (!element) return '';
      const labelled = (element as HTMLInputElement).labels?.[0]?.textContent?.trim();
      return element.getAttribute('aria-label') || labelled || element.textContent?.trim() || '';
    });

  test('Tab만으로 모든 조작 요소를 화면 순서대로 지나고, 미리보기에는 닿지 않는다(비활성 버튼은 건너뛴다)', async ({
    page,
  }) => {
    await mockProfileApi(page, base({ avatarUrl: FIXED_AVATAR_URL, resumeUrl: null }));
    await openProfile(page);
    // 제목(h1)에서 시작해 다음 조작 요소부터 센다.
    await page.getByRole('heading', { level: 1, name: '프로필' }).evaluate((element) => {
      element.tabIndex = -1;
      element.focus();
    });

    const visited: string[] = [];
    const inPreview: boolean[] = [];
    for (let step = 0; step < 60 && visited.at(-1) !== '이력서 URL'; step += 1) {
      await page.keyboard.press('Tab');
      visited.push(await focusedName(page));
      inPreview.push(
        await page.evaluate(
          () => document.activeElement?.closest('[data-testid="profile-preview"]') !== null,
        ),
      );
    }

    expect(inPreview.every((inside) => !inside)).toBe(true);
    // "저장"은 제목 줄 오른쪽에 있다. DOM에서 어디에 놓이든 정확히 한 번 지나야 한다.
    expect(visited.filter((name) => name === '저장')).toHaveLength(1);
    expect(visited.filter((name) => name !== '저장')).toEqual([
      // 아바타 카드: 미리보기 → 버튼 → 주소 입력 (M4-U7 규약 12). 아바타가 있으므로 "아바타 지우기"도 지난다.
      '이미지 선택',
      '아바타 지우기',
      '아바타 URL',
      '이름',
      '직함',
      '이메일',
      'Hero 헤드라인',
      '소개문',
      'Bio',
      '1번째 링크 종류',
      '1번째 링크 주소',
      '1번째 링크 삭제',
      '2번째 링크 종류',
      '2번째 링크 주소',
      '2번째 링크 삭제',
      '3번째 링크 종류',
      '3번째 링크 주소',
      '3번째 링크 삭제',
      '링크 추가',
      // 오른쪽 열: 이력서 카드("PDF 올리기" → "이력서 URL")
      'PDF 올리기',
      '이력서 URL',
    ]);
  });

  test('키보드만으로 링크를 추가·삭제하고 저장한다(Enter·Space)', async ({ page }) => {
    const api = await mockProfileApi(page, base());
    await openProfile(page);
    const add = group(page, '소셜 링크').getByRole('button', { name: '링크 추가' });

    await add.focus();
    await page.keyboard.press('Enter');
    await expect(linkKind(page, 4)).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.type('https://github.com/keyboard');
    await page.keyboard.press('Tab');
    await expect(linkRemove(page, 4)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(linkUrl(page, 4)).toHaveCount(0);
    await expect(linkRemove(page, 3)).toBeFocused();

    await field(page, '직함').focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Keyboard Engineer');
    await page.keyboard.press('Enter');

    await expect(polite(page)).toHaveText(TEXT.saved);
    expect(api.saves()).toHaveLength(1);
    expect(api.saves()[0]!.body).toMatchObject({ title: 'Keyboard Engineer', socialLinks: LINKS });
  });
});
