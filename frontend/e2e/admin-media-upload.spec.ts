import { expect, test } from '@playwright/test';
import { ADMIN_MEDIA_PATH } from './fixtures/server';
import {
  cardOf,
  cards,
  chooseViaButton,
  delayUploads,
  dispatchDrag,
  documentTab,
  dropZoneLook,
  failureAlert,
  MESSAGES,
  openMedia,
  pinUploadedOnTop,
  pdfFile,
  pngFile,
  previewButton,
  progressRegion,
  recordUploads,
  removeUploaded,
  seedMedia,
  signIn,
  uniqueName,
  uploadButton,
} from './helpers/media-library';

// M4-U8a ① 선작성: 관리자 미디어 올리기 (지시서 동작 규약 5~12, prod 프로젝트, 픽스처 API).
// 픽스처 POST /api/admin/media: 파일 이름에 `too-large`면 413, `invalid`면 400, 그 밖은 201(kind=document면 PDF 문서). 내용은 보지 않는다.
// 끌어 놓기는 파일을 끄는 이벤트를 화면에서 직접 만들어 보낸다(Playwright에는 OS 파일 끌기가 없다). 보이는 모양은 계산된 스타일 변화로만 본다.
// 올린 파일은 테스트가 끝날 때 이름으로 찾아 지운다(서버 메모리를 다른 스펙과 나눠 쓴다).

const UPLOAD_DELAY_MS = 700;
const LONG_DELAY_MS = 1_500;
const TEN_MB = 10 * 1024 * 1024;
const NO_REQUEST_WAIT_MS = 600;

let uploadedNames: string[] = [];

/** 이 테스트가 올릴 파일 이름 n개. 끝에서 지울 목록에도 넣는다. */
function namesFor(label: string, count: number, extension = 'png'): string[] {
  const base = uniqueName(label);
  const names = Array.from({ length: count }, (_, index) => `${base}-${index + 1}.${extension}`);
  uploadedNames.push(...names);
  return names;
}

test.beforeEach(async ({ context, baseURL }) => {
  uploadedNames = [];
  await signIn(context, baseURL!);
});

test.afterEach(async ({ context }) => {
  await removeUploaded(context, uploadedNames);
});

