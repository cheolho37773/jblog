import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M4-09b ③: 기술스택 두 목록의 내용이 다를 때 화면이 각자의 목록을 읽는지 진짜 백엔드·PostgreSQL로 확인한다.
// About 전용 기술은 /about 로고 줄에만, 프로젝트 전용 기술은 /projects 필터 칩에만 나온다(값은 모두 더미).
// 콘텐츠는 백엔드 전역 상태이므로 serial로 돌리고, 어떤 결과로 끝나든 afterEach에서 만든 것을 지우고 캐시 갱신까지 처리한다.

test.describe.configure({ mode: 'serial' });

const API_ADMIN_PROFILE = '/api/admin/profile';
const API_ADMIN_TECH_STACKS = '/api/admin/tech-stacks';
const API_ADMIN_PROJECTS = '/api/admin/projects';
const API_ADMIN_SITE_SETTINGS = '/api/admin/site-settings';
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const FLOW_TIMEOUT_MS = 15_000;
const SCREEN_ABOUT = { name: 'Fs Screen About', iconKey: 'typescript' };
const SCREEN_PROJECT = { name: 'Fs Screen Project', iconKey: 'docker' };
const SCREEN_PROJECT_TITLE = {
  title: 'Fs 화면 두 목록 프로젝트',
  slug: 'fs-screen-scopes-project',
};
const ONLY_HOME_TECH_ON = {
  showHomeProfile: false,
  showHomeTechStacks: true,
  showHomeProjects: false,
};
const ALL_HOME_OFF = { showHomeProfile: false, showHomeTechStacks: false, showHomeProjects: false };

