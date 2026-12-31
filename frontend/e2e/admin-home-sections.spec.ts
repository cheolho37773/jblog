import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { FIXED_SITE_MENUS, mockSiteMenuApi } from './helpers/site-menus-mock';
import {
  mockSiteSettingsApi,
  mockSiteSettingsApiWith,
  SITE_SETTINGS_API,
  settingsErrorBody,
  type HomeSectionFlags,
  type SiteSettingsResponder,
} from './helpers/site-settings-mock';
import { pinTheme } from './helpers/theme';

// M4-05b ① 선작성: 관리자 메뉴 설정 화면의 "Home 포트폴리오 섹션" 칸 (prod 프로젝트, 픽스처 API).
// /api/admin/site-settings**와 메뉴 API는 page.route로 흉내 내므로 서버 메모리를 공유하지 않고 병렬로 돌려도 안전하다.

const MENUS_UI_PATH = '/admin/settings/menus';
const CSRF_VALUE = 'jblog';
const BLOCKING_IMPACTS = ['serious', 'critical'];
const MOBILE = { width: 375, height: 812 };

const TEXT = {
  heading: 'Home 포트폴리오 섹션',
  description:
    '켠 섹션만 Home에 나옵니다. 켜도 입력한 내용이 없으면 보이지 않습니다. About·Projects 페이지에는 영향이 없습니다.',
  loadFailed: 'Home 섹션 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  changeFailed: 'Home 섹션 설정을 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const;

const SECTIONS = [
  {
    key: 'showHomeProfile',
    name: '프로필 소개 표시',
    shown: '프로필 소개를 Home에 표시합니다.',
    hidden: '프로필 소개를 Home에서 숨겼습니다.',
  },
  {
    key: 'showHomeTechStacks',
    name: '기술 로고 표시',
    shown: '기술 로고를 Home에 표시합니다.',
    hidden: '기술 로고를 Home에서 숨겼습니다.',
  },
  {
    key: 'showHomeProjects',
    name: '대표 프로젝트 표시',
    shown: '대표 프로젝트를 Home에 표시합니다.',
    hidden: '대표 프로젝트를 Home에서 숨겼습니다.',
  },
] as const;

test.beforeEach(async ({ context, baseURL, page }) => {
  await signIn(context, baseURL!);
  await mockSiteMenuApi(page, FIXED_SITE_MENUS);
});

const sectionSwitch = (page: Page, name: string) => page.getByRole('switch', { name, exact: true });
const group = (page: Page) => page.getByRole('group', { name: TEXT.heading });
const polite = (page: Page) => page.locator('[aria-live="polite"]');

async function openSections(
  page: Page,
  initial: Partial<HomeSectionFlags> = {},
  responder?: SiteSettingsResponder,
) {
  const api = await mockSiteSettingsApiWith(page, { sections: initial, responder });
  await page.goto(MENUS_UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '메뉴 설정' })).toBeVisible();
  await expect(group(page).getByRole('switch')).toHaveCount(3);
  return api;
}

test.describe('화면 구성', () => {
  test('1024 미만(한 열)에서는 메뉴 목록 아래·공개 화면 테마 위에 h2·안내 문단·스위치 3개가 있고 처음에는 모두 꺼져 있다', async ({
    page,
  }) => {
    // M4-U9a 규약 3: 1024 이상은 두 열이라 세로로 쌓이는 순서는 1024 미만에서만 본다(두 열은 admin-settings-layout.spec.ts).
    await page.setViewportSize({ width: 768, height: 900 });
    await openSections(page);

    await expect(page.getByRole('heading', { level: 2, name: TEXT.heading })).toBeVisible();
    await expect(page.getByText(TEXT.description)).toBeVisible();
    await expect(group(page).getByRole('switch')).toHaveCount(3);
    for (const { name } of SECTIONS) {
      await expect(sectionSwitch(page, name)).toHaveAttribute('aria-checked', 'false');
    }
    const describedBy = await group(page).getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    await expect(page.locator(`[id="${describedBy!.split(' ')[0]!}"]`)).toHaveText(
      TEXT.description,
    );
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(5);
    await expect(group(page).getByRole('list')).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('list')).toHaveCount(1);
    const listBox = (await page.getByRole('main').getByRole('list').boundingBox())!;
    const homeBox = (await page
      .getByRole('heading', { level: 2, name: TEXT.heading })
      .boundingBox())!;
    const themeBox = (await page
      .getByRole('heading', { level: 2, name: '공개 화면 테마' })
      .boundingBox())!;
    expect(homeBox.y).toBeGreaterThanOrEqual(listBox.y + listBox.height - 1);
    expect(themeBox.y).toBeGreaterThanOrEqual(homeBox.y + homeBox.height - 1);
  });

  test('서버 값대로 스위치가 켜져 있다', async ({ page }) => {
    await openSections(page, { showHomeTechStacks: true, showHomeProjects: true });

    await expect(sectionSwitch(page, '프로필 소개 표시')).toHaveAttribute('aria-checked', 'false');
    await expect(sectionSwitch(page, '기술 로고 표시')).toHaveAttribute('aria-checked', 'true');
    await expect(sectionSwitch(page, '대표 프로젝트 표시')).toHaveAttribute('aria-checked', 'true');
  });

  test('필드가 없는 응답은 모두 꺼짐으로 보인다', async ({ page }) => {
    await mockSiteSettingsApi(page, 'SYSTEM', (call) =>
      call.method === 'GET' ? { status: 200, body: { publicTheme: 'SYSTEM' } } : undefined,
    );
    await page.goto(MENUS_UI_PATH);

    await expect(group(page).getByRole('switch')).toHaveCount(3);
    for (const { name } of SECTIONS) {
      await expect(sectionSwitch(page, name)).toHaveAttribute('aria-checked', 'false');
    }
  });

  test('화면을 열 때 설정 조회는 한 번이다(테마 칸과 같은 조회)', async ({ page }) => {
    const api = await openSections(page);
    await expect(page.getByRole('radiogroup', { name: '공개 화면 테마' })).toBeVisible();

    expect(api.calls.filter((call) => call.method === 'GET')).toHaveLength(1);
  });
});

