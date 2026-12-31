import AxeBuilder from '@axe-core/playwright';
import { ADMIN_MENU_LINK_LABELS } from './helpers/admin-nav';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { FIXED_SITE_MENUS, mockSiteMenuApi } from './helpers/site-menus-mock';
import {
  mockSiteSettingsApi,
  SITE_SETTINGS_API,
  settingsErrorBody,
  type PublicThemeValue,
  type SiteSettingsResponder,
} from './helpers/site-settings-mock';
import { ADMIN_THEME_STORAGE_KEY, pinTheme } from './helpers/theme';

// M4-T3 ① 선작성: 관리자 메뉴 설정 화면의 "공개 화면 테마" 칸과 관리자 화면 테마 (prod 프로젝트, 픽스처 API).
// 모든 테스트는 page.route(helpers/site-settings-mock.ts)로 /api/admin/site-settings**를 흉내 내므로 서버 메모리를 공유하지 않고
// 병렬로 돌려도 안전하다. 메뉴 목록도 page.route로 고정한다. 공개 화면은 서버가 조회해 page.route가 닿지 않는다(픽스처 SYSTEM만 쓴다).
// 관리자 화면 테마(전환 버튼·저장 키 jblog-admin-theme)와 공개 테마가 서로 영향을 주지 않는 것도 여기서 본다(규약 4).

const MENUS_UI_PATH = '/admin/settings/menus';
const CSRF_VALUE = 'jblog';
const LEGACY_STORAGE_KEY = 'theme';
const BLOCKING_IMPACTS = ['serious', 'critical'];

const TEXT = {
  heading: '공개 화면 테마',
  description: '공개 사이트에만 적용됩니다. 관리자 화면의 테마는 오른쪽 위 버튼으로 따로 바꿉니다.',
  systemHelp: '기기 설정은 방문자 기기의 라이트·다크 설정을 따릅니다.',
  loadFailed: '공개 화면 테마를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  changeFailed: '공개 화면 테마를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const;

const OPTIONS = [
  { name: '라이트', value: 'LIGHT', changed: '공개 화면 테마를 라이트로 바꿨습니다.' },
  { name: '다크', value: 'DARK', changed: '공개 화면 테마를 다크로 바꿨습니다.' },
  { name: '기기 설정', value: 'SYSTEM', changed: '공개 화면 테마를 기기 설정으로 바꿨습니다.' },
] as const;

test.beforeEach(async ({ context, baseURL, page }) => {
  await signIn(context, baseURL!);
  await mockSiteMenuApi(page, FIXED_SITE_MENUS);
});

const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });
const polite = (page: Page) => page.locator('[aria-live="polite"]');

async function openThemeSettings(
  page: Page,
  initial: PublicThemeValue = 'SYSTEM',
  responder?: SiteSettingsResponder,
) {
  const api = await mockSiteSettingsApi(page, initial, responder);
  await page.goto(MENUS_UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '메뉴 설정' })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: TEXT.heading })).toBeVisible();
  return api;
}

