import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  CSRF_HEADERS,
  SEED,
  loginAsTestAdmin,
  resetFullstackData,
  runBackendJobs,
} from './helpers';

// M4-08b ① 선작성: 관리자 프로필 화면(/admin/profile)을 진짜 백엔드(NODE_ENV=test)·PostgreSQL·업로드 저장소와 함께 확인한다.
// ① 프로필이 없을 때(404) 안내와 빈 폼 → 화면에서 입력·저장 → 공개 `/about`·글 하단 작성자 소개·Footer에 반영.
// ② 화면에서 수정(이름·소개·소셜 링크 추가·삭제) → 공개 화면이 따라 바뀐다.
// ③ 화면에서 PDF를 올려 저장하면 공개 화면의 "이력서 다운로드" 링크로 같은 파일을 받을 수 있고, 지우면 링크가 사라진다.
// ④ 클라이언트 주소·이메일 검사가 서버 규칙(isAllowedUrl·IsEmail)과 같은 값을 받고 거른다: 같은 값을 API에 직접 보내 상태와 비교한다.
// 값은 모두 명백한 더미(접두어 Fs)다. 설정·콘텐츠는 백엔드 전역 상태이므로 serial로 돌린다.
// 가정 1: 프로필은 삭제 API가 없어 저장한 값이 DB에 남지만 다음 스펙의 reset이 지운다. reset은 프론트 캐시(tag profile)를 비우지 않으므로,
//   공개 화면 확인은 항상 자기 값이 나올 때까지 폴링한다(about.spec·author-footer.spec과 같은 방식). 관리자 화면은 브라우저가 백엔드를 직접 부르므로 캐시와 무관하다.
// 가정 2: 이 파일은 about.spec.ts(첫 파일, "프로필 없음 404"를 본다)보다 뒤에 돈다(파일 이름 순).
// 가정 3: 문서 업로드 응답 주소는 `/uploads/`로 시작하고 같은 주소로 내려받을 수 있다(첨부 헤더).

test.describe.configure({ mode: 'serial' });

const ADMIN_UI_PATH = '/admin/profile';
const API_ADMIN_PROFILE = '/api/admin/profile';
const API_MEDIA = '/api/admin/media';
const API_ADMIN_SITE_SETTINGS = '/api/admin/site-settings';
const OK = 200;
const FLOW_TIMEOUT_MS = 15_000;
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const POST_PATH = `/blog/${SEED.publishedFirst.slug}`;
const PDF_BODY = '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';

const TEXT = {
  notFound: '아직 프로필이 없습니다. 저장하면 공개 화면에 표시됩니다.',
  saved: '프로필을 저장했습니다.',
  pdfUploaded: 'PDF를 올렸습니다. 저장해야 공개 화면에 반영됩니다.',
  link: 'http(s) 주소를 입력해 주세요.',
  media: 'http(s) 주소나 업로드한 파일 주소를 입력해 주세요.',
  email: '이메일 주소를 확인해 주세요.',
} as const;

const INPUT = {
  name: 'Fs Kim',
  title: 'Fs Backend Developer',
  headline: 'Fs **headline** 첫 줄\nFs 둘째 줄',
  intro: 'Fs 소개문',
  bio: 'Fs 작성자 소개 첫 줄',
  email: 'fs-admin@example.com',
};
const EDITED = {
  name: 'Fs Park',
  intro: 'Fs 수정된 소개문',
  bio: 'Fs 수정된 작성자 소개',
  email: 'fs-admin-new@example.com',
};
const API_PROFILE = {
  ...INPUT,
  avatarUrl: null,
  resumeUrl: null,
  socialLinks: [{ type: 'github', url: 'https://github.example.invalid/fs' }],
};

