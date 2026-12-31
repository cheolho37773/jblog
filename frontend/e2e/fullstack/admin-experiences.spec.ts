import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { CSRF_HEADERS, loginAsTestAdmin, resetFullstackData, runBackendJobs } from './helpers';

// M4-09 ① 선작성: 관리자 경력 화면(/admin/experiences)을 진짜 백엔드(NODE_ENV=test)·PostgreSQL·업로드 저장소와 함께 확인한다.
// ① 화면에서 만든 경력이 공개 `/about`에 그 순서·기간·줄바꿈으로 보인다. ② 편집·순서·삭제가 /about에 반영된다.
// ③ 로고로 쓴 이미지의 사용처가 미디어 화면에 "1곳"으로 보이고, 삭제를 시도하면 사용처 "경력"이 안내된다.
// ④ 날짜·로고 주소 검사가 서버 규칙과 같은 값을 받고 거른다(같은 값을 API로 직접 보내 서버 판정을 본다. 화면 쪽 판정은 experience-form.spec.ts의 같은 목록).
// 값은 모두 명백한 더미(접두어 Fs)다. 콘텐츠는 백엔드 전역 상태이므로 serial로 돌리고, 어떤 결과로 끝나든 afterEach에서 만든 경력을 모두 지우고
// 캐시 갱신까지 처리한다(다른 풀스택 스펙에 남지 않게 한다. about.spec.ts와 같은 방식).
// 가정: 프로필(저장은 있고 삭제 API는 없음)은 /about이 열리려면 있어야 해서 시드로 넣는다. 경력 저장·삭제는 태그 experiences를 무효화하고
//   runBackendJobs 뒤 몇 초 안에 /about에 반영된다(폴링).

test.describe.configure({ mode: 'serial' });

const ADMIN_UI_PATH = '/admin/experiences';
const MEDIA_UI_PATH = '/admin/media';
const API_ADMIN_PROFILE = '/api/admin/profile';
const API_ADMIN_EXPERIENCES = '/api/admin/experiences';
const FLOW_TIMEOUT_MS = 15_000;
const REFLECT_TIMEOUT_MS = 20_000;
const POLL_INTERVALS_MS = [250, 500, 1_000];
const DESKTOP = { width: 1440, height: 900 };
const COVER_PNG = fs.readFileSync(
  path.join(__dirname, '..', 'fixtures', 'assets', 'cover-indigo.png'),
);
const EN_DASH = '\u2013';
const UPLOAD_URL_PATTERN = /^\/uploads\/.+/;

