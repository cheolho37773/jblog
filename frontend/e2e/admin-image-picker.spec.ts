import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';
import {
  ACCESS_COOKIE,
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from './fixtures/admin-auth';
import { ADMIN_MEDIA_PATH, ADMIN_MEDIA_SEED_PATH, ADMIN_SEED_PATH } from './fixtures/server';
import { FIXTURE_API_ORIGIN } from './helpers/post';

// M3-12a ① 선작성: 이미지 선택 창·커버·본문 삽입·붙여넣기·드롭·거부 안내 (prod 프로젝트, 픽스처 API, 프록시 주소).
// 픽스처 API(e2e/fixtures/server.ts)의 관리자 이미지 흉내: POST는 파일이 있으면 201, 파일 이름에 `too-large`면 413, `invalid`면 400.
// 병렬 테스트가 같은 목록(서버 메모리)에 올리므로, 테스트마다 고유한 파일 이름을 쓰고 자기 파일로 찾는다.
// Esc·포커스 가둠·포커스 복귀·실제 실행 취소(Ctrl+Z)는 jsdom에서 볼 수 없어 여기서 본다.

const POSTS_PATH = '/admin/posts';
const API_POSTS = '/api/admin/posts';
const PICKER_NAME = '이미지 선택';
const TAB_LOCAL = '내 컴퓨터에서';
const TAB_UPLOADED = '업로드한 이미지';
const UPLOADING_TEXT = '업로드 중…';
const PLACEHOLDER_TEXT = '![업로드 중...](uploading-';
const TYPE_MESSAGE = 'JPG·PNG·WebP·GIF 이미지만 올릴 수 있습니다.';
const SIZE_MESSAGE = '10MB 이하 이미지만 올릴 수 있습니다.';
const TEN_MB = 10 * 1024 * 1024;
const UPLOAD_DELAY_MS = 1_200;
const COVER_PNG = fs.readFileSync(path.join(__dirname, 'fixtures', 'assets', 'cover-indigo.png'));
const FOCUS_CYCLE_STEPS = 14;
const BLOCKING_IMPACTS = ['serious', 'critical'];

let nameSeq = 0;
/** 병렬 테스트와 겹치지 않는 파일 이름(소문자·숫자·하이픈). */
const uniqueName = (label: string) =>
  `${label}-${Date.now().toString(36)}-${(nameSeq += 1)}-${Math.random().toString(36).slice(2, 6)}`;

async function signIn(context: BrowserContext, baseURL: string): Promise<void> {
  const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
}

/** 에디터용 초안 글을 픽스처 서버에 새로 만든다. */
async function seedDraftPost(request: APIRequestContext): Promise<{ id: number }> {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
    data: { state: 'DRAFT', withDraft: false },
  });
  expect(response.status(), '시험 글 만들기').toBe(201);
  return ((await response.json()) as { post: { id: number } }).post;
}