test.describe('화면 구성 (규약 8)', () => {
  test('1024 미만(한 열)에서 메뉴 목록 아래에 h2 "공개 화면 테마"·안내 문단·라디오 3개(라이트·다크·기기 설정)가 있다', async ({
    page,
  }) => {
    // M4-U9a 규약 3: 세로로 쌓이는 순서는 1024 미만에서만 본다(두 열은 admin-settings-layout.spec.ts).
    await page.setViewportSize({ width: 768, height: 900 });
    await openThemeSettings(page);

    const group = page.getByRole('radiogroup', { name: TEXT.heading });
    await expect(page.getByRole('heading', { level: 2, name: TEXT.heading })).toBeVisible();
    await expect(page.getByText(TEXT.description)).toBeVisible();
    await expect(group.getByRole('radio')).toHaveCount(3);
    for (const { name } of OPTIONS) await expect(radio(page, name)).toBeVisible();
    // M4-U9a 규약 6: 도움말은 상자들 아래 한 줄이고 "기기 설정" 라디오의 aria-describedby로 이어진다(라디오 이름에는 섞이지 않는다).
    const systemHelp = page.getByText(TEXT.systemHelp, { exact: true });
    await expect(systemHelp).toBeVisible();
    await expect(radio(page, '기기 설정')).toHaveAccessibleDescription(TEXT.systemHelp);
    const describedBy = await group.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    await expect(page.locator(`[id="${describedBy!.split(' ')[0]!}"]`)).toHaveText(
      TEXT.description,
    );
    // 기존 메뉴 칸은 그대로: 스위치 5개, h1 하나, 목록 아래에 테마 칸.
    await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(5);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const listBottom = (await page.getByRole('main').getByRole('list').boundingBox())!;
    const themeTop = (await page
      .getByRole('heading', { level: 2, name: TEXT.heading })
      .boundingBox())!;
    expect(themeTop.y).toBeGreaterThanOrEqual(listBottom.y + listBottom.height - 1);
  });

  for (const { name, value } of OPTIONS) {
    test(`서버 값이 ${value}이면 "${name}"만 선택돼 있다`, async ({ page }) => {
      await openThemeSettings(page, value);

      for (const option of OPTIONS) {
        await expect(radio(page, option.name)).toBeChecked({ checked: option.value === value });
      }
    });
  }

  test('AdminShell 메뉴 이름은 그대로다(그룹 5개·링크 10개: 글·카테고리·프로젝트·기술스택·프로필·경력·기술스택·미디어·메뉴 설정·보안 설정)', async ({
    page,
  }) => {
    await openThemeSettings(page);

    await expect(
      page
        .getByRole('navigation', { name: '관리자 메뉴' })
        .getByRole('link', { includeHidden: true }),
    ).toHaveText([...ADMIN_MENU_LINK_LABELS]);
  });
});

test.describe('선택 변경 (규약 9)', () => {
  for (const { name, value, changed } of OPTIONS) {
    test(`"${name}"을 고르면 확인창 없이 PATCH {publicTheme:"${value}"}가 CSRF 헤더와 함께 나가고 안내와 선택이 바뀐다`, async ({
      page,
    }) => {
      const initial: PublicThemeValue = value === 'LIGHT' ? 'DARK' : 'LIGHT';
      const api = await openThemeSettings(page, initial);

      await radio(page, name).click();

      await expect(radio(page, name)).toBeChecked();
      await expect(polite(page).filter({ hasText: changed })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(api.changes()).toHaveLength(1);
      const [call] = api.changes();
      expect(call).toMatchObject({
        method: 'PATCH',
        path: SITE_SETTINGS_API,
        body: { publicTheme: value },
      });
      expect(call!.headers['x-requested-with']).toBe(CSRF_VALUE);
    });
  }

  test('요청 중에는 라디오 3개가 disabled이고 선택은 응답 뒤에 바뀐다(낙관적 반영 없음)', async ({
    page,
  }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await openThemeSettings(page, 'SYSTEM', async (call) => {
      if (call.method === 'PATCH') await gate;
      return undefined;
    });

    await radio(page, '다크').click();

    for (const { name } of OPTIONS) await expect(radio(page, name)).toBeDisabled();
    await expect(radio(page, '기기 설정')).toBeChecked();
    await expect(radio(page, '다크')).not.toBeChecked();
    release();
    await expect(radio(page, '다크')).toBeChecked();
    for (const { name } of OPTIONS) await expect(radio(page, name)).toBeEnabled();
  });

  test('다음 선택을 누르면 이전 안내는 지워지고 새 안내로 바뀐다', async ({ page }) => {
    await openThemeSettings(page, 'SYSTEM');
    await radio(page, '다크').click();
    await expect(polite(page).filter({ hasText: OPTIONS[1].changed })).toBeVisible();

    await radio(page, '라이트').click();

    await expect(polite(page).filter({ hasText: OPTIONS[0].changed })).toBeVisible();
    await expect(polite(page).filter({ hasText: OPTIONS[1].changed })).toHaveCount(0);
  });

  for (const status of [400, 403, 500]) {
    test(`저장이 ${status}로 실패하면 원래 선택이고 role="alert" 안내를 보인다`, async ({
      page,
    }) => {
      await openThemeSettings(page, 'LIGHT', (call) =>
        call.method === 'PATCH'
          ? { status, body: settingsErrorBody(status, 'INTERNAL_ERROR') }
          : undefined,
      );

      await radio(page, '다크').click();

      await expect(page.getByRole('alert').filter({ hasText: TEXT.changeFailed })).toBeVisible();
      await expect(radio(page, '라이트')).toBeChecked();
      await expect(radio(page, '다크')).toBeEnabled();
    });
  }

  test('메뉴 스위치를 누르는 것과 테마를 고르는 것은 서로의 안내를 지우지 않는다', async ({
    page,
  }) => {
    await openThemeSettings(page, 'SYSTEM');
    await page.getByRole('switch', { name: 'Blog 표시' }).click();
    await expect(
      polite(page).filter({ hasText: 'Blog 메뉴를 공개 메뉴에서 숨겼습니다.' }),
    ).toBeVisible();

    await radio(page, '다크').click();

    await expect(polite(page).filter({ hasText: OPTIONS[1].changed })).toBeVisible();
    await expect(
      polite(page).filter({ hasText: 'Blog 메뉴를 공개 메뉴에서 숨겼습니다.' }),
    ).toBeVisible();
  });
});

test.describe('불러오기 (규약 10)', () => {
  test('조회 실패는 role="alert" 문구를 보이고 라디오는 그리지 않으며 메뉴 칸은 정상이다', async ({
    page,
  }) => {
    await mockSiteSettingsApi(page, 'SYSTEM', (call) =>
      call.method === 'GET'
        ? { status: 500, body: settingsErrorBody(500, 'INTERNAL_ERROR') }
        : undefined,
    );
    await page.goto(MENUS_UI_PATH);

    await expect(page.getByRole('alert').filter({ hasText: TEXT.loadFailed })).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(5);
  });

  test('응답 publicTheme이 세 값 밖이면 "기기 설정"으로 보인다', async ({ page }) => {
    await mockSiteSettingsApi(page, 'SYSTEM', (call) =>
      call.method === 'GET' ? { status: 200, body: { publicTheme: 'SEPIA' } } : undefined,
    );
    await page.goto(MENUS_UI_PATH);

    await expect(radio(page, '기기 설정')).toBeChecked();
  });
});

test.describe('접근성', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`테마 칸이 있는 메뉴 설정 화면(${scheme})에서 serious·critical 위반이 없다`, async ({
      page,
    }) => {
      await pinTheme(page, scheme);
      await openThemeSettings(page, 'SYSTEM');

      const { violations } = await new AxeBuilder({ page }).analyze();

      expect(
        violations.filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? '')),
      ).toEqual([]);
    });
  }
});