const DUMMY_PROFILE = {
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

const FIRST = {
  company: 'Fs Alpha Labs',
  role: 'Fs Senior Developer',
  startedOn: '2024-03-01',
  endedOn: '2025-08-31',
  description: 'Fs 알파 첫 줄\nFs 알파 둘째 줄',
};
const SECOND = {
  company: 'Fs Beta Works',
  role: 'Fs Developer',
  startedOn: '2021-09-01',
  description: 'Fs 베타 설명',
};

let createdIds: number[];

test.beforeEach(async ({ request, context }) => {
  createdIds = [];
  await resetFullstackData(request);
  await loginAsTestAdmin(context.request);
});

// 어떤 결과로 끝나든(화면에서 만든 경력 포함) Fs 경력을 모두 지우고 캐시 갱신 이벤트까지 처리한다.
test.afterEach(async ({ request, context }) => {
  const api = context.request;
  const listed = await api.get(API_ADMIN_EXPERIENCES);
  const remaining = listed.ok()
    ? ((await listed.json()) as Array<{ id: number; company: string }>)
    : [];
  const ids = new Set([
    ...createdIds,
    ...remaining.filter((item) => item.company.startsWith('Fs ')).map((item) => item.id),
  ]);
  for (const id of ids) {
    await api.delete(`${API_ADMIN_EXPERIENCES}/${id}`, { headers: CSRF_HEADERS });
  }
  await runBackendJobs(request);
});

async function saveProfile(api: APIRequestContext) {
  const response = await api.put(API_ADMIN_PROFILE, { headers: CSRF_HEADERS, data: DUMMY_PROFILE });
  expect(response.ok(), `프로필 저장 ${response.status()}`).toBe(true);
}

const table = (page: Page) => page.getByRole('table');
const rowNames = (page: Page): Promise<string[]> =>
  table(page)
    .getByRole('row')
    .evaluateAll((rows) =>
      // 칸 번호·칸 글자에 기대지 않고 "<회사> <직함> 편집" 버튼의 이름에서 읽는다(M4-U5: 이름 칸이 이름+slug 두 줄).
      rows
        .slice(1)
        .map((row) =>
          (
            row.querySelector('button[aria-label$=" 편집"]')?.getAttribute('aria-label') ?? ''
          ).replace(/ 편집$/, ''),
        ),
    );
const aboutItems = (page: Page) => page.getByRole('list', { name: '경력' }).getByRole('listitem');

async function openAdmin(page: Page) {
  await page.setViewportSize(DESKTOP);
  await page.goto(ADMIN_UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '경력' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
}

/** 관리자 화면에서 새 경력을 입력해 저장한다(종료일이 없으면 "현재 진행 중"을 켠다). */
async function addViaScreen(
  page: Page,
  values: {
    company: string;
    role: string;
    startedOn: string;
    endedOn?: string;
    description: string;
  },
) {
  await page.getByRole('button', { name: '새 경력' }).click();
  const dialog = page.getByRole('dialog', { name: '새 경력' });
  await dialog.getByRole('textbox', { name: '회사', exact: true }).fill(values.company);
  await dialog.getByRole('textbox', { name: '직함', exact: true }).fill(values.role);
  await dialog.getByLabel('시작일', { exact: true }).fill(values.startedOn);
  if (values.endedOn) await dialog.getByLabel('종료일', { exact: true }).fill(values.endedOn);
  else await dialog.getByRole('checkbox', { name: '현재 진행 중' }).check();
  await dialog.getByRole('textbox', { name: '설명', exact: true }).fill(values.description);
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
  await expect(table(page).getByText(values.company, { exact: true }).first()).toBeVisible();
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

const aboutTitles = (page: Page) => aboutItems(page).locator('h3').allTextContents();

test('① 관리자 화면에서 만든 경력이 /about에 그 순서·기간·줄바꿈으로 보인다', async ({
  page,
  request,
  context,
}) => {
  await saveProfile(context.request);
  await openAdmin(page);

  await addViaScreen(page, FIRST);
  await addViaScreen(page, SECOND);
  await expect(
    page.locator('main section [aria-live="polite"]').filter({ hasText: '경력을 추가했습니다.' }),
  ).toBeVisible();
  expect(await rowNames(page)).toEqual([
    `${FIRST.company} ${FIRST.role}`,
    `${SECOND.company} ${SECOND.role}`,
  ]);
  await expect(table(page).getByText(`2024.03 ${EN_DASH} 2025.08`)).toBeVisible();
  await expect(table(page).getByText(`2021.09 ${EN_DASH} 진행 중`)).toBeVisible();
  await runBackendJobs(request);

  await expectAbout(
    page,
    async () => (await aboutItems(page).count()) === 2,
    '/about에 경력 2개가 보인다',
  );
  expect(await aboutTitles(page)).toEqual([
    `${FIRST.role} at ${FIRST.company}`,
    `${SECOND.role} at ${SECOND.company}`,
  ]);
  await expect(aboutItems(page).first()).toContainText(`2024.03 ${EN_DASH} 2025.08`);
  await expect(aboutItems(page).nth(1)).toContainText(`2021.09 ${EN_DASH} 진행 중`);
  const description = await aboutItems(page).first().locator('p').innerText();
  expect(description).toBe('Fs 알파 첫 줄\nFs 알파 둘째 줄');
});

test('② 편집·순서 바꾸기·삭제가 /about에 반영된다', async ({ page, request, context }) => {
  await saveProfile(context.request);
  await openAdmin(page);
  await addViaScreen(page, FIRST);
  await addViaScreen(page, SECOND);

  await page.getByRole('button', { name: `${SECOND.company} ${SECOND.role} 위로 이동` }).click();
  await expect
    .poll(() => rowNames(page))
    .toEqual([`${SECOND.company} ${SECOND.role}`, `${FIRST.company} ${FIRST.role}`]);
  await page.getByRole('button', { name: `${FIRST.company} ${FIRST.role} 편집` }).click();
  const dialog = page.getByRole('dialog', { name: '경력 편집' });
  await dialog.getByRole('textbox', { name: '직함', exact: true }).fill('Fs Principal Developer');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
  await runBackendJobs(request);

  await expectAbout(
    page,
    async () => (await aboutTitles(page))[0] === `${SECOND.role} at ${SECOND.company}`,
    '순서 변경이 /about에 보인다',
  );
  expect(await aboutTitles(page)).toEqual([
    `${SECOND.role} at ${SECOND.company}`,
    `Fs Principal Developer at ${FIRST.company}`,
  ]);

  await openAdmin(page);
  await page.getByRole('button', { name: `${SECOND.company} ${SECOND.role} 삭제` }).click();
  await page
    .getByRole('dialog', { name: '경력을 삭제할까요?' })
    .getByRole('button', { name: '확인' })
    .click();
  await expect(page.getByText('경력을 삭제했습니다.')).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await runBackendJobs(request);

  await expectAbout(
    page,
    async () => (await aboutItems(page).count()) === 1,
    '삭제가 /about에 보인다',
  );
  expect(await aboutTitles(page)).toEqual([`Fs Principal Developer at ${FIRST.company}`]);
});

test('③ 로고로 쓴 이미지의 사용처가 미디어 화면에 "1곳"으로 보이고 삭제는 사용처 "경력"을 안내하며 거부된다', async ({
  page,
  context,
}) => {
  await openAdmin(page);
  const imageName = `fs-m409-logo-${Date.now().toString(36)}.png`;
  await page.getByRole('button', { name: '새 경력' }).click();
  const dialog = page.getByRole('dialog', { name: '새 경력' });
  await dialog.getByRole('textbox', { name: '회사', exact: true }).fill('Fs Logo Corp');
  await dialog.getByRole('textbox', { name: '직함', exact: true }).fill('Fs Designer');
  await dialog.getByLabel('시작일', { exact: true }).fill('2022-01-01');
  await dialog.getByRole('checkbox', { name: '현재 진행 중' }).check();
  await dialog.getByRole('textbox', { name: '설명', exact: true }).fill('Fs 로고 설명');
  await dialog
    .getByRole('group', { name: '로고' })
    .getByRole('button', { name: '이미지 선택' })
    .click();
  const picker = page.getByRole('dialog', { name: '이미지 선택' });
  await picker.locator('input[type="file"]').setInputFiles({
    name: imageName,
    mimeType: 'image/png',
    buffer: COVER_PNG,
  });
  await expect(picker).toBeHidden({ timeout: FLOW_TIMEOUT_MS });
  await expect(dialog.getByRole('textbox', { name: '로고 URL', exact: true })).toHaveValue(
    UPLOAD_URL_PATTERN,
  );
  const preview = dialog.getByRole('img', { name: '로고 미리보기' });
  await expect
    .poll(
      () => preview.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
      {
        timeout: FLOW_TIMEOUT_MS,
      },
    )
    .toBe(true);
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog).toBeHidden({ timeout: FLOW_TIMEOUT_MS });

  await page.goto(MEDIA_UI_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '미디어' })).toBeVisible({
    timeout: FLOW_TIMEOUT_MS,
  });
  const card = page
    .getByRole('list', { name: '미디어 목록', exact: true })
    .getByRole('listitem')
    .filter({ hasText: imageName });
  await expect(card.getByText('1곳')).toBeVisible({ timeout: FLOW_TIMEOUT_MS });
  await card.getByRole('button', { name: `${imageName} 삭제` }).click();
  const confirm = page.getByRole('dialog').last();
  await confirm.getByRole('button', { name: '확인' }).click();
  const alert = page.getByRole('alert').filter({ hasText: '사용 중인 파일이라' });
  await expect(alert).toBeVisible();
  // 사용처의 종류·이동은 안내 문구 아래의 사용처 영역이 보인다(M4-U8f 규약 13).
  const usages = page.getByRole('region', { name: '사용처' });
  await expect(usages).toContainText('경력', { timeout: FLOW_TIMEOUT_MS });
  await expect(usages.getByRole('link')).toHaveAttribute('href', '/admin/experiences');
  await expect(card).toBeVisible();
  const stored = await context.request.get(API_ADMIN_EXPERIENCES);
  const [experience] = (await stored.json()) as Array<{ logoUrl: string | null }>;
  expect(experience!.logoUrl).toMatch(UPLOAD_URL_PATTERN);
});

