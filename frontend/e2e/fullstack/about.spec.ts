import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  CSRF_HEADERS,
  SEED,
  loginAsTestAdmin,
  resetFullstackData,
  runBackendJobs,
} from './helpers';

// M4-07a ① 선작성: `/about`을 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다.
// 프로필 없음 404 → 관리자 API로 프로필·경력 저장(값은 모두 명백한 더미) → 노출 → 수정 반영 → 경력 0개면 섹션 생략 → 기술 추가·삭제.
// 설정·콘텐츠는 백엔드 전역 상태이므로 serial로 돌리고, 어떤 결과로 끝나든 afterEach에서 만든 경력·기술스택을 지우고 Home 스위치를 끈 뒤
// 캐시 갱신까지 처리한다(다른 풀스택 스펙에 캐시가 남지 않게 한다. home-portfolio.spec.ts와 같은 방식).
// 가정 1: 프로필은 삭제 API가 없어 PUT한 값이 DB에 남지만 다음 스펙의 reset(전체 비움)이 지운다. 단, reset은 프론트 캐시(tag profile)를 비우지 않는다.
//   그래서 "프로필 없음 404"는 이 파일의 첫 테스트(프로필을 한 번도 받아 본 적이 없는 새 서버)에서만 안정적으로 확인된다.
//   풀스택 서버는 실행마다 새로 뜨고 파일은 이름순(about.spec.ts가 첫째)으로 도므로 성립한다. 순서를 바꾸면 이 테스트는 캐시 때문에 흔들린다.
// 가정 2: 프로필·경력·기술스택 저장은 태그 profile·experiences·tech-stacks를 무효화하고 runBackendJobs 뒤 몇 초 안에 /about에 반영된다(폴링).
// 가정 3: 404 응답은 프론트 데이터 캐시에 남지 않는다(2xx만 캐시).

test.describe.configure({ mode: 'serial' });

const API_ADMIN_PROFILE = '/api/admin/profile';
const API_ADMIN_EXPERIENCES = '/api/admin/experiences';
const API_ADMIN_TECH_STACKS = '/api/admin/tech-stacks';
const API_ADMIN_SITE_SETTINGS = '/api/admin/site-settings';
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const OK_STATUS = 200;
const NOT_FOUND_STATUS = 404;
const NOT_FOUND_TEXT = '페이지를 찾을 수 없습니다';

const PROFILE = {
  name: 'Fs Kim',
  title: 'Fs Backend Developer',
  headline: 'Fs **headline**',
  intro: 'Fs 소개문',
  bio: 'Fs 첫째 줄 소개\nFs 둘째 줄 소개',
  email: 'fs-contact@example.com',
  avatarUrl: null,
  resumeUrl: 'https://resume.example.invalid/fs.pdf',
  socialLinks: [
    { type: 'github', url: 'https://github.example.invalid/fs' },
    { type: 'linkedin', url: 'https://linkedin.example.invalid/in/fs' },
  ],
};
const NEW_PROFILE = {
  ...PROFILE,
  name: 'Fs Park',
  title: 'Fs Platform Engineer',
  bio: 'Fs 수정된 소개 첫 줄\nFs 수정된 소개 둘째 줄',
  email: 'fs-new-contact@example.com',
  resumeUrl: null,
  socialLinks: [{ type: 'youtube', url: 'https://youtube.example.invalid/@fs' }],
};
const EXPERIENCE_A = {
  company: 'Fs Alpha Labs',
  role: 'Fs Senior Developer',
  startedOn: '2024-03-01',
  endedOn: null,
  logoUrl: null,
  description: 'Fs 알파 설명 첫 줄\nFs 알파 설명 둘째 줄',
};
const EXPERIENCE_B = {
  company: 'Fs Beta Works',
  role: 'Fs Developer',
  startedOn: '2021-09-01',
  endedOn: '2024-02-28',
  logoUrl: null,
  description: 'Fs 베타 설명',
};
const TECH = { name: 'Fs TypeScript', iconKey: 'typescript' };

interface Created {
  experienceIds: number[];
  techIds: number[];
}
let created: Created;

