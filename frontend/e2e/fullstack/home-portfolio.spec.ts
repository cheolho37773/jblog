import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M4-05c ① 선작성: Home 포트폴리오 섹션을 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다.
// 관리자 API로 프로필·기술스택·공개 Featured 프로젝트를 만들고(값은 모두 명백한 더미), 스위치를 켜면 Home에 섹션이 나오고 끄면 사라진다.
// 설정·콘텐츠는 백엔드 전역 상태이므로 serial로 돌리고, 어떤 결과로 끝나든 afterEach에서 만든 프로젝트·기술스택을 지우고
// 스위치를 모두 끈 뒤 캐시 갱신까지 처리한다(다른 풀스택 스펙에 캐시가 남지 않게 한다. admin-home-sections.spec.ts와 같은 방식).
// 가정: 프로필은 삭제 API가 없어 남지만 스위치가 꺼지면 조회하지 않는다. 그래서 "켰는데 프로필이 없음"(404)은 reset이 캐시를 비우지 않아
// 풀스택에서 안정적으로 만들 수 없고, 단위 테스트(load-home-portfolio.spec.ts)가 맡는다.

test.describe.configure({ mode: 'serial' });

const API_ADMIN_SITE_SETTINGS = '/api/admin/site-settings';
const API_ADMIN_PROFILE = '/api/admin/profile';
const API_ADMIN_TECH_STACKS = '/api/admin/tech-stacks';
const API_ADMIN_PROJECTS = '/api/admin/projects';
const OK = 200;
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 375, height: 800 };
const HERO_TOP_GAP = 96;
const FIRST_BLOCK_TOP_GAP = 24;
const TOLERANCE = 0.5;

type SectionKey = 'showHomeProfile' | 'showHomeTechStacks' | 'showHomeProjects';
type Flags = Record<SectionKey, boolean>;

const ALL_OFF: Flags = {
  showHomeProfile: false,
  showHomeTechStacks: false,
  showHomeProjects: false,
};
const ALL_ON: Flags = { showHomeProfile: true, showHomeTechStacks: true, showHomeProjects: true };

const DUMMY_PROFILE = {
  name: 'Dummy Kim',
  title: 'Dummy Developer',
  headline: 'Dummy **headline**\nsecond line',
  intro: '더미 소개문 첫 줄\n더미 소개문 둘째 줄',
  bio: 'dummy bio',
  email: 'dummy@example.com',
  avatarUrl: null,
  resumeUrl: 'https://example.com/dummy-resume.pdf',
  socialLinks: [],
};
const KNOWN_TECH = { name: 'TypeScript', iconKey: 'typescript' };
const UNKNOWN_TECH = { name: 'Dummy Tool', iconKey: 'dummyunknownicon' };
const PROJECT_TITLE = 'Dummy Project';
const PROJECT_SLUG = 'dummy-project';

interface Created {
  projectId: number | null;
  techIds: number[];
}
let created: Created;