test.describe('올리기 버튼과 파일 고르기', () => {
  test('숨긴 파일 입력은 여러 파일을 받고 이미지 탭은 이미지 형식만, 문서 탭은 PDF만 고르게 한다', async ({
    page,
  }) => {
    await openMedia(page);
    const input = page.locator('input[type="file"]');
    await expect(input).toHaveAttribute('multiple', '');
    expect(await input.getAttribute('accept')).toContain('image/png');
    expect(await input.getAttribute('accept')).not.toContain('application/pdf');

    await documentTab(page).click();
    await expect(uploadButton(page, 'document')).toBeVisible();
    expect(await page.locator('input[type="file"]').getAttribute('accept')).toContain(
      'application/pdf',
    );
    expect(await page.locator('input[type="file"]').getAttribute('accept')).not.toContain('image/');
  });

  test('이미지 여러 개를 고르면 고른 순서대로 하나씩 올라가고, 끝나면 목록 1쪽 맨 앞에 보인다', async ({
    page,
  }) => {
    const names = namesFor('seq', 3);
    await openMedia(page);
    const uploads = recordUploads(page);
    const gate = await delayUploads(page, UPLOAD_DELAY_MS);

    await chooseViaButton(page, names.map(pngFile));

    await expect(uploadButton(page)).toHaveAttribute('aria-disabled', 'true');
    for (const step of [1, 2, 3]) {
      await expect(
        progressRegion(page).filter({ hasText: `3개 중 ${step}번째 파일을 올리는 중…` }),
      ).toBeVisible();
    }
    await expect(progressRegion(page).filter({ hasText: '3개를 올렸습니다.' })).toBeVisible();
    expect(uploads.map((upload) => upload.name)).toEqual(names);
    expect(uploads.every((upload) => upload.kind === 'image')).toBe(true);
    expect(gate.maxInFlight, '동시에 보내지 않는다').toBe(1);
    await expect(uploadButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await expect(failureAlert(page)).toHaveCount(0);
    // 가장 최근에 올린 것이 위: 내 파일만 골라 보면 올린 순서의 반대다.
    // 병렬로 도는 다른 시험이 파일을 20개 넘게 더하면 오래된 것은 1쪽 밖으로 밀릴 수 있으므로, 보이는 것의 순서만 본다(가장 최근 것은 반드시 보인다).
    await expect(cardOf(page, names[2]!)).toBeVisible();
    const shown = (await cards(page).getByRole('heading', { level: 2 }).allInnerTexts()).filter(
      (name) => names.includes(name),
    );
    expect(shown[0]).toBe(names[2]);
    expect(shown).toEqual([...names].reverse().filter((name) => shown.includes(name)));
  });

  test('문서 탭에서 PDF를 올리면 kind=document로 가고 카드에 "PDF"가 보인다', async ({ page }) => {
    const [name] = namesFor('pdf', 1, 'pdf');
    await pinUploadedOnTop(page);
    await openMedia(page, '?kind=document');
    const uploads = recordUploads(page);

    await chooseViaButton(page, [pdfFile(name!)], 'document');

    await expect(cardOf(page, name!)).toBeVisible();
    await expect(cardOf(page, name!).getByText('PDF', { exact: true })).toBeVisible();
    expect(uploads).toEqual([{ name, kind: 'document' }]);
    await expect(progressRegion(page).filter({ hasText: '1개를 올렸습니다.' })).toBeVisible();
  });
});

test.describe('거부와 실패', () => {
  test('형식·크기 검사에 걸린 파일은 요청 없이 실패로 적고 나머지는 계속 올린다. 서버 413·400은 이유와 함께 적는다', async ({
    page,
  }) => {
    const base = uniqueName('rej');
    const [ok, tooLarge, invalid] = [
      `${base}-ok.png`,
      `${base}-too-large.png`,
      `${base}-invalid.png`,
    ];
    uploadedNames.push(ok);
    await pinUploadedOnTop(page);
    await openMedia(page);
    const uploads = recordUploads(page);

    await chooseViaButton(page, [
      { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('x') },
      { name: 'huge.png', mimeType: 'image/png', buffer: Buffer.alloc(TEN_MB + 1) },
      pngFile(ok),
      pngFile(tooLarge),
      pngFile(invalid),
    ]);

    await expect(cardOf(page, ok)).toBeVisible();
    const alert = failureAlert(page);
    await expect(alert).toContainText('올리지 못한 파일 4개');
    await expect(alert.getByRole('listitem')).toHaveText([
      `note.txt: ${MESSAGES.imageInvalidType}`,
      `huge.png: ${MESSAGES.imageTooLarge}`,
      `${tooLarge}: ${MESSAGES.imageTooLarge}`,
      `${invalid}: ${MESSAGES.imageInvalidType}`,
    ]);
    // 검사에 걸린 둘은 요청이 없다. 나머지는 고른 순서대로 하나씩 보냈다.
    expect(uploads.map((upload) => upload.name)).toEqual([ok, tooLarge, invalid]);
  });

  test('"안내 닫기"를 누르면 실패 안내가 사라지고, 다음 올리기를 시작해도 사라진다', async ({
    page,
  }) => {
    const [next] = namesFor('next', 1);
    await pinUploadedOnTop(page);
    await openMedia(page);
    await chooseViaButton(page, [
      { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('x') },
    ]);
    await expect(failureAlert(page)).toBeVisible();

    await page.getByRole('button', { name: '안내 닫기', exact: true }).click();
    await expect(failureAlert(page)).toHaveCount(0);

    await chooseViaButton(page, [
      { name: 'again.txt', mimeType: 'text/plain', buffer: Buffer.from('x') },
    ]);
    await expect(failureAlert(page)).toBeVisible();
    await chooseViaButton(page, [pngFile(next!)]);
    await expect(failureAlert(page)).toHaveCount(0);
    await expect(cardOf(page, next!)).toBeVisible();
  });

  test('503이면 이미지 올리기 실패 문구로 적고 다음 파일은 계속 올린다', async ({ page }) => {
    const [first, second] = namesFor('r503', 2);
    await pinUploadedOnTop(page);
    await openMedia(page);
    let failed = false;
    await page.route(
      (url) => url.pathname === ADMIN_MEDIA_PATH,
      (route) => {
        if (route.request().method() !== 'POST' || failed) return route.fallback();
        failed = true;
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'x' }),
        });
      },
    );

    await chooseViaButton(page, [pngFile(first!), pngFile(second!)]);

    await expect(cardOf(page, second!)).toBeVisible();
    await expect(failureAlert(page).getByRole('listitem')).toHaveText([
      `${first}: ${MESSAGES.imageUploadFailed}`,
    ]);
    await expect(cardOf(page, first!)).toHaveCount(0);
  });

  test('401이면 로그인으로 가고 실패 안내 없이 남은 파일을 보내지 않는다', async ({ page }) => {
    const names = namesFor('r401', 3);
    await openMedia(page);
    const uploads = recordUploads(page);
    await page.route(
      (url) => url.pathname === ADMIN_MEDIA_PATH,
      (route) =>
        route.request().method() === 'POST'
          ? route.fulfill({
              status: 401,
              contentType: 'application/json',
              body: JSON.stringify({ statusCode: 401, code: 'UNAUTHORIZED', message: 'x' }),
            })
          : route.continue(),
    );

    await chooseViaButton(page, names.map(pngFile));

    await page.waitForURL((url) => url.pathname.startsWith('/admin/login'));
    expect(uploads.map((upload) => upload.name)).not.toContain(names[1]);
    expect(uploads.map((upload) => upload.name)).not.toContain(names[2]);
    await expect(page.getByText('올리지 못한 파일')).toHaveCount(0);
  });
});

