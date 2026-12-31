import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M4-06a ① 선작성: `/projects` 목록을 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다.
// 관리자 API로 기술스택·프로젝트를 만들고(값은 모두 명백한 더미), 공개 프로젝트는 목록에 나오고 기술 필터가 맞게 걸리며,
// 비공개로 바꾸면 사라진다. 콘텐츠는 백엔드 전역 상태이므로 serial로 돌리고, 어떤 결과로 끝나든 afterEach에서
// 만든 프로젝트·기술스택을 지우고 캐시 갱신까지 처리한다(다른 풀스택 스펙에 캐시가 남지 않게 한다. home-portfolio.spec.ts와 같은 방식).
// 가정: 관리자 기술스택 생성 응답에 slug가 있다(AdminTechStackDto). 없으면 이름에서 만든 값(소문자·하이픈)을 쓴다.
// 가정: 공개 페이지 캐시는 태그 projects·tech-stacks가 무효화되고, runBackendJobs 뒤 몇 초 안에 반영된다(폴링으로 기다린다).

test.describe.configure({ mode: 'serial' });

const API_ADMIN_TECH_STACKS = '/api/admin/tech-stacks';
const API_ADMIN_PROJECTS = '/api/admin/projects';
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const NOT_FOUND_STATUS = 404;

// 기술 4개. 프로젝트 B는 앞의 셋 뒤 네 번째로 TECH_D를 쓰므로 카드에는 안 나온다(필터로는 찾아진다). TECH_E는 아무도 안 쓴다.
const TECH_A = { name: 'Fs Alpha', iconKey: 'typescript' };
const TECH_B = { name: 'Fs Beta', iconKey: 'nestjs' };
const TECH_C = { name: 'Fs Gamma', iconKey: 'postgresql' };
const TECH_D = { name: 'Fs Delta', iconKey: 'docker' };
const TECH_E = { name: 'Fs Epsilon', iconKey: 'redis' };

const PROJECT_A = { title: 'Fs 프로젝트 하나', slug: 'fs-project-a' };
const PROJECT_B = { title: 'Fs 프로젝트 둘', slug: 'fs-project-b' };
const PROJECT_DRAFT = { title: 'Fs 비공개 프로젝트', slug: 'fs-project-draft' };

interface Created {
  projectIds: number[];
  techIds: number[];
}
let created: Created;
let tech: Record<'a' | 'b' | 'c' | 'd' | 'e', { id: number; slug: string }>;
let projectIds: { a: number; b: number; draft: number };