test.beforeEach(async ({ request, context }) => {
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const saveButton = (page: Page) => page.getByRole('button', { name: /^저장( 중…)?$/ });
// AdminShell의 캐시 갱신 실패 배너(div)도 빈 polite 영역을 갖는다. 이 화면의 안내(Notices)는 p다(M4-U8b: 레이아웃이 바뀌어 section에 기대지 않는다).
const polite = (page: Page) => page.locator('main p[aria-live="polite"]');
const footer = (page: Page) => page.getByRole('contentinfo');
const author = (page: Page) => page.getByTestId('author-info');
const aboutText = (page: Page) =>
  footer(page)
    .getByRole('heading', { name: 'About', exact: true })
    .locator('xpath=..')
    .locator('p');
const emailLink = (page: Page) => footer(page).locator('a[href^="mailto:"]');
const linkUrl = (page: Page, n: number) =>
  page.getByRole('textbox', { name: `${n}번째 링크 주소` });

async function openAdmin(page: Page) {
  await page.setViewportSize(DESKTOP);
  await page.goto(ADMIN_UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '프로필' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  await expect(field(page, '이름')).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
}

async function saveViaApi(api: APIRequestContext, body: object) {
  const response = await api.put(API_ADMIN_PROFILE, { headers: CSRF_HEADERS, data: body });
  expect(response.ok(), `프로필 저장 ${response.status()}`).toBe(true);
}

/** 캐시 갱신이 늦을 수 있어 공개 화면을 다시 열며 조건이 맞을 때까지 기다린다. */
async function expectReflected(page: Page, path: string, check: () => Promise<boolean>) {
  await expect
    .poll(
      async () => {
        const response = await page.goto(path);
        expect(response?.status(), `${path} 응답`).toBe(OK);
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

const aboutHas = (page: Page, text: string) => async () =>
  (await page.locator('main').innerText()).includes(text);

async function fillAll(page: Page, values: typeof INPUT) {
  await field(page, '이름').fill(values.name);
  await field(page, '직함').fill(values.title);
  await field(page, 'Hero 헤드라인').fill(values.headline);
  await field(page, '소개문').fill(values.intro);
  await field(page, 'Bio').fill(values.bio);
  await field(page, '이메일').fill(values.email);
}

test('① 프로필이 없으면 안내와 빈 폼이 보이고, 입력해 저장하면 /about·글 하단 작성자 소개·Footer에 반영된다', async ({
  page,
  request,
  context,
}) => {
  await openAdmin(page);
  await expect(page.getByText(TEXT.notFound)).toBeVisible();
  await expect(field(page, '이름')).toHaveValue('');
  await fillAll(page, INPUT);
  await page.getByRole('button', { name: '링크 추가' }).click();
  await linkUrl(page, 1).fill('https://github.example.invalid/fs');

  await saveButton(page).click();

  await expect(polite(page)).toHaveText(TEXT.saved, { timeout: FLOW_TIMEOUT_MS });
  await expect(page.getByText(TEXT.notFound)).toHaveCount(0);
  const stored = await context.request.get(API_ADMIN_PROFILE);
  expect(stored.status()).toBe(OK);
  expect(await stored.json()).toMatchObject(API_PROFILE);
  await runBackendJobs(request);

  await expectReflected(page, '/about', aboutHas(page, INPUT.name));
  await expect(page.locator('h1')).toHaveText(INPUT.name);
  await expect(author(page).getByText(INPUT.title, { exact: true })).toBeVisible();
  await expect(author(page).locator('p')).toHaveText(INPUT.bio);
  await expect(footer(page).getByRole('link', { name: INPUT.email })).toHaveAttribute(
    'href',
    `mailto:${INPUT.email}`,
  );
  await expectReflected(page, POST_PATH, async () =>
    ((await author(page).count()) === 0 ? '' : await author(page).innerText()).includes(INPUT.name),
  );
  await expect(author(page).locator('p')).toHaveText(INPUT.bio);
  await expect(aboutText(page)).toHaveText(INPUT.intro);
  await expect(emailLink(page)).toHaveText(INPUT.email);
});

test('② 저장된 프로필을 화면에서 수정하면(이름·소개·이메일·소셜 링크 추가·삭제) 공개 화면이 따라 바뀐다', async ({
  page,
  request,
  context,
}) => {
  await saveViaApi(context.request, API_PROFILE);
  await openAdmin(page);
  await expect(field(page, '이름')).toHaveValue(INPUT.name);
  await expect(page.getByText(TEXT.notFound)).toHaveCount(0);

  await field(page, '이름').fill(EDITED.name);
  await field(page, '소개문').fill(EDITED.intro);
  await field(page, 'Bio').fill(EDITED.bio);
  await field(page, '이메일').fill(EDITED.email);
  await page.getByRole('button', { name: '1번째 링크 삭제' }).click();
  await page.getByRole('button', { name: '링크 추가' }).click();
  await page.getByRole('combobox', { name: '1번째 링크 종류' }).selectOption('youtube');
  await linkUrl(page, 1).fill('https://youtube.example.invalid/@fs');
  await saveButton(page).click();

  await expect(polite(page)).toHaveText(TEXT.saved, { timeout: FLOW_TIMEOUT_MS });
  await runBackendJobs(request);
  const stored = await (await context.request.get(API_ADMIN_PROFILE)).json();
  expect(stored).toMatchObject({
    ...EDITED,
    socialLinks: [{ type: 'youtube', url: 'https://youtube.example.invalid/@fs' }],
  });

  await expectReflected(page, POST_PATH, async () =>
    ((await author(page).count()) === 0 ? '' : await author(page).innerText()).includes(
      EDITED.name,
    ),
  );
  await expect(author(page).locator('p')).toHaveText(EDITED.bio);
  await expect(author(page).getByRole('link', { name: 'YouTube (새 탭)' })).toHaveAttribute(
    'href',
    'https://youtube.example.invalid/@fs',
  );
  await expect(author(page).getByRole('link', { name: /GitHub/ })).toHaveCount(0);
  await expect(aboutText(page)).toHaveText(EDITED.intro);
  await expect(emailLink(page)).toHaveText(EDITED.email);
});

test('③ 화면에서 PDF를 올려 저장하면 공개 이력서 링크로 받을 수 있고, 이력서를 지우면 링크가 사라진다', async ({
  page,
  request,
  context,
}) => {
  await saveViaApi(context.request, API_PROFILE);
  await openAdmin(page);

  await page.locator('input[type="file"]').setInputFiles({
    name: 'fs-resume.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(PDF_BODY),
  });

  await expect(polite(page)).toHaveText(TEXT.pdfUploaded, { timeout: FLOW_TIMEOUT_MS });
  const uploadedUrl = await field(page, '이력서 URL').inputValue();
  expect(uploadedUrl).toMatch(/^\/uploads\/.+/);
  await saveButton(page).click();
  await expect(polite(page)).toHaveText(TEXT.saved, { timeout: FLOW_TIMEOUT_MS });
  await runBackendJobs(request);

  await expectReflected(
    page,
    '/about',
    async () => (await page.getByRole('link', { name: '이력서 다운로드' }).count()) > 0,
  );
  const link = page.locator('section#contact').getByRole('link', { name: '이력서 다운로드' });
  await expect(link).toHaveAttribute('href', uploadedUrl);
  const download = await page.request.get(uploadedUrl);
  expect(download.status()).toBe(OK);
  expect(download.headers()['content-disposition']).toMatch(/^attachment/);
  expect((await download.body()).toString('latin1')).toContain('%PDF-1.4');

  await openAdmin(page);
  await expect(field(page, '이력서 URL')).toHaveValue(uploadedUrl);
  await page.getByRole('button', { name: '이력서 지우기' }).click();
  await saveButton(page).click();
  await expect(polite(page)).toHaveText(TEXT.saved, { timeout: FLOW_TIMEOUT_MS });
  await runBackendJobs(request);
  await expectReflected(
    page,
    '/about',
    async () => (await page.getByRole('link', { name: '이력서 다운로드' }).count()) === 0,
  );
});

test('③-2 PDF가 아닌 파일·너무 큰 파일은 화면에서 거르고, 서버가 거부하는 가짜 PDF는 안내를 보인다', async ({
  page,
  context,
}) => {
  await saveViaApi(context.request, API_PROFILE);
  await openAdmin(page);
  const uploads: string[] = [];
  page.on('request', (req) => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === API_MEDIA)
      uploads.push(req.url());
  });

  await page.locator('input[type="file"]').setInputFiles({
    name: 'fs-photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not really an image'),
  });
  await expect(
    page.getByRole('alert').filter({ hasText: 'PDF 파일만 올릴 수 있습니다.' }),
  ).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'fs-big.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
  });
  await expect(
    page.getByRole('alert').filter({ hasText: '10MB 이하 PDF만 올릴 수 있습니다.' }),
  ).toBeVisible();
  expect(uploads).toEqual([]);

  // 형식 선언만 PDF이고 내용이 PDF가 아니면 서버가 400 MEDIA_INVALID로 거부한다.
  await page.locator('input[type="file"]').setInputFiles({
    name: 'fs-fake.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('plain text pretending to be a pdf'),
  });
  await expect(
    page.getByRole('alert').filter({ hasText: 'PDF 파일만 올릴 수 있습니다.' }),
  ).toBeVisible();
  await expect(field(page, '이력서 URL')).toHaveValue('');
  await expect.poll(() => uploads.length).toBe(1);
});

// ④ 클라이언트 검사가 서버와 같은 값을 받고 거르는지: 같은 값을 API로 직접 보내 서버 판정과 화면 판정을 맞춰 본다.
const MEDIA_URL_CASES: Array<[value: string, accepted: boolean]> = [
  ['https://example.com/a.png', true],
  ['http://example.com', true],
  ['https://example.com/a?x=1#h', true],
  ['/uploads/2026/12/a.png', true],
  ['/uploads/한글.pdf', true],
  ['ftp://example.com/a.png', false],
  ['javascript:alert(1)', false],
  ['example.com/a.png', false],
  ['//example.com/a.png', false],
  ['HTTPS://example.com/a.png', false],
  ['http:///a.png', false],
  ['https://?x=1', false],
  ['/uploads/', false],
  ['/uploads/a b.png', false],
  ['/other/a.png', false],
  [`https://example.com/${'a'.repeat(480)}`, true],
  [`https://example.com/${'a'.repeat(481)}`, false],
];
const LINK_URL_CASES: Array<[value: string, accepted: boolean]> = [
  ['https://github.com/example', true],
  ['http://example.com', true],
  ['/uploads/a.png', false],
  ['ftp://example.com', false],
  ['https://', false],
  ['mailto:dev@example.com', false],
];
const EMAIL_CASES: Array<[value: string, accepted: boolean]> = [
  ['dev@example.com', true],
  ['a.b+c@sub.example.co.kr', true],
  ['plain', false],
  ['a@b', false],
  ['@example.com', false],
  ['a b@example.com', false],
];

test('④ 아바타·이력서·소셜 링크·이메일 검사가 서버 규칙과 같은 값을 받고 거른다', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const api = context.request;
  const serverAccepts = async (patch: object) =>
    (
      await api.put(API_ADMIN_PROFILE, {
        headers: CSRF_HEADERS,
        data: { ...API_PROFILE, ...patch },
      })
    ).status() === OK;
  await saveViaApi(api, API_PROFILE);
  // 유효한 아바타 주소를 넣으면 미리보기가 그 주소를 불러오려 한다. 외부 주소로는 나가지 않게 막는다.
  await page.route(
    (url) => !['localhost', '127.0.0.1'].includes(url.hostname),
    (route) => route.abort(),
  );
  await openAdmin(page);

  /** 화면에서 한 필드를 값으로 바꿔 저장해 본다. 오류 표시(aria-invalid)가 없고 저장됐는지 돌려준다. */
  async function screenAccepts(label: string, value: string, validValue: string) {
    await field(page, label).fill(validValue);
    await field(page, label).fill(value);
    await saveButton(page).click();
    await expect
      .poll(
        async () => {
          if ((await field(page, label).getAttribute('aria-invalid')) === 'true') return 'invalid';
          return (await polite(page).innerText()).length > 0 ? 'done' : 'wait';
        },
        { timeout: FLOW_TIMEOUT_MS },
      )
      .not.toBe('wait');
    const accepted = (await field(page, label).getAttribute('aria-invalid')) !== 'true';
    // 다음 칸 검사에 잘못된 값이 남지 않게 이 칸을 유효한 값으로 되돌리고, 오류가 지워졌는지 확인한다.
    await field(page, label).fill(validValue);
    await expect(field(page, label)).not.toHaveAttribute('aria-invalid', 'true');
    return accepted;
  }

  for (const [value, expected] of MEDIA_URL_CASES) {
    for (const [label, key] of [
      ['아바타 URL', 'avatarUrl'],
      ['이력서 URL', 'resumeUrl'],
    ] as const) {
      expect(await serverAccepts({ [key]: value }), `서버 ${key} ${value.slice(0, 40)}`).toBe(
        expected,
      );
      expect(await screenAccepts(label, value, ''), `화면 ${label} ${value.slice(0, 40)}`).toBe(
        expected,
      );
    }
  }
  for (const [value, expected] of LINK_URL_CASES) {
    expect(
      await serverAccepts({ socialLinks: [{ type: 'github', url: value }] }),
      `서버 소셜 ${value}`,
    ).toBe(expected);
    expect(
      await screenAccepts('1번째 링크 주소', value, 'https://github.example.invalid/fs'),
      `화면 소셜 ${value}`,
    ).toBe(expected);
  }
  for (const [value, expected] of EMAIL_CASES) {
    expect(await serverAccepts({ email: value }), `서버 이메일 ${value}`).toBe(expected);
    expect(await screenAccepts('이메일', value, INPUT.email), `화면 이메일 ${value}`).toBe(
      expected,
    );
  }
});

