import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M4-11 규약 5: 포트폴리오 통합 시나리오 1개(빈 DB → 관리자 화면 입력 → Home 섹션 켜기 → 공개 화면 전부 확인).
// 화면별 세부(검사 규칙·순서 바꾸기·삭제·거부 조건)는 admin-profile·admin-experiences·admin-tech-stacks·admin-projects·admin-home-sections·about·
// home-portfolio·projects-list·project-detail 스펙이 이미 확인하므로 반복하지 않는다. 이 시나리오는 "여러 화면을 한 번에 잇는" 것만 본다.
// 모든 입력은 API가 아니라 관리자 화면(UI)으로 한다: 프로필 → About 기술스택 → 경력 → 프로젝트 기술스택 → 프로젝트(공개·Featured) → 메뉴 설정의 Home 섹션 3개.
// 값은 모두 명백한 더미(접두어 Fs)다. 콘텐츠·설정은 백엔드 전역 상태이므로 serial로 돌리고, 어떤 결과로 끝나든 afterEach에서 만든 것을 지우고
// 스위치를 끈 뒤 캐시 갱신까지 처리한다(다른 풀스택 스펙에 남지 않게 한다).
// 가정 1: reset은 프론트 데이터 캐시(tag profile 등)를 비우지 않는다(about.spec.ts 가정 1). 앞선 스펙이 만든 프로필이 캐시에 남아 있을 수 있어,
//   "입력 전 /about이 404"를 순서에 기대지 않으려고 reset 뒤 관리자 API "전체 캐시 갱신"(POST /api/admin/revalidate/all)을 처리해 캐시를 비운다.
// 가정 2: 저장은 해당 태그를 무효화하고 runBackendJobs 뒤 몇 초 안에 공개 화면에 반영된다(폴링).

test.describe.configure({ mode: 'serial' });

const API_ADMIN_REVALIDATE_ALL = '/api/admin/revalidate/all';
const API_ADMIN_SITE_SETTINGS = '/api/admin/site-settings';
const API_ADMIN_EXPERIENCES = '/api/admin/experiences';
const API_ADMIN_TECH_STACKS = '/api/admin/tech-stacks';
const API_ADMIN_PROJECTS = '/api/admin/projects';
const OK = 200;
const NOT_FOUND = 404;
const FLOW_TIMEOUT_MS = 15_000;
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const DUMMY_THUMBNAIL = '/uploads/dummy-thumbnail.png';
const EN_DASH = '\u2013';
const ALL_OFF = { showHomeProfile: false, showHomeTechStacks: false, showHomeProjects: false };

const PROFILE = {
  name: 'Fs Kim',
  title: 'Fs Backend Developer',
  headline: 'Fs **headline** 첫 줄\nFs 둘째 줄',
  intro: 'Fs 소개문',
  bio: 'Fs 작성자 소개',
  email: 'fs-flow@example.com',
};
const ABOUT_TECH_WITH_LOGO = { name: 'Fs Rust', iconKey: 'rust', resultTitle: 'Rust' };
const ABOUT_TECH_NO_LOGO = { name: 'Fs Java', iconKey: 'java' };
const EXPERIENCE = {
  company: 'Fs Alpha Labs',
  role: 'Fs Senior Developer',
  startedOn: '2024-03-01',
  endedOn: '2025-08-31',
  description: 'Fs 알파 첫 줄\nFs 알파 둘째 줄',
};
const PROJECT_TECH = { name: 'Fs Project Tech', iconKey: 'typescript', resultTitle: 'TypeScript' };
const PROJECT = {
  title: 'Fs 통합 프로젝트',
  slug: 'fs-flow-project',
  summary: 'Fs 통합 요약',
  body: 'Fs 통합 본문 첫 줄',
};
const SECTION_SWITCHES = [
  { name: '프로필 소개 표시', shown: '프로필 소개를 Home에 표시합니다.' },
  { name: '기술 로고 표시', shown: '기술 로고를 Home에 표시합니다.' },
  { name: '대표 프로젝트 표시', shown: '대표 프로젝트를 Home에 표시합니다.' },
] as const;

test.beforeEach(async ({ request, context, page }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
  await page.setViewportSize(DESKTOP);
});