test.describe('앞 파일이 성공한 뒤 401', () => {
  test('성공한 파일이 있어도 안내·1쪽 이동 없이 로그인으로 가고 남은 파일은 보내지 않는다', async ({
    page,
    request,
  }) => {
    const names = namesFor('r401after', 3);
    await seedMedia(request, { prefix: uniqueName('fill'), count: 25 });
    await openMedia(page, '?page=2');
    const uploads = recordUploads(page);
    await page.route(
      (url) => url.pathname === ADMIN_MEDIA_PATH,
      (route) =>
        route.request().method() === 'POST' && route.request().postData()?.includes(names[1]!)
          ? route.fulfill({
              status: 401,
              contentType: 'application/json',
              body: JSON.stringify({ statusCode: 401, code: 'UNAUTHORIZED', message: 'x' }),
            })
          : route.continue(),
    );

    await chooseViaButton(page, names.map(pngFile));

    await page.waitForURL((url) => url.pathname.startsWith('/admin/login'));
    expect(uploads.map((upload) => upload.name)).toEqual([names[0], names[1]]);
    expect(new URL(page.url()).searchParams.get('next') ?? '').not.toContain('page=1');
  });
});

test.describe('올리는 동안', () => {
  test('끌어 놓은 파일은 받지 않고 "올리는 중입니다. 끝난 뒤 다시 올려 주세요."를 알린다', async ({
    page,
  }) => {
    const [first, late] = namesFor('busy', 2);
    await openMedia(page);
    const uploads = recordUploads(page);
    await delayUploads(page, LONG_DELAY_MS);
    await chooseViaButton(page, [pngFile(first!)]);
    await expect(uploadButton(page)).toHaveAttribute('aria-disabled', 'true');

    await dispatchDrag(page.getByRole('heading', { level: 1, name: '미디어' }), 'drop', {
      files: [pngFile(late!)],
    });

    await expect(page.getByText(MESSAGES.busy)).toBeVisible();
    await expect(progressRegion(page).filter({ hasText: '1개를 올렸습니다.' })).toBeVisible();
    expect(uploads.map((upload) => upload.name)).toEqual([first]);
  });

  test('올리기 버튼은 포커스를 유지한 채 aria-disabled이고 눌러도 고르기 창이 열리지 않는다', async ({
    page,
  }) => {
    const [first] = namesFor('focus', 1);
    await openMedia(page);
    await delayUploads(page, LONG_DELAY_MS);
    await chooseViaButton(page, [pngFile(first!)]);
    const button = uploadButton(page);

    await button.focus();
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    let chooserOpened = false;
    page.on('filechooser', () => (chooserOpened = true));
    // aria-disabled 요소는 Playwright 기본 click이 "활성이 될 때까지" 기다리므로 force로 지금 누른다(올리는 중에 누르는 것이 시험 대상이다).
    await button.click({ force: true });
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await page.waitForTimeout(NO_REQUEST_WAIT_MS / 2);

    expect(chooserOpened).toBe(false);
    await expect(progressRegion(page).filter({ hasText: '1개를 올렸습니다.' })).toBeVisible();
  });

  test('탭을 옮길 수 있고 시작한 종류(이미지)로 계속 올리며, 끝나도 다른 탭의 주소는 그대로다', async ({
    page,
  }) => {
    const names = namesFor('tab', 2);
    await openMedia(page);
    const uploads = recordUploads(page);
    await delayUploads(page, UPLOAD_DELAY_MS);
    await chooseViaButton(page, names.map(pngFile));

    await documentTab(page).click();

    await page.waitForURL((url) => url.search === '?kind=document');
    await expect(uploadButton(page, 'document')).toHaveAttribute('aria-disabled', 'true');
    await expect(progressRegion(page).filter({ hasText: '2개를 올렸습니다.' })).toBeVisible();
    expect(uploads).toEqual(names.map((name) => ({ name, kind: 'image' })));
    expect(new URL(page.url()).search).toBe('?kind=document');
    await expect(uploadButton(page, 'document')).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('올리는 동안 창을 닫으려 하면 브라우저 경고가 뜨고, 끝난 뒤에는 뜨지 않는다', async ({
    page,
  }) => {
    const [first] = namesFor('unload', 1);
    await openMedia(page);
    await delayUploads(page, LONG_DELAY_MS);
    await chooseViaButton(page, [pngFile(first!)]);
    await expect(uploadButton(page)).toHaveAttribute('aria-disabled', 'true');

    const warned = page.waitForEvent('dialog');
    await page.close({ runBeforeUnload: true });
    const dialog = await warned;
    expect(dialog.type()).toBe('beforeunload');
    await dialog.dismiss();
    expect(page.isClosed(), '경고에서 머물면 화면은 그대로다').toBe(false);
    await expect(progressRegion(page).filter({ hasText: '1개를 올렸습니다.' })).toBeVisible();
  });

  test('끝난 뒤에는 창을 닫아도 경고가 없다', async ({ page }) => {
    const [first] = namesFor('unload-done', 1);
    await openMedia(page);
    await chooseViaButton(page, [pngFile(first!)]);
    await expect(progressRegion(page).filter({ hasText: '1개를 올렸습니다.' })).toBeVisible();
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });

    // runBeforeUnload 닫기는 바로 끝나지 않으므로 닫힘 이벤트를 기다린다. 경고가 떴다면 위 핸들러가 머물러서 닫히지 않아 시간 초과로 실패한다.
    const closed = page.waitForEvent('close', { timeout: 5_000 });
    await page.close({ runBeforeUnload: true });
    await closed;

    expect(page.isClosed()).toBe(true);
    expect(dialogs).toEqual([]);
  });
});