// ④ 같은 값을 API로 직접 보내 서버 판정을 본다. 화면 쪽 판정의 같은 목록은 experience-form.spec.ts에 있다(두 목록은 같아야 한다).
const DATE_CASES: Array<[value: string, accepted: boolean]> = [
  ['2024-02-29', true],
  ['2000-02-29', true],
  ['0100-01-01', true],
  ['9999-12-31', true],
  ['2025-02-29', false],
  ['2025-02-30', false],
  ['2025-04-31', false],
  ['1900-02-29', false],
  ['2025-13-01', false],
  ['2025-00-10', false],
  ['2025-01-00', false],
  ['2025-01-32', false],
  ['0099-12-31', false],
  ['0000-01-01', false],
  ['20255-01-01', false],
  ['2025-1-1', false],
  ['2025/01/01', false],
];
const LOGO_CASES: Array<[value: string, accepted: boolean]> = [
  ['https://example.com/a.png', true],
  ['/uploads/2026/12/a.png', true],
  ['ftp://example.com/a.png', false],
  ['example.com/a.png', false],
  ['//example.com/a.png', false],
  ['/other/a.png', false],
  [`https://example.com/${'a'.repeat(481)}`, false],
];

test('④ 날짜·로고 주소·기간 검사가 서버 규칙과 같은 값을 받고 거른다(화면 목록과 같은 값)', async ({
  context,
}) => {
  test.setTimeout(120_000);
  const api = context.request;
  const valid = {
    company: 'Fs Parity',
    role: 'Fs Role',
    startedOn: '0100-01-01',
    endedOn: null as string | null,
    description: 'Fs 설명',
  };
  const serverAccepts = async (patch: object) => {
    const response = await api.post(API_ADMIN_EXPERIENCES, {
      headers: CSRF_HEADERS,
      data: { ...valid, ...patch },
    });
    if (response.status() === 201) {
      createdIds.push(((await response.json()) as { id: number }).id);
      return true;
    }
    expect(response.status(), JSON.stringify(patch).slice(0, 80)).toBe(400);
    return false;
  };

  for (const [value, expected] of DATE_CASES) {
    expect(await serverAccepts({ startedOn: value }), `서버 시작일 ${value}`).toBe(expected);
    expect(await serverAccepts({ endedOn: value }), `서버 종료일 ${value}`).toBe(expected);
  }
  for (const [value, expected] of LOGO_CASES) {
    expect(await serverAccepts({ logoUrl: value }), `서버 로고 ${value.slice(0, 40)}`).toBe(
      expected,
    );
  }
  expect(await serverAccepts({ startedOn: '2024-06-30', endedOn: '2024-06-29' })).toBe(false);
  expect(await serverAccepts({ startedOn: '2024-06-30', endedOn: '2024-06-30' })).toBe(true);
});

test('⑤ 저장된 값과 합쳐 종료일 < 시작일이 되는 편집은 서버도 거부하고 화면은 보내기 전에 막는다', async ({
  page,
  context,
}) => {
  const created = await context.request.post(API_ADMIN_EXPERIENCES, {
    headers: CSRF_HEADERS,
    data: { ...FIRST },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: number };
  createdIds.push(id);
  const direct = await context.request.patch(`${API_ADMIN_EXPERIENCES}/${id}`, {
    headers: CSRF_HEADERS,
    data: { startedOn: '2030-01-01' },
  });
  expect(direct.status(), '서버: 저장된 종료일보다 늦은 시작일').toBe(400);
  await openAdmin(page);
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH') requests.push(request.url());
  });

  await page.getByRole('button', { name: `${FIRST.company} ${FIRST.role} 편집` }).click();
  const dialog = page.getByRole('dialog', { name: '경력 편집' });
  await dialog.getByLabel('시작일', { exact: true }).fill('2030-01-01');
  await dialog.getByRole('button', { name: '저장' }).click();

  await expect(dialog.getByText('종료일은 시작일보다 빠를 수 없습니다.')).toBeVisible();
  expect(requests).toEqual([]);
});
