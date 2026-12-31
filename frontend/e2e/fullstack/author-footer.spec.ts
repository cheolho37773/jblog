import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  CSRF_HEADERS,
  SEED,
  loginAsTestAdmin,
  resetFullstackData,
  runBackendJobs,
} from './helpers';

// M4-07b ① 선작성: 글 하단 작성자 소개와 Footer 연락처를 진짜 백엔드(NODE_ENV=test)·PostgreSQL과 함께 확인한다.
// 관리자 API로 저장·수정한 프로필(값은 모두 명백한 더미)이 같은 조회 하나로 글 상세 하단과 모든 공개 화면의 Footer에 반영된다.
// 프로필이 없는 상태(생략)는 about.spec ①이 첫 테스트로 본다 — 프로필은 삭제 API가 없고 reset이 프론트 캐시(tag profile)를 비우지 않아,
//   이 파일에서는 "없음"을 만들 수 없다(about.spec이 먼저 저장한 값이 프론트 캐시에 남을 수 있어, 아래 테스트는 항상 자기 값을 저장한 뒤 그 값이 나올 때까지 기다린다).
// 설정·콘텐츠는 백엔드 전역 상태이므로 serial로 돌린다. 가정: 프로필 저장은 태그 profile을 무효화하고 runBackendJobs 뒤 몇 초 안에 공개 화면에 반영된다(폴링).
//   이 파일이 저장한 프로필은 뒤 파일의 프론트 캐시에 남을 수 있다(about.spec이 이미 같은 상태를 남긴다).

test.describe.configure({ mode: 'serial' });

const API_ADMIN_PROFILE = '/api/admin/profile';
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const OK_STATUS = 200;
const POST_PATH = `/blog/${SEED.publishedFirst.slug}`;

const PROFILE = {
  name: 'Af Kim',
  title: 'Af Backend Developer',
  headline: 'Af **headline**',
  intro: 'Af 소개 첫째 줄\nAf 소개 둘째 줄',
  bio: 'Af 작성자 소개 첫 줄\nAf 작성자 소개 둘째 줄',
  email: 'af-contact@example.com',
  avatarUrl: null,
  resumeUrl: 'https://resume.example.invalid/af.pdf',
  socialLinks: [
    { type: 'linkedin', url: 'https://linkedin.example.invalid/in/af' },
    { type: 'github', url: 'https://github.example.invalid/af' },
  ],
};
// 수정본: 이름·소개·이메일이 바뀌고 GitHub 링크가 없어진다(Footer에서 GitHub 아이콘이 빠지고 이메일만 남아야 한다).
const NEW_PROFILE = {
  ...PROFILE,
  name: 'Af Park',
  title: 'Af Platform Engineer',
  intro: 'Af 수정된 소개',
  bio: 'Af 수정된 작성자 소개',
  email: 'af-new-contact@example.com',
  socialLinks: [{ type: 'youtube', url: 'https://youtube.example.invalid/@af' }],
};

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

async function saveProfile(api: APIRequestContext, body: object) {
  const response = await api.put(API_ADMIN_PROFILE, { headers: CSRF_HEADERS, data: body });
  expect(response.ok(), `프로필 저장 ${response.status()}`).toBe(true);
}

const author = (page: Page) => page.getByTestId('author-info');
/** 작성자 소개가 아직 없으면 빈 문자열이다(innerText는 요소를 기다리므로 먼저 개수를 본다). */
const authorText = async (page: Page) =>
  (await author(page).count()) === 0 ? '' : author(page).innerText();
const footer = (page: Page) => page.getByRole('contentinfo');
const aboutText = (page: Page) =>
  footer(page)
    .getByRole('heading', { name: 'About', exact: true })
    .locator('xpath=..')
    .locator('p');
const emailLink = (page: Page) => footer(page).locator('a[href^="mailto:"]');
const githubLink = (page: Page) => footer(page).getByRole('link', { name: 'GitHub', exact: true });

/** 캐시 갱신이 늦을 수 있어 주소를 다시 열며 조건이 맞을 때까지 기다린다. */
async function expectReflected(page: Page, path: string, check: () => Promise<boolean>) {
  await expect
    .poll(
      async () => {
        const response = await page.goto(path);
        expect(response?.status(), `${path} 응답`).toBe(OK_STATUS);
        return check();
      },
      {
        timeout: REFLECT_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
        message: `${path}에 저장한 값이 나온다`,
      },
    )
    .toBe(true);
}