interface Named {
  id: number;
  name?: string;
  title?: string;
  company?: string;
}

/** 접두어 Fs인 것만 지운다(화면에서 만든 것 포함). */
async function deleteDummies(api: APIRequestContext, listPath: string, deletePath: string) {
  const listed = await api.get(listPath);
  if (!listed.ok()) return;
  for (const item of (await listed.json()) as Named[]) {
    if (!(item.name ?? item.title ?? item.company ?? '').startsWith('Fs ')) continue;
    await api.delete(`${deletePath}/${item.id}`, { headers: CSRF_HEADERS });
  }
}

test.afterEach(async ({ request, context }) => {
  const api = context.request;
  // 프로젝트를 먼저 지워야 기술스택 연결이 끊긴다.
  await deleteDummies(api, API_ADMIN_PROJECTS, API_ADMIN_PROJECTS);
  await deleteDummies(api, API_ADMIN_EXPERIENCES, API_ADMIN_EXPERIENCES);
  await deleteDummies(api, `${API_ADMIN_TECH_STACKS}?scope=PROJECT`, API_ADMIN_TECH_STACKS);
  await deleteDummies(api, `${API_ADMIN_TECH_STACKS}?scope=ABOUT`, API_ADMIN_TECH_STACKS);
  const settings = await api.patch(API_ADMIN_SITE_SETTINGS, {
    headers: CSRF_HEADERS,
    data: ALL_OFF,
  });
  expect(settings.status(), 'Home 섹션 되돌리기').toBe(OK);
  await runBackendJobs(request);
});

// ---- 관리자 화면 입력 ----

const polite = (page: Page, text: string) =>
  page.locator('main [aria-live="polite"]').filter({ hasText: text });
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const table = (page: Page) => page.getByRole('table');
const rowOf = (page: Page, name: string) =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByText(name, { exact: true }) });

async function openAdmin(page: Page, path: string, heading: string) {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: heading, exact: true })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
}

async function inputProfile(page: Page) {
  await openAdmin(page, '/admin/profile', '프로필');
  await field(page, '이름').fill(PROFILE.name);
  await field(page, '직함').fill(PROFILE.title);
  await field(page, 'Hero 헤드라인').fill(PROFILE.headline);
  await field(page, '소개문').fill(PROFILE.intro);
  await field(page, 'Bio').fill(PROFILE.bio);
  await field(page, '이메일').fill(PROFILE.email);
  await page.getByRole('button', { name: /^저장( 중…)?$/ }).click();
  await expect(polite(page, '프로필을 저장했습니다.')).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
}

/** 기술스택 화면(About·프로젝트 공통)에서 새 기술 하나를 입력한다. 로고가 있으면 검색 결과에서 골라 키를 채운다. */
async function inputTech(
  page: Page,
  tech: { name: string; iconKey: string; resultTitle?: string },
) {
  await page.getByRole('button', { name: '새 기술' }).click();
  const dialog = page.getByRole('dialog', { name: '새 기술' });
  await dialog.getByRole('textbox', { name: '이름' }).fill(tech.name);
  const icon = dialog.getByLabel('아이콘 키');
  await icon.fill(tech.iconKey);
  if (tech.resultTitle) {
    await dialog
      .getByRole('group', { name: '로고 검색 결과' })
      .getByRole('button', { name: `${tech.resultTitle} 로고 선택`, exact: true })
      .click();
  }
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
  await expect(rowOf(page, tech.name)).toBeVisible();
}

async function inputExperience(page: Page) {
  await openAdmin(page, '/admin/experiences', '경력');
  await page.getByRole('button', { name: '새 경력' }).click();
  const dialog = page.getByRole('dialog', { name: '새 경력' });
  await dialog.getByRole('textbox', { name: '회사', exact: true }).fill(EXPERIENCE.company);
  await dialog.getByRole('textbox', { name: '직함', exact: true }).fill(EXPERIENCE.role);
  await dialog.getByLabel('시작일', { exact: true }).fill(EXPERIENCE.startedOn);
  await dialog.getByLabel('종료일', { exact: true }).fill(EXPERIENCE.endedOn);
  await dialog.getByRole('textbox', { name: '설명', exact: true }).fill(EXPERIENCE.description);
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
  await expect(table(page).getByText(EXPERIENCE.company, { exact: true }).first()).toBeVisible();
}