test.beforeEach(async ({ request, context }) => {
  created = { projectId: null, techIds: [] };
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

// 어떤 결과로 끝나든: 만든 프로젝트·기술스택을 지우고 스위치를 모두 끈 뒤 캐시 갱신 이벤트까지 처리한다.
test.afterEach(async ({ request, context }) => {
  const api = context.request;
  if (created.projectId !== null) {
    await api.delete(`${API_ADMIN_PROJECTS}/${created.projectId}`, { headers: CSRF_HEADERS });
  }
  for (const id of created.techIds) {
    await api.delete(`${API_ADMIN_TECH_STACKS}/${id}`, { headers: CSRF_HEADERS });
  }
  const response = await api.patch(API_ADMIN_SITE_SETTINGS, {
    headers: CSRF_HEADERS,
    data: ALL_OFF,
  });
  expect(response.status(), 'Home 섹션 되돌리기').toBe(OK);
  await runBackendJobs(request);
});

async function createJson(
  api: APIRequestContext,
  url: string,
  body: object,
): Promise<{ id: number }> {
  const response = await api.post(url, { headers: CSRF_HEADERS, data: body });
  expect(response.ok(), `${url} 생성 응답 ${response.status()}`).toBe(true);
  return (await response.json()) as { id: number };
}

/** 프로필·기술스택 둘(알려진 아이콘·모르는 아이콘)·공개 Featured 프로젝트 하나를 만든다. */
async function seedPortfolio(api: APIRequestContext) {
  const profile = await api.put(API_ADMIN_PROFILE, { headers: CSRF_HEADERS, data: DUMMY_PROFILE });
  expect(profile.ok(), `프로필 저장 ${profile.status()}`).toBe(true);
  const known = await createJson(api, API_ADMIN_TECH_STACKS, { ...KNOWN_TECH, showOnHome: true });
  const unknown = await createJson(api, API_ADMIN_TECH_STACKS, {
    ...UNKNOWN_TECH,
    showOnHome: true,
  });
  // M4-09b: 프로젝트에 연결하는 기술은 프로젝트 목록(PROJECT)의 것이다. Home 로고 줄은 About 목록(위 둘)을 쓴다.
  const linked = await createJson(api, API_ADMIN_TECH_STACKS, {
    ...KNOWN_TECH,
    scope: 'PROJECT',
    showOnHome: false,
  });
  created.techIds.push(known.id, unknown.id, linked.id);
  const project = await createJson(api, API_ADMIN_PROJECTS, {
    title: PROJECT_TITLE,
    slug: PROJECT_SLUG,
    summary: '더미 한 줄 요약',
    role: 'Backend',
    startedOn: '2025-03-01',
    thumbnailUrl: '/uploads/dummy-thumbnail.png',
    isPublished: true,
    isFeatured: true,
    techStackIds: [linked.id],
  });
  created.projectId = project.id;
}

async function setFlags(api: APIRequestContext, request: APIRequestContext, flags: Partial<Flags>) {
  const response = await api.patch(API_ADMIN_SITE_SETTINGS, { headers: CSRF_HEADERS, data: flags });
  expect(response.status(), 'Home 섹션 설정 변경').toBe(OK);
  await runBackendJobs(request);
}

const hero = (page: Page) => page.getByRole('heading', { level: 1, name: /Dummy/ });
const techHeading = (page: Page) =>
  page.getByRole('heading', { level: 2, name: 'Experience with' });
const projectsHeading = (page: Page) => page.getByRole('heading', { level: 2, name: 'Projects' });
const projectsCta = (page: Page) => page.getByRole('link', { name: '프로젝트 보기' });

/** 캐시 갱신이 늦을 수 있어 Home을 다시 열며 조건이 맞을 때까지 기다린다. */
async function expectHome(page: Page, check: () => Promise<boolean>, message: string) {
  await expect
    .poll(
      async () => {
        await page.goto('/');
        return check();
      },
      { timeout: REFLECT_TIMEOUT_MS, intervals: POLL_INTERVALS_MS, message },
    )
    .toBe(true);
}

const visible = (locator: ReturnType<Page['locator']>) => locator.isVisible();

test('① 처음(모두 꺼짐)에는 데이터가 있어도 Home에 포트폴리오 섹션이 없고 숨긴 h1 "jblog"만 있다', async ({
  page,
  request,
  context,
}) => {
  await seedPortfolio(context.request);
  await runBackendJobs(request);

  await page.setViewportSize(DESKTOP);
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1, name: 'jblog' })).toBeAttached();
  await expect(techHeading(page)).toHaveCount(0);
  await expect(projectsHeading(page)).toHaveCount(0);
  await expect(projectsCta(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: 'Latest Post' })).toBeVisible();
});

test('② 세 스위치를 켜면 Hero → 기술 로고 → 대표 프로젝트 → Latest Post 순서로 나오고 h1은 헤드라인 하나다', async ({
  page,
  request,
  context,
}) => {
  await seedPortfolio(context.request);
  await setFlags(context.request, request, ALL_ON);

  await page.setViewportSize(DESKTOP);
  await expectHome(page, () => visible(hero(page)), 'Home에 Hero가 나온다');

  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(hero(page)).toContainText('headline');
  await expect(hero(page).locator('.text-gradient-primary')).toHaveText('headline');
  await expect(page.getByRole('heading', { level: 1, name: 'jblog' })).toHaveCount(0);
  // Footer 소개 칸(M4-07b)도 같은 프로필 intro를 보이므로 본문(main)의 Hero 소개문만 본다.
  await expect(page.locator('main').getByText('더미 소개문 첫 줄')).toBeVisible();
  await expect(projectsCta(page)).toHaveAttribute('href', '#projects');
  await expect(page.getByRole('link', { name: '이력서 다운로드' })).toHaveAttribute(
    'target',
    '_blank',
  );
  await expect(page.getByRole('link', { name: '연락하기' })).toHaveAttribute(
    'href',
    '/about#contact',
  );

  await expect(techHeading(page)).toBeVisible();
  await expect(
    page.getByRole('list', { name: '기술 스택' }).getByRole('img', { name: 'TypeScript' }),
  ).toBeVisible();
  await expect(page.getByRole('list', { name: '기술 스택' }).getByText('Dummy Tool')).toBeVisible();

  await expect(projectsHeading(page)).toBeVisible();
  await expect(page.getByRole('link', { name: PROJECT_TITLE })).toHaveAttribute(
    'href',
    `/projects/${PROJECT_SLUG}`,
  );
  await expect(page.getByRole('link', { name: 'View All Projects' })).toHaveAttribute(
    'href',
    '/projects',
  );

  const order = await page.evaluate(() => {
    const top = (element: Element | null | undefined) =>
      element?.getBoundingClientRect().top ?? NaN;
    const h2 = (name: string) =>
      [...document.querySelectorAll('main h2')].find(
        (el) => el.textContent?.trim().toLowerCase() === name,
      );
    return [
      top(document.querySelector('main h1')),
      top(h2('experience with')),
      top(h2('projects')),
      top(h2('latest post')),
    ];
  });
  expect([...order].sort((a, b) => a - b)).toEqual(order);
});

