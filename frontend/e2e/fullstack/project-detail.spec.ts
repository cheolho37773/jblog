import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M4-06b ① 선작성: `/projects/[slug]` 상세와 사이트맵을 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다.
// 관리자 API로 기술스택·프로젝트를 만들고(값은 모두 명백한 더미), 공개 프로젝트의 상세가 열리고, 수정이 반영되고,
// slug를 바꾸면 이전 주소는 404(새 주소로 보내지 않음)·새 주소는 200이고, 비공개·삭제하면 404이며 사이트맵에서 빠진다.
// 콘텐츠는 백엔드 전역 상태이므로 serial로 돌리고, 어떤 결과로 끝나든 afterEach에서 만든 프로젝트·기술스택을 지우고
// 캐시 갱신까지 처리한다(다른 풀스택 스펙에 캐시가 남지 않게 한다. projects-list.spec.ts와 같은 방식).
// 가정: 프로젝트 생성·수정·삭제와 slug 변경은 태그 project:<slug>(이전·새 slug 모두)·projects를 무효화하고,
//       runBackendJobs 뒤 몇 초 안에 반영된다(폴링으로 기다린다). 사이트맵은 projects 태그를 쓴다.
// 가정: 관리자 기술스택 생성 응답에 slug가 있다. 없으면 이름에서 만든 값을 쓴다.

test.describe.configure({ mode: 'serial' });

const API_ADMIN_TECH_STACKS = '/api/admin/tech-stacks';
const API_ADMIN_PROJECTS = '/api/admin/projects';
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const OK_STATUS = 200;
const NOT_FOUND_STATUS = 404;
const NOT_FOUND_TEXT = '페이지를 찾을 수 없습니다';

const TECH_A = { name: 'Fs Alpha', iconKey: 'typescript' };
const TECH_B = { name: 'Fs Beta', iconKey: 'nestjs' };
const TECH_C = { name: 'Fs Gamma', iconKey: 'postgresql' };
const TECH_D = { name: 'Fs Delta', iconKey: 'docker' };

const GITHUB_URL = 'https://git.example.invalid/fs/detail';
const DEMO_URL = 'https://demo.example.invalid/fs/detail';
const BODY_MD = `## Fs 개요

Fs 상세 본문 첫 문단입니다.

## Fs 마무리

\`\`\`ts
export const fsAnswer = 42;
\`\`\`
`;
const NEW_BODY_MD = `## Fs 수정된 개요

Fs 수정된 본문 문단입니다.
`;

const PROJECT = {
  title: 'Fs 상세 프로젝트',
  slug: 'fs-detail-project',
  summary: 'Fs 상세 한 줄 요약',
  role: 'Backend',
  startedOn: '2025-03-01',
  endedOn: '2025-07-31',
};
const RENAMED_SLUG = 'fs-detail-renamed';

interface Created {
  projectIds: number[];
  techIds: number[];
}
let created: Created;
let techIds: number[];

test.beforeEach(async ({ request, context }) => {
  created = { projectIds: [], techIds: [] };
  techIds = [];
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

async function createTech(api: APIRequestContext, spec: { name: string; iconKey: string }) {
  const result = await createJson(api, API_ADMIN_TECH_STACKS, {
    ...spec,
    scope: 'PROJECT',
    showOnHome: false,
  });
  created.techIds.push(result.id);
  return result.id;
}

/** 기술 4개를 만들어 techIds에 담는다(고른 순서대로 A, B, C, D). */
async function seedTechs(api: APIRequestContext) {
  techIds = [];
  for (const spec of [TECH_A, TECH_B, TECH_C, TECH_D]) techIds.push(await createTech(api, spec));
}

async function createProject(api: APIRequestContext, overrides: Record<string, unknown> = {}) {
  const result = await createJson(api, API_ADMIN_PROJECTS, {
    ...PROJECT,
    thumbnailUrl: '/uploads/dummy-thumbnail.png',
    githubUrl: GITHUB_URL,
    demoUrl: DEMO_URL,
    contentMd: BODY_MD,
    isFeatured: false,
    isPublished: true,
    techStackIds: techIds,
    ...overrides,
  });
  created.projectIds.push(result.id);
  return result.id;
}

async function patchProject(api: APIRequestContext, id: number, changes: Record<string, unknown>) {
  const response = await api.patch(`${API_ADMIN_PROJECTS}/${id}`, {
    headers: CSRF_HEADERS,
    data: changes,
  });
  expect(response.ok(), `수정 응답 ${response.status()}`).toBe(true);
}

const title = (page: Page) => page.getByRole('heading', { level: 1 });
const info = (page: Page) => page.getByTestId('project-info');
const body = (page: Page) => page.getByTestId('project-body');
const termOf = (page: Page, name: string) => info(page).locator('dt', { hasText: name });
const valueOf = (page: Page, name: string) =>
  termOf(page, name).locator('xpath=following-sibling::dd[1]');

const detailPath = (slug: string) => `/projects/${slug}`;
const sitemapOf = async (request: APIRequestContext) => {
  const response = await request.get('/sitemap.xml');
  expect(response.status(), '/sitemap.xml 응답').toBe(OK_STATUS);
  return response.text();
};
const locsOf = (xml: string) =>
  [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1] ?? '').pathname);