test.describe('켜기·끄기', () => {
  for (const { key, name, shown, hidden } of SECTIONS) {
    test(`"${name}"을 켜면 확인창 없이 PATCH {${key}:true}만 CSRF 헤더와 함께 나가고 안내가 보인다`, async ({
      page,
    }) => {
      const api = await openSections(page);

      await sectionSwitch(page, name).click();

      await expect(sectionSwitch(page, name)).toHaveAttribute('aria-checked', 'true');
      await expect(polite(page).filter({ hasText: shown })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(api.changes()).toHaveLength(1);
      const [call] = api.changes();
      expect(call).toMatchObject({
        method: 'PATCH',
        path: SITE_SETTINGS_API,
        body: { [key]: true },
      });
      expect(call!.headers['x-requested-with']).toBe(CSRF_VALUE);
      expect(api.sections()[key]).toBe(true);
    });

    test(`켜져 있던 "${name}"을 끄면 PATCH {${key}:false}가 나가고 "${hidden}" 안내가 보인다`, async ({
      page,
    }) => {
      const api = await openSections(page, {
        showHomeProfile: true,
        showHomeTechStacks: true,
        showHomeProjects: true,
      });

      await sectionSwitch(page, name).click();

      await expect(sectionSwitch(page, name)).toHaveAttribute('aria-checked', 'false');
      await expect(polite(page).filter({ hasText: hidden })).toBeVisible();
      expect(api.changes()[0]!.body).toEqual({ [key]: false });
      for (const other of SECTIONS.filter((section) => section.key !== key)) {
        await expect(sectionSwitch(page, other.name)).toHaveAttribute('aria-checked', 'true');
      }
    });
  }

  test('키보드: Tab으로 스위치에 가서 Space·Enter로 켠다', async ({ page }) => {
    const api = await openSections(page);

    await sectionSwitch(page, '프로필 소개 표시').focus();
    await page.keyboard.press('Space');
    await expect(sectionSwitch(page, '프로필 소개 표시')).toHaveAttribute('aria-checked', 'true');
    await expect(sectionSwitch(page, '프로필 소개 표시')).toBeEnabled();
    await page.keyboard.press('Tab');
    await expect(sectionSwitch(page, '기술 로고 표시')).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(sectionSwitch(page, '기술 로고 표시')).toHaveAttribute('aria-checked', 'true');
    expect(api.changes().map((call) => call.body)).toEqual([
      { showHomeProfile: true },
      { showHomeTechStacks: true },
    ]);
  });

  test('요청 중에는 그 스위치만 disabled이고 값은 응답 뒤에 바뀐다(낙관적 반영 없음)', async ({
    page,
  }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await openSections(page, {}, async (call) => {
      if (call.method === 'PATCH') await gate;
      return undefined;
    });

    await sectionSwitch(page, '기술 로고 표시').click();

    await expect(sectionSwitch(page, '기술 로고 표시')).toBeDisabled();
    await expect(sectionSwitch(page, '기술 로고 표시')).toHaveAttribute('aria-checked', 'false');
    await expect(sectionSwitch(page, '프로필 소개 표시')).toBeEnabled();
    await expect(sectionSwitch(page, '대표 프로젝트 표시')).toBeEnabled();
    release();
    await expect(sectionSwitch(page, '기술 로고 표시')).toHaveAttribute('aria-checked', 'true');
    await expect(sectionSwitch(page, '기술 로고 표시')).toBeEnabled();
  });

  test('다음 스위치를 누르면 이전 안내는 지워지고 새 안내로 바뀐다', async ({ page }) => {
    await openSections(page);
    await sectionSwitch(page, '프로필 소개 표시').click();
    await expect(polite(page).filter({ hasText: SECTIONS[0].shown })).toBeVisible();

    await sectionSwitch(page, '대표 프로젝트 표시').click();

    await expect(polite(page).filter({ hasText: SECTIONS[2].shown })).toBeVisible();
    await expect(polite(page).filter({ hasText: SECTIONS[0].shown })).toHaveCount(0);
  });

  test('메뉴 스위치·테마를 바꿔도 Home 섹션 안내는 지워지지 않는다', async ({ page }) => {
    await openSections(page);
    await sectionSwitch(page, '프로필 소개 표시').click();
    await expect(polite(page).filter({ hasText: SECTIONS[0].shown })).toBeVisible();

    await page.getByRole('switch', { name: 'Blog 표시' }).click();
    await page.getByRole('radio', { name: '다크', exact: true }).click();

    await expect(
      polite(page).filter({ hasText: '공개 화면 테마를 다크로 바꿨습니다.' }),
    ).toBeVisible();
    await expect(polite(page).filter({ hasText: SECTIONS[0].shown })).toBeVisible();
  });
});

test.describe('실패', () => {
  for (const status of [400, 403, 500]) {
    test(`저장이 ${status}로 실패하면 원래 값이고 role="alert" 안내를 보인다`, async ({ page }) => {
      await openSections(page, {}, (call) =>
        call.method === 'PATCH'
          ? { status, body: settingsErrorBody(status, 'INTERNAL_ERROR') }
          : undefined,
      );

      await sectionSwitch(page, '프로필 소개 표시').click();

      await expect(page.getByRole('alert').filter({ hasText: TEXT.changeFailed })).toBeVisible();
      await expect(sectionSwitch(page, '프로필 소개 표시')).toHaveAttribute(
        'aria-checked',
        'false',
      );
      await expect(sectionSwitch(page, '프로필 소개 표시')).toBeEnabled();
    });
  }

  test('네트워크 오류로 저장이 실패해도 원래 값이고 같은 안내를 보인다', async ({ page }) => {
    await mockSiteSettingsApi(page, 'SYSTEM');
    await page.goto(MENUS_UI_PATH);
    await expect(group(page).getByRole('switch')).toHaveCount(3);
    await page.route(`**${SITE_SETTINGS_API}**`, (route) =>
      route.request().method() === 'PATCH' ? route.abort('failed') : route.fallback(),
    );

    await sectionSwitch(page, '대표 프로젝트 표시').click();

    await expect(page.getByRole('alert').filter({ hasText: TEXT.changeFailed })).toBeVisible();
    await expect(sectionSwitch(page, '대표 프로젝트 표시')).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  test('조회가 실패하면 role="alert" 문구를 보이고 스위치는 그리지 않으며 메뉴 칸은 정상이다', async ({
    page,
  }) => {
    await mockSiteSettingsApi(page, 'SYSTEM', (call) =>
      call.method === 'GET'
        ? { status: 500, body: settingsErrorBody(500, 'INTERNAL_ERROR') }
        : undefined,
    );
    await page.goto(MENUS_UI_PATH);

    await expect(page.getByRole('alert').filter({ hasText: TEXT.loadFailed })).toBeVisible();
    await expect(group(page)).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('list').getByRole('switch')).toHaveCount(5);
  });
});

test.describe('접근성·반응형', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`Home 섹션 칸이 있는 메뉴 설정 화면(${scheme})에서 serious·critical 위반이 없다`, async ({
      page,
    }) => {
      await pinTheme(page, scheme);
      await openSections(page, { showHomeProfile: true });

      const { violations } = await new AxeBuilder({ page }).analyze();

      expect(
        violations.filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? '')),
      ).toEqual([]);
    });
  }

  test('375px에서 페이지가 가로로 넘치지 않고 스위치 3개가 화면 안에 있다', async ({ page }) => {
    await pinTheme(page, 'light');
    await page.setViewportSize(MOBILE);
    await openSections(page, { showHomeProjects: true });

    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));

    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    for (const { name } of SECTIONS) {
      const box = (await sectionSwitch(page, name).boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(metrics.innerWidth);
    }
  });
});