test.describe('끝난 뒤 쪽 이동', () => {
  test('2쪽에서 올리면 끝난 뒤 같은 탭의 1쪽으로 옮기고 "미사용만"은 유지한다', async ({
    page,
    request,
  }) => {
    const [name] = namesFor('page2', 1);
    await seedMedia(request, { prefix: uniqueName('fill'), count: 25 });
    await openMedia(page, '?unused=true&page=2');

    await chooseViaButton(page, [pngFile(name!)]);

    await page.waitForURL((url) => url.search === '?unused=true');
    await expect(cardOf(page, name!)).toBeVisible();
  });

  test('1쪽에서 올리면 주소를 바꾸지 않는다', async ({ page }) => {
    const [name] = namesFor('page1', 1);
    await pinUploadedOnTop(page);
    await openMedia(page);

    await chooseViaButton(page, [pngFile(name!)]);

    await expect(cardOf(page, name!)).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
  });
});

test.describe('끌어 놓기', () => {
  test('파일을 끄는 동안 놓을 자리가 표시되고, 벗어나면 되돌아오며, 놓으면 같은 길로 올라간다', async ({
    page,
  }) => {
    const [name] = namesFor('drop', 1);
    await pinUploadedOnTop(page);
    await openMedia(page);
    const uploads = recordUploads(page);
    const title = page.getByRole('heading', { level: 1, name: '미디어' });
    const before = await dropZoneLook(page);
    const files = [pngFile(name!)];

    await dispatchDrag(title, 'dragenter', { files });
    await dispatchDrag(title, 'dragover', { files });
    expect(await dropZoneLook(page), '끄는 동안 표시').not.toBe(before);
    await dispatchDrag(title, 'dragleave', { files });
    // 배경색은 전환(transition) 중에 서서히 돌아오므로 끝날 때까지 기다린다.
    await expect.poll(() => dropZoneLook(page), { message: '벗어나면 되돌아온다' }).toBe(before);

    await dispatchDrag(title, 'dragenter', { files });
    const notPrevented = await dispatchDrag(title, 'drop', { files });

    expect(notPrevented, '기본 동작을 막는다').toBe(false);
    await expect(cardOf(page, name!)).toBeVisible();
    expect(uploads).toEqual([{ name, kind: 'image' }]);
    await expect.poll(() => dropZoneLook(page)).toBe(before);
  });

  test('끌기 전후·끄는 동안 제목·탭·카드의 자리가 움직이지 않고 문서가 길어지지 않는다', async ({
    page,
  }) => {
    const [name] = namesFor('shift', 1);
    await pinUploadedOnTop(page);
    await openMedia(page);
    await chooseViaButton(page, [pngFile(name!)]);
    await expect(cardOf(page, name!)).toBeVisible();
    const title = page.getByRole('heading', { level: 1, name: '미디어' });
    const measure = () =>
      page.evaluate(() => {
        const boxes = [
          ...document.querySelectorAll('h1, [role="tablist"], main ul > li, main button'),
        ]
          .slice(0, 12)
          .map((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            return [x, y, width, height].map((value) => Math.round(value * 100) / 100);
          });
        return {
          boxes,
          scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
        };
      });
    const before = await measure();
    const files = [pngFile('shift-probe.png')];

    await dispatchDrag(title, 'dragenter', { files });
    await dispatchDrag(title, 'dragover', { files });
    const during = await measure();
    await dispatchDrag(title, 'dragleave', { files });
    const after = await measure();

    expect(during, '끄는 동안 배치 이동 0').toEqual(before);
    expect(after, '벗어난 뒤 배치 이동 0').toEqual(before);
  });

  test('파일이 아닌 것(글자)을 끌면 표시도 업로드도 없고 기본 동작도 막지 않는다', async ({
    page,
  }) => {
    await openMedia(page);
    const uploads = recordUploads(page);
    const title = page.getByRole('heading', { level: 1, name: '미디어' });
    const before = await dropZoneLook(page);

    await dispatchDrag(title, 'dragenter', { text: '끌어 온 글자' });
    const overNotPrevented = await dispatchDrag(title, 'dragover', { text: '끌어 온 글자' });
    expect(await dropZoneLook(page)).toBe(before);
    const dropNotPrevented = await dispatchDrag(title, 'drop', { text: '끌어 온 글자' });
    await page.waitForTimeout(NO_REQUEST_WAIT_MS);

    expect(overNotPrevented).toBe(true);
    expect(dropNotPrevented).toBe(true);
    expect(uploads).toEqual([]);
  });

  test('사이드바처럼 본문 밖에 파일을 놓아도 브라우저가 그 파일을 열지 않는다', async ({
    page,
  }) => {
    await openMedia(page);
    const menu = page.getByRole('navigation', { name: '관리자 메뉴' });
    const files = [pngFile('outside.png')];

    const overNotPrevented = await dispatchDrag(menu, 'dragover', { files });
    const dropNotPrevented = await dispatchDrag(menu, 'drop', { files });

    expect(overNotPrevented).toBe(false);
    expect(dropNotPrevented).toBe(false);
    expect(new URL(page.url()).pathname).toBe('/admin/media');
  });

  test('큰 창(크게 보기)이 열려 있으면 놓은 파일을 받지 않는다', async ({ page, request }) => {
    const prefix = uniqueName('dlg');
    await seedMedia(request, { prefix, count: 1 });
    const name = `${prefix}-01.png`;
    await openMedia(page);
    const uploads = recordUploads(page);
    await previewButton(page, name).click();
    const dialog = page.getByRole('dialog', { name });
    await expect(dialog).toBeVisible();

    await dispatchDrag(dialog, 'drop', { files: [pngFile('late-big.png')] });
    await page.waitForTimeout(NO_REQUEST_WAIT_MS);

    expect(uploads).toEqual([]);
  });

  test('삭제 확인창이 열려 있으면 놓은 파일을 받지 않는다', async ({ page, request }) => {
    const prefix = uniqueName('cfm');
    await seedMedia(request, { prefix, count: 1 });
    const name = `${prefix}-01.png`;
    await openMedia(page);
    const uploads = recordUploads(page);
    await cardOf(page, name)
      .getByRole('button', { name: `${name} 삭제` })
      .click();
    const dialog = page.getByRole('dialog', { name: '파일을 삭제할까요?' });
    await expect(dialog).toBeVisible();

    await dispatchDrag(dialog, 'drop', { files: [pngFile('late-confirm.png')] });
    await page.waitForTimeout(NO_REQUEST_WAIT_MS);

    expect(uploads).toEqual([]);
  });

  test('문서 탭에서는 PDF를 놓으면 kind=document로, 이미지를 놓으면 형식 거부로 적는다', async ({
    page,
  }) => {
    const [pdfName] = namesFor('dropdoc', 1, 'pdf');
    await pinUploadedOnTop(page);
    await openMedia(page, '?kind=document');
    const uploads = recordUploads(page);
    const title = page.getByRole('heading', { level: 1, name: '미디어' });

    await dispatchDrag(title, 'drop', { files: [pdfFile(pdfName!), pngFile('not-pdf.png')] });

    await expect(cardOf(page, pdfName!)).toBeVisible();
    expect(uploads).toEqual([{ name: pdfName, kind: 'document' }]);
    await expect(failureAlert(page).getByRole('listitem')).toHaveText([
      `not-pdf.png: ${MESSAGES.pdfInvalidType}`,
    ]);
  });
});
