import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M4-05b ① 선작성: Home 포트폴리오 섹션 스위치를 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다.
// 스위치를 켜면 새로고침 뒤에도 유지되고 공개 GET /api/site-settings에 반영된다. 끝에는 원래대로(모두 꺼짐) 되돌린다.
// 설정은 백엔드 전역 상태이므로 serial로 돌리고, 실패해도 afterEach에서 되돌린다(공개 테마 풀스택 스펙과 같은 방식).

test.describe.configure({ mode: 'serial' });

const MENUS_UI_PATH = '/admin/settings/menus';
const API_ADMIN_SITE_SETTINGS = '/api/admin/site-settings';
const API_PUBLIC_SITE_SETTINGS = '/api/site-settings';
const OK = 200;
const FLOW_TIMEOUT_MS = 15_000;
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const GROUP_NAME = 'Home 포트폴리오 섹션';

type SectionKey = 'showHomeProfile' | 'showHomeTechStacks' | 'showHomeProjects';
type Flags = Record<SectionKey, boolean>;

const SECTIONS = [
  { key: 'showHomeProfile', name: '프로필 소개 표시', shown: '프로필 소개를 Home에 표시합니다.' },
  { key: 'showHomeTechStacks', name: '기술 로고 표시', shown: '기술 로고를 Home에 표시합니다.' },
  {
    key: 'showHomeProjects',
    name: '대표 프로젝트 표시',
    shown: '대표 프로젝트를 Home에 표시합니다.',
  },
] as const;

const ALL_OFF: Flags = {
  showHomeProfile: false,
  showHomeTechStacks: false,
  showHomeProjects: false,
};

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

// 전역 설정이라 어떤 결과로 끝나든 세 섹션을 모두 끄고 캐시 갱신까지 처리한다.
test.afterEach(async ({ request, context }) => {
  const response = await context.request.patch(API_ADMIN_SITE_SETTINGS, {
    headers: CSRF_HEADERS,
    data: ALL_OFF,
  });
  expect(response.status(), 'Home 섹션 되돌리기').toBe(OK);
  await runBackendJobs(request);
});

const sectionSwitch = (page: Page, name: string) => page.getByRole('switch', { name, exact: true });

async function openSections(page: Page) {
  await page.setViewportSize(DESKTOP);
  await page.goto(MENUS_UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '메뉴 설정' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(page.getByRole('group', { name: GROUP_NAME }).getByRole('switch')).toHaveCount(3, {
    timeout: FLOW_TIMEOUT_MS,
  });
}

async function turnOnOnScreen(page: Page, section: (typeof SECTIONS)[number]) {
  await sectionSwitch(page, section.name).click();
  await expect(sectionSwitch(page, section.name)).toHaveAttribute('aria-checked', 'true', {
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(
    page.locator('[aria-live="polite"]').filter({ hasText: section.shown }),
  ).toBeVisible();
  await expect(sectionSwitch(page, section.name)).toBeEnabled();
}

async function adminFlags(api: APIRequestContext): Promise<Flags> {
  const response = await api.get(API_ADMIN_SITE_SETTINGS);
  expect(response.status(), '관리자 사이트 설정 조회').toBe(OK);
  return (await response.json()) as Flags;
}

async function expectPublicFlags({ request }: { request: APIRequestContext }, expected: Flags) {
  await runBackendJobs(request);
  await expect
    .poll(
      async () => {
        const response = await request.get(API_PUBLIC_SITE_SETTINGS);
        if (response.status() !== OK) return { status: response.status() };
        const body = (await response.json()) as Flags;
        return {
          showHomeProfile: body.showHomeProfile,
          showHomeTechStacks: body.showHomeTechStacks,
          showHomeProjects: body.showHomeProjects,
        };
      },
      {
        timeout: REFLECT_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
        message: '공개 GET /api/site-settings의 Home 섹션 값',
      },
    )
    .toEqual(expected);
}

test('① 처음에는 세 스위치가 모두 꺼져 있고 공개 설정에도 모두 꺼짐으로 나온다', async ({
  page,
  request,
  context,
}) => {
  await openSections(page);

  for (const { name } of SECTIONS) {
    await expect(sectionSwitch(page, name)).toHaveAttribute('aria-checked', 'false');
  }
  expect(await adminFlags(context.request)).toMatchObject(ALL_OFF);
  await expectPublicFlags({ request }, ALL_OFF);
});

for (const section of SECTIONS) {
  test(`② "${section.name}"을 켜면 새로고침 뒤에도 유지되고 공개 설정에 그 필드만 반영된다`, async ({
    page,
    request,
    context,
  }) => {
    await openSections(page);

    await turnOnOnScreen(page, section);

    expect(await adminFlags(context.request)).toMatchObject({ ...ALL_OFF, [section.key]: true });
    await page.reload();
    await expect(page.getByRole('group', { name: GROUP_NAME }).getByRole('switch')).toHaveCount(3, {
      timeout: FLOW_TIMEOUT_MS,
    });
    for (const other of SECTIONS) {
      await expect(sectionSwitch(page, other.name)).toHaveAttribute(
        'aria-checked',
        String(other.key === section.key),
      );
    }
    await expectPublicFlags({ request }, { ...ALL_OFF, [section.key]: true });
  });
}

test('③ 켰다가 다시 끄면 새로고침 뒤에도 꺼져 있고 공개 설정도 꺼짐으로 돌아온다', async ({
  page,
  request,
}) => {
  await openSections(page);
  await turnOnOnScreen(page, SECTIONS[0]);

  await sectionSwitch(page, SECTIONS[0].name).click();
  await expect(sectionSwitch(page, SECTIONS[0].name)).toHaveAttribute('aria-checked', 'false', {
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(
    page.locator('[aria-live="polite"]').filter({ hasText: '프로필 소개를 Home에서 숨겼습니다.' }),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByRole('group', { name: GROUP_NAME }).getByRole('switch')).toHaveCount(3, {
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(sectionSwitch(page, SECTIONS[0].name)).toHaveAttribute('aria-checked', 'false');
  await expectPublicFlags({ request }, ALL_OFF);
});

test('④ 세 스위치를 차례로 켜도 앞서 켠 값이 되돌아가지 않고 공개 설정에 셋 다 반영된다', async ({
  page,
  request,
  context,
}) => {
  await openSections(page);

  for (const section of SECTIONS) await turnOnOnScreen(page, section);

  expect(await adminFlags(context.request)).toMatchObject({
    showHomeProfile: true,
    showHomeTechStacks: true,
    showHomeProjects: true,
  });
  await expectPublicFlags(
    { request },
    { showHomeProfile: true, showHomeTechStacks: true, showHomeProjects: true },
  );
});

test('⑤ Home 섹션을 켜도 공개 화면 테마 설정은 바뀌지 않는다', async ({ page, context }) => {
  await openSections(page);

  await turnOnOnScreen(page, SECTIONS[1]);

  const settings = (await adminFlags(context.request)) as Flags & { publicTheme: string };
  expect(settings.publicTheme).toBe('SYSTEM');
  await expect(page.getByRole('radio', { name: '기기 설정', exact: true })).toBeChecked();
});