/** 캐시 갱신이 늦을 수 있어 페이지를 다시 열며 상태 코드가 기대와 같아질 때까지 기다린다. */
interface ExpectedStatus {
  path: string;
  status: number;
  message: string;
}
async function expectStatus(page: Page, { path, status, message }: ExpectedStatus) {
  await expect
    .poll(async () => (await page.goto(path))?.status(), {
      timeout: REFLECT_TIMEOUT_MS,
      intervals: POLL_INTERVALS_MS,
      message,
    })
    .toBe(status);
}

/** 사이트맵이 그 경로를 담거나(visible) 담지 않을 때까지 기다린다. */
async function expectSitemap(
  request: APIRequestContext,
  path: string,
  { visible }: { visible: boolean },
) {
  const poll = expect.poll(async () => locsOf(await sitemapOf(request)), {
    timeout: REFLECT_TIMEOUT_MS,
    intervals: POLL_INTERVALS_MS,
    message: `/sitemap.xml 에서 ${path} ${visible ? '보임' : '사라짐'}`,
  });
  await (visible ? poll.toContain(path) : poll.not.toContain(path));
}

test('① 공개 프로젝트의 상세가 열리고 기간·역할·기술·버튼·썸네일·본문이 값 그대로 나온다', async ({
  page,
  request,
  context,
}) => {
  await seedTechs(context.request);
  await createProject(context.request);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);

  await expectStatus(page, {
    path: detailPath(PROJECT.slug),
    status: OK_STATUS,
    message: '공개 프로젝트의 상세가 열린다',
  });

  await expect(page.locator('h1')).toHaveCount(1);
  await expect(title(page)).toHaveText(PROJECT.title);
  await expect(valueOf(page, '기간')).toHaveText('2025.03 – 2025.07');
  await expect(valueOf(page, '역할')).toHaveText(PROJECT.role);
  // 카드는 앞 3개까지지만 상세는 고른 순서대로 전부 보여 준다
  await expect(valueOf(page, '기술 스택').locator('span')).toHaveText([
    TECH_A.name,
    TECH_B.name,
    TECH_C.name,
    TECH_D.name,
  ]);
  await expect(info(page).getByRole('link', { name: 'GitHub (새 탭)' })).toHaveAttribute(
    'href',
    GITHUB_URL,
  );
  await expect(info(page).getByRole('link', { name: 'Demo (새 탭)' })).toHaveAttribute(
    'href',
    DEMO_URL,
  );
  await expect(page.getByTestId('project-cover')).toHaveAttribute(
    'src',
    '/uploads/dummy-thumbnail.png',
  );
  await expect(body(page).getByRole('heading', { level: 2 })).toContainText([
    'Fs 개요',
    'Fs 마무리',
  ]);
  await expect(body(page).locator('pre')).toContainText('fsAnswer');
  await expect(page).toHaveTitle(`${PROJECT.title} | jblog`);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    PROJECT.summary,
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    new RegExp(`${detailPath(PROJECT.slug)}$`),
  );
});