test.beforeEach(async ({ request, context }) => {
  created = { experienceIds: [], techIds: [] };
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

test.afterEach(async ({ request, context }) => {
  const api = context.request;
  for (const id of created.experienceIds) {
    await api.delete(`${API_ADMIN_EXPERIENCES}/${id}`, { headers: CSRF_HEADERS });
  }
  for (const id of created.techIds) {
    await api.delete(`${API_ADMIN_TECH_STACKS}/${id}`, { headers: CSRF_HEADERS });
  }
  const response = await api.patch(API_ADMIN_SITE_SETTINGS, {
    headers: CSRF_HEADERS,
    data: { showHomeProfile: false, showHomeTechStacks: false, showHomeProjects: false },
  });
  expect(response.status(), 'Home 섹션 되돌리기').toBe(OK_STATUS);
  await runBackendJobs(request);
});

async function createJson(api: APIRequestContext, url: string, body: object) {
  const response = await api.post(url, { headers: CSRF_HEADERS, data: body });
  expect(response.ok(), `${url} 생성 응답 ${response.status()}`).toBe(true);
  return (await response.json()) as { id: number };
}

async function saveProfile(api: APIRequestContext, body: object) {
  const response = await api.put(API_ADMIN_PROFILE, { headers: CSRF_HEADERS, data: body });
  expect(response.ok(), `프로필 저장 ${response.status()}`).toBe(true);
}

async function addExperience(api: APIRequestContext, body: object) {
  const experience = await createJson(api, API_ADMIN_EXPERIENCES, body);
  created.experienceIds.push(experience.id);
  return experience.id;
}

const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const experienceHeading = (page: Page) =>
  page.getByRole('heading', { level: 2, name: 'Experience', exact: true });
const techHeading = (page: Page) =>
  page.getByRole('heading', { level: 2, name: 'Experience with', exact: true });
const contact = (page: Page) => page.locator('section#contact');

/** 프로필이 없을 때 Footer에는 소개 칸·Contact Me 카드·이메일·GitHub가 없다. */
async function expectNoProfileInFooter(page: Page) {
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('heading', { name: 'About', exact: true })).toHaveCount(0);
  await expect(footer.getByRole('heading', { name: 'Contact Me' })).toHaveCount(0);
  await expect(footer.locator('a[href^="mailto:"]')).toHaveCount(0);
  await expect(footer.getByRole('link', { name: 'GitHub', exact: true })).toHaveCount(0);
  await expect(footer.getByRole('button', { name: '주소 복사' })).toHaveCount(0);
}

/** 캐시 갱신이 늦을 수 있어 /about을 다시 열며 조건이 맞을 때까지 기다린다. */
async function expectAbout(page: Page, check: () => Promise<boolean>, message: string) {
  await expect
    .poll(
      async () => {
        await page.goto('/about');
        return check();
      },
      { timeout: REFLECT_TIMEOUT_MS, intervals: POLL_INTERVALS_MS, message },
    )
    .toBe(true);
}

test('① 프로필이 없으면 /about은 상태 404와 사이트 404 화면이고 다른 주소로 보내지 않으며, Footer 소개·연락처와 글 하단 작성자 소개는 빠진다', async ({
  page,
  request,
  browser,
}) => {
  const direct = await request.get('/about', { maxRedirects: 0 });
  expect(direct.status()).toBe(NOT_FOUND_STATUS);

  const response = await page.goto('/about');
  expect(response?.status()).toBe(NOT_FOUND_STATUS);
  expect(new URL(page.url()).pathname).toBe('/about');
  const main = page.locator('main');
  await expect(main.getByText('404', { exact: true })).toBeVisible();
  await expect(main.getByText(`${NOT_FOUND_TEXT}.`)).toBeVisible();
  await expect(page.locator('h1')).toHaveCount(0);
  await expect(contact(page)).toHaveCount(0);

  // M4-07b: 같은 "프로필 없음"이 Footer와 글 하단에도 퍼진다 — 소개 칸·Contact Me 카드와 작성자 소개가 빠지고 페이지는 그대로 열린다.
  // (Footer 칸 생략과 위치는 단위 테스트가 값 조합별로 보고, 여기서는 진짜 백엔드의 404 PROFILE_NOT_FOUND가 null로 이어지는지 본다.
  //  프론트 데이터 캐시에 프로필이 없는 첫 방문이어야 해서 이 파일 첫 테스트에 둔다.)
  await page.setViewportSize(DESKTOP);
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('heading', { name: 'Quick Link' })).toBeVisible();
  await expectNoProfileInFooter(page);
  for (const path of ['/blog', `/blog/${SEED.publishedFirst.slug}`]) {
    const opened = await page.goto(path);
    expect(opened?.status(), `${path} 응답`).toBe(OK_STATUS);
    await expect(footer.getByRole('heading', { name: 'Quick Link' })).toBeVisible();
    await expectNoProfileInFooter(page);
  }
  // 본문 첫 줄 `# 제목`도 h1이라 글 머리(header)의 제목만 본다.
  await expect(page.locator('main article header h1')).toHaveText(SEED.publishedFirst.title);
  await expect(page.getByTestId('author-info')).toHaveCount(0);
  // 소개 칸이 없으면 Links 묶음이 콘텐츠 왼쪽에서 바로 시작한다(기존 모양 그대로).
  const offsets = await page.evaluate(() => {
    const root = document.querySelector('footer')!;
    const container = root.querySelector<HTMLElement>('.container-site')!;
    const style = getComputedStyle(container);
    const contentLeft =
      container.getBoundingClientRect().left +
      parseFloat(style.paddingLeft) +
      parseFloat(style.borderLeftWidth);
    const quick = Array.from(root.querySelectorAll('h2')).find(
      (h) => h.textContent === 'Quick Link',
    )!;
    return {
      contentLeft,
      linksLeft: quick.parentElement!.parentElement!.getBoundingClientRect().left,
    };
  });
  expect(Math.abs(offsets.linksLeft - offsets.contentLeft)).toBeLessThanOrEqual(1);

  // 자바스크립트를 꺼도 상태 코드는 404다(본문은 generateMetadata의 notFound 때문에 비어 있다)
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const noJs = await (await context.newPage()).goto('/about');
    expect(noJs?.status()).toBe(NOT_FOUND_STATUS);
  } finally {
    await context.close();
  }
});

