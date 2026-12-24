import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ADMIN_THEME_STORAGE_KEY } from '../helpers/theme';
import { readThemeHistory, recordThemeHistory } from '../helpers/theme-history';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M4-T3 ① 선작성: 공개 화면 테마를 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다 (지시서 HTTP(풀스택 E2E)).
// 관리자 메뉴 설정 화면에서 라이트 → 공개 `/`가 (색 구성 다크 + 방문자 예전 저장값 theme=dark여도) 첫 페인트부터 light,
// 다크 → (색 구성 라이트 + 예전 저장값 theme=light여도) dark, 기기 설정 → 색 구성(라이트·다크 둘 다)을 따른다.
// 관리자 화면 전환 버튼(관리자 테마)은 공개 테마에 영향이 없다.
//
// 공개 테마는 백엔드 전역 상태다. 이 파일은 serial이고(fullstack 프로젝트도 worker 1개·직렬이라 다른 파일과 겹치지 않는다),
// 다른 풀스택 파일에는 공개 화면 테마를 단언하는 테스트가 없다. 그래도 모든 테스트는 끝에(실패해도 afterEach) 설정을 SYSTEM으로
// 되돌리고 캐시 갱신까지 처리한다. 시작에는 reset(site_settings가 비워지면 행 없음 = SYSTEM)을 한다.
// 공개 확인은 jobs/run으로 캐시 갱신 이벤트를 처리한 뒤 폴링한다(M3-11·13a·18·20과 같은 방식).

test.describe.configure({ mode: 'serial' });

const MENUS_UI_PATH = '/admin/settings/menus';
const API_ADMIN_SITE_SETTINGS = '/api/admin/site-settings';
const OK = 200;
const FLOW_TIMEOUT_MS = 15_000;
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const LEGACY_STORAGE_KEY = 'theme';

type Scheme = 'light' | 'dark';
type PublicTheme = 'LIGHT' | 'DARK' | 'SYSTEM';
const opposite = (scheme: Scheme): Scheme => (scheme === 'light' ? 'dark' : 'light');

const OPTIONS = [
  { name: '라이트', value: 'LIGHT', changed: '공개 화면 테마를 라이트로 바꿨습니다.' },
  { name: '다크', value: 'DARK', changed: '공개 화면 테마를 다크로 바꿨습니다.' },
  { name: '기기 설정', value: 'SYSTEM', changed: '공개 화면 테마를 기기 설정으로 바꿨습니다.' },
] as const;

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

// 공개 테마는 전역이라 어떤 결과로 끝나든 기기 설정으로 되돌린다.
test.afterEach(async ({ request, context }) => {
  const response = await context.request.patch(API_ADMIN_SITE_SETTINGS, {
    headers: CSRF_HEADERS,
    data: { publicTheme: 'SYSTEM' },
  });
  expect(response.status(), 'SYSTEM으로 되돌리기').toBe(OK);
  await runBackendJobs(request);
});

// ---------- 화면 도구 ----------

const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });

async function openThemeSettings(page: Page) {
  await page.setViewportSize(DESKTOP);
  await page.goto(MENUS_UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '메뉴 설정' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(page.getByRole('radiogroup', { name: '공개 화면 테마' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
}

async function chooseOnScreen(page: Page, option: (typeof OPTIONS)[number]) {
  await openThemeSettings(page);
  await radio(page, option.name).click();
  await expect(radio(page, option.name)).toBeChecked({ timeout: FLOW_TIMEOUT_MS });
  await expect(
    page.locator('[aria-live="polite"]').filter({ hasText: option.changed }),
  ).toBeVisible();
  await expect(radio(page, option.name)).toBeEnabled();
}

async function storedTheme(api: APIRequestContext): Promise<PublicTheme> {
  const response = await api.get(API_ADMIN_SITE_SETTINGS);
  expect(response.status(), '관리자 사이트 설정 조회').toBe(OK);
  return ((await response.json()) as { publicTheme: PublicTheme }).publicTheme;
}

// ---------- 공개 화면 ----------

/** 색 구성과 방문자 예전 저장값(반대 값)을 정해 공개 페이지를 열고 첫 페인트 전 테마와 최종 테마를 읽는다. */
async function openPublic(page: Page, scheme: Scheme, path = '/') {
  await page.emulateMedia({ colorScheme: scheme });
  await page.setViewportSize(DESKTOP);
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  return readThemeHistory(page);
}

async function expectPublicTheme(
  { page, request }: { page: Page; request: APIRequestContext },
  { scheme, expected, path = '/' }: { scheme: Scheme; expected: Scheme; path?: string },
) {
  await runBackendJobs(request);
  await expect
    .poll(
      async () => {
        const history = await openPublic(page, scheme, path);
        return {
          atDomContentLoaded: history.atDomContentLoaded,
          final: history.final,
          flicker: history.log.includes(opposite(expected)),
        };
      },
      {
        timeout: REFLECT_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
        message: `공개 ${path} 테마 = ${expected} (색 구성 ${scheme})`,
      },
    )
    .toEqual({ atDomContentLoaded: expected, final: expected, flicker: false });
}

async function prepareVisitor(page: Page, scheme: Scheme) {
  // 방문자에게 예전 전환 버튼 저장값이 남아 있다: 색 구성과 반대 값. 공개 화면은 무시해야 한다.
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key!, value!),
    [LEGACY_STORAGE_KEY, opposite(scheme)],
  );
  await recordThemeHistory(page);
}

// ---------- 시나리오 ----------

test('① 설정이 없으면(행 없음) 공개 화면은 기기 설정(SYSTEM)으로 색 구성을 따른다', async ({
  page,
  request,
  context,
}) => {
  expect(await storedTheme(context.request)).toBe('SYSTEM');
  await prepareVisitor(page, 'dark');

  await expectPublicTheme({ page, request }, { scheme: 'dark', expected: 'dark' });
  await expectPublicTheme({ page, request }, { scheme: 'light', expected: 'light' });
});

test('② 라이트로 정하면 공개 화면은 색 구성이 다크이고 예전 저장값 theme=dark가 남아 있어도 첫 페인트부터 light다', async ({
  page,
  request,
  context,
}) => {
  await chooseOnScreen(page, OPTIONS[0]);

  expect(await storedTheme(context.request)).toBe('LIGHT');
  await prepareVisitor(page, 'dark');
  await expectPublicTheme({ page, request }, { scheme: 'dark', expected: 'light' });
  // 색 구성이 라이트여도 같고, 다른 공개 페이지(목록·404)도 같다.
  await expectPublicTheme({ page, request }, { scheme: 'light', expected: 'light' });
  await expectPublicTheme({ page, request }, { scheme: 'dark', expected: 'light', path: '/blog' });
  await expectPublicTheme(
    { page, request },
    { scheme: 'dark', expected: 'light', path: '/nope-m4-t3' },
  );
});

test('③ 다크로 정하면 공개 화면은 색 구성이 라이트이고 예전 저장값 theme=light가 남아 있어도 첫 페인트부터 dark다', async ({
  page,
  request,
  context,
}) => {
  await chooseOnScreen(page, OPTIONS[1]);

  expect(await storedTheme(context.request)).toBe('DARK');
  await prepareVisitor(page, 'light');
  await expectPublicTheme({ page, request }, { scheme: 'light', expected: 'dark' });
  await expectPublicTheme({ page, request }, { scheme: 'dark', expected: 'dark' });
  await expectPublicTheme({ page, request }, { scheme: 'light', expected: 'dark', path: '/blog' });
});

test('④ 라이트·다크로 정했다가 기기 설정으로 돌리면 공개 화면은 다시 색 구성(라이트·다크 둘 다)을 따른다', async ({
  page,
  request,
  context,
}) => {
  await chooseOnScreen(page, OPTIONS[1]);
  await prepareVisitor(page, 'light');
  await expectPublicTheme({ page, request }, { scheme: 'light', expected: 'dark' });

  await chooseOnScreen(page, OPTIONS[2]);

  expect(await storedTheme(context.request)).toBe('SYSTEM');
  await expectPublicTheme({ page, request }, { scheme: 'light', expected: 'light' });
  await expectPublicTheme({ page, request }, { scheme: 'dark', expected: 'dark' });
});

test('⑤ 관리자 화면 전환 버튼(관리자 테마)을 다크로 바꿔도 공개 화면은 설정값 그대로이고, 공개 테마 설정도 관리자 화면 테마를 바꾸지 않는다', async ({
  page,
  request,
  context,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await chooseOnScreen(page, OPTIONS[0]);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await page.getByRole('switch', { name: '다크 모드' }).click();

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const stored = await page.evaluate(() => ({ ...window.localStorage }));
  expect(stored[ADMIN_THEME_STORAGE_KEY]).toBe('dark');
  // 관리자 전환은 서버 설정을 건드리지 않는다.
  expect(await storedTheme(context.request)).toBe('LIGHT');
  // 공개 화면: 설정이 라이트이므로 색 구성이 다크여도 라이트(관리자가 다크여도 상관없다).
  await recordThemeHistory(page);
  await expectPublicTheme({ page, request }, { scheme: 'dark', expected: 'light' });

  // 공개 설정을 다크로 바꿔도 관리자 화면 테마(저장값 dark)는 그대로다.
  await chooseOnScreen(page, OPTIONS[1]);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('switch', { name: '다크 모드' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('⑥ 화면을 다시 열어도 정한 값이 선택돼 있다(저장 확인)', async ({ page }) => {
  await chooseOnScreen(page, OPTIONS[1]);

  await page.reload();

  await expect(page.getByRole('radiogroup', { name: '공개 화면 테마' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(radio(page, '다크')).toBeChecked();
  await expect(radio(page, '라이트')).not.toBeChecked();
  await expect(radio(page, '기기 설정')).not.toBeChecked();
});
