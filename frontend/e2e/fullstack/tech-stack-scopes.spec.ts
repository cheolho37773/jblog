import { expect, test, type APIRequestContext } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M4-09b ③: 기술스택 두 목록의 내용이 다를 때 화면이 각자의 목록을 읽는지 진짜 백엔드·PostgreSQL로 확인한다.
// About 전용 기술은 /about 로고 줄에만, 프로젝트 전용 기술은 /projects 필터 칩에만 나온다(값은 모두 더미).
// 콘텐츠는 백엔드 전역 상태이므로 serial로 돌리고, 어떤 결과로 끝나든 afterEach에서 만든 것을 지우고 캐시 갱신까지 처리한다.

test.describe.configure({ mode: 'serial' });

const API_ADMIN_PROFILE = '/api/admin/profile';
const API_ADMIN_TECH_STACKS = '/api/admin/tech-stacks';
const API_ADMIN_PROJECTS = '/api/admin/projects';
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };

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
  for (const id of techIds) {
    await api.delete(`${API_ADMIN_TECH_STACKS}/${id}`, { headers: CSRF_HEADERS });
  }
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