test('② 사이트맵에 /projects 와 공개 프로젝트 주소가 나온다(lastmod 없이), 비공개 프로젝트는 없다', async ({
  request,
  context,
}) => {
  await seedTechs(context.request);
  await createProject(context.request);
  await createProject(context.request, {
    title: 'Fs 비공개',
    slug: 'fs-detail-draft',
    isPublished: false,
  });
  await runBackendJobs(request);

  await expectSitemap(request, detailPath(PROJECT.slug), { visible: true });

  const xml = await sitemapOf(request);
  const paths = locsOf(xml);
  expect(paths).toContain('/projects');
  expect(paths).not.toContain(detailPath('fs-detail-draft'));
  const entry = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)]
    .map((match) => match[1] ?? '')
    .find((item) => item.includes(detailPath(PROJECT.slug)));
  expect(entry, '프로젝트 항목').toBeDefined();
  expect(entry).not.toContain('<lastmod>');
});

test('③ 수정(제목·요약·역할·종료일·링크·기술·본문)이 상세에 반영된다', async ({
  page,
  request,
  context,
}) => {
  await seedTechs(context.request);
  const id = await createProject(context.request);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expectStatus(page, {
    path: detailPath(PROJECT.slug),
    status: OK_STATUS,
    message: '상세가 열린다',
  });

  await patchProject(context.request, id, {
    title: 'Fs 수정된 제목',
    summary: 'Fs 수정된 요약',
    role: 'Full-stack',
    endedOn: null,
    githubUrl: null,
    techStackIds: [techIds[2]!, techIds[0]!],
    contentMd: NEW_BODY_MD,
  });
  await runBackendJobs(request);

  await expect
    .poll(
      async () => {
        await page.goto(detailPath(PROJECT.slug));
        return title(page).textContent();
      },
      {
        timeout: REFLECT_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
        message: '수정한 제목이 반영된다',
      },
    )
    .toBe('Fs 수정된 제목');
  await expect(valueOf(page, '기간')).toHaveText('2025.03 – 진행 중');
  await expect(valueOf(page, '역할')).toHaveText('Full-stack');
  await expect(valueOf(page, '기술 스택').locator('span')).toHaveText([TECH_C.name, TECH_A.name]);
  await expect(info(page).getByRole('link', { name: /GitHub/ })).toHaveCount(0);
  await expect(info(page).getByRole('link', { name: 'Demo (새 탭)' })).toBeVisible();
  await expect(body(page).getByRole('heading', { level: 2 })).toContainText(['Fs 수정된 개요']);
  await expect(body(page)).not.toContainText('fsAnswer');
  await expect(page).toHaveTitle('Fs 수정된 제목 | jblog');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    'Fs 수정된 요약',
  );
});

test('④ slug를 바꾸면 이전 주소는 404(새 주소로 보내지 않음), 새 주소는 200이고 사이트맵도 바뀐다', async ({
  page,
  request,
  context,
}) => {
  await seedTechs(context.request);
  const id = await createProject(context.request);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expectStatus(page, {
    path: detailPath(PROJECT.slug),
    status: OK_STATUS,
    message: '이전 slug로 상세가 열린다',
  });
  await expectSitemap(request, detailPath(PROJECT.slug), { visible: true });

  await patchProject(context.request, id, { slug: RENAMED_SLUG });
  await runBackendJobs(request);

  await expectStatus(page, {
    path: detailPath(RENAMED_SLUG),
    status: OK_STATUS,
    message: '새 slug로 상세가 열린다',
  });
  await expect(title(page)).toHaveText(PROJECT.title);
  await expectStatus(page, {
    path: detailPath(PROJECT.slug),
    status: NOT_FOUND_STATUS,
    message: '이전 slug는 404가 된다',
  });
  expect(new URL(page.url()).pathname, '다른 주소로 보내지 않는다').toBe(detailPath(PROJECT.slug));
  await expect(page.locator('main').getByText(`${NOT_FOUND_TEXT}.`)).toBeVisible();
  const raw = await request.get(detailPath(PROJECT.slug), { maxRedirects: 0 });
  expect(raw.status()).toBe(NOT_FOUND_STATUS);

  await expectSitemap(request, detailPath(RENAMED_SLUG), { visible: true });
  await expectSitemap(request, detailPath(PROJECT.slug), { visible: false });
});

