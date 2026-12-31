import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers/admin';
import { clickMenu, menuLink } from './helpers/admin-nav';
import {
  openTechPicker,
  pickTech,
  setSwitch,
  switchOf,
  techGroup,
  techToggle,
} from './helpers/project-editor';
import {
  FIXED_PROJECTS,
  FIXED_PROJECT_DETAIL,
  FIXED_THUMBNAIL_URL,
  PROJECTS_API,
  PROJECTS_ORDER_API,
  errorReply,
  makeProject,
  mockProjectApi,
  orderOutdatedReply,
  type MockProject,
  type ProjectResponder,
} from './helpers/projects-mock';
import { FIXED_PROJECT_TECH_STACKS, mockTechStackApi } from './helpers/tech-stacks-mock';
import { freezeColorTransitions, pinTheme, THEMES } from './helpers/theme';

// M4-10b ① 선작성: 관리자 프로젝트 목록·추가·편집 화면 (prod 프로젝트, 픽스처 API).
// M4-U7: 목록은 카드(ol "프로젝트 목록"), 공개·Featured는 스위치, 기술은 "기술 추가"를 펼쳐 고른다. 배치·색은 admin-projects-layout.spec.ts가 본다.
// 관리자 프로젝트 API는 helpers/projects-mock.ts, 기술스택은 tech-stacks-mock.ts가 테스트마다 흉내 내므로 병렬로 돌려도 안전하다.
// 이미지 올리기(POST /api/admin/media)는 픽스처 서버가 받는다(/uploads/fixtures/ 주소를 돌려준다).
// 본문은 실제 CodeMirror에 입력한다(컴포넌트 테스트는 textarea 모의다). 늦은 응답은 hold()로 붙잡는다(시간 지연 없음).
// 기준 이미지(시각 회귀)는 CI가 만든다.

const LIST_PATH = '/admin/projects';
const NEW_PATH = `${LIST_PATH}/new`;
const EDIT_PATH = `${LIST_PATH}/${FIXED_PROJECT_DETAIL.id}`;
const MEDIA_PATH = '/api/admin/media';
const CSRF_VALUE = 'jblog';
const WIDTHS = [375, 768, 1024, 1440, 1920];
const DESKTOP = { width: 1440, height: 900 };
const LAPTOP_MIN = 1024;
const RATIO_16_9 = 16 / 9;
const RATIO_TOLERANCE = 0.05;
const SIDE_MIN_WIDTH = 288;
const SIZE_TOLERANCE = 2;
const SUMMARY_MAX = 60;
const COVER_PNG = fs.readFileSync(path.join(__dirname, 'fixtures', 'assets', 'cover-indigo.png'));

const TEXT = {
  guide: '공개한 프로젝트가 Projects 페이지에 이 순서대로 보입니다.',
  empty: '프로젝트가 없습니다.',
  orderOutdated: '그사이 프로젝트 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  deleteTitle: '프로젝트를 삭제할까요?',
  deleted: '프로젝트를 삭제했습니다.',
  missing: '프로젝트를 찾을 수 없습니다.',
  created: '프로젝트를 추가했습니다.',
  saved: '프로젝트를 저장했습니다.',
  saving: '저장 중…',
  unsaved: '저장되지 않은 변경이 있습니다',
  uploadPending: '이미지 업로드가 끝나면 저장할 수 있습니다.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  slugTaken: '다른 프로젝트가 쓰는 주소입니다.',
  slugTitle: '주소를 바꿀까요?',
  leaveTitle: '저장하지 않고 나갈까요?',
  title: '제목은 1~200자로 입력해 주세요.',
  thumbnailRequired: '공개하려면 썸네일을 넣어 주세요.',
} as const;

const TITLES = FIXED_PROJECTS.map((item) => item.title);

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

// ───────────────────────── 요소·동작 ─────────────────────────

const main = (page: Page) => page.getByRole('main');
const projectList = (page: Page) => page.getByRole('list', { name: '프로젝트 목록' });
/** 카드마다 제목(h2) 안의 링크. */
const rowLinks = (page: Page) =>
  projectList(page).getByRole('heading', { level: 2 }).getByRole('link');
const polite = (page: Page, text: string) =>
  main(page).locator('[aria-live="polite"]').filter({ hasText: text });
const alertWith = (page: Page, text: string) => page.getByRole('alert').filter({ hasText: text });
const dialogOf = (page: Page, name: string) => page.getByRole('dialog', { name });
const picker = (page: Page) => dialogOf(page, '이미지 선택');
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const source = (page: Page) => page.locator('.cm-content');
const saveButton = (page: Page) => page.getByRole('button', { name: '저장', exact: true });
const chosen = (page: Page) => page.getByRole('list', { name: '고른 기술' }).getByRole('listitem');
const pathIs = (expected: string) => (url: URL) => url.pathname === expected;