test('② 관리자 API로 저장한 프로필·경력이 /about에 나온다(작성자 소개·경력·연락처, 기술이 없으면 기술 섹션은 없다)', async ({
  page,
  request,
  context,
}) => {
  await saveProfile(context.request, PROFILE);
  await addExperience(context.request, EXPERIENCE_A);
  await addExperience(context.request, EXPERIENCE_B);
  await runBackendJobs(request);

  await page.setViewportSize(DESKTOP);
  await expectAbout(page, () => h1(page).isVisible(), '/about에 프로필이 나온다');

  await expect(page.locator('h1')).toHaveCount(1);
  await expect(h1(page)).toHaveText(PROFILE.name);
  const author = page.getByTestId('author-info');
  await expect(author.getByText(PROFILE.title, { exact: true })).toBeVisible();
  await expect(author.locator('p')).toHaveText(PROFILE.bio);
  await expect(author.getByRole('link', { name: 'GitHub (새 탭)' })).toHaveAttribute(
    'href',
    PROFILE.socialLinks[0]!.url,
  );

  await expect(experienceHeading(page)).toBeVisible();
  const items = page.getByRole('list', { name: '경력' }).getByRole('listitem');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0).getByRole('heading', { level: 3 })).toHaveText(
    `${EXPERIENCE_A.role} at ${EXPERIENCE_A.company}`,
  );
  await expect(items.nth(0)).toContainText('2024.03 – 진행 중');
  await expect(items.nth(0)).toContainText('Fs 알파 설명 둘째 줄');
  await expect(items.nth(1)).toContainText('2021.09 – 2024.02');

  await expect(techHeading(page)).toHaveCount(0);
  const section = contact(page);
  await expect(section.getByRole('link', { name: PROFILE.email })).toHaveAttribute(
    'href',
    `mailto:${PROFILE.email}`,
  );
  await expect(section.getByRole('link', { name: '이력서 다운로드' })).toHaveAttribute(
    'href',
    PROFILE.resumeUrl,
  );

  const meta = await page.evaluate(() => ({
    title: document.title,
    description: document.querySelector('meta[name="description"]')?.getAttribute('content'),
  }));
  expect(meta.title).toBe('About | jblog');
  expect(meta.description).toBe(PROFILE.bio.replace(/\n/g, ' '));
});