test.beforeEach(async ({ request, context }) => {
  created = { projectIds: [], techIds: [] };
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

// 어떤 결과로 끝나든: 만든 프로젝트·기술스택을 지우고 캐시 갱신 이벤트까지 처리한다.
test.afterEach(async ({ request, context }) => {
  const api = context.request;
  for (const id of created.projectIds) {
    await api.delete(`${API_ADMIN_PROJECTS}/${id}`, { headers: CSRF_HEADERS });
  }
  for (const id of created.techIds) {
    await api.delete(`${API_ADMIN_TECH_STACKS}/${id}`, { headers: CSRF_HEADERS });
  }
  await runBackendJobs(request);
});

async function createJson(
  api: APIRequestContext,
  url: string,
  body: object,
): Promise<{ id: number; slug?: string }> {
  const response = await api.post(url, { headers: CSRF_HEADERS, data: body });
  expect(response.ok(), `${url} 생성 응답 ${response.status()}`).toBe(true);
  return (await response.json()) as { id: number; slug?: string };
}

const slugOfName = (name: string) => name.toLowerCase().replace(/\s+/g, '-');

async function createTech(api: APIRequestContext, spec: { name: string; iconKey: string }) {
  const result = await createJson(api, API_ADMIN_TECH_STACKS, {
    ...spec,
    scope: 'PROJECT',
    showOnHome: false,
  });
  created.techIds.push(result.id);
  return { id: result.id, slug: result.slug ?? slugOfName(spec.name) };
}

async function createProject(
  api: APIRequestContext,
  spec: { title: string; slug: string },
  options: { isPublished: boolean; techStackIds: number[] },
) {
  const result = await createJson(api, API_ADMIN_PROJECTS, {
    ...spec,
    summary: '더미 한 줄 요약',
    role: 'Backend',
    startedOn: '2025-03-01',
    thumbnailUrl: '/uploads/dummy-thumbnail.png',
    isFeatured: false,
    ...options,
  });
  created.projectIds.push(result.id);
  return result.id;
}

/** 기술 5개와 프로젝트 3개(공개 둘, 비공개 하나)를 만든다. B는 TECH_D를 네 번째로 쓴다. */
async function seedProjects(api: APIRequestContext) {
  tech = {
    a: await createTech(api, TECH_A),
    b: await createTech(api, TECH_B),
    c: await createTech(api, TECH_C),
    d: await createTech(api, TECH_D),
    e: await createTech(api, TECH_E),
  };
  projectIds = {
    a: await createProject(api, PROJECT_A, {
      isPublished: true,
      techStackIds: [tech.a.id, tech.b.id],
    }),
    b: await createProject(api, PROJECT_B, {
      isPublished: true,
      techStackIds: [tech.b.id, tech.c.id, tech.a.id, tech.d.id],
    }),
    draft: await createProject(api, PROJECT_DRAFT, {
      isPublished: false,
      techStackIds: [tech.a.id],
    }),
  };
}

const grid = (page: Page) => page.locator('ul[aria-label="프로젝트"]');
const cardTitles = (page: Page) => grid(page).getByRole('heading', { level: 2 });
const techNav = (page: Page) => page.getByRole('navigation', { name: '기술 스택' });
const empty = (page: Page) => page.getByTestId('projects-empty');

/** 캐시 갱신이 늦을 수 있어 페이지를 다시 열며 카드 제목이 기대와 같아질 때까지 기다린다. */
async function expectTitles(
  page: Page,
  { path, titles, message }: { path: string; titles: string[]; message: string },
) {
  await expect
    .poll(
      async () => {
        await page.goto(path);
        return cardTitles(page).allTextContents();
      },
      { timeout: REFLECT_TIMEOUT_MS, intervals: POLL_INTERVALS_MS, message },
    )
    .toEqual(titles);
}

test('① 공개 프로젝트가 목록에 순서대로 나오고 비공개 프로젝트는 나오지 않는다', async ({
  page,
  request,
  context,
}) => {
  await seedProjects(context.request);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);

  await expectTitles(page, {
    path: '/projects',
    titles: [PROJECT_A.title, PROJECT_B.title],
    message: '공개 프로젝트 둘이 만든 순서로 나온다',
  });

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
  await expect(page.getByRole('link', { name: PROJECT_A.title })).toHaveAttribute(
    'href',
    `/projects/${PROJECT_A.slug}`,
  );
  await expect(page.getByText(PROJECT_DRAFT.title)).toHaveCount(0);
  await expect(empty(page)).toHaveCount(0);
});

test('② 카드에는 기술이 앞 3개만 나오고, 칩은 카드에 나온 기술만 기술 목록 순서로 나온다', async ({
  page,
  request,
  context,
}) => {
  await seedProjects(context.request);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expectTitles(page, {
    path: '/projects',
    titles: [PROJECT_A.title, PROJECT_B.title],
    message: '목록이 나온다',
  });

  const cardB = grid(page).locator('li').filter({ hasText: PROJECT_B.title });
  for (const name of [TECH_B.name, TECH_C.name, TECH_A.name]) {
    await expect(cardB.getByText(name, { exact: true })).toBeVisible();
  }
  await expect(cardB.getByText(TECH_D.name, { exact: true })).toHaveCount(0);

  await expect(techNav(page).getByRole('link')).toHaveText([
    'All',
    TECH_A.name,
    TECH_B.name,
    TECH_C.name,
  ]);
  await expect(techNav(page).getByText(TECH_E.name)).toHaveCount(0);
});

test('③ 기술 칩으로 필터되고, 비공개 프로젝트는 필터에도 나오지 않는다', async ({
  page,
  request,
  context,
}) => {
  await seedProjects(context.request);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expectTitles(page, {
    path: '/projects',
    titles: [PROJECT_A.title, PROJECT_B.title],
    message: '목록이 나온다',
  });

  // TECH_A는 프로젝트 A·B와 비공개 프로젝트가 쓴다
  await techNav(page).getByRole('link', { name: TECH_A.name }).click();
  await expect(page).toHaveURL(new RegExp(`/projects\\?tech=${tech.a.slug}$`));
  await expect(cardTitles(page)).toHaveText([PROJECT_A.title, PROJECT_B.title]);

  // TECH_C는 프로젝트 B만 쓴다
  await techNav(page).getByRole('link', { name: TECH_C.name }).click();
  await expect(page).toHaveURL(new RegExp(`/projects\\?tech=${tech.c.slug}$`));
  await expect(cardTitles(page)).toHaveText([PROJECT_B.title]);
  await expect(techNav(page).locator('[aria-current="page"]')).toHaveText(TECH_C.name);
});

test('④ 카드에 안 나오는 기술(네 번째로만 쓴 것)의 주소는 200이고 칩을 더해 선택 표시한다', async ({
  page,
  request,
  context,
}) => {
  await seedProjects(context.request);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);

  await expectTitles(page, {
    path: `/projects?tech=${tech.d.slug}`,
    titles: [PROJECT_B.title],
    message: '네 번째 기술로도 프로젝트가 찾아진다',
  });

  await expect(techNav(page).getByRole('link')).toHaveText([
    'All',
    TECH_A.name,
    TECH_B.name,
    TECH_C.name,
    TECH_D.name,
  ]);
  await expect(techNav(page).locator('[aria-current="page"]')).toHaveText(TECH_D.name);
});