test('⑤ 저장한 헤드라인·소개문의 강조와 줄 나눔이 관리자 미리보기와 공개 Home에서 같다 (M4-U8b 규약 8·14)', async ({
  page,
  request,
  context,
}) => {
  const api = context.request;
  const headline = '**강조** 첫 줄\n\n짝 없는 ** 둘째 줄\n빈 **** 셋째 **둘** 그리고 **셋**';
  const intro = 'Fs 소개 첫 줄\nFs 소개 둘째 줄';
  const homeSettings = (showHomeProfile: boolean) =>
    api.patch(API_ADMIN_SITE_SETTINGS, { headers: CSRF_HEADERS, data: { showHomeProfile } });
  // Home 섹션 스위치(프로필)는 처음 꺼져 있다. 켜고, 어떤 결과로 끝나든 끈다.
  try {
    await saveViaApi(api, { ...API_PROFILE, headline, intro });
    await openAdmin(page);
    const preview = page.getByTestId('profile-preview');
    await expect(preview).toBeVisible();
    const lines = (text: string) =>
      text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
    const previewHeadline = preview.locator('.text-admin-title');
    const adminLines = lines(await previewHeadline.innerText());
    const adminEmphasis = await previewHeadline.locator('.text-gradient-primary').allTextContents();
    const adminIntro = lines(await preview.locator('.whitespace-pre-line').innerText());

    expect((await homeSettings(true)).status(), 'Home 프로필 스위치 켜기').toBe(OK);
    await runBackendJobs(request);
    await expectReflected(page, '/', async () => {
      const heading = page.locator('main h1');
      return (await heading.count()) > 0 && (await heading.innerText()).includes('둘째 줄');
    });
    const homeHeadline = page.locator('main h1');
    const homeLines = lines(await homeHeadline.innerText());
    const homeEmphasis = await homeHeadline.locator('.text-gradient-primary').allTextContents();
    const homeIntro = lines(await page.locator('main h1 ~ p').first().innerText());

    expect(adminLines).toEqual(homeLines);
    expect(adminEmphasis).toEqual(homeEmphasis);
    expect(adminEmphasis).toEqual(['강조', '둘', '셋']);
    expect(adminIntro).toEqual(homeIntro);
    expect(homeLines).toEqual(['강조 첫 줄', '짝 없는 ** 둘째 줄', '빈 **** 셋째 둘 그리고 셋']);
  } finally {
    await homeSettings(false);
    await runBackendJobs(request);
  }
});
