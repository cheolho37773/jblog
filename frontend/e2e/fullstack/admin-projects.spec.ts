import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { pickTech, setSwitch } from '../helpers/project-editor';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M4-10b ① 선작성: 관리자 프로젝트 화면을 진짜 백엔드(NODE_ENV=test)·PostgreSQL·업로드 저장소와 함께 확인한다.
// ① 화면에서 만들어 공개한 프로젝트가 /projects·/projects/<slug>에 순서·앞 3개 기술·본문까지 보인다.
// ② 편집·주소 변경(이전 주소 404)·비공개·삭제가 공개 화면에 반영된다.
// ③ 썸네일·본문 이미지의 사용처가 미디어 화면에 보이고 삭제가 거부된다.
// ④ 화면 검사와 서버 검사가 같은 값을 받고 거른다. 썸네일 없는 공개는 서버도 422, 겹친 주소는 409다.
// 값은 모두 명백한 더미(접두어 Fs)다. 콘텐츠는 백엔드 전역 상태이므로 serial로 돌리고, 어떤 결과로 끝나든 afterEach에서
// Fs 프로젝트·기술스택을 모두 지우고 캐시 갱신까지 처리한다(projects-list·project-detail·home-portfolio·tech-stack-scopes에 남지 않게).

test.describe.configure({ mode: 'serial' });

const LIST_UI_PATH = '/admin/projects';
const NEW_UI_PATH = `${LIST_UI_PATH}/new`;
const MEDIA_UI_PATH = '/admin/media';
const API_ADMIN_PROJECTS = '/api/admin/projects';
const API_ADMIN_TECH_STACKS = '/api/admin/tech-stacks';
const FLOW_TIMEOUT_MS = 15_000;
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const UPLOAD_URL_PATTERN = /^\/uploads\/.+/;
const DUMMY_THUMBNAIL = '/uploads/dummy-thumbnail.png';
const COVER_PNG = fs.readFileSync(
  path.join(__dirname, '..', 'fixtures', 'assets', 'cover-indigo.png'),
);

const TECHS = [
  { name: 'Fs Admin Tech A', iconKey: 'typescript' },
  { name: 'Fs Admin Tech B', iconKey: 'react' },
  { name: 'Fs Admin Tech C', iconKey: 'docker' },
  { name: 'Fs Admin Tech D', iconKey: 'nodedotjs' },
];
const FIRST = { title: 'Fs 관리자 첫째', slug: 'fs-admin-first', summary: 'Fs 첫째 요약' };
const SECOND = { title: 'Fs 관리자 둘째', slug: 'fs-admin-second', summary: 'Fs 둘째 요약' };
const RENAMED_SLUG = 'fs-admin-renamed';

interface Listed {
  id: number;
  title?: string;
  name?: string;
}

const TEXT = {
  created: '프로젝트를 추가했습니다.',
  saved: '프로젝트를 저장했습니다.',
  deleted: '프로젝트를 삭제했습니다.',
};

test.beforeEach(async ({ request, context, page }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
  await page.setViewportSize(DESKTOP);
});

/** 접두어 Fs인 것만 지운다(화면에서 만든 것 포함). */
async function deleteDummies(api: APIRequestContext, listPath: string, deletePath: string) {
  const listed = await api.get(listPath);
  if (!listed.ok()) return;
  for (const item of (await listed.json()) as Listed[]) {
    if (!(item.title ?? item.name ?? '').startsWith('Fs ')) continue;
    await api.delete(`${deletePath}/${item.id}`, { headers: CSRF_HEADERS });
  }
}

test.afterEach(async ({ request, context }) => {
  // 프로젝트를 먼저 지워야 기술스택 연결이 끊긴다.
  await deleteDummies(context.request, API_ADMIN_PROJECTS, API_ADMIN_PROJECTS);
  await deleteDummies(
    context.request,
    `${API_ADMIN_TECH_STACKS}?scope=PROJECT`,
    API_ADMIN_TECH_STACKS,
  );
  await runBackendJobs(request);
});

async function seedTechs(api: APIRequestContext) {
  for (const tech of TECHS) {
    const response = await api.post(API_ADMIN_TECH_STACKS, {
      headers: CSRF_HEADERS,
      data: { ...tech, scope: 'PROJECT', showOnHome: false },
    });
    expect(response.status(), `기술스택 생성 ${tech.name}`).toBe(201);
  }
}