async function seedMedia(request: APIRequestContext, prefix: string, count: number) {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_MEDIA_SEED_PATH}`, {
    data: { prefix, count },
  });
  expect(response.status(), '시험 이미지 만들기').toBe(201);
}

interface MediaRequest {
  method: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  postData: string | null;
}

/** 페이지가 보낸 /api/admin/media 요청을 모은다. */
function recordMediaRequests(page: Page): MediaRequest[] {
  const calls: MediaRequest[] = [];
  page.on('request', (request: Request) => {
    const url = new URL(request.url());
    if (url.pathname !== ADMIN_MEDIA_PATH) return;
    calls.push({
      method: request.method(),
      query: url.searchParams,
      headers: request.headers(),
      postData: request.postData(),
    });
  });
  return calls;
}

const uploads = (calls: MediaRequest[]) => calls.filter((call) => call.method === 'POST');
const lists = (calls: MediaRequest[]) => calls.filter((call) => call.method === 'GET');

const sourceEditor = (page: Page) => page.locator('.cm-content');
const picker = (page: Page) => page.getByRole('dialog', { name: PICKER_NAME });
const coverButton = (page: Page) => page.getByRole('button', { name: PICKER_NAME, exact: true });
const toolbarImage = (page: Page) => page.getByRole('button', { name: '이미지', exact: true });
const coverField = (page: Page) => page.getByRole('textbox', { name: '커버 이미지 URL' });
const coverPreview = (page: Page) => page.getByRole('img', { name: '커버 미리보기' });
const sourceText = (page: Page) =>
  sourceEditor(page).evaluate((element) => element.textContent ?? '');

async function openEditor(page: Page, id: number) {
  await page.goto(`${POSTS_PATH}/${id}`);
  await expect(sourceEditor(page)).toBeVisible();
}

/** 본문 전체를 text로 바꾼다. */
async function setSourceText(page: Page, text: string) {
  await sourceEditor(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
  await expect(sourceEditor(page)).toHaveText(text);
}

/** 본문 끝의 마지막 `count`글자를 선택한다. */
async function selectLastCharacters(page: Page, count: number) {
  await page.keyboard.press('ControlOrMeta+End');
  for (let step = 0; step < count; step += 1) await page.keyboard.press('Shift+ArrowLeft');
}

function pngFile(name: string) {
  return { name: `${name}.png`, mimeType: 'image/png', buffer: COVER_PNG };
}

/** 열린 선택 창의 숨긴 파일 입력으로 올린다(선택 창 버튼은 OS 창을 열므로 입력에 직접 준다). */
async function chooseFile(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  await picker(page).locator('input[type="file"]').setInputFiles(file);
}

/** 업로드 요청을 늦춰 중간 상태(업로드 중·placeholder)를 볼 수 있게 한다. */
async function delayUploads(page: Page) {
  await page.route(`**${ADMIN_MEDIA_PATH}`, async (route) => {
    if (route.request().method() === 'POST') {
      await new Promise((resolve) => setTimeout(resolve, UPLOAD_DELAY_MS));
    }
    await route.continue();
  });
}

/** 본문 입력에 파일 붙여넣기 이벤트를 보낸다(브라우저 클립보드 대신 DataTransfer로 흉내). */
async function pasteFile(
  target: Locator,
  file: { name: string; type: string; bytes: number | 'png' },
  pngBase64: string,
) {
  await target.evaluate(
    (element, { file: spec, png }) => {
      const bytes =
        spec.bytes === 'png'
          ? Uint8Array.from(atob(png), (char) => char.charCodeAt(0))
          : new Uint8Array(spec.bytes);
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], spec.name, { type: spec.type }));
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
      );
    },
    { file, png: pngBase64 },
  );
}

/** 본문 입력의 (x, y) 위치에 파일을 끌어 놓는 이벤트를 보낸다. */
async function dropFile(
  target: Locator,
  drop: { name: string; type: string; at: { x: number; y: number } },
) {
  await target.evaluate(
    (element, { spec, png }) => {
      const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], spec.name, { type: spec.type }));
      element.dispatchEvent(
        new DragEvent('drop', {
          dataTransfer: transfer,
          clientX: spec.at.x,
          clientY: spec.at.y,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    { spec: drop, png: COVER_PNG.toString('base64') },
  );
}

const PNG_BASE64 = COVER_PNG.toString('base64');

test.beforeEach(async ({ context, baseURL }) => {
  await signIn(context, baseURL!);
});

test.describe('이미지 선택 창: 구조·접근성·키보드', () => {
  test('커버 [이미지 선택]: 모달 대화상자가 열리고 포커스가 창 안에 갇히며 Esc로 닫으면 버튼으로 돌아간다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    await openEditor(page, id);

    await coverButton(page).click();

    await expect(picker(page)).toBeVisible();
    await expect(picker(page).getByRole('heading', { level: 2, name: PICKER_NAME })).toBeVisible();
    await expect(picker(page).getByRole('tab', { name: TAB_LOCAL })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    // Tab을 여러 번 눌러도 창 밖(에디터·주소창)으로 빠지지 않는다.
    for (let step = 0; step < FOCUS_CYCLE_STEPS; step += 1) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(
        () => document.activeElement?.closest('dialog[open]') !== null,
      );
      expect(inside, `Tab ${step + 1}번째 포커스가 창 안`).toBe(true);
    }

    await page.keyboard.press('Escape');

    await expect(picker(page)).toHaveCount(0);
    await expect(coverButton(page)).toBeFocused();
  });

  test('[닫기]로 닫아도 여는 버튼으로 포커스가 돌아간다', async ({ page, request }) => {
    const { id } = await seedDraftPost(request);
    await openEditor(page, id);
    await coverButton(page).click();

    await picker(page).getByRole('button', { name: '닫기' }).click();

    await expect(picker(page)).toHaveCount(0);
    await expect(coverButton(page)).toBeFocused();
  });

  test('탭은 방향키로 오가고 [업로드한 이미지]를 고르면 목록을 처음 불러온다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    const calls = recordMediaRequests(page);
    await openEditor(page, id);
    await coverButton(page).click();
    expect(lists(calls)).toHaveLength(0);

    await picker(page).getByRole('tab', { name: TAB_LOCAL }).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');

    await expect(picker(page).getByRole('tab', { name: TAB_UPLOADED })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect.poll(() => lists(calls).length).toBeGreaterThan(0);
    const first = lists(calls)[0]!;
    expect([first.query.get('kind'), first.query.get('page'), first.query.get('size')]).toEqual([
      'image',
      '1',
      '24',
    ]);
  });

  test('axe: 선택 창([내 컴퓨터에서]·[업로드한 이미지])에 serious·critical 위반이 없다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    await seedMedia(request, uniqueName('axe'), 3);
    await openEditor(page, id);
    await coverButton(page).click();
    await expect(picker(page)).toBeVisible();

    const check = async () => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      return violations
        .filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? ''))
        .map((violation) => violation.id);
    };
    expect(await check()).toEqual([]);

    await picker(page).getByRole('tab', { name: TAB_UPLOADED }).click();
    await expect(
      picker(page)
        .getByRole('button')
        .filter({ has: page.locator('img') })
        .first(),
    ).toBeVisible();
    expect(await check()).toEqual([]);
  });
});

test.describe('커버', () => {
  test('[내 컴퓨터에서] 올리면 multipart(file·kind=image)·CSRF 헤더로 1회 보내고 창이 닫히며 커버 입력·미리보기가 채워진다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    const calls = recordMediaRequests(page);
    const name = uniqueName('cover');
    await openEditor(page, id);
    await coverButton(page).click();

    await chooseFile(page, pngFile(name));

    await expect(picker(page)).toHaveCount(0);
    expect(uploads(calls)).toHaveLength(1);
    const [upload] = uploads(calls);
    expect(upload!.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/);
    expect(upload!.headers['x-requested-with']).toBe('jblog');
    expect(upload!.postData).toContain(`filename="${name}.png"`);
    expect(upload!.postData).toMatch(/name="kind"\r?\n\r?\nimage\r?\n/);
    await expect(coverField(page)).toHaveValue(/^\/uploads\/fixtures\/cover-.+\.png$/);
    await expect(coverPreview(page)).toBeVisible();
    await expect
      .poll(() => coverPreview(page).evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  });

  test('고른 커버는 [임시저장]의 PATCH에 coverImageUrl로 실리고, [지우기]로 비운다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    await openEditor(page, id);
    await coverButton(page).click();
    await chooseFile(page, pngFile(uniqueName('cover-save')));
    await expect(coverField(page)).toHaveValue(/^\/uploads\//);
    const chosen = await coverField(page).inputValue();

    const saved = page.waitForRequest(
      (req) => req.method() === 'PATCH' && new URL(req.url()).pathname === `${API_POSTS}/${id}`,
    );
    await page.getByRole('button', { name: '임시저장' }).click();

    expect(JSON.parse((await saved).postData()!)).toMatchObject({ coverImageUrl: chosen });

    await page.getByRole('button', { name: '커버 지우기', exact: true }).click();
    await expect(coverField(page)).toHaveValue('');
    await expect(coverPreview(page)).toHaveCount(0);
  });

  test('[업로드한 이미지]에서 방금 올린 이미지를 골라 커버로 쓴다', async ({ page, request }) => {
    const { id } = await seedDraftPost(request);
    const name = uniqueName('cover-list');
    await openEditor(page, id);
    await coverButton(page).click();
    await chooseFile(page, pngFile(name));
    await expect(picker(page)).toHaveCount(0);
    await page.getByRole('button', { name: '커버 지우기', exact: true }).click();
    await expect(coverField(page)).toHaveValue('');

    await coverButton(page).click();
    await picker(page).getByRole('tab', { name: TAB_UPLOADED }).click();
    await picker(page)
      .getByRole('button', { name: `${name}.png` })
      .click();

    await expect(picker(page)).toHaveCount(0);
    await expect(coverField(page)).toHaveValue(/^\/uploads\/fixtures\/cover-.+\.png$/);
  });

  test('창을 닫기만 하면 커버가 그대로다', async ({ page, request }) => {
    const { id } = await seedDraftPost(request);
    await openEditor(page, id);
    const before = await coverField(page).inputValue();
    await coverButton(page).click();

    await page.keyboard.press('Escape');

    await expect(picker(page)).toHaveCount(0);
    await expect(coverField(page)).toHaveValue(before);
  });
});

test.describe('[내 컴퓨터에서]: 업로드 중·거부 안내', () => {
  test('업로드하는 동안 "업로드 중…"이 보이고 [파일 선택]이 비활성이다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    await delayUploads(page);
    await openEditor(page, id);
    await coverButton(page).click();

    await chooseFile(page, pngFile(uniqueName('slow')));

    await expect(picker(page).getByText(UPLOADING_TEXT)).toBeVisible();
    await expect(picker(page).getByRole('button', { name: '파일 선택' })).toBeDisabled();
    await expect(picker(page)).toHaveCount(0);
  });

  test('서버 413(MEDIA_TOO_LARGE)은 용량 안내, 창은 열린 채 커버는 그대로다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    await openEditor(page, id);
    const before = await coverField(page).inputValue();
    await coverButton(page).click();

    await chooseFile(page, pngFile(uniqueName('too-large')));

    await expect(picker(page).getByRole('alert')).toHaveText(SIZE_MESSAGE);
    await expect(picker(page)).toBeVisible();
    await expect(coverField(page)).toHaveValue(before);
  });

  test('서버 400(MEDIA_INVALID)은 형식 안내다', async ({ page, request }) => {
    const { id } = await seedDraftPost(request);
    await openEditor(page, id);
    await coverButton(page).click();

    await chooseFile(page, pngFile(uniqueName('invalid')));

    await expect(picker(page).getByRole('alert')).toHaveText(TYPE_MESSAGE);
    await expect(picker(page)).toBeVisible();
  });

  test('형식 밖 파일(PDF)과 10MB 초과 파일은 요청을 보내지 않고 안내만 한다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    const calls = recordMediaRequests(page);
    await openEditor(page, id);
    await coverButton(page).click();

    await chooseFile(page, {
      name: 'doc.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4'),
    });
    await expect(picker(page).getByRole('alert')).toHaveText(TYPE_MESSAGE);

    await chooseFile(page, {
      name: 'huge.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(TEN_MB + 1),
    });
    await expect(picker(page).getByRole('alert')).toHaveText(SIZE_MESSAGE);
    expect(uploads(calls)).toHaveLength(0);
  });
});

test.describe('[업로드한 이미지] 목록', () => {
  test('방금 올린 이미지가 목록에 보이고(최신순) 썸네일 이미지가 실제로 열린다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    const name = uniqueName('listed');
    await openEditor(page, id);
    await coverButton(page).click();
    await chooseFile(page, pngFile(name));
    await expect(picker(page)).toHaveCount(0);

    await coverButton(page).click();
    await picker(page).getByRole('tab', { name: TAB_UPLOADED }).click();

    const thumbnail = picker(page).getByRole('button', { name: `${name}.png` });
    await expect(thumbnail).toBeVisible();
    await expect
      .poll(() => thumbnail.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await expect(thumbnail.locator('img')).toHaveAttribute('alt', '');
  });

  test('30장 넘게 있으면 [다음]·[이전]으로 쪽을 넘기고 첫 쪽에서 [이전]은 비활성이다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    const prefix = uniqueName('paged');
    await seedMedia(request, prefix, 30);
    const calls = recordMediaRequests(page);
    await openEditor(page, id);
    await coverButton(page).click();

    await picker(page).getByRole('tab', { name: TAB_UPLOADED }).click();

    await expect(picker(page).getByRole('button', { name: `${prefix}-30.png` })).toBeVisible();
    await expect(picker(page).getByText(/^1 \/ \d+$/)).toBeVisible();
    await expect(picker(page).getByRole('button', { name: '이전' })).toBeDisabled();
    await expect(picker(page).getByRole('button', { name: '다음' })).toBeEnabled();

    await picker(page).getByRole('button', { name: '다음' }).click();

    await expect(picker(page).getByText(/^2 \/ \d+$/)).toBeVisible();
    await expect(picker(page).getByRole('button', { name: '이전' })).toBeEnabled();
    expect(lists(calls).map((call) => call.query.get('page'))).toContain('2');

    await picker(page).getByRole('button', { name: '이전' }).click();

    await expect(picker(page).getByText(/^1 \/ \d+$/)).toBeVisible();
  });
});

test.describe('본문 이미지 넣기', () => {
  test('도구 모음 [이미지]로 올리면 선택한 글자가 ![이름](주소)로 바뀌고 Ctrl+Z 한 번으로 돌아간다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    const name = uniqueName('inline');
    await openEditor(page, id);
    await setSourceText(page, 'alpha beta');
    await selectLastCharacters(page, 4);

    await toolbarImage(page).click();
    await expect(picker(page)).toBeVisible();
    await chooseFile(page, pngFile(name));

    await expect(picker(page)).toHaveCount(0);
    await expect(sourceEditor(page)).toHaveText(
      new RegExp(`^alpha !\\[${name}\\.png\\]\\(/uploads/fixtures/cover-[a-z-]+\\.png\\)$`),
    );
    await page.keyboard.press('ControlOrMeta+z');
    await expect(sourceEditor(page)).toHaveText('alpha beta');
  });

  test('고른 뒤 커서는 삽입한 글자 바로 뒤에 있다(이어서 치면 그 뒤에 붙는다)', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    await openEditor(page, id);
    await setSourceText(page, 'alpha beta');
    await selectLastCharacters(page, 4);
    await toolbarImage(page).click();
    await chooseFile(page, pngFile(uniqueName('cursor')));
    await expect(picker(page)).toHaveCount(0);

    await page.keyboard.insertText('!');

    await expect(sourceEditor(page)).toHaveText(/^alpha !\[.+\]\(\/uploads\/.+\.png\)!$/);
  });

  test('[업로드한 이미지]에서 고른 이미지도 선택 범위를 바꾸고, 창만 닫으면 본문이 그대로다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    const name = uniqueName('picked');
    await seedMedia(request, name, 1);
    await openEditor(page, id);
    await setSourceText(page, 'alpha beta');
    await selectLastCharacters(page, 4);

    await toolbarImage(page).click();
    await picker(page).getByRole('button', { name: '닫기' }).click();
    await expect(picker(page)).toHaveCount(0);
    await expect(sourceEditor(page)).toHaveText('alpha beta');

    await toolbarImage(page).click();
    await picker(page).getByRole('tab', { name: TAB_UPLOADED }).click();
    await picker(page)
      .getByRole('button', { name: `${name}-01.png` })
      .click();

    await expect(picker(page)).toHaveCount(0);
    await expect(sourceEditor(page)).toHaveText(
      new RegExp(`^alpha !\\[${name}-01\\.png\\]\\(/uploads/fixtures/cover-[a-z-]+\\.png\\)$`),
    );
  });

  test('도구 모음 [이미지]는 예전의 빈 틀(![설명](주소))을 넣지 않는다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    await openEditor(page, id);
    await setSourceText(page, 'plain');

    await toolbarImage(page).click();

    await expect(picker(page)).toBeVisible();
    await expect(sourceEditor(page)).toHaveText('plain');
  });
});

test.describe('붙여넣기·드롭', () => {
  test('이미지를 붙여넣으면 placeholder가 먼저 들어가고 업로드가 끝나면 ![이름](주소)로 바뀐다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    const name = uniqueName('pasted');
    await delayUploads(page);
    await openEditor(page, id);
    await setSourceText(page, 'before after');
    await page.keyboard.press('ControlOrMeta+Home');
    for (let step = 0; step < 'before '.length; step += 1) await page.keyboard.press('ArrowRight');

    await pasteFile(
      sourceEditor(page),
      { name: `${name}.png`, type: 'image/png', bytes: 'png' },
      PNG_BASE64,
    );

    await expect(sourceEditor(page)).toContainText(PLACEHOLDER_TEXT);
    await expect(sourceEditor(page)).toHaveText(
      new RegExp(`^before !\\[${name}\\.png\\]\\(/uploads/fixtures/cover-[a-z-]+\\.png\\)after$`),
      { timeout: 10_000 },
    );
    expect(await sourceText(page)).not.toContain('uploading-');
  });

  test('끌어 놓으면 같은 방식으로 올려 본문에 넣는다', async ({ page, request }) => {
    const { id } = await seedDraftPost(request);
    const name = uniqueName('dropped');
    await openEditor(page, id);
    await setSourceText(page, 'drop target');
    const box = (await sourceEditor(page).boundingBox())!;

    await dropFile(sourceEditor(page), {
      name: `${name}.png`,
      type: 'image/png',
      at: { x: box.x + 8, y: box.y + 8 },
    });

    await expect(sourceEditor(page)).toContainText(`![${name}.png](/uploads/fixtures/`);
    expect(await sourceText(page)).not.toContain('uploading-');
  });

  test('붙여넣은 이미지가 서버에서 거부되면(413) placeholder가 사라지고 용량 안내가 뜬다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    await openEditor(page, id);
    await setSourceText(page, 'keep me');
    await page.keyboard.press('ControlOrMeta+End');

    await pasteFile(
      sourceEditor(page),
      { name: `${uniqueName('too-large')}.png`, type: 'image/png', bytes: 'png' },
      PNG_BASE64,
    );

    await expect(page.getByRole('alert').filter({ hasText: SIZE_MESSAGE })).toBeVisible();
    await expect(sourceEditor(page)).toHaveText('keep me');
  });

  test('10MB 넘는 이미지·이미지가 아닌 파일은 요청 없이 안내만 하고 본문을 바꾸지 않는다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    const calls = recordMediaRequests(page);
    await openEditor(page, id);
    await setSourceText(page, 'keep me');
    await page.keyboard.press('ControlOrMeta+End');

    await pasteFile(
      sourceEditor(page),
      { name: 'huge.png', type: 'image/png', bytes: TEN_MB + 1 },
      PNG_BASE64,
    );
    await expect(page.getByRole('alert').filter({ hasText: SIZE_MESSAGE })).toBeVisible();
    await expect(sourceEditor(page)).toHaveText('keep me');

    await pasteFile(
      sourceEditor(page),
      { name: 'doc.pdf', type: 'application/pdf', bytes: 16 },
      PNG_BASE64,
    );
    await expect(page.getByRole('alert').filter({ hasText: TYPE_MESSAGE })).toBeVisible();
    await expect(sourceEditor(page)).toHaveText('keep me');
    expect(uploads(calls)).toHaveLength(0);
  });
});

test.describe('Codex r1 지적 2: 미리보기의 업로드 중 표시', () => {
  test('업로드 응답을 붙잡아 둔 동안 Split 미리보기에 "업로드 중…" 상자가 보이고 uploading- 주소로 요청이 가지 않는다', async ({
    page,
    request,
  }) => {
    const { id } = await seedDraftPost(request);
    const name = uniqueName('preview');
    const requested: string[] = [];
    page.on('request', (sent) => requested.push(sent.url()));
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => (release = done));
    await page.route(`**${ADMIN_MEDIA_PATH}`, async (route) => {
      if (route.request().method() === 'POST') await gate;
      await route.continue();
    });
    await openEditor(page, id);
    await page.getByRole('tab', { name: '나란히', exact: true }).click();
    await setSourceText(page, 'before after');
    await page.keyboard.press('ControlOrMeta+End');

    await pasteFile(
      sourceEditor(page),
      { name: `${name}.png`, type: 'image/png', bytes: 'png' },
      PNG_BASE64,
    );

    await expect(sourceEditor(page)).toContainText(PLACEHOLDER_TEXT);
    const box = page.locator('.md-upload-placeholder');
    await expect(box).toHaveText('업로드 중…');
    await expect(page.locator('img[src^="uploading-"]')).toHaveCount(0);
    // 상자가 그려진 뒤에도 uploading- 주소를 요청한 적이 없다.
    expect(requested.filter((url) => url.includes('uploading-'))).toEqual([]);

    release();

    await expect(box).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator(`img[alt="${name}.png"]`)).toBeVisible();
    expect(requested.filter((url) => url.includes('uploading-'))).toEqual([]);
  });
});

// r6의 "첫 저장 뒤 업로드가 끝날 때까지 /admin/posts/new에 머문다"는 r7 판정("다시 그리지 않기")과 충돌해 아래처럼 고쳤다:
// 첫 저장 직후 주소는 바로 /admin/posts/<id>가 되지만 에디터는 그대로(DOM 요소 유지)이고, 업로드 결과는 같은 에디터에서 치환·저장된다.
test.describe('Codex r6 → r7: 새 글 첫 저장 중 업로드 (주소만 바뀌고 에디터 유지)', () => {
  const NEW_PATH = '/admin/posts/new';
  const EDIT_URL = /\/admin\/posts\/\d+$/;
  const titleBox = (page: Page) => page.getByRole('textbox', { name: '제목', exact: true });
  const isCreate = (method: string, url: string) =>
    method === 'POST' && new URL(url).pathname === '/api/admin/posts';

  /** 업로드 응답을 붙잡는 라우트. 돌려주는 함수로 푼다. */
  async function holdUploads(page: Page, reply?: 'fail') {
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => (release = done));
    await page.route(`**${ADMIN_MEDIA_PATH}`, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      await gate;
      if (reply === 'fail') return route.fulfill({ status: 500, json: { code: 'INTERNAL_ERROR' } });
      return route.continue();
    });
    return () => release();
  }

  /** 생성 응답(POST /api/admin/posts)을 붙잡는 라우트. */
  async function holdCreate(page: Page) {
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => (release = done));
    await page.route('**/api/admin/posts', async (route) => {
      if (route.request().method() === 'POST') await gate;
      await route.continue();
    });
    return () => release();
  }

  function countCreates(page: Page): string[] {
    const posts: string[] = [];
    page.on('request', (sent) => {
      if (isCreate(sent.method(), sent.url())) posts.push(sent.url());
    });
    return posts;
  }

  async function openNewPost(page: Page) {
    await page.goto(NEW_PATH);
    await expect(sourceEditor(page)).toBeVisible();
    await titleBox(page).fill('업로드 중 첫 저장');
    await setSourceText(page, 'body');
    // 다시 마운트되면 사라지는 표시(요소가 그대로인지 본다).
    await sourceEditor(page).evaluate((element) => element.setAttribute('data-same-editor', '1'));
  }

  async function pasteImage(page: Page, name: string) {
    await page.keyboard.press('ControlOrMeta+End');
    await pasteFile(
      sourceEditor(page),
      { name: `${name}.png`, type: 'image/png', bytes: 'png' },
      PNG_BASE64,
    );
    await expect(sourceEditor(page)).toContainText(PLACEHOLDER_TEXT);
  }

  const sameEditor = (page: Page) => page.locator('.cm-content[data-same-editor="1"]');

  /** [임시저장]을 눌러 PATCH 응답(200)까지 기다린다. */
  async function saveAgain(page: Page) {
    const saved = page.waitForResponse(
      (response) => response.request().method() === 'PATCH' && response.status() === 200,
    );
    await page.getByRole('button', { name: '임시저장' }).click();
    await saved;
  }

  test('첫 임시저장 뒤 주소는 편집 주소가 되지만 에디터는 그대로이고, 업로드가 끝나면 치환·저장되어 새로고침해도 이미지 본문이다(생성 POST 1번)', async ({
    page,
  }) => {
    const name = uniqueName('first-save');
    const release = await holdUploads(page);
    const posts = countCreates(page);
    await openNewPost(page);
    await pasteImage(page, name);

    await page.getByRole('button', { name: '임시저장' }).click();
    await page.waitForURL(EDIT_URL);

    await expect(sameEditor(page)).toBeVisible();
    await expect(sourceEditor(page)).toContainText(PLACEHOLDER_TEXT);
    await expect(page.getByRole('button', { name: '발행', exact: true })).toBeDisabled();

    release();

    await expect(sourceEditor(page)).toContainText(`![${name}.png](/uploads/fixtures/`);
    await expect(sameEditor(page)).toBeVisible();
    expect(await sourceText(page)).not.toContain('uploading-');
    await saveAgain(page);
    await page.reload();
    await expect(sourceEditor(page)).toContainText(`![${name}.png](/uploads/fixtures/`);
    expect(await sourceText(page)).not.toContain('uploading-');
    expect(posts).toHaveLength(1);
  });

  test('업로드가 실패하면 placeholder가 지워지고 편집 주소·에디터는 그대로이며 새로고침해도 본문에 uploading-이 없다', async ({
    page,
  }) => {
    const release = await holdUploads(page, 'fail');
    const posts = countCreates(page);
    await openNewPost(page);
    await pasteImage(page, uniqueName('first-fail'));
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.waitForURL(EDIT_URL);

    release();

    await expect(sourceEditor(page)).toHaveText('body');
    await expect(sameEditor(page)).toBeVisible();
    await saveAgain(page);
    await page.reload();
    await expect(sourceEditor(page)).toHaveText('body');
    expect(posts).toHaveLength(1);
  });

  test('r7 ①: 업로드 응답이 생성 응답보다 먼저 와도 이미지 본문이 유지되고 저장된다(생성 POST 1번)', async ({
    page,
  }) => {
    const name = uniqueName('order');
    const releaseUpload = await holdUploads(page);
    const releaseCreate = await holdCreate(page);
    const posts = countCreates(page);
    await openNewPost(page);
    await pasteImage(page, name);
    await page.getByRole('button', { name: '임시저장' }).click();
    await expect.poll(() => posts.length).toBe(1);

    releaseUpload();
    await expect(sourceEditor(page)).toContainText(`![${name}.png](/uploads/fixtures/`);
    releaseCreate();
    await page.waitForURL(EDIT_URL);

    await expect(sameEditor(page)).toBeVisible();
    await expect(sourceEditor(page)).toContainText(`![${name}.png](/uploads/fixtures/`);
    expect(await sourceText(page)).not.toContain('uploading-');
    await saveAgain(page);
    await page.reload();
    await expect(sourceEditor(page)).toContainText(`![${name}.png](/uploads/fixtures/`);
    expect(await sourceText(page)).not.toContain('uploading-');
    expect(posts).toHaveLength(1);
  });

  test('r7 ③: 본문 선택 창에서 올리던 중 Ctrl/Cmd+S 첫 저장 → 업로드가 끝나면 이미지가 본문에 들어가고 새로고침해도 유지된다', async ({
    page,
  }) => {
    const name = uniqueName('picker-save');
    const release = await holdUploads(page);
    const posts = countCreates(page);
    await openNewPost(page);
    await page.keyboard.press('ControlOrMeta+End');
    await toolbarImage(page).click();
    await expect(picker(page)).toBeVisible();
    await chooseFile(page, pngFile(name));
    await expect(picker(page).getByText(UPLOADING_TEXT)).toBeVisible();

    await page.keyboard.press('ControlOrMeta+s');
    await page.waitForURL(EDIT_URL);
    await expect(picker(page)).toBeVisible();

    release();

    await expect(picker(page)).toHaveCount(0);
    await expect(sourceEditor(page)).toContainText(`![${name}.png](/uploads/fixtures/`);
    await expect(sameEditor(page)).toBeVisible();
    await saveAgain(page);
    await page.reload();
    await expect(sourceEditor(page)).toContainText(`![${name}.png](/uploads/fixtures/`);
    expect(posts).toHaveLength(1);
  });
});

test.describe('Codex r8 지적 2: Preview에서도 업로드 실패 안내가 보인다', () => {
  for (const [label, status, code, message] of [
    ['413', 413, 'MEDIA_TOO_LARGE', SIZE_MESSAGE],
    ['500', 500, 'INTERNAL_ERROR', '이미지를 올리지 못했습니다. 다시 시도해 주세요.'],
  ] as const) {
    test(`업로드를 붙잡고 Preview로 바꾼 뒤 서버 ${label}: 안내(role=alert)가 화면에 보이고 Edit로 돌아가면 placeholder가 없다`, async ({
      page,
      request,
    }) => {
      const { id } = await seedDraftPost(request);
      let release: () => void = () => {};
      const gate = new Promise<void>((done) => (release = done));
      await page.route(`**${ADMIN_MEDIA_PATH}`, async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        await gate;
        return route.fulfill({ status, json: { statusCode: status, code } });
      });
      await openEditor(page, id);
      await setSourceText(page, 'body');
      await page.keyboard.press('ControlOrMeta+End');
      await pasteFile(
        sourceEditor(page),
        { name: `${uniqueName('prev-fail')}.png`, type: 'image/png', bytes: 'png' },
        PNG_BASE64,
      );
      await expect(sourceEditor(page)).toContainText(PLACEHOLDER_TEXT);
      await page.getByRole('tab', { name: '미리보기', exact: true }).click();

      release();

      await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible();
      await page.getByRole('tab', { name: '편집', exact: true }).click();
      await expect(sourceEditor(page)).toHaveText('body');
    });
  }
});
