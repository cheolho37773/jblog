import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M4-08a ① 선작성: 관리자 기술스택 화면(M4-09c부터 About 화면 /admin/tech-stacks/about)을 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다.
// 관리자 화면에서 입력한 기술이 공개 `/about` 로고 행과 Home 로고 행에 보이고, Home 노출을 끄면 Home에서만 빠지며(/about은 그대로),
// 순서·삭제도 공개 화면에 반영된다. 로고가 없는 기술(아이콘 키 java)은 이름 글자로 보인다. 로고 검색은 실제 서버 액션을 쓴다.
// 값은 모두 명백한 더미(접두어 Fs)다. 설정·콘텐츠는 백엔드 전역 상태이므로 serial로 돌리고, 어떤 결과로 끝나든 afterEach에서
// 만든 기술스택을 지우고 Home 섹션 스위치를 모두 끈 뒤 캐시 갱신까지 처리한다(다른 풀스택 스펙에 남지 않게 한다. about.spec.ts와 같은 방식).
// 가정: 프로필(저장은 있고 삭제 API는 없음)은 about.spec.ts가 먼저 돌며 남긴 것과 같은 방식이라 이 파일에서는 "프로필 없음"을 확인하지 않는다.
//   /about과 Home의 기술 로고 행은 프로필이 있어야 열리므로 시드로 프로필을 넣는다. 저장·삭제는 태그 tech-stacks를 무효화하고
//   runBackendJobs 뒤 몇 초 안에 공개 화면에 반영된다(폴링).

test.describe.configure({ mode: 'serial' });

const ADMIN_UI_PATH = '/admin/tech-stacks/about';
const API_ADMIN_PROFILE = '/api/admin/profile';
const API_ADMIN_TECH_STACKS = '/api/admin/tech-stacks';
const API_ADMIN_SITE_SETTINGS = '/api/admin/site-settings';
const OK = 200;
const FLOW_TIMEOUT_MS = 15_000;
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };

const DUMMY_PROFILE = {
  name: 'Fs Kim',
  title: 'Fs Backend Developer',
  headline: 'Fs **headline**',
  intro: 'Fs 소개문',
  bio: 'Fs 소개',
  email: 'fs-contact@example.com',
  avatarUrl: null,
  resumeUrl: null,
  socialLinks: [],
};
const WITH_LOGO = { name: 'Fs Rust', iconKey: 'rust' };
const NO_LOGO = { name: 'Fs Java', iconKey: 'java' };
const THIRD = { name: 'Fs Docker', iconKey: 'docker' };
const NO_MATCH_MESSAGE =
  '맞는 로고가 없습니다. 이대로 저장하면 공개 화면에는 이름이 글자로 보입니다.';

const ALL_OFF = { showHomeProfile: false, showHomeTechStacks: false, showHomeProjects: false };
const ONLY_TECH_ON = { ...ALL_OFF, showHomeTechStacks: true };

let createdIds: number[];

test.beforeEach(async ({ request, context }) => {
  createdIds = [];
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

// 어떤 결과로 끝나든(화면에서 만든 기술 포함) Fs 기술을 모두 지우고 스위치를 끈 뒤 캐시 갱신 이벤트까지 처리한다.
test.afterEach(async ({ request, context }) => {
  const api = context.request;
  // M4-09c: 기술스택은 두 목록이라 둘 다 훑어 Fs 기술을 지운다.
  const remaining: Array<{ id: number; name: string }> = [];
  for (const scope of ['ABOUT', 'PROJECT']) {
    const listed = await api.get(`${API_ADMIN_TECH_STACKS}?scope=${scope}`);
    if (listed.ok()) remaining.push(...((await listed.json()) as typeof remaining));
  }
  const ids = new Set([
    ...createdIds,
    ...remaining.filter((item) => item.name.startsWith('Fs ')).map((item) => item.id),
  ]);
  for (const id of ids) {
    await api.delete(`${API_ADMIN_TECH_STACKS}/${id}`, { headers: CSRF_HEADERS });
  }
  const response = await api.patch(API_ADMIN_SITE_SETTINGS, {
    headers: CSRF_HEADERS,
    data: ALL_OFF,
  });
  expect(response.status(), 'Home 섹션 되돌리기').toBe(OK);
  await runBackendJobs(request);
});

async function prepareProfileAndSection(api: APIRequestContext, request: APIRequestContext) {
  const profile = await api.put(API_ADMIN_PROFILE, { headers: CSRF_HEADERS, data: DUMMY_PROFILE });
  expect(profile.ok(), `프로필 저장 ${profile.status()}`).toBe(true);
  const settings = await api.patch(API_ADMIN_SITE_SETTINGS, {
    headers: CSRF_HEADERS,
    data: ONLY_TECH_ON,
  });
  expect(settings.status(), 'Home 기술 로고 섹션 켜기').toBe(OK);
  await runBackendJobs(request);
}

async function createViaApi(
  api: APIRequestContext,
  body: { name: string; iconKey: string; showOnHome?: boolean },
): Promise<number> {
  const response = await api.post(API_ADMIN_TECH_STACKS, {
    headers: CSRF_HEADERS,
    data: { showOnHome: true, scope: 'ABOUT', ...body },
  });
  expect(response.ok(), `기술 생성 ${response.status()}`).toBe(true);
  const { id } = (await response.json()) as { id: number };
  createdIds.push(id);
  return id;
}

const table = (page: Page) => page.getByRole('table');
const rowOf = (page: Page, name: string) =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByText(name, { exact: true }) });
const logoList = (page: Page) => page.getByRole('list', { name: '기술 스택' });