test('③ Hero가 있으면 Navbar 아래 96px에서 시작하고 Hero → 기술 로고 88px, 그 밖의 블록은 80px 간격이다', async ({
  page,
  request,
  context,
}) => {
  await seedPortfolio(context.request);
  await setFlags(context.request, request, ALL_ON);
  await page.setViewportSize(DESKTOP);
  await expectHome(page, () => visible(hero(page)), 'Home에 Hero가 나온다');

  // eslint-disable-next-line complexity -- 페이지 안에서 한 번에 수치를 모으는 측정 함수라 분기가 많다
  const m = await page.evaluate(() => {
    const main = document.querySelector('main') ?? document.body;
    const header = document.querySelector('header');
    const avatar = main.querySelector('img, [role="img"]');
    const circle =
      avatar?.tagName === 'IMG' ? avatar.parentElement?.parentElement : avatar?.parentElement;
    const techSection = [...main.querySelectorAll('section')].find(
      (s) => s.querySelector('h2')?.textContent?.trim().toLowerCase() === 'experience with',
    );
    const projects = main.querySelector('section#projects');
    const latest = [...main.querySelectorAll('h2')].find(
      (h) => h.textContent?.trim() === 'Latest Post',
    );
    const links = [...main.querySelectorAll('a')];
    const lastHeroLink = links.find((a) => a.textContent?.trim() === '연락하기');
    const rect = (el: Element | null | undefined) => el?.getBoundingClientRect();
    return {
      headerBottom: rect(header)?.bottom ?? NaN,
      circleTop: rect(circle)?.top ?? NaN,
      circleWidth: rect(circle)?.width ?? NaN,
      heroLinkBottom: rect(lastHeroLink)?.bottom ?? NaN,
      techTop: rect(techSection)?.top ?? NaN,
      techBottom: rect(techSection)?.bottom ?? NaN,
      projectsTop: rect(projects)?.top ?? NaN,
      projectsBottom: rect(projects)?.bottom ?? NaN,
      latestTop: rect(latest?.closest('section'))?.top ?? NaN,
    };
  });

  expect(
    Math.abs(m.circleTop - m.headerBottom - HERO_TOP_GAP),
    `Navbar→Hero ${m.circleTop - m.headerBottom}`,
  ).toBeLessThanOrEqual(TOLERANCE);
  expect(m.circleWidth).toBeCloseTo(200, 0);
  // 보조 링크는 터치 영역이 글자보다 커서 정확한 88px는 /dev/home-portfolio(components)에서 잰다. 여기서는 섹션 덩어리 사이 간격만 본다.
  expect(
    Math.abs(m.projectsTop - m.techBottom - 80),
    `기술→프로젝트 ${m.projectsTop - m.techBottom}`,
  ).toBeLessThanOrEqual(TOLERANCE);
  expect(m.techTop - m.heroLinkBottom, 'Hero 끝 → 기술 로고').toBeGreaterThanOrEqual(80);
  expect(
    Math.abs(m.latestTop - m.projectsBottom - 80),
    `프로젝트→Latest ${m.latestTop - m.projectsBottom}`,
  ).toBeLessThanOrEqual(TOLERANCE);
});

test('④ "프로젝트 보기"를 누르면 #projects로 이동하고 제목 Projects가 고정 Navbar에 가리지 않는다', async ({
  page,
  request,
  context,
}) => {
  await seedPortfolio(context.request);
  await setFlags(context.request, request, ALL_ON);
  await page.setViewportSize(MOBILE);
  await expectHome(page, () => visible(projectsCta(page)), 'Home에 Hero가 나온다');

  await projectsCta(page).click();

  await expect(page).toHaveURL(/#projects$/);
  await expect(projectsHeading(page)).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const header = document.querySelector('header');
        const heading = document.querySelector('#projects h2');
        return (
          (heading?.getBoundingClientRect().top ?? -1) -
          (header?.getBoundingClientRect().bottom ?? 0)
        );
      }),
    )
    .toBeGreaterThanOrEqual(0);
});