test('① 저장한 프로필이 글 하단 작성자 소개와 Footer(소개·이메일·GitHub)에 나온다', async ({
  page,
  request,
  context,
}) => {
  await saveProfile(context.request, PROFILE);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);

  await expectReflected(page, POST_PATH, async () =>
    (await authorText(page)).includes(PROFILE.name),
  );

  // 글 하단: 이름은 h2(글 제목이 h1), 직함·소개문·소셜(저장 순서 그대로)
  await expect(page.locator('main article header h1')).toHaveText(SEED.publishedFirst.title);
  await expect(author(page).getByRole('heading', { level: 2 })).toHaveText(PROFILE.name);
  await expect(author(page).getByText(PROFILE.title, { exact: true })).toBeVisible();
  await expect(author(page).locator('p')).toHaveText(PROFILE.bio);
  const social = author(page).getByRole('list', { name: '소셜 링크' }).getByRole('link');
  await expect(social).toHaveCount(2);
  await expect(social.nth(0)).toHaveAccessibleName('LinkedIn (새 탭)');
  await expect(social.nth(1)).toHaveAccessibleName('GitHub (새 탭)');
  // 작성자 소개는 본문 다음, 이전/다음 앞이다
  const [body, box] = await Promise.all([
    page.getByTestId('post-body').boundingBox(),
    author(page).boundingBox(),
  ]);
  expect(box!.y).toBeGreaterThan(body!.y + body!.height - 1);

  // Footer: 소개는 프로필 intro, 이메일과 GitHub만(LinkedIn은 Footer에 없다)
  await expect(aboutText(page)).toHaveText(PROFILE.intro);
  await expect(emailLink(page)).toHaveAttribute('href', `mailto:${PROFILE.email}`);
  await expect(emailLink(page)).toHaveText(PROFILE.email);
  await expect(githubLink(page)).toHaveAttribute('href', PROFILE.socialLinks[1]!.url);
  await expect(footer(page).getByRole('link', { name: /LinkedIn/ })).toHaveCount(0);
  await expect(footer(page).locator('a[target="_blank"]')).toHaveCount(1);
  await expect(footer(page).getByRole('button', { name: '주소 복사' })).toBeVisible();

  // 같은 값이 다른 공개 화면의 Footer에도 나온다(글 상세 밖에는 작성자 소개가 없다)
  for (const path of ['/', '/blog', '/about']) {
    const response = await page.goto(path);
    expect(response?.status(), `${path} 응답`).toBe(OK_STATUS);
    await expect(aboutText(page), path).toHaveText(PROFILE.intro);
    await expect(emailLink(page), path).toHaveText(PROFILE.email);
    await expect(githubLink(page), path).toBeVisible();
  }
  await page.goto('/blog');
  await expect(author(page)).toHaveCount(0);
});

test('② 프로필을 수정하면 글 하단과 Footer가 함께 바뀌고, GitHub 링크를 지우면 Footer에는 이메일만 남는다', async ({
  page,
  request,
  context,
}) => {
  await saveProfile(context.request, PROFILE);
  await runBackendJobs(request);
  await page.setViewportSize(DESKTOP);
  await expectReflected(page, POST_PATH, async () =>
    (await authorText(page)).includes(PROFILE.name),
  );
  await expect(githubLink(page)).toBeVisible();

  await saveProfile(context.request, NEW_PROFILE);
  await runBackendJobs(request);

  await expectReflected(page, POST_PATH, async () =>
    (await authorText(page)).includes(NEW_PROFILE.name),
  );
  await expect(author(page).locator('p')).toHaveText(NEW_PROFILE.bio);
  await expect(author(page).getByRole('list', { name: '소셜 링크' }).getByRole('link')).toHaveCount(
    1,
  );
  await expect(aboutText(page)).toHaveText(NEW_PROFILE.intro);
  await expect(emailLink(page)).toHaveText(NEW_PROFILE.email);
  await expect(emailLink(page)).toHaveAttribute('href', `mailto:${NEW_PROFILE.email}`);
  // GitHub가 없으면 아이콘 없이 이메일만, YouTube 같은 다른 소셜은 Footer에 나오지 않는다
  await expect(githubLink(page)).toHaveCount(0);
  await expect(footer(page).getByRole('link', { name: /YouTube/ })).toHaveCount(0);
  await expect(footer(page).locator('a[target="_blank"]')).toHaveCount(0);
  await expect(footer(page).getByRole('button', { name: '주소 복사' })).toBeVisible();
  // 이전 값이 어디에도 남아 있지 않다
  const visibleText = await page.locator('body').innerText();
  for (const old of [PROFILE.name, PROFILE.email, PROFILE.intro.split('\n')[0]!]) {
    expect(visibleText).not.toContain(old);
  }
});