test('⑤ 없는 기술 slug는 404이고, 등록만 되고 안 쓰이는 기술은 200 빈 상태다', async ({
  page,
  request,
  context,
}) => {
  await seedProjects(context.request);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expectTitles(page, {
    path: '/projects',
    titles: [PROJECT_A.title, PROJECT_B.title],
    message: '목록이 나온다',
  });

  const missing = await page.goto('/projects?tech=fs-no-such-tech');
  expect(missing?.status()).toBe(NOT_FOUND_STATUS);

  await expect
    .poll(async () => (await page.goto(`/projects?tech=${tech.e.slug}`))?.status(), {
      timeout: REFLECT_TIMEOUT_MS,
      intervals: POLL_INTERVALS_MS,
      message: '새 기술이 기술 목록에 반영된다',
    })
    .toBe(200);
  await expect(empty(page)).toContainText('아직 프로젝트가 없습니다');
  await expect(grid(page)).toHaveCount(0);
  await expect(techNav(page).locator('[aria-current="page"]')).toHaveText(TECH_E.name);
});

test('⑥ 비공개로 바꾸면 목록과 필터에서 사라지고, 다시 공개하면 돌아온다', async ({
  page,
  request,
  context,
}) => {
  await seedProjects(context.request);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expectTitles(page, {
    path: '/projects',
    titles: [PROJECT_A.title, PROJECT_B.title],
    message: '목록이 나온다',
  });

  const hide = await context.request.patch(`${API_ADMIN_PROJECTS}/${projectIds.a}`, {
    headers: CSRF_HEADERS,
    data: { isPublished: false },
  });
  expect(hide.ok(), `비공개 전환 ${hide.status()}`).toBe(true);
  await runBackendJobs(request);

  await expectTitles(page, {
    path: '/projects',
    titles: [PROJECT_B.title],
    message: '비공개로 바꾼 프로젝트가 사라진다',
  });
  await expectTitles(page, {
    path: `/projects?tech=${tech.a.slug}`,
    titles: [PROJECT_B.title],
    message: '필터 목록에서도 사라진다',
  });

  const show = await context.request.patch(`${API_ADMIN_PROJECTS}/${projectIds.a}`, {
    headers: CSRF_HEADERS,
    data: { isPublished: true },
  });
  expect(show.ok(), `다시 공개 ${show.status()}`).toBe(true);
  await runBackendJobs(request);

  await expectTitles(page, {
    path: '/projects',
    titles: [PROJECT_A.title, PROJECT_B.title],
    message: '다시 공개한 프로젝트가 돌아온다',
  });
});

test('⑦ 공개 프로젝트를 모두 비공개로 바꾸면 빈 상태가 나오고 칩 줄은 없다', async ({
  page,
  request,
  context,
}) => {
  await seedProjects(context.request);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expectTitles(page, {
    path: '/projects',
    titles: [PROJECT_A.title, PROJECT_B.title],
    message: '목록이 나온다',
  });

  for (const id of [projectIds.a, projectIds.b]) {
    const response = await context.request.patch(`${API_ADMIN_PROJECTS}/${id}`, {
      headers: CSRF_HEADERS,
      data: { isPublished: false },
    });
    expect(response.ok(), `비공개 전환 ${response.status()}`).toBe(true);
  }
  await runBackendJobs(request);

  await expectTitles(page, {
    path: '/projects',
    titles: [],
    message: '공개 프로젝트가 없으면 목록이 비어 있다',
  });
  await expect(empty(page)).toBeVisible();
  await expect(empty(page)).toContainText('아직 프로젝트가 없습니다');
  await expect(empty(page).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
  await expect(techNav(page)).toHaveCount(0);
});