async function mockApis(
  page: Page,
  initial: readonly MockProject[] = FIXED_PROJECTS,
  responder?: ProjectResponder,
) {
  await mockTechStackApi(page, { PROJECT: FIXED_PROJECT_TECH_STACKS });
  return mockProjectApi(page, initial, responder);
}

async function openList(page: Page) {
  await page.goto(LIST_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '프로젝트' })).toBeVisible();
  await expect(projectList(page)).toBeVisible();
}

/** 편집 화면을 열고 본문 입력과 기술스택이 그려질 때까지 기다린다. */
async function openEditor(page: Page, target: string = EDIT_PATH) {
  await page.goto(target);
  await expect(source(page)).toBeVisible();
  // 기술 목록이 그려졌는지는 펴 봐야 안다(접힌 동안 체크박스는 화면에 없다). 확인한 뒤 처음처럼 다시 접는다.
  await openTechPicker(page);
  await expect(page.getByRole('checkbox', { name: 'Docker', exact: true })).toBeVisible();
  await techToggle(page).click();
  await expect(techToggle(page)).toHaveAttribute('aria-expanded', 'false');
}

/** 실제 CodeMirror의 본문 전체를 한 줄 text로 바꾼다. */
async function setSource(page: Page, text: string) {
  await source(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
  await expect(source(page)).toHaveText(text);
}

async function fillRequired(page: Page, title = '새 프로젝트') {
  await field(page, '제목').fill(title);
  await field(page, '한 줄 요약').fill('새 요약');
}

/** 열린 선택 창의 숨긴 파일 입력으로 올린다(버튼은 OS 창을 연다). */
async function uploadInPicker(page: Page, name: string) {
  await picker(page)
    .locator('input[type="file"]')
    .setInputFiles({ name, mimeType: 'image/png', buffer: COVER_PNG });
}

/** 본문에 이미지 파일을 붙여넣는다(브라우저 클립보드 대신 DataTransfer). */
async function pasteImage(page: Page, name: string) {
  await source(page).evaluate(
    (element, { png, fileName }) => {
      const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], fileName, { type: 'image/png' }));
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
      );
    },
    { png: COVER_PNG.toString('base64'), fileName: name },
  );
}