test('⑤ 프로필만 켜면 Hero만 나오고 "프로젝트 보기"는 /projects로 간다', async ({
  page,
  request,
  context,
}) => {
  await seedPortfolio(context.request);
  await setFlags(context.request, request, { ...ALL_OFF, showHomeProfile: true });

  await page.setViewportSize(DESKTOP);
  await expectHome(page, () => visible(hero(page)), 'Home에 Hero가 나온다');

  await expect(projectsCta(page)).toHaveAttribute('href', '/projects');
  await expect(techHeading(page)).toHaveCount(0);
  await expect(projectsHeading(page)).toHaveCount(0);
});

test('⑥ 기술 로고만 켜면 로고만 나오고 h1은 숨긴 "jblog"이며 첫 블록이 지금처럼 24px 아래에서 시작한다', async ({
  page,
  request,
  context,
}) => {
  await seedPortfolio(context.request);
  await setFlags(context.request, request, { ...ALL_OFF, showHomeTechStacks: true });

  await page.setViewportSize(DESKTOP);
  await expectHome(page, () => visible(techHeading(page)), 'Home에 기술 로고가 나온다');

  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1, name: 'jblog' })).toBeAttached();
  await expect(hero(page)).toHaveCount(0);
  await expect(projectsHeading(page)).toHaveCount(0);
  const gap = await page.evaluate(() => {
    const header = document.querySelector('header');
    const tech = [...document.querySelectorAll('main section')].find(
      (s) => s.querySelector('h2')?.textContent?.trim().toLowerCase() === 'experience with',
    );
    return (
      (tech?.getBoundingClientRect().top ?? NaN) - (header?.getBoundingClientRect().bottom ?? NaN)
    );
  });
  expect(Math.abs(gap - FIRST_BLOCK_TOP_GAP), `Navbar→첫 블록 ${gap}`).toBeLessThanOrEqual(
    TOLERANCE,
  );
});

test('⑦ 대표 프로젝트만 켜면 프로젝트만 나온다', async ({ page, request, context }) => {
  await seedPortfolio(context.request);
  await setFlags(context.request, request, { ...ALL_OFF, showHomeProjects: true });

  await page.setViewportSize(DESKTOP);
  await expectHome(page, () => visible(projectsHeading(page)), 'Home에 대표 프로젝트가 나온다');

  await expect(hero(page)).toHaveCount(0);
  await expect(techHeading(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'jblog' })).toBeAttached();
});

test('⑧ 켠 뒤 끄면 섹션이 모두 사라지고 지금 Home으로 돌아온다', async ({
  page,
  request,
  context,
}) => {
  await seedPortfolio(context.request);
  await setFlags(context.request, request, ALL_ON);
  await page.setViewportSize(DESKTOP);
  await expectHome(page, () => visible(hero(page)), 'Home에 Hero가 나온다');

  await setFlags(context.request, request, ALL_OFF);

  await expectHome(page, async () => (await hero(page).count()) === 0, 'Home에서 Hero가 사라진다');
  await expect(techHeading(page)).toHaveCount(0);
  await expect(projectsHeading(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'jblog' })).toBeAttached();
});

test('⑨ 켜도 Featured 프로젝트가 없으면 대표 프로젝트 섹션은 생략되고 "프로젝트 보기"는 /projects로 간다', async ({
  page,
  request,
  context,
}) => {
  await seedPortfolio(context.request);
  await setFlags(context.request, request, ALL_ON);
  await page.setViewportSize(DESKTOP);
  await expectHome(page, () => visible(projectsHeading(page)), 'Home에 대표 프로젝트가 나온다');

  const removed = await context.request.delete(`${API_ADMIN_PROJECTS}/${created.projectId}`, {
    headers: CSRF_HEADERS,
  });
  expect(removed.ok(), `프로젝트 삭제 ${removed.status()}`).toBe(true);
  created.projectId = null;
  await runBackendJobs(request);

  await expectHome(
    page,
    async () => (await projectsHeading(page).count()) === 0,
    '대표 프로젝트가 사라진다',
  );
  await expect(hero(page)).toBeVisible();
  await expect(techHeading(page)).toBeVisible();
  await expect(projectsCta(page)).toHaveAttribute('href', '/projects');
});