test('⑤ 비공개로 바꾸면 상세가 404이고 사이트맵에서 빠지며, 다시 공개하면 돌아온다', async ({
  page,
  request,
  context,
}) => {
  await seedTechs(context.request);
  const id = await createProject(context.request);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expectStatus(page, {
    path: detailPath(PROJECT.slug),
    status: OK_STATUS,
    message: '상세가 열린다',
  });
  await expectSitemap(request, detailPath(PROJECT.slug), { visible: true });

  await patchProject(context.request, id, { isPublished: false });
  await runBackendJobs(request);

  await expectStatus(page, {
    path: detailPath(PROJECT.slug),
    status: NOT_FOUND_STATUS,
    message: '비공개 상세는 404다',
  });
  await expect(page.locator('main').getByText(`${NOT_FOUND_TEXT}.`)).toBeVisible();
  await expect(page.getByText(PROJECT.title)).toHaveCount(0);
  await expectSitemap(request, detailPath(PROJECT.slug), { visible: false });

  await patchProject(context.request, id, { isPublished: true });
  await runBackendJobs(request);

  await expectStatus(page, {
    path: detailPath(PROJECT.slug),
    status: OK_STATUS,
    message: '다시 공개하면 열린다',
  });
  await expect(title(page)).toHaveText(PROJECT.title);
  await expectSitemap(request, detailPath(PROJECT.slug), { visible: true });
});

test('⑥ 삭제하면 상세가 404이고 사이트맵에서 빠진다', async ({ page, request, context }) => {
  await seedTechs(context.request);
  const id = await createProject(context.request);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expectStatus(page, {
    path: detailPath(PROJECT.slug),
    status: OK_STATUS,
    message: '상세가 열린다',
  });
  await expectSitemap(request, detailPath(PROJECT.slug), { visible: true });

  const removed = await context.request.delete(`${API_ADMIN_PROJECTS}/${id}`, {
    headers: CSRF_HEADERS,
  });
  expect(removed.ok(), `삭제 응답 ${removed.status()}`).toBe(true);
  await runBackendJobs(request);

  await expectStatus(page, {
    path: detailPath(PROJECT.slug),
    status: NOT_FOUND_STATUS,
    message: '삭제한 프로젝트는 404다',
  });
  await expectSitemap(request, detailPath(PROJECT.slug), { visible: false });
});

test('⑦ 처음부터 비공개인 프로젝트·없는 slug는 404이고, 대조로 공개 프로젝트는 200이다', async ({
  page,
  request,
  context,
}) => {
  await seedTechs(context.request);
  await createProject(context.request);
  await createProject(context.request, {
    title: 'Fs 비공개',
    slug: 'fs-detail-draft',
    isPublished: false,
  });
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);

  await expectStatus(page, {
    path: detailPath(PROJECT.slug),
    status: OK_STATUS,
    message: '공개 프로젝트는 열린다',
  });
  expect((await page.goto(detailPath('fs-detail-draft')))?.status()).toBe(NOT_FOUND_STATUS);
  expect((await page.goto(detailPath('fs-no-such-project')))?.status()).toBe(NOT_FOUND_STATUS);
  await expect(page.getByText('Fs 비공개')).toHaveCount(0);
  const paths = locsOf(await sitemapOf(request));
  expect(paths).not.toContain(detailPath('fs-detail-draft'));
  expect(paths).not.toContain(detailPath('fs-no-such-project'));
});

test('⑧ 역할·날짜·기술·링크·본문이 없는 공개 프로젝트는 패널·버튼·본문 없이 제목과 썸네일만 나온다', async ({
  page,
  request,
  context,
}) => {
  techIds = [];
  await createProject(context.request, {
    role: null,
    startedOn: null,
    endedOn: null,
    githubUrl: null,
    demoUrl: null,
    contentMd: null,
    techStackIds: [],
  });
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);

  await expectStatus(page, {
    path: detailPath(PROJECT.slug),
    status: OK_STATUS,
    message: '값이 없는 프로젝트도 열린다',
  });

  await expect(title(page)).toHaveText(PROJECT.title);
  await expect(page.getByTestId('project-cover')).toBeVisible();
  await expect(info(page)).toHaveCount(0);
  await expect(body(page)).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '목차' })).toHaveCount(0);
});