/** 업로드 요청을 테스트가 풀 때까지 붙잡는다. */
async function holdUploads(page: Page) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**${MEDIA_PATH}`, async (route) => {
    if (route.request().method() === 'POST') await gate;
    await route.continue();
  });
  return () => release();
}

// ───────────────────────── 접근 ─────────────────────────

test('비로그인으로 목록·추가·편집에 가면 로그인 화면으로 보낸다', async ({ browser }) => {
  for (const target of [LIST_PATH, NEW_PATH, EDIT_PATH]) {
    const anonymous = await browser.newContext();
    const page = await anonymous.newPage();

    await page.goto(target);

    await page.waitForURL(pathIs('/admin/login'));
    await anonymous.close();
  }
});

// ───────────────────────── 목록 ─────────────────────────

test.describe('목록 (규약 1~8)', () => {
  test('메뉴 "프로젝트"로 가면 서버 순서의 표·안내가 보이고, 제목을 누르면 편집 화면으로 간다', async ({
    page,
  }) => {
    await mockApis(page);
    await page.setViewportSize(DESKTOP);
    await page.goto('/admin/posts');

    await clickMenu(page, '프로젝트', '프로젝트');

    await page.waitForURL(pathIs(LIST_PATH));
    await expect(rowLinks(page)).toHaveText(TITLES);
    await expect(page.getByText(TEXT.guide)).toBeVisible();
    await expect(menuLink(page, '프로젝트', '프로젝트')).toHaveAttribute('aria-current', 'page');
    await rowLinks(page).first().click();
    await page.waitForURL(pathIs(EDIT_PATH));
    await expect(page.getByRole('heading', { level: 1, name: '프로젝트 편집' })).toBeVisible();
    await expect(field(page, '제목')).toHaveValue(FIXED_PROJECT_DETAIL.title);
  });

  test('썸네일은 16:9로 잘려 보이고 없으면 "썸네일 없음"이다', async ({ page }) => {
    await mockApis(page);
    await openList(page);

    const image = projectList(page).locator('img').first();
    await expect(image).toHaveAttribute('src', FIXED_THUMBNAIL_URL);
    const box = (await image.boundingBox())!;
    expect(Math.abs(box.width / box.height - RATIO_16_9)).toBeLessThan(RATIO_TOLERANCE);
    expect(await image.evaluate((element) => getComputedStyle(element).objectFit)).toBe('cover');
    await expect(projectList(page).getByText('썸네일 없음')).toHaveCount(2);
  });

  test('키보드로 순서를 바꾸면 요청이 한 번 가고 새로고침해도 그 순서다. 포커스가 남는다', async ({
    page,
  }) => {
    const api = await mockApis(page);
    await openList(page);
    const up = page.getByRole('button', { name: 'Gamma 서비스 위로 이동' });

    await up.focus();
    await page.keyboard.press('Enter');

    const moved = [TITLES[0]!, TITLES[2]!, TITLES[1]!, TITLES[3]!];
    await expect(rowLinks(page)).toHaveText(moved);
    await expect(up).toBeFocused();
    expect(api.changes().map((call) => [call.method, call.path, call.body])).toEqual([
      ['PATCH', PROJECTS_ORDER_API, { ids: [1, 3, 2, 4] }],
    ]);
    expect(api.changes()[0]!.headers['x-requested-with']).toBe(CSRF_VALUE);
    await page.reload();
    await expect(rowLinks(page)).toHaveText(moved);
  });

  test('순서 409면 최신 목록으로 바꾸고 안내한다', async ({ page }) => {
    const latest = [makeProject(9, '새로 생긴 것'), ...FIXED_PROJECTS.slice(0, 2)];
    const api = await mockApis(page, FIXED_PROJECTS, (call) => {
      if (call.path !== PROJECTS_ORDER_API) return undefined;
      // 실제 서버처럼 409 뒤 재조회도 같은 최신 목록을 준다.
      api.replaceItems(latest);
      return orderOutdatedReply(latest);
    });
    await openList(page);

    await page.getByRole('button', { name: 'Beta 도구 위로 이동' }).click();

    await expect(alertWith(page, TEXT.orderOutdated)).toBeVisible();
    await expect(rowLinks(page)).toHaveText(latest.map((item) => item.title));
  });

  test('삭제: 공개 중이면 공개 화면 문장이 붙고, 취소하면 남고 확인하면 그 줄만 지워진다', async ({
    page,
  }) => {
    const api = await mockApis(page);
    await openList(page);
    const remove = page.getByRole('button', { name: 'Gamma 서비스 삭제' });

    await remove.click();
    await expect(dialogOf(page, TEXT.deleteTitle)).toContainText(
      '공개 화면에서도 사라집니다. "Gamma 서비스" 프로젝트를 삭제합니다. 되돌릴 수 없습니다.',
    );
    await dialogOf(page, TEXT.deleteTitle).getByRole('button', { name: '취소' }).click();
    await expect(dialogOf(page, TEXT.deleteTitle)).toBeHidden();
    expect(api.changes()).toEqual([]);
    await remove.click();
    await dialogOf(page, TEXT.deleteTitle).getByRole('button', { name: '확인' }).click();

    await expect(polite(page, TEXT.deleted)).toBeVisible();
    await expect(rowLinks(page)).toHaveText([TITLES[0]!, TITLES[1]!, TITLES[3]!]);
    expect(api.changes().map((call) => [call.method, call.path])).toEqual([
      ['DELETE', `${PROJECTS_API}/3`],
    ]);
  });

  test('0개면 안내하고 "새 프로젝트"로 추가 화면에 간다', async ({ page }) => {
    await mockApis(page, []);
    await page.goto(LIST_PATH);
    await expect(page.getByText(TEXT.empty)).toBeVisible();

    await page.getByRole('link', { name: '새 프로젝트' }).click();

    await page.waitForURL(pathIs(NEW_PATH));
    await expect(page.getByRole('heading', { level: 1, name: '새 프로젝트' })).toBeVisible();
    await expect(source(page)).toBeVisible();
  });
});

// ───────────────────────── 추가 ─────────────────────────

test.describe('추가 (규약 9~22)', () => {
  test('템플릿이 든 본문을 실제로 고치고 기술을 골라 저장하면 주소·h1만 바뀌고, 이어서 저장하면 PATCH다', async ({
    page,
  }) => {
    const api = await mockApis(page);
    await openEditor(page, NEW_PATH);
    await expect(source(page).locator('.cm-line').first()).toHaveText('## 개요');
    await expect(source(page)).toContainText('## 회고');
    await fillRequired(page);
    await source(page).click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('마지막 줄');
    await pickTech(page, 'Docker');
    await pickTech(page, 'Java');
    await page.getByRole('button', { name: 'Java 위로 이동' }).click();
    await expect(polite(page, TEXT.unsaved)).toBeVisible();

    await saveButton(page).click();

    await expect(polite(page, TEXT.created)).toBeVisible();
    await expect(page).toHaveURL(pathIs(`${LIST_PATH}/5`));
    await expect(page.getByRole('heading', { level: 1, name: '프로젝트 편집' })).toBeVisible();
    await expect(field(page, '주소')).toHaveValue('made-by-server-5');
    await expect(source(page)).toContainText('마지막 줄');
    const [create] = api.changes();
    expect([create!.method, create!.path]).toEqual(['POST', PROJECTS_API]);
    expect(create!.headers['x-requested-with']).toBe(CSRF_VALUE);
    expect(create!.body).toMatchObject({
      title: '새 프로젝트',
      summary: '새 요약',
      isPublished: false,
      techStackIds: [104, 103],
    });
    expect(create!.body!.contentMd).toMatch(/^## 개요\n\n## 해결한 문제\n\n[\s\S]*마지막 줄$/);

    await field(page, '역할').fill('Backend');
    await saveButton(page).click();

    await expect(polite(page, TEXT.saved)).toBeVisible();
    expect(api.changes().slice(1)).toEqual([
      expect.objectContaining({
        method: 'PATCH',
        path: `${PROJECTS_API}/5`,
        body: { role: 'Backend' },
      }),
    ]);
  });

  test('첫 저장 뒤 목록에 갔다가 뒤로 오거나 새로고침해도 빈 새 프로젝트가 아니라 그 프로젝트가 열린다', async ({
    page,
  }) => {
    await mockApis(page);
    await openEditor(page, NEW_PATH);
    await fillRequired(page, '뒤로 와도 남는 제목');
    await saveButton(page).click();
    await expect(polite(page, TEXT.created)).toBeVisible();
    await page.getByRole('link', { name: '프로젝트 목록으로' }).click();
    await page.waitForURL(pathIs(LIST_PATH));
    await expect(rowLinks(page).last()).toHaveText('뒤로 와도 남는 제목');

    await page.goBack();

    await page.waitForURL(pathIs(`${LIST_PATH}/5`));
    await expect(field(page, '제목')).toHaveValue('뒤로 와도 남는 제목');
    await expect(page.getByRole('heading', { level: 1, name: '프로젝트 편집' })).toBeVisible();
    await page.reload();
    await expect(field(page, '제목')).toHaveValue('뒤로 와도 남는 제목');
  });

  test('첫 저장 뒤 목록에서 그 프로젝트를 누르면 편집이, "새 프로젝트"를 누르면 빈 화면이 열린다', async ({
    page,
  }) => {
    const api = await mockApis(page);
    await openEditor(page, NEW_PATH);
    await fillRequired(page, '방금 만든 것');
    await saveButton(page).click();
    await expect(polite(page, TEXT.created)).toBeVisible();
    await page.getByRole('link', { name: '프로젝트 목록으로' }).click();

    await rowLinks(page).last().click();
    await page.waitForURL(pathIs(`${LIST_PATH}/5`));
    await expect(field(page, '제목')).toHaveValue('방금 만든 것');
    await page.getByRole('link', { name: '프로젝트 목록으로' }).click();
    await page.waitForURL(pathIs(LIST_PATH));
    await page.getByRole('link', { name: '새 프로젝트' }).click();

    await page.waitForURL(pathIs(NEW_PATH));
    await expect(page.getByRole('heading', { level: 1, name: '새 프로젝트' })).toBeVisible();
    await expect(field(page, '제목')).toHaveValue('');
    await expect(source(page).locator('.cm-line').first()).toHaveText('## 개요');
    expect(api.changes()).toHaveLength(1);
  });

  test('빈 채로 저장하면 요청 없이 오류를 보이고 제목에 포커스가 간다', async ({ page }) => {
    const api = await mockApis(page);
    await openEditor(page, NEW_PATH);

    await saveButton(page).click();

    await expect(page.getByText(TEXT.title)).toBeVisible();
    await expect(field(page, '제목')).toBeFocused();
    await expect(field(page, '제목')).toHaveAttribute('aria-invalid', 'true');
    expect(api.changes()).toEqual([]);
  });

  test('한 줄 요약은 이모지 60개까지 입력되고 글자 수 도움말이 60/60이다', async ({ page }) => {
    await mockApis(page);
    await openEditor(page, NEW_PATH);

    await field(page, '한 줄 요약').click();
    await page.keyboard.insertText('😀'.repeat(SUMMARY_MAX));

    await expect(page.getByText(`${SUMMARY_MAX}/${SUMMARY_MAX}`)).toBeVisible();
    await expect(field(page, '한 줄 요약')).toHaveValue('😀'.repeat(SUMMARY_MAX));
  });
});

// ───────────────────────── 편집 ─────────────────────────

test.describe('편집 (규약 9~22)', () => {
  test('본문만 고쳐 Cmd/Ctrl+S로 저장하면 본문만 보낸다(본문에 포커스가 있어도)', async ({
    page,
  }) => {
    const api = await mockApis(page);
    await openEditor(page);
    await setSource(page, '고친 본문');

    await page.keyboard.press('ControlOrMeta+s');

    await expect(polite(page, TEXT.saved)).toBeVisible();
    expect(api.changes().map((call) => [call.method, call.path, call.body])).toEqual([
      ['PATCH', EDIT_PATH.replace(LIST_PATH, PROJECTS_API), { contentMd: '고친 본문' }],
    ]);
  });

  test('도구 모음의 굵게와 미리보기가 된다', async ({ page }) => {
    await mockApis(page);
    await openEditor(page);
    await setSource(page, '강조할 글');
    await page.keyboard.press('ControlOrMeta+a');

    await page.getByRole('button', { name: '굵게', exact: true }).click();

    await expect(source(page)).toHaveText('**강조할 글**');
    await page.getByRole('tab', { name: '미리보기', exact: true }).click();
    await expect(page.locator('.prose-jblog strong')).toHaveText('강조할 글');
  });

  test('썸네일을 새로 올려 고르고, 공개인데 지우면 막고, 공개를 끄면 저장된다', async ({
    page,
  }) => {
    const api = await mockApis(page);
    await openEditor(page);
    const group = page.getByRole('group', { name: '썸네일' });

    await group.getByRole('button', { name: '이미지 선택' }).click();
    // 픽스처 서버는 업로드마다 표지를 돌려 준다. 원래 썸네일과 우연히 같은 차례가 올 수 있어(#303)
    // "바뀌었다"가 아니라 "업로드 응답의 주소가 들어갔다"를 본다. 선택 창이 닫힌 뒤(고른 뒤)에 비교한다.
    const uploaded = page.waitForResponse(
      (response) => response.url().endsWith(MEDIA_PATH) && response.request().method() === 'POST',
    );
    await uploadInPicker(page, 'm410b-thumbnail.png');
    const { url: uploadedUrl } = (await (await uploaded).json()) as { url: string };
    await expect(picker(page)).toBeHidden();
    expect(uploadedUrl).toMatch(/^\/uploads\//);
    await expect(field(page, '썸네일 URL')).toHaveValue(uploadedUrl);
    const preview = page.getByRole('img', { name: '썸네일 미리보기' });
    const box = (await preview.boundingBox())!;
    expect(Math.abs(box.width / box.height - RATIO_16_9)).toBeLessThan(RATIO_TOLERANCE);

    await group.getByRole('button', { name: '썸네일 지우기' }).click();
    await saveButton(page).click();
    await expect(page.getByText(TEXT.thumbnailRequired)).toBeVisible();
    await expect(field(page, '썸네일 URL')).toBeFocused();
    expect(api.changes()).toEqual([]);
    await setSwitch(page, '공개', false);
    await expect(page.getByText(TEXT.thumbnailRequired)).toHaveCount(0);
    await saveButton(page).click();

    await expect(polite(page, TEXT.saved)).toBeVisible();
    expect(api.changes()[0]!.body).toEqual({ isPublished: false, thumbnailUrl: null });
  });

  test('본문 이미지: 도구 모음에서 올리면 본문에 이미지 글자가 들어간다', async ({ page }) => {
    await mockApis(page);
    await openEditor(page);
    await setSource(page, '앞');

    await page.getByRole('button', { name: '이미지', exact: true }).click();
    await uploadInPicker(page, 'm410b-body.png');

    await expect(picker(page)).toBeHidden();
    await expect(source(page)).toHaveText(/^앞\s*!\[m410b-body\.png\]\(\/uploads\/.+\)$/);
  });

  test('붙여넣은 이미지가 올라가는 동안 저장이 잠기고, 끝나면 풀린다', async ({ page }) => {
    const api = await mockApis(page);
    const release = await holdUploads(page);
    await openEditor(page);
    await setSource(page, '앞');
    await pasteImage(page, 'm410b-paste.png');
    await expect(source(page)).toContainText('업로드 중...');

    await expect(saveButton(page)).toBeDisabled();
    await expect(page.getByText(TEXT.uploadPending)).toBeVisible();
    await page.keyboard.press('ControlOrMeta+s');
    expect(api.changes()).toEqual([]);
    release();

    await expect(saveButton(page)).toBeEnabled();
    await expect(page.getByText(TEXT.uploadPending)).toHaveCount(0);
    await saveButton(page).click();
    await expect(polite(page, TEXT.saved)).toBeVisible();
    expect(api.changes()).toHaveLength(1);
    expect(String(api.changes()[0]!.body!.contentMd)).toMatch(/!\[m410b-paste\.png\]\(\/uploads\//);
  });

  test('고른 기술의 순서를 키보드로 바꾸면 포커스가 사라지지 않고 새 순서를 보낸다', async ({
    page,
  }) => {
    const api = await mockApis(page);
    await openEditor(page);
    await expect(chosen(page)).toHaveCount(4);
    await expect(chosen(page).first()).toContainText('PostgreSQL');

    await page.getByRole('button', { name: 'Spring Boot 위로 이동' }).focus();
    await page.keyboard.press('Enter');

    await expect(chosen(page).first()).toContainText('Spring Boot');
    // 맨 앞에 닿아 눌렀던 버튼이 잠겨도 포커스가 문서 처음으로 튀지 않는다(관리자 순서 버튼 공통).
    await expect(page.locator('body')).not.toBeFocused();
    await saveButton(page).click();
    await expect(polite(page, TEXT.saved)).toBeVisible();
    expect(api.changes()[0]!.body).toEqual({ techStackIds: [101, 102, 104, 103] });
  });

  test('고른 기술을 키보드로 빼면 체크박스가 꺼지고 포커스가 같은 자리의 "빼기"로 간다', async ({
    page,
  }) => {
    const api = await mockApis(page);
    await openEditor(page);
    await expect(chosen(page)).toHaveCount(4);
    // 체크박스 확인용으로 먼저 펴 둔다(빼기 전에 펴야 포커스가 "빼기"에 남는다).
    await openTechPicker(page);

    await page.getByRole('button', { name: 'Spring Boot 빼기' }).focus();
    await page.keyboard.press('Enter');

    await expect(chosen(page)).toHaveCount(3);
    await expect(
      page.getByRole('checkbox', { name: 'Spring Boot', exact: true }),
    ).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Java 빼기' })).toBeFocused();
    await saveButton(page).click();
    await expect(polite(page, TEXT.saved)).toBeVisible();
    expect(api.changes()[0]!.body).toEqual({ techStackIds: [102, 104, 103] });
  });

  test('고른 기술을 모두 빼면 포커스가 "기술 추가" 버튼으로 간다', async ({ page }) => {
    const api = await mockApis(page);
    await openEditor(page);
    await expect(chosen(page)).toHaveCount(4);

    for (let left = 4; left > 0; left -= 1) {
      await page
        .getByRole('list', { name: '고른 기술' })
        .getByRole('button', { name: /빼기$/ })
        .last()
        .focus();
      await page.keyboard.press('Enter');
      await expect(chosen(page)).toHaveCount(left - 1);
    }

    await expect(techToggle(page)).toBeFocused();
    await saveButton(page).click();
    await expect(polite(page, TEXT.saved)).toBeVisible();
    expect(api.changes()[0]!.body).toEqual({ techStackIds: [] });
  });

  test('"기술 추가"는 키보드로 열고 닫는다: 처음에는 접혀 체크박스가 없고, 고른 뒤에도 접지 않는다', async ({
    page,
  }) => {
    const api = await mockApis(page);
    await openEditor(page, NEW_PATH);
    const docker = page.getByRole('checkbox', { name: 'Docker', exact: true });
    await expect(techToggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(techGroup(page).getByRole('checkbox')).toHaveCount(0);

    await techToggle(page).focus();
    await page.keyboard.press('Enter');

    await expect(techToggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(docker).toBeVisible();
    await docker.check();
    await expect(techToggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(chosen(page)).toHaveCount(1);
    await techToggle(page).focus();
    await page.keyboard.press('Space');
    await expect(techToggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(docker).toBeHidden();
    await expect(chosen(page)).toHaveCount(1);
    expect(api.changes()).toEqual([]);
  });

  test('공개·Featured 스위치는 저장 전에는 요청이 없고 작업 줄 상태도 그대로이며, 저장하면 바뀐 값만 간다', async ({
    page,
  }) => {
    const api = await mockApis(page);
    await openEditor(page);
    const states = page.getByRole('group', { name: '프로젝트 작업' });

    await setSwitch(page, 'Featured', false);
    await setSwitch(page, '공개', false);

    await expect(states.getByText('공개', { exact: true })).toBeVisible();
    await expect(states.getByText('비공개', { exact: true })).toHaveCount(0);
    expect(api.changes()).toEqual([]);
    await saveButton(page).click();

    await expect(polite(page, TEXT.saved)).toBeVisible();
    await expect(states.getByText('비공개', { exact: true })).toBeVisible();
    expect(api.changes().map((call) => call.body)).toEqual([
      { isPublished: false, isFeatured: false },
    ]);
    await setSwitch(page, '공개', true);
    await expect(switchOf(page, '공개')).toHaveAttribute('aria-checked', 'true');
    expect(api.changes()).toHaveLength(1);
  });

  test('저장 중에 더 고친 입력이 남고, 두 번 눌러도 요청은 1개다', async ({ page }) => {
    const api = await mockApis(page);
    await openEditor(page);
    await field(page, '제목').fill('첫 고침');
    const release = api.hold('PATCH');

    await saveButton(page).dblclick();
    await expect(polite(page, TEXT.saving)).toBeVisible();
    await expect(saveButton(page)).toBeDisabled();
    await field(page, '제목').fill('저장 중 고침');
    await setSource(page, '저장 중 고친 본문');
    await page.keyboard.press('ControlOrMeta+s');
    release();

    await expect(polite(page, TEXT.saved)).toBeVisible();
    await expect(polite(page, TEXT.unsaved)).toBeVisible();
    await expect(field(page, '제목')).toHaveValue('저장 중 고침');
    await expect(source(page)).toHaveText('저장 중 고친 본문');
    expect(api.changes().map((call) => call.body)).toEqual([{ title: '첫 고침' }]);
    await saveButton(page).click();
    await expect.poll(() => api.changes().length).toBe(2);
    expect(api.changes()[1]!.body).toEqual({
      title: '저장 중 고침',
      contentMd: '저장 중 고친 본문',
    });
  });

  test('저장이 500이면 안내하고 모든 입력(본문 포함)이 남는다', async ({ page }) => {
    await mockApis(page, FIXED_PROJECTS, (call) =>
      call.method === 'PATCH' ? errorReply(500, 'INTERNAL_ERROR') : undefined,
    );
    await openEditor(page);
    await field(page, '제목').fill('실패해도 남는 제목');
    await field(page, '종료일').fill('');
    await setSource(page, '실패해도 남는 본문');

    await saveButton(page).click();

    await expect(alertWith(page, TEXT.saveFailed)).toBeVisible();
    await expect(field(page, '제목')).toHaveValue('실패해도 남는 제목');
    await expect(field(page, '종료일')).toHaveValue('');
    await expect(source(page)).toHaveText('실패해도 남는 본문');
    await expect(polite(page, TEXT.unsaved)).toBeVisible();
  });

  test('주소 변경은 먼저 묻고, 겹치면(409) 주소 필드에 오류와 포커스를 준다', async ({ page }) => {
    const api = await mockApis(page, FIXED_PROJECTS, (call) =>
      call.method === 'PATCH' ? errorReply(409, 'PROJECT_SLUG_TAKEN') : undefined,
    );
    await openEditor(page);
    await field(page, '주소').fill('taken');

    await saveButton(page).click();
    await dialogOf(page, TEXT.slugTitle).getByRole('button', { name: '취소' }).click();
    await expect(dialogOf(page, TEXT.slugTitle)).toBeHidden();
    expect(api.changes()).toEqual([]);
    await saveButton(page).click();
    await dialogOf(page, TEXT.slugTitle).getByRole('button', { name: '확인' }).click();

    await expect(page.getByText(TEXT.slugTaken)).toBeVisible();
    await expect(field(page, '주소')).toBeFocused();
    await expect(field(page, '주소')).toHaveValue('taken');
  });

  test('없는 프로젝트와 잘못된 id는 "프로젝트를 찾을 수 없습니다."다', async ({ page }) => {
    await mockApis(page);
    for (const id of ['999', 'abc', '0']) {
      await page.goto(`${LIST_PATH}/${id}`);
      await expect(page.getByText(TEXT.missing), id).toBeVisible();
    }
  });
});

// ───────────────────────── 떠나기 ─────────────────────────

test.describe('떠나기 (규약 26)', () => {
  /** 뜬 브라우저 경고창 종류를 모으고 닫는다(닫으면 떠난다). */
  function recordNativeDialogs(page: Page) {
    const kinds: string[] = [];
    page.on('dialog', (dialog) => {
      kinds.push(dialog.type());
      void dialog.accept();
    });
    return kinds;
  }

  test('변경이 있으면 메뉴 링크에서 묻고, 취소하면 남고 확인하면 브라우저 경고 없이 간다', async ({
    page,
  }) => {
    const api = await mockApis(page);
    const native = recordNativeDialogs(page);
    await page.setViewportSize(DESKTOP);
    await openEditor(page);
    await field(page, '제목').fill('저장하지 않을 제목');
    const security = () => clickMenu(page, '설정', '보안 설정');

    await security();
    await expect(dialogOf(page, TEXT.leaveTitle)).toContainText('저장하지 않은 변경이 사라집니다.');
    await dialogOf(page, TEXT.leaveTitle).getByRole('button', { name: '취소' }).click();
    await expect(dialogOf(page, TEXT.leaveTitle)).toBeHidden();
    await expect(page).toHaveURL(pathIs(EDIT_PATH));
    await expect(field(page, '제목')).toHaveValue('저장하지 않을 제목');
    await menuLink(page, '설정', '보안 설정').click();
    await dialogOf(page, TEXT.leaveTitle).getByRole('button', { name: '확인' }).click();

    await page.waitForURL(pathIs('/admin/settings/security'));
    await expect(page.getByRole('heading', { level: 1, name: '보안 설정' })).toBeVisible();
    expect(native).toEqual([]);
    expect(api.changes()).toEqual([]);
  });

  test('변경이 없으면 묻지 않고, 있으면 새로고침에 브라우저 경고가 뜬다', async ({ page }) => {
    await mockApis(page);
    const native = recordNativeDialogs(page);
    await openEditor(page);
    await page.reload();
    await expect(source(page)).toBeVisible();
    expect(native).toEqual([]);
    await field(page, '제목').click();
    await page.keyboard.type('!');
    await expect(polite(page, TEXT.unsaved)).toBeVisible();

    await page.reload();

    await expect(source(page)).toBeVisible();
    expect(native).toEqual(['beforeunload']);
    await page.getByRole('link', { name: '프로젝트 목록으로' }).click();
    await page.waitForURL(pathIs(LIST_PATH));
    expect(native).toEqual(['beforeunload']);
  });

  test('관리자 메뉴의 새 탭 클릭은 묻지 않고, 머리글 링크를 그냥 누르면 묻는다', async ({
    page,
    context,
  }) => {
    await mockApis(page);
    await page.setViewportSize(DESKTOP);
    await openEditor(page);
    await field(page, '제목').fill('저장하지 않은 제목');

    const [opened] = await Promise.all([
      context.waitForEvent('page'),
      menuLink(page, '프로젝트', '기술스택').click({ modifiers: ['ControlOrMeta'] }),
    ]);
    await opened.close();
    await expect(dialogOf(page, TEXT.leaveTitle)).toHaveCount(0);
    await page.getByRole('link', { name: 'jblog 관리자' }).click();

    await expect(dialogOf(page, TEXT.leaveTitle)).toBeVisible();
    await expect(page).toHaveURL(pathIs(EDIT_PATH));
    await expect(field(page, '제목')).toHaveValue('저장하지 않은 제목');
  });

  test('새 탭으로 여는 클릭(Cmd/Ctrl)은 묻지 않고 지금 화면은 그대로다', async ({
    page,
    context,
  }) => {
    await mockApis(page);
    await openEditor(page);
    await field(page, '제목').fill('저장하지 않은 제목');

    const [opened] = await Promise.all([
      context.waitForEvent('page'),
      page.getByRole('link', { name: '프로젝트 목록으로' }).click({ modifiers: ['ControlOrMeta'] }),
    ]);

    await opened.close();
    await expect(dialogOf(page, TEXT.leaveTitle)).toHaveCount(0);
    await expect(field(page, '제목')).toHaveValue('저장하지 않은 제목');
  });
});

// ───────────────────────── 접근성·반응형 ─────────────────────────

test.describe('접근성·반응형 (고정 목록·상세)', () => {
  for (const theme of THEMES) {
    test(`axe(${theme}): 목록·삭제 확인창·추가(오류)·편집·기술 추가 펼침·주소 확인창·떠나기 확인창에 serious·critical 위반이 없다`, async ({
      page,
    }) => {
      await pinTheme(page, theme);
      await freezeColorTransitions(page);
      await page.setViewportSize(DESKTOP);
      await mockApis(page);
      const blocking: Record<string, string[]> = {};
      const check = async (state: string) => {
        const { violations } = await new AxeBuilder({ page }).analyze();
        blocking[state] = violations
          .filter(({ impact }) => impact === 'serious' || impact === 'critical')
          .map(({ id }) => id);
      };

      await openList(page);
      await expect(rowLinks(page)).toHaveCount(FIXED_PROJECTS.length);
      await check('목록');
      await page.getByRole('button', { name: 'Beta 도구 삭제' }).click();
      await expect(dialogOf(page, TEXT.deleteTitle)).toBeVisible();
      await check('삭제 확인창');
      await openEditor(page, NEW_PATH);
      await saveButton(page).click();
      await expect(page.getByText(TEXT.title)).toBeVisible();
      await check('추가 오류');
      await openEditor(page);
      await check('편집');
      await openTechPicker(page);
      await check('기술 추가 펼침');
      await field(page, '주소').fill('alpha-2');
      await saveButton(page).click();
      await expect(dialogOf(page, TEXT.slugTitle)).toBeVisible();
      await check('주소 확인창');
      await dialogOf(page, TEXT.slugTitle).getByRole('button', { name: '취소' }).click();
      await page.getByRole('link', { name: '프로젝트 목록으로' }).click();
      await expect(dialogOf(page, TEXT.leaveTitle)).toBeVisible();
      await check('떠나기 확인창');

      expect(blocking).toEqual({
        목록: [],
        '삭제 확인창': [],
        '추가 오류': [],
        편집: [],
        '기술 추가 펼침': [],
        '주소 확인창': [],
        '떠나기 확인창': [],
      });
    });
  }

  for (const width of WIDTHS) {
    test(`${width}px: 목록·추가·편집에 페이지 가로 넘침이 없고 편집 배치가 규약과 같다`, async ({
      page,
    }) => {
      await mockApis(page);
      await page.setViewportSize({ width, height: 900 });
      const overflow = () =>
        page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

      await openList(page);
      await expect(rowLinks(page)).toHaveCount(FIXED_PROJECTS.length);
      expect(await overflow(), '목록').toBeLessThanOrEqual(0);
      await openEditor(page, NEW_PATH);
      expect(await overflow(), '추가').toBeLessThanOrEqual(0);
      await openEditor(page);
      expect(await overflow(), '편집').toBeLessThanOrEqual(0);

      const body = (await source(page).boundingBox())!;
      const slug = (await field(page, '역할').boundingBox())!;
      if (width < LAPTOP_MIN) {
        expect(slug.y, '설정은 본문 다음').toBeGreaterThan(body.y + body.height - 1);
        return;
      }
      expect(slug.x, '설정은 본문 오른쪽').toBeGreaterThan(body.x + body.width - 1);
      // 오른쪽 열은 28%(최소 288)다(M4-U7 규약 6). 정확한 폭은 admin-projects-layout.spec.ts가 본다.
      const side = (await page
        .getByRole('complementary', { name: '프로젝트 설정' })
        .boundingBox())!;
      expect(side.width).toBeGreaterThanOrEqual(SIDE_MIN_WIDTH - SIZE_TOLERANCE);
      expect(slug.x + slug.width).toBeLessThanOrEqual(side.x + side.width + SIZE_TOLERANCE);
    });
  }
});