const PROFILE = {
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
const ABOUT_ONLY = { name: 'Fs About Only', iconKey: 'typescript' };
const PROJECT_ONLY = { name: 'Fs Project Only', iconKey: 'docker' };
const PROJECT = { title: 'Fs 두 목록 프로젝트', slug: 'fs-scopes-project' };

let techIds: number[];
let projectId: number | null;

test.beforeEach(async ({ request, context }) => {
  techIds = [];
  projectId = null;
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

test.afterEach(async ({ request, context }) => {
  const api = context.request;
  if (projectId !== null) {
    await api.delete(`${API_ADMIN_PROJECTS}/${projectId}`, { headers: CSRF_HEADERS });
  }
  // M4-09c: 화면에서 만든 Fs 기술도 두 목록을 훑어 함께 지운다(프로젝트를 먼저 지워야 연결이 끊긴다).
  const leftovers: number[] = [];
  for (const scope of ['ABOUT', 'PROJECT']) {
    const listed = await api.get(`${API_ADMIN_TECH_STACKS}?scope=${scope}`);
    if (!listed.ok()) continue;
    const items = (await listed.json()) as Array<{ id: number; name: string }>;
    leftovers.push(...items.filter((item) => item.name.startsWith('Fs ')).map((item) => item.id));
  }
  for (const id of new Set([...techIds, ...leftovers])) {
    await api.delete(`${API_ADMIN_TECH_STACKS}/${id}`, { headers: CSRF_HEADERS });
  }
  await api.patch(API_ADMIN_SITE_SETTINGS, { headers: CSRF_HEADERS, data: ALL_HOME_OFF });
  await runBackendJobs(request);
});

async function createJson(api: APIRequestContext, url: string, body: object) {
  const response = await api.post(url, { headers: CSRF_HEADERS, data: body });
  expect(response.ok(), `${url} 생성 응답 ${response.status()}`).toBe(true);
  return (await response.json()) as { id: number };
}

test('About 전용 기술은 /about에만, 프로젝트 전용 기술은 /projects 필터 칩에만 나온다', async ({
  page,
  request,
  context,
}) => {
  const api = context.request;
  const saved = await api.put(API_ADMIN_PROFILE, { headers: CSRF_HEADERS, data: PROFILE });
  expect(saved.ok(), `프로필 저장 ${saved.status()}`).toBe(true);
  const about = await createJson(api, API_ADMIN_TECH_STACKS, {
    ...ABOUT_ONLY,
    scope: 'ABOUT',
    showOnHome: false,
  });
  const projectTech = await createJson(api, API_ADMIN_TECH_STACKS, {
    ...PROJECT_ONLY,
    scope: 'PROJECT',
  });
  techIds.push(about.id, projectTech.id);
  projectId = (
    await createJson(api, API_ADMIN_PROJECTS, {
      ...PROJECT,
      summary: '더미 한 줄 요약',
      thumbnailUrl: '/uploads/dummy-thumbnail.png',
      isPublished: true,
      techStackIds: [projectTech.id],
    })
  ).id;
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);

  const aboutLogos = page.getByRole('list', { name: '기술 스택' });
  await expect
    .poll(
      async () => {
        await page.goto('/about');
        return aboutLogos.getByRole('img', { name: ABOUT_ONLY.name }).isVisible();
      },
      { timeout: REFLECT_TIMEOUT_MS, intervals: POLL_INTERVALS_MS, message: '/about에 About 기술' },
    )
    .toBe(true);
  await expect(aboutLogos.getByRole('img', { name: PROJECT_ONLY.name })).toHaveCount(0);
  await expect(page.getByText(PROJECT_ONLY.name)).toHaveCount(0);

  const chips = page.getByRole('navigation', { name: '기술 스택' });
  await expect
    .poll(
      async () => {
        await page.goto('/projects');
        return chips.getByText(PROJECT_ONLY.name, { exact: true }).isVisible();
      },
      {
        timeout: REFLECT_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
        message: '필터 칩에 프로젝트 기술',
      },
    )
    .toBe(true);
  await expect(chips.getByText(ABOUT_ONLY.name)).toHaveCount(0);
});

/** 관리자 화면에서 새 기술을 입력해 저장한다(로고 검색 결과는 고르지 않고 키만 넣는다). */
async function addViaScreen(page: Page, tech: { name: string; iconKey: string }) {
  await page.getByRole('button', { name: '새 기술' }).click();
  const dialog = page.getByRole('dialog', { name: '새 기술' });
  await dialog.getByRole('textbox', { name: '이름' }).fill(tech.name);
  await dialog.getByLabel('아이콘 키').fill(tech.iconKey);
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
  await expect(page.getByRole('table').getByText(tech.name, { exact: true })).toBeVisible();
}

async function listedByScope(api: APIRequestContext, scope: 'ABOUT' | 'PROJECT') {
  const response = await api.get(`${API_ADMIN_TECH_STACKS}?scope=${scope}`);
  expect(response.ok(), `${scope} 목록 ${response.status()}`).toBe(true);
  return (await response.json()) as Array<{ id: number; name: string; showOnHome: boolean }>;
}

test('관리자 두 화면에서 만든 기술이 각각 맞는 공개 화면에만 나온다(About 화면 → /about·Home, 프로젝트 화면 → /projects 필터)', async ({
  page,
  request,
  context,
}) => {
  const api = context.request;
  const saved = await api.put(API_ADMIN_PROFILE, { headers: CSRF_HEADERS, data: PROFILE });
  expect(saved.ok(), `프로필 저장 ${saved.status()}`).toBe(true);
  const settings = await api.patch(API_ADMIN_SITE_SETTINGS, {
    headers: CSRF_HEADERS,
    data: ONLY_HOME_TECH_ON,
  });
  expect(settings.ok(), `Home 기술 로고 섹션 켜기 ${settings.status()}`).toBe(true);
  await page.setViewportSize(DESKTOP);

  // 프로젝트 화면에서 만든 기술은 프로젝트 화면 목록에만 있고 About 화면 목록에는 없다.
  await page.goto('/admin/tech-stacks/project');
  await expect(page.getByRole('heading', { level: 1, name: '프로젝트 기술스택' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await addViaScreen(page, SCREEN_PROJECT);
  // About 화면에서 만든 기술은 About 화면 목록에만 있다.
  await page.goto('/admin/tech-stacks/about');
  await expect(page.getByRole('heading', { level: 1, name: 'About 기술스택' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(page.getByText(SCREEN_PROJECT.name, { exact: true })).toHaveCount(0);
  await addViaScreen(page, SCREEN_ABOUT);
  await page.goto('/admin/tech-stacks/project');
  await expect(
    page.getByRole('table').getByText(SCREEN_PROJECT.name, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(SCREEN_ABOUT.name, { exact: true })).toHaveCount(0);

  // 서버에도 scope별로 나뉘어 저장돼 있다. 프로젝트용 기술은 Home 노출이 항상 false다.
  const aboutRows = await listedByScope(api, 'ABOUT');
  const projectRows = await listedByScope(api, 'PROJECT');
  expect(aboutRows.map((item) => item.name)).toContain(SCREEN_ABOUT.name);
  expect(aboutRows.map((item) => item.name)).not.toContain(SCREEN_PROJECT.name);
  expect(projectRows.map((item) => item.name)).toContain(SCREEN_PROJECT.name);
  expect(projectRows.map((item) => item.name)).not.toContain(SCREEN_ABOUT.name);
  expect(projectRows.find((item) => item.name === SCREEN_PROJECT.name)?.showOnHome).toBe(false);
  const projectTech = projectRows.find((item) => item.name === SCREEN_PROJECT.name)!;
  techIds.push(projectTech.id, aboutRows.find((item) => item.name === SCREEN_ABOUT.name)!.id);
  projectId = (
    await createJson(api, API_ADMIN_PROJECTS, {
      ...SCREEN_PROJECT_TITLE,
      summary: '더미 한 줄 요약',
      thumbnailUrl: '/uploads/dummy-thumbnail.png',
      isPublished: true,
      techStackIds: [projectTech.id],
    })
  ).id;
  await runBackendJobs(request);

  const aboutLogos = page.getByRole('list', { name: '기술 스택' });
  await expect
    .poll(
      async () => {
        await page.goto('/about');
        return aboutLogos.getByRole('img', { name: SCREEN_ABOUT.name }).isVisible();
      },
      { timeout: REFLECT_TIMEOUT_MS, intervals: POLL_INTERVALS_MS, message: '/about에 About 기술' },
    )
    .toBe(true);
  await expect(page.getByText(SCREEN_PROJECT.name)).toHaveCount(0);
  await expect
    .poll(
      async () => {
        await page.goto('/');
        return aboutLogos.getByRole('img', { name: SCREEN_ABOUT.name }).isVisible();
      },
      { timeout: REFLECT_TIMEOUT_MS, intervals: POLL_INTERVALS_MS, message: 'Home에 About 기술' },
    )
    .toBe(true);
  await expect(page.getByText(SCREEN_PROJECT.name)).toHaveCount(0);

  const chips = page.getByRole('navigation', { name: '기술 스택' });
  await expect
    .poll(
      async () => {
        await page.goto('/projects');
        return chips.getByText(SCREEN_PROJECT.name, { exact: true }).isVisible();
      },
      {
        timeout: REFLECT_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
        message: '필터 칩에 프로젝트 기술',
      },
    )
    .toBe(true);
  await expect(chips.getByText(SCREEN_ABOUT.name)).toHaveCount(0);
});