async function openAdmin(page: Page) {
  await page.setViewportSize(DESKTOP);
  await page.goto(ADMIN_UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: 'About 기술스택' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
}

/** 관리자 화면에서 새 기술을 입력해 저장한다. 로고가 있으면 검색 결과에서 골라 키를 채운다. */
async function addViaScreen(
  page: Page,
  tech: { name: string; iconKey: string },
  pick?: { resultTitle: string },
) {
  await page.getByRole('button', { name: '새 기술' }).click();
  const dialog = page.getByRole('dialog', { name: '새 기술' });
  await dialog.getByRole('textbox', { name: '이름' }).fill(tech.name);
  const icon = dialog.getByLabel('아이콘 키');
  if (pick) {
    await icon.fill(tech.iconKey);
    const choice = dialog
      .getByRole('group', { name: '로고 검색 결과' })
      .getByRole('button', { name: `${pick.resultTitle} 로고 선택`, exact: true });
    await choice.click();
    await expect(choice).toHaveAttribute('aria-pressed', 'true');
    await expect(icon).toHaveValue(tech.iconKey);
  } else {
    await icon.fill(tech.iconKey);
    await expect(dialog.getByText(NO_MATCH_MESSAGE)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  }
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
  await expect(rowOf(page, tech.name)).toBeVisible();
}

/** 캐시 갱신이 늦을 수 있어 공개 화면을 다시 열며 조건이 맞을 때까지 기다린다. */
type PublicCheck = [path: '/' | '/about', check: () => Promise<boolean>, message: string];

async function expectPublic(page: Page, ...[path, check, message]: PublicCheck) {
  await expect
    .poll(
      async () => {
        await page.goto(path);
        return check();
      },
      { timeout: REFLECT_TIMEOUT_MS, intervals: POLL_INTERVALS_MS, message },
    )
    .toBe(true);
}

const hasLogo = (page: Page, name: string) =>
  logoList(page).getByRole('img', { name, exact: true }).isVisible();
const logoNamesInOrder = (page: Page) =>
  logoList(page)
    .locator('li')
    .evaluateAll((items) =>
      items.map(
        (item) =>
          item.querySelector('svg')?.getAttribute('aria-label') ?? item.textContent?.trim() ?? '',
      ),
    );

test('① 관리자 화면에서 입력한 기술이 /about과 Home의 로고 행에 보이고, 로고 없는 기술은 이름 글자로 보인다', async ({
  page,
  request,
  context,
}) => {
  await prepareProfileAndSection(context.request, request);
  await openAdmin(page);

  await addViaScreen(page, WITH_LOGO, { resultTitle: 'Rust' });
  await addViaScreen(page, NO_LOGO);
  await expect(
    page.locator('[aria-live="polite"]').filter({ hasText: '기술을 추가했습니다.' }),
  ).toBeVisible();
  await runBackendJobs(request);

  await expectPublic(page, '/about', () => hasLogo(page, WITH_LOGO.name), '/about에 로고가 보인다');
  await expect(logoList(page).getByText(NO_LOGO.name, { exact: true })).toBeVisible();
  await expect(logoList(page).getByRole('img', { name: NO_LOGO.name })).toHaveCount(0);
  await expectPublic(page, '/', () => hasLogo(page, WITH_LOGO.name), 'Home에 로고가 보인다');
  await expect(logoList(page).getByText(NO_LOGO.name, { exact: true })).toBeVisible();
});

test('② 로고 검색에서 고른 키가 그대로 저장된다(관리자 API로 읽어 확인)', async ({
  page,
  context,
}) => {
  await openAdmin(page);

  await addViaScreen(page, WITH_LOGO, { resultTitle: 'Rust' });

  const listed = await context.request.get(`${API_ADMIN_TECH_STACKS}?scope=ABOUT`);
  const items = (await listed.json()) as Array<{
    name: string;
    iconKey: string;
    showOnHome: boolean;
  }>;
  expect(items.find((item) => item.name === WITH_LOGO.name)).toMatchObject({
    iconKey: 'rust',
    showOnHome: true,
  });
});

test('③ Home 노출을 끄면 Home에서만 빠지고 /about에는 그대로 있다', async ({
  page,
  request,
  context,
}) => {
  await prepareProfileAndSection(context.request, request);
  await createViaApi(context.request, WITH_LOGO);
  await createViaApi(context.request, THIRD);
  await runBackendJobs(request);
  await expectPublic(page, '/', () => hasLogo(page, WITH_LOGO.name), 'Home에 로고가 보인다');
  await openAdmin(page);

  const toggle = page.getByRole('switch', { name: `${WITH_LOGO.name} Home 노출` });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false', { timeout: FLOW_TIMEOUT_MS });
  await expect(
    page.locator('[aria-live="polite"]').filter({ hasText: 'Home에서 숨겼습니다.' }),
  ).toBeVisible();
  await runBackendJobs(request);

  await expectPublic(
    page,
    '/',
    async () => !(await hasLogo(page, WITH_LOGO.name)) && (await hasLogo(page, THIRD.name)),
    'Home에서만 빠진다',
  );
  await page.goto('/about');
  await expect(
    logoList(page).getByRole('img', { name: WITH_LOGO.name, exact: true }),
  ).toBeVisible();
});

test('④ 순서를 바꾸면 공개 로고 행의 순서가 바뀐다', async ({ page, request, context }) => {
  await prepareProfileAndSection(context.request, request);
  await createViaApi(context.request, WITH_LOGO);
  await createViaApi(context.request, THIRD);
  await runBackendJobs(request);
  await expectPublic(
    page,
    '/about',
    async () => (await logoNamesInOrder(page)).join() === `${WITH_LOGO.name},${THIRD.name}`,
    '처음 순서 Rust → Docker',
  );
  await openAdmin(page);

  await page.getByRole('button', { name: `${THIRD.name} 위로 이동` }).click();
  // "위로 이동"이 꺼지는 것은 요청 중에도 참이다(규약 7). 응답이 와서 표 첫 행이 바뀐 뒤에야 서버 순서가 저장된 것이다.
  await expect(table(page).getByRole('row').nth(1)).toContainText(THIRD.name, {
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(page.getByRole('button', { name: `${THIRD.name} 아래로 이동` })).toBeFocused();
  await runBackendJobs(request);

  await expectPublic(
    page,
    '/about',
    async () => (await logoNamesInOrder(page)).join() === `${THIRD.name},${WITH_LOGO.name}`,
    '바뀐 순서 Docker → Rust',
  );
});

test('⑤ 화면에서 삭제하면 확인창을 거쳐 공개 로고 행에서 사라진다', async ({
  page,
  request,
  context,
}) => {
  await prepareProfileAndSection(context.request, request);
  await createViaApi(context.request, WITH_LOGO);
  await createViaApi(context.request, THIRD);
  await runBackendJobs(request);
  await expectPublic(page, '/about', () => hasLogo(page, WITH_LOGO.name), '삭제 전 로고가 보인다');
  await openAdmin(page);

  await page.getByRole('button', { name: `${WITH_LOGO.name} 삭제` }).click();
  const confirm = page.getByRole('dialog', { name: '기술을 삭제할까요?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: '확인' }).click();
  await expect(rowOf(page, WITH_LOGO.name)).toHaveCount(0, { timeout: FLOW_TIMEOUT_MS });
  await runBackendJobs(request);

  await expectPublic(
    page,
    '/about',
    async () => !(await hasLogo(page, WITH_LOGO.name)) && (await hasLogo(page, THIRD.name)),
    '삭제한 기술만 사라진다',
  );
});

test('⑥ 이름이 같은 기술을 또 만들면 이름 필드에 오류가 보이고 목록은 늘지 않는다(409 TECH_STACK_NAME_TAKEN)', async ({
  page,
  context,
}) => {
  await createViaApi(context.request, WITH_LOGO);
  await openAdmin(page);

  await page.getByRole('button', { name: '새 기술' }).click();
  const dialog = page.getByRole('dialog', { name: '새 기술' });
  await dialog.getByRole('textbox', { name: '이름' }).fill(WITH_LOGO.name);
  await dialog.getByLabel('아이콘 키').fill('rust');
  await dialog.getByRole('button', { name: '저장' }).click();

  await expect(dialog.getByText('같은 이름의 기술이 있습니다.')).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(dialog).toBeVisible();
  await expect(rowOf(page, WITH_LOGO.name)).toHaveCount(1);
});

test('⑦ 로그아웃 상태(쿠키 없음)로 /admin/tech-stacks/about을 열면 로그인 화면으로 간다', async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto(ADMIN_UI_PATH);

  await page.waitForURL((url) => url.pathname === '/admin/login');
  await expect(page.getByRole('heading', { level: 1, name: '관리자 로그인' })).toBeVisible();
  await context.close();
});
