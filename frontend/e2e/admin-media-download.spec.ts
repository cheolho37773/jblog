import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import {
  cardOf,
  chooseViaButton,
  documentTab,
  downloadLink,
  mockMediaList,
  openMedia,
  pdfFile,
  pngFile,
  removeUploaded,
  signIn,
  uniqueName,
} from './helpers/media-library';

// M4-U8a ① 선작성: 목록 카드의 다운로드 (지시서 동작 규약 13, prod 프로젝트, 픽스처 API).
// 픽스처는 올린 이미지를 PNG 커버로, 문서를 작은 PDF로 돌려준다(실제 WebP 변환은 풀스택 E2E가 본다).
// 그래서 기대 이름은 "원래 이름에서 확장자만 카드 링크 주소(저장된 파일)의 것으로 바꾼 것"이다.

const PNG_SIGNATURE = '89504e47';
const GIF_SIGNATURE = 'GIF89a';
const PDF_SIGNATURE = '%PDF-';
// 픽스처 서버가 실제 1x1 GIF 파일로 답하는 주소(page.route 응답은 download가 취소된다).
const GIF_URL = '/uploads/fixtures/anim-1.gif';

let uploadedNames: string[] = [];

test.beforeEach(async ({ context, baseURL }) => {
  uploadedNames = [];
  await signIn(context, baseURL!);
});

test.afterEach(async ({ context }) => {
  await removeUploaded(context, uploadedNames);
});

async function saveFrom(page: Parameters<typeof downloadLink>[0], click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  const bytes = fs.readFileSync((await download.path())!);
  return { name: download.suggestedFilename(), bytes };
}

test('이미지: 올린 이름의 확장자만 저장된 파일의 것으로 바뀐다(대소문자·점 여럿·확장자 없음)', async ({
  page,
}) => {
  const label = uniqueName('dl');
  const cases = [
    { original: `${label}-Photo.JPG`, expected: `${label}-Photo.png` },
    { original: `${label}-a.b.png`, expected: `${label}-a.b.png` },
    { original: `${label}-이름`, expected: `${label}-이름.png` },
  ];
  uploadedNames.push(...cases.map((entry) => entry.original));
  await openMedia(page);
  await chooseViaButton(
    page,
    cases.map((entry) => pngFile(entry.original)),
  );
  await expect(
    page.locator('[aria-live="polite"]').filter({ hasText: '3개를 올렸습니다.' }),
  ).toBeVisible();

  for (const { original, expected } of cases) {
    const link = downloadLink(page, original);
    await expect(link).toHaveAttribute('download', expected);
    expect(new URL((await link.getAttribute('href'))!, page.url()).pathname).toMatch(
      /^\/uploads\//,
    );

    const saved = await saveFrom(page, () => link.click());

    expect(saved.name).toBe(expected);
    expect(saved.bytes.subarray(0, 4).toString('hex'), '실제 파일 내용').toBe(PNG_SIGNATURE);
  }
});

test('GIF: 저장된 파일이 GIF이므로 같은 확장자는 이름 그대로, 다른 확장자로 올렸으면 .gif로 받는다', async ({
  page,
}) => {
  await mockMediaList(page, [
    { originalName: 'anim.GIF', mimeType: 'image/gif', url: GIF_URL, width: 1, height: 1 },
    { originalName: 'loop.png', mimeType: 'image/gif', url: GIF_URL, width: 1, height: 1 },
  ]);
  await openMedia(page);

  const same = await saveFrom(page, () => downloadLink(page, 'anim.GIF').click());
  const changed = await saveFrom(page, () => downloadLink(page, 'loop.png').click());

  expect(same.name).toBe('anim.GIF');
  expect(changed.name).toBe('loop.gif');
  expect(same.bytes.subarray(0, 6).toString('latin1')).toBe(GIF_SIGNATURE);
});

test('PDF: 이름은 그대로(확장자가 없으면 .pdf를 붙인다)이고 받은 내용은 PDF다', async ({
  page,
}) => {
  const label = uniqueName('dlpdf');
  const cases = [
    { original: `${label}-report.PDF`, expected: `${label}-report.PDF` },
    { original: `${label}-resume`, expected: `${label}-resume.pdf` },
  ];
  uploadedNames.push(...cases.map((entry) => entry.original));
  await openMedia(page, '?kind=document');
  await chooseViaButton(
    page,
    cases.map((entry) => pdfFile(entry.original)),
    'document',
  );
  await expect(cardOf(page, cases[1]!.original)).toBeVisible();
  await expect(documentTab(page)).toHaveAttribute('aria-selected', 'true');

  for (const { original, expected } of cases) {
    const link = downloadLink(page, original);
    await expect(link).toHaveAttribute('download', expected);

    const saved = await saveFrom(page, () => link.click());

    expect(saved.name).toBe(expected);
    expect(saved.bytes.subarray(0, 5).toString('latin1')).toBe(PDF_SIGNATURE);
  }
});

test('이미지: 한글·공백·#·%가 든 이름도 그대로 두고 확장자만 바뀐 이름으로 받는다', async ({
  page,
}) => {
  const label = uniqueName('dlsym');
  const cases = [
    { original: `${label} 한글 이름 #1 100%.JPG`, expected: `${label} 한글 이름 #1 100%.png` },
    { original: `${label}-a%20b#c.png`, expected: `${label}-a%20b#c.png` },
    { original: `${label} 공백 #태그`, expected: `${label} 공백 #태그.png` },
  ];
  uploadedNames.push(...cases.map((entry) => entry.original));
  await openMedia(page);
  await chooseViaButton(
    page,
    cases.map((entry) => pngFile(entry.original)),
  );
  await expect(
    page.locator('[aria-live="polite"]').filter({ hasText: '3개를 올렸습니다.' }),
  ).toBeVisible();

  for (const { original, expected } of cases) {
    const link = downloadLink(page, original);
    await expect(link).toHaveAttribute('download', expected);
    // 주소의 "#"·"%"는 파일 이름이 아니라 저장된 파일 주소이므로 이름 글자에 영향을 받지 않는다.
    expect(new URL((await link.getAttribute('href'))!, page.url()).pathname).toMatch(
      /^\/uploads\//,
    );

    const saved = await saveFrom(page, () => link.click());

    expect(saved.name).toBe(expected);
    expect(saved.bytes.subarray(0, 4).toString('hex'), '실제 파일 내용').toBe(PNG_SIGNATURE);
  }
});