test.describe('관리자 화면 테마는 공개 테마와 따로다 (규약 4)', () => {
  test('관리자 전환 버튼은 jblog-admin-theme에 저장하고 PATCH를 보내지 않으며 새로고침 뒤에도 유지된다', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    const api = await openThemeSettings(page, 'SYSTEM');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.getByRole('switch', { name: '다크 모드' }).click();

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const stored = await page.evaluate(() => ({ ...window.localStorage }));
    expect(stored[ADMIN_THEME_STORAGE_KEY]).toBe('dark');
    expect(stored[LEGACY_STORAGE_KEY]).toBeUndefined();
    expect(api.changes()).toHaveLength(0);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('switch', { name: '다크 모드' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('공개 테마를 바꿔도 관리자 화면 자체의 테마·전환 버튼 상태는 그대로다', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openThemeSettings(page, 'SYSTEM');

    await radio(page, '다크').click();

    await expect(radio(page, '다크')).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('switch', { name: '다크 모드' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  test('예전 키 theme=dark가 남아 있어도 관리자 화면은 옮기지 않고 기기 설정(라이트)으로 시작한다', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(
      ([key]) => window.localStorage.setItem(key!, 'dark'),
      [LEGACY_STORAGE_KEY],
    );

    await openThemeSettings(page, 'SYSTEM');

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('switch', { name: '다크 모드' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  test('관리자를 다크로 바꿔도 공개 화면(색 구성 라이트)은 라이트다 — 공개는 관리자 저장값을 읽지 않는다', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openThemeSettings(page, 'SYSTEM');
    await page.getByRole('switch', { name: '다크 모드' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.goto('/');

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('관리자 로그인 화면도 관리자 provider를 쓴다(저장값 jblog-admin-theme=dark가 적용된다)', async ({
    page,
    context,
  }) => {
    await context.clearCookies();
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(
      ([key]) => window.localStorage.setItem(key!, 'dark'),
      [ADMIN_THEME_STORAGE_KEY],
    );

    await page.goto('/admin/login');

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});