async function inputProject(page: Page) {
  await page.goto('/admin/projects/new');
  const source = page.locator('.cm-content');
  await expect(source).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  const fieldByLabel = (name: string) => page.getByLabel(name, { exact: true });
  await fieldByLabel('제목').fill(PROJECT.title);
  await fieldByLabel('한 줄 요약').fill(PROJECT.summary);
  await fieldByLabel('주소').fill(PROJECT.slug);
  await fieldByLabel('썸네일 URL').fill(DUMMY_THUMBNAIL);
  await fieldByLabel('시작일').fill('2025-03-01');
  await page.getByRole('checkbox', { name: '공개', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Featured', exact: true }).check();
  await page.getByRole('checkbox', { name: PROJECT_TECH.name, exact: true }).check();
  await source.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(PROJECT.body);
  await expect(source).toContainText(PROJECT.body);
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(polite(page, '프로젝트를 추가했습니다.')).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
}

async function turnOnHomeSections(page: Page) {
  await openAdmin(page, '/admin/settings/menus', '메뉴 설정');
  const group = page.getByRole('group', { name: 'Home 포트폴리오 섹션' });
  await expect(group.getByRole('switch')).toHaveCount(SECTION_SWITCHES.length, {
    timeout: FLOW_TIMEOUT_MS,
  });
  for (const section of SECTION_SWITCHES) {
    const toggle = page.getByRole('switch', { name: section.name, exact: true });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true', { timeout: FLOW_TIMEOUT_MS });
    await expect(
      page.locator('[aria-live="polite"]').filter({ hasText: section.shown }),
    ).toBeVisible();
    await expect(toggle).toBeEnabled();
  }
}

// ---- 공개 화면 확인 ----

/** 캐시 갱신이 늦을 수 있어 공개 화면을 다시 열며 조건이 맞을 때까지 기다린다. */
type Reflected = [path: string, check: () => Promise<boolean>, message: string];

async function expectReflected(page: Page, ...[path, check, message]: Reflected) {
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

async function expectStatus(page: Page, path: string, status: number) {
  await expect
    .poll(async () => (await page.goto(path))?.status(), {
      timeout: REFLECT_TIMEOUT_MS,
      intervals: POLL_INTERVALS_MS,
      message: `${path} 응답이 ${status}`,
    })
    .toBe(status);
}

const techList = (page: Page) => page.getByRole('list', { name: '기술 스택' });
const techHeading = (page: Page) =>
  page.getByRole('heading', { level: 2, name: 'Experience with' });
const projectsHeading = (page: Page) => page.getByRole('heading', { level: 2, name: 'Projects' });
const heroHeading = (page: Page) => page.getByRole('heading', { level: 1, name: /headline/ });
const footer = (page: Page) => page.getByRole('contentinfo');
const projectCards = (page: Page) => page.locator('ul[aria-label="프로젝트"]');

async function expectFooterProfile(page: Page) {
  await expect(footer(page).getByRole('link', { name: PROFILE.email })).toHaveAttribute(
    'href',
    `mailto:${PROFILE.email}`,
  );
  await expect(footer(page).getByText(PROFILE.intro, { exact: true })).toBeVisible();
}

test('M4 포트폴리오: 빈 DB에서 관리자 화면으로 입력하고 Home 섹션 3개를 켜면 Home·/projects·상세·/about·Footer에 모두 보인다', async ({
  page,
  request,
  context,
}) => {
  // 입력 전: 앞선 스펙의 프론트 캐시를 비우고(가정 1) 아무것도 없는 상태를 확인한다.
  const revalidate = await context.request.post(API_ADMIN_REVALIDATE_ALL, {
    headers: CSRF_HEADERS,
  });
  expect(revalidate.ok(), `전체 캐시 갱신 ${revalidate.status()}`).toBe(true);
  await runBackendJobs(request);
  await expectStatus(page, '/about', NOT_FOUND);
  await expectStatus(page, `/projects/${PROJECT.slug}`, NOT_FOUND);
  await expectReflected(
    page,
    '/',
    async () =>
      (await techHeading(page).count()) === 0 &&
      (await projectsHeading(page).count()) === 0 &&
      (await heroHeading(page).count()) === 0,
    '입력 전 Home에는 포트폴리오 섹션이 없다',
  );
  await expect(page.getByRole('heading', { level: 2, name: 'Latest Post' })).toBeVisible();
  await expectReflected(
    page,
    '/projects',
    async () => (await projectCards(page).count()) === 0,
    '입력 전 /projects에는 카드가 없다',
  );

  // 관리자 화면 입력 (순서: 프로필 → About 기술스택 → 경력 → 프로젝트 기술스택 → 프로젝트 → Home 섹션)
  await inputProfile(page);
  await openAdmin(page, '/admin/tech-stacks/about', 'About 기술스택');
  await inputTech(page, ABOUT_TECH_WITH_LOGO);
  await inputTech(page, ABOUT_TECH_NO_LOGO);
  await inputExperience(page);
  await openAdmin(page, '/admin/tech-stacks/project', '프로젝트 기술스택');
  await inputTech(page, PROJECT_TECH);
  await inputProject(page);
  await turnOnHomeSections(page);
  await runBackendJobs(request);

  // Home: Hero → 기술 로고 → 대표 프로젝트, 그 뒤 Latest Post
  await expectReflected(
    page,
    '/',
    async () => heroHeading(page).isVisible(),
    'Home에 Hero가 나온다',
  );
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(heroHeading(page).locator('.text-gradient-primary')).toHaveText('headline');
  await expect(techHeading(page)).toBeVisible();
  await expect(
    techList(page).getByRole('img', { name: ABOUT_TECH_WITH_LOGO.name, exact: true }),
  ).toBeVisible();
  await expect(techList(page).getByText(ABOUT_TECH_NO_LOGO.name, { exact: true })).toBeVisible();
  await expect(projectsHeading(page)).toBeVisible();
  const homeCard = page.locator('#projects').getByRole('link', { name: new RegExp(PROJECT.title) });
  await expect(homeCard).toBeVisible();
  await expect(page.locator('#projects')).toContainText(PROJECT.summary);
  await expect(page.getByRole('heading', { level: 2, name: 'Latest Post' })).toBeVisible();
  await expectFooterProfile(page);

  // /projects 목록과 상세
  await expectReflected(
    page,
    '/projects',
    async () => (await projectCards(page).getByText(PROJECT.title, { exact: true }).count()) > 0,
    '/projects에 프로젝트 카드가 보인다',
  );
  const card = projectCards(page).getByRole('listitem').filter({ hasText: PROJECT.title }).first();
  await expect(card).toContainText(PROJECT.summary);
  await expect(card).toContainText(PROJECT_TECH.name);
  await expectStatus(page, `/projects/${PROJECT.slug}`, OK);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(PROJECT.title);
  await expect(page.getByTestId('project-body')).toContainText(PROJECT.body);
  await expect(page.getByTestId('project-info')).toContainText(PROJECT_TECH.name);

  // /about: 작성자 소개·기술 로고·경력·연락처, 그리고 Footer
  await expectStatus(page, '/about', OK);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(PROFILE.name);
  await expect(page.getByTestId('author-info')).toContainText(PROFILE.title);
  await expect(page.getByTestId('author-info').locator('p')).toHaveText(PROFILE.bio);
  await expect(
    techList(page).getByRole('img', { name: ABOUT_TECH_WITH_LOGO.name, exact: true }),
  ).toBeVisible();
  await expect(techList(page).getByText(ABOUT_TECH_NO_LOGO.name, { exact: true })).toBeVisible();
  const experience = page.getByRole('list', { name: '경력' }).getByRole('listitem');
  await expect(experience).toHaveCount(1);
  await expect(experience.locator('h3')).toHaveText(`${EXPERIENCE.role} at ${EXPERIENCE.company}`);
  await expect(experience).toContainText(`2024.03 ${EN_DASH} 2025.08`);
  expect(await experience.locator('p').innerText()).toBe(EXPERIENCE.description);
  await expect(page.locator('#contact')).toContainText(PROFILE.email);
  await expectFooterProfile(page);
});