test('③ 프로필·경력을 수정하면 /about에 반영된다(경력 순서 변경·삭제 포함)', async ({
  page,
  request,
  context,
}) => {
  await saveProfile(context.request, PROFILE);
  const idA = await addExperience(context.request, EXPERIENCE_A);
  const idB = await addExperience(context.request, EXPERIENCE_B);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expectAbout(page, () => h1(page).isVisible(), '처음 값이 나온다');

  await saveProfile(context.request, NEW_PROFILE);
  const patched = await context.request.patch(`${API_ADMIN_EXPERIENCES}/${idA}`, {
    headers: CSRF_HEADERS,
    data: { role: 'Fs Staff Developer' },
  });
  expect(patched.ok()).toBe(true);
  const reordered = await context.request.patch(`${API_ADMIN_EXPERIENCES}/order`, {
    headers: CSRF_HEADERS,
    data: { ids: [idB, idA] },
  });
  expect(reordered.ok(), `순서 변경 ${reordered.status()}`).toBe(true);
  await runBackendJobs(request);

  const items = page.getByRole('list', { name: '경력' }).getByRole('listitem');
  await expectAbout(
    page,
    async () => (await h1(page).textContent()) === NEW_PROFILE.name,
    '수정한 프로필이 나온다',
  );
  await expectAbout(
    page,
    async () => ((await items.first().textContent()) ?? '').includes(EXPERIENCE_B.company),
    '바꾼 경력 순서가 나온다',
  );
  await expect(page.getByTestId('author-info').getByText(NEW_PROFILE.title)).toBeVisible();
  await expect(page.getByTestId('author-info').getByRole('link')).toHaveCount(1);
  await expect(
    page.getByTestId('author-info').getByRole('link', { name: 'YouTube (새 탭)' }),
  ).toBeVisible();
  await expect(contact(page).getByRole('link', { name: NEW_PROFILE.email })).toBeVisible();
  await expect(contact(page).getByRole('link', { name: '이력서 다운로드' })).toHaveCount(0);
  await expect(items.nth(1).getByRole('heading', { level: 3 })).toHaveText(
    `Fs Staff Developer at ${EXPERIENCE_A.company}`,
  );

  const removed = await context.request.delete(`${API_ADMIN_EXPERIENCES}/${idB}`, {
    headers: CSRF_HEADERS,
  });
  expect(removed.ok()).toBe(true);
  created.experienceIds = created.experienceIds.filter((id) => id !== idB);
  await runBackendJobs(request);
  await expectAbout(page, async () => (await items.count()) === 1, '삭제한 경력이 사라진다');
});

test('④ 경력이 0개면 경력 섹션이 제목까지 없고, 기술이 있으면 기술 섹션이 생긴다', async ({
  page,
  request,
  context,
}) => {
  await saveProfile(context.request, PROFILE);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expectAbout(page, () => h1(page).isVisible(), '프로필만 있는 /about이 나온다');

  await expect(experienceHeading(page)).toHaveCount(0);
  await expect(page.getByRole('list', { name: '경력' })).toHaveCount(0);
  await expect(techHeading(page)).toHaveCount(0);
  await expect(contact(page)).toBeVisible();
  await expect(page.locator('h1')).toHaveCount(1);

  const tech = await createJson(context.request, API_ADMIN_TECH_STACKS, {
    ...TECH,
    showOnHome: false,
  });
  created.techIds.push(tech.id);
  await addExperience(context.request, EXPERIENCE_A);
  await runBackendJobs(request);

  // 홈 노출이 아닌 기술도 /about에는 나온다(전체 목록)
  await expectAbout(page, () => techHeading(page).isVisible(), '기술 섹션이 생긴다');
  await expect(
    page.getByRole('list', { name: '기술 스택' }).getByRole('img', { name: TECH.name }),
  ).toBeVisible();
  await expect(experienceHeading(page)).toBeVisible();
});

test('⑤ Home Hero의 "연락하기"와 Contact 메뉴로 들어오면 연락처 제목이 Navbar에 가려지지 않는다', async ({
  page,
  request,
  context,
}) => {
  await saveProfile(context.request, PROFILE);
  await addExperience(context.request, EXPERIENCE_A);
  const flags = await context.request.patch(API_ADMIN_SITE_SETTINGS, {
    headers: CSRF_HEADERS,
    data: { showHomeProfile: true },
  });
  expect(flags.ok()).toBe(true);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expect
    .poll(
      async () => {
        await page.goto('/');
        return page.getByRole('link', { name: '연락하기' }).isVisible();
      },
      { timeout: REFLECT_TIMEOUT_MS, intervals: POLL_INTERVALS_MS },
    )
    .toBe(true);

  await page.getByRole('link', { name: '연락하기' }).click();
  await page.waitForLoadState('networkidle');

  await expect(page).toHaveURL(/\/about#contact$/);
  const heading = contact(page).getByRole('heading', { name: 'Contact' });
  await expect(heading).toBeInViewport();
  const [navbar, box] = await Promise.all([
    page.locator('header').first().boundingBox(),
    heading.boundingBox(),
  ]);
  expect(box!.y).toBeGreaterThanOrEqual(navbar!.y + navbar!.height - 1);
});