const polite = (page: Page, text: string) =>
  page.getByRole('main').locator('[aria-live="polite"]').filter({ hasText: text });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const source = (page: Page) => page.locator('.cm-content');
const picker = (page: Page) => page.getByRole('dialog', { name: '이미지 선택' });
const cards = (page: Page) => page.locator('ul[aria-label="프로젝트"]');
const cardTitles = (page: Page) => cards(page).locator('h2').allTextContents();
const projectList = (page: Page) => page.getByRole('list', { name: '프로젝트 목록' });
const saveButton = (page: Page) => page.getByRole('button', { name: '저장', exact: true });

async function setSource(page: Page, text: string) {
  await source(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
  await expect(source(page)).toContainText(text.split('\n').at(-1)!);
}

async function uploadInPicker(page: Page, name: string) {
  await picker(page)
    .locator('input[type="file"]')
    .setInputFiles({ name, mimeType: 'image/png', buffer: COVER_PNG });
  await expect(picker(page)).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
}

async function save(page: Page, message: string) {
  await saveButton(page).click();
  await expect(polite(page, message)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
}

/** 추가 화면에서 공개 프로젝트를 만든다. 기술은 준 순서대로 고른다. */
async function addViaScreen(
  page: Page,
  values: { title: string; slug: string; summary: string },
  { techs, contentMd }: { techs: string[]; contentMd: string },
) {
  await page.goto(NEW_UI_PATH);
  await expect(source(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await field(page, '제목').fill(values.title);
  await field(page, '한 줄 요약').fill(values.summary);
  await field(page, '주소').fill(values.slug);
  await field(page, '썸네일 URL').fill(DUMMY_THUMBNAIL);
  await field(page, '역할').fill('Fs Backend');
  await field(page, '시작일').fill('2025-03-01');
  await setSwitch(page, '공개', true);
  // M4-U7: 체크박스는 "기술 추가"를 펼쳐야 보인다. 준 순서대로 고른다.
  for (const tech of techs) await pickTech(page, tech);
  await setSource(page, contentMd);
  await save(page, TEXT.created);
  await expect(page).toHaveURL((url) => /^\/admin\/projects\/\d+$/.test(url.pathname));
}

/** 캐시 갱신이 늦을 수 있어 /projects를 다시 열며 제목 목록이 기대와 같아질 때까지 기다린다. */
async function expectCards(page: Page, expected: string[], message: string) {
  await expect
    .poll(
      async () => {
        await page.goto('/projects');
        return cardTitles(page);
      },
      { timeout: REFLECT_TIMEOUT_MS, intervals: POLL_INTERVALS_MS, message },
    )
    .toEqual(expected);
}

async function expectStatus(page: Page, slug: string, status: number) {
  await expect
    .poll(async () => (await page.goto(`/projects/${slug}`))?.status(), {
      timeout: REFLECT_TIMEOUT_MS,
      intervals: POLL_INTERVALS_MS,
      message: `/projects/${slug} 가 ${status}`,
    })
    .toBe(status);
}

async function openList(page: Page) {
  await page.goto(LIST_UI_PATH);
  await expect(projectList(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
}

test('① 화면에서 만들어 공개한 프로젝트가 /projects에 순서·앞 3개 기술로, 상세에 본문까지 보인다', async ({
  page,
  request,
  context,
}) => {
  await seedTechs(context.request);
  const techs = ['D', 'A', 'C', 'B'].map((letter) => `Fs Admin Tech ${letter}`);
  await addViaScreen(page, FIRST, { techs, contentMd: '## Fs 개요\n\nFs 본문 첫 줄' });
  await addViaScreen(page, SECOND, { techs: [], contentMd: 'Fs 둘째 본문' });

  await openList(page);
  await page.getByRole('button', { name: `${SECOND.title} 위로 이동` }).click();
  await expect(projectList(page).getByRole('heading', { level: 2 })).toHaveText([
    SECOND.title,
    FIRST.title,
  ]);
  await expect(page.getByRole('button', { name: `${SECOND.title} 아래로 이동` })).toBeEnabled();
  await runBackendJobs(request);

  await expectCards(page, [SECOND.title, FIRST.title], '두 프로젝트가 바꾼 순서로 보인다');
  const card = cards(page).getByRole('listitem').filter({ hasText: FIRST.title }).first();
  await expect(card).toContainText(FIRST.summary);
  for (const tech of techs.slice(0, 3)) await expect(card).toContainText(tech);
  await expect(card).not.toContainText(techs[3]!);
  await expectStatus(page, FIRST.slug, 200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(FIRST.title);
  const body = page.getByTestId('project-body');
  await expect(body.getByRole('heading', { level: 2 })).toContainText(['Fs 개요']);
  await expect(body).toContainText('Fs 본문 첫 줄');
  const info = page.getByTestId('project-info');
  await expect(info).toContainText('2025.03');
  await expect(info).toContainText('진행 중');
  await expect(info).toContainText('Fs Backend');
  await expect(
    info.locator('dt', { hasText: '기술 스택' }).locator('xpath=following-sibling::dd[1]//span'),
  ).toHaveText(techs);
});

test('② 편집·주소 변경(이전 주소 404)·비공개·삭제가 공개 화면에 반영된다', async ({
  page,
  request,
}) => {
  // 공개 화면 반영을 네 번 기다린다.
  test.setTimeout(120_000);
  await addViaScreen(page, FIRST, { techs: [], contentMd: 'Fs 처음 본문' });
  const editPath = new URL(page.url()).pathname;
  await runBackendJobs(request);
  await expectStatus(page, FIRST.slug, 200);

  await page.goto(editPath);
  await expect(source(page)).toContainText('Fs 처음 본문');
  await field(page, '제목').fill('Fs 고친 제목');
  await setSource(page, 'Fs 고친 본문');
  await field(page, '주소').fill(RENAMED_SLUG);
  await saveButton(page).click();
  await page
    .getByRole('dialog', { name: '주소를 바꿀까요?' })
    .getByRole('button', { name: '확인' })
    .click();
  await expect(polite(page, TEXT.saved)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await runBackendJobs(request);

  await expectStatus(page, FIRST.slug, 404);
  await expectStatus(page, RENAMED_SLUG, 200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fs 고친 제목');
  await expect(page.getByTestId('project-body')).toContainText('Fs 고친 본문');
  await expectCards(page, ['Fs 고친 제목'], '고친 제목이 목록에 보인다');

  await page.goto(editPath);
  await expect(source(page)).toBeVisible();
  await setSwitch(page, '공개', false);
  await save(page, TEXT.saved);
  await runBackendJobs(request);
  await expectStatus(page, RENAMED_SLUG, 404);
  await expectCards(page, [], '비공개로 바꾼 프로젝트가 목록에서 사라진다');

  await page.goto(editPath);
  await expect(source(page)).toBeVisible();
  await setSwitch(page, '공개', true);
  await save(page, TEXT.saved);
  await runBackendJobs(request);
  await expectStatus(page, RENAMED_SLUG, 200);

  await openList(page);
  await page.getByRole('button', { name: 'Fs 고친 제목 삭제' }).click();
  await page
    .getByRole('dialog', { name: '프로젝트를 삭제할까요?' })
    .getByRole('button', { name: '확인' })
    .click();
  await expect(polite(page, TEXT.deleted)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await runBackendJobs(request);
  await expectStatus(page, RENAMED_SLUG, 404);
  await expectCards(page, [], '지운 프로젝트가 목록에서 사라진다');
});

test('③ 썸네일·본문 이미지의 사용처가 미디어 화면에 "1곳"으로 보이고, 삭제는 사용처 "프로젝트"를 안내하며 거부된다', async ({
  page,
  context,
}) => {
  const suffix = Date.now().toString(36);
  const names = [`fs-m410b-thumbnail-${suffix}.png`, `fs-m410b-body-${suffix}.png`];
  await page.goto(NEW_UI_PATH);
  await expect(source(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await field(page, '제목').fill('Fs 이미지 프로젝트');
  await field(page, '한 줄 요약').fill('Fs 요약');
  await field(page, '주소').fill('fs-admin-images');
  await setSource(page, 'Fs 본문');
  await page.getByRole('button', { name: '이미지', exact: true }).click();
  await uploadInPicker(page, names[1]!);
  await expect(source(page)).toContainText(names[1]!);
  await page
    .getByRole('group', { name: '썸네일' })
    .getByRole('button', { name: '이미지 선택' })
    .click();
  await uploadInPicker(page, names[0]!);
  await expect(field(page, '썸네일 URL')).toHaveValue(UPLOAD_URL_PATTERN);
  await save(page, TEXT.created);

  await page.goto(MEDIA_UI_PATH);
  for (const name of names) {
    const card = page
      .getByRole('list', { name: '미디어 목록', exact: true })
      .getByRole('listitem')
      .filter({ hasText: name });
    await expect(card.getByText('1곳')).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  }
  await page.getByRole('button', { name: `${names[1]!} 삭제` }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: '확인' }).click();
  await expect(page.getByRole('alert').filter({ hasText: '사용 중인 파일이라' })).toBeVisible();
  // 사용처의 종류·이름·이동은 안내 문구 아래의 사용처 영역이 보인다(M4-U8f 규약 13).
  const usages = page.getByRole('region', { name: '사용처' });
  await expect(usages).toContainText('프로젝트', { timeout: FLOW_TIMEOUT_MS });
  await expect(usages.getByRole('link', { name: 'Fs 이미지 프로젝트' })).toHaveAttribute(
    'href',
    /^\/admin\/projects\/.+/,
  );

  const listed = await context.request.get(API_ADMIN_PROJECTS);
  const [project] = (await listed.json()) as Array<{ thumbnailUrl: string | null }>;
  expect(project!.thumbnailUrl).toMatch(UPLOAD_URL_PATTERN);
});

test('④ 규약 16의 경계값을 서버도 같게 받고 거른다. 썸네일 없는 공개는 422, 겹친 주소는 화면에 409 안내다', async ({
  page,
  context,
}) => {
  const api = context.request;
  const statusOf = async (patch: object) => {
    const response = await api.post(API_ADMIN_PROJECTS, {
      headers: CSRF_HEADERS,
      data: { title: 'Fs 경계', summary: 'Fs 요약', ...patch },
    });
    const status = response.status();
    // 제목이 Fs로 시작하지 않는 값(경계 글자)도 남지 않게 바로 지운다.
    if (status === 201) {
      const { id } = (await response.json()) as { id: number };
      await api.delete(`${API_ADMIN_PROJECTS}/${id}`, { headers: CSRF_HEADERS });
    }
    return status;
  };
  const cases: Array<[name: string, patch: object, status: number]> = [
    ['제목 이모지 200', { title: '😀'.repeat(200), slug: 'fs-edge' }, 201],
    ['제목 201', { title: 'a'.repeat(201) }, 400],
    ['요약 이모지 60', { summary: '😀'.repeat(60) }, 201],
    ['요약 61', { summary: 'a'.repeat(61) }, 400],
    ['역할 100', { role: 'a'.repeat(100) }, 201],
    ['역할 101', { role: 'a'.repeat(101) }, 400],
    ['본문 200000', { contentMd: 'a'.repeat(200_000) }, 201],
    ['본문 200001', { contentMd: 'a'.repeat(200_001) }, 400],
    ['주소 100', { slug: 'a'.repeat(100) }, 201],
    ['주소 101', { slug: 'a'.repeat(101) }, 400],
    ['주소 대문자', { slug: 'Fs' }, 400],
    ['같은 날', { startedOn: '2025-03-01', endedOn: '2025-03-01' }, 201],
    ['종료일이 빠름', { startedOn: '2025-03-02', endedOn: '2025-03-01' }, 400],
    ['종료일만', { endedOn: '2025-03-01' }, 201],
    ['없는 날짜', { startedOn: '2025-02-30' }, 400],
    ['링크 ftp', { githubUrl: 'ftp://example.com' }, 400],
    ['링크 업로드 경로', { demoUrl: '/uploads/a.png' }, 400],
    ['썸네일 다른 경로', { thumbnailUrl: '/other/a.png' }, 400],
    ['썸네일 없이 공개', { isPublished: true }, 422],
  ];

  for (const [name, patch, status] of cases) expect(await statusOf(patch), name).toBe(status);

  const existing = await api.post(API_ADMIN_PROJECTS, { headers: CSRF_HEADERS, data: FIRST });
  expect(existing.status()).toBe(201);
  await page.goto(NEW_UI_PATH);
  await expect(source(page)).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await field(page, '제목').fill(SECOND.title);
  await field(page, '한 줄 요약').fill(SECOND.summary);
  await field(page, '주소').fill(FIRST.slug);
  await saveButton(page).click();
  await expect(page.getByText('다른 프로젝트가 쓰는 주소입니다.')).toBeVisible();
  await expect(field(page, '주소')).toBeFocused();
  await expect(field(page, '제목')).toHaveValue(SECOND.title);
});
