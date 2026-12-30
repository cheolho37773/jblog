import fs from 'node:fs';
import path from 'node:path';
import {
  expect,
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
} from '../fixtures/admin-auth';
import { ADMIN_MEDIA_PATH, ADMIN_MEDIA_SEED_PATH, mediaNameMatches } from '../fixtures/server';
import { FIXTURE_API_ORIGIN } from './post';

// M4-U8a ① 선작성: 관리자 미디어 화면(카드·올리기·다운로드·크게 보기) E2E가 같이 쓰는 도구.
// 픽스처 API는 서버 메모리 하나를 모든 테스트가 나눠 쓴다. 테스트마다 고유한 이름을 쓰고, 올린 파일은 끝에 지운다.

export const MEDIA_UI_PATH = '/admin/media';
export const PAGE_SIZE = 20;
export const COVER_PNG = fs.readFileSync(
  path.join(__dirname, '..', 'fixtures', 'assets', 'cover-indigo.png'),
);
/** 가장 작은 PDF. 픽스처는 내용을 보지 않는다. */
export const SMALL_PDF = Buffer.from('%PDF-1.1\n%%EOF\n');
/** 1x1 PNG. 원본보다 키우지 않는지 볼 때 쓴다. */
export const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
export const MESSAGES = {
  copied: '주소를 복사했습니다.',
  imageLoadFailed: '이미지를 불러오지 못했습니다.',
  busy: '올리는 중입니다. 끝난 뒤 다시 올려 주세요.',
  imageInvalidType: 'JPG·PNG·WebP·GIF 이미지만 올릴 수 있습니다.',
  imageTooLarge: '10MB 이하 이미지만 올릴 수 있습니다.',
  imageUploadFailed: '이미지를 올리지 못했습니다. 다시 시도해 주세요.',
  pdfInvalidType: 'PDF 파일만 올릴 수 있습니다.',
} as const;

let nameSeq = 0;
/** 병렬 테스트와 겹치지 않는 파일 이름 접두(소문자·숫자·하이픈). */
export const uniqueName = (label: string) =>
  `${label}-${Date.now().toString(36)}-${(nameSeq += 1)}-${Math.random().toString(36).slice(2, 6)}`;

export async function signIn(context: BrowserContext, baseURL: string): Promise<void> {
  const token = signAccessJwt(accessClaims(), ADMIN_JWT_ACCESS_DUMMY_FIXTURE);
  await context.addCookies([
    { name: ACCESS_COOKIE, value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
}

/** 사용처 조회가 주는 항목(백엔드 §5.5). 시험 도구에 넣을 때 `title`·`postId`는 선택(없으면 null)이다. */
export interface UsageSeed {
  ownerType: 'post' | 'post_draft' | 'project' | 'experience' | 'profile';
  ownerId: string;
  title?: string | null;
  postId?: number | null;
}

export interface SeedOptions {
  prefix: string;
  count: number;
  kind?: 'image' | 'document';
  usages?: UsageSeed[];
}

/** 픽스처 서버에 파일을 더하고 만든 id(만든 순서)를 돌려준다. 이름은 `<prefix>-01.png`(문서는 .pdf)부터다. */
export async function seedMedia(
  request: APIRequestContext,
  options: SeedOptions,
): Promise<string[]> {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_MEDIA_SEED_PATH}`, {
    data: options,
  });
  expect(response.status(), '시험 파일 만들기').toBe(201);
  return ((await response.json()) as { ids: string[] }).ids;
}

export interface MediaItem {
  id: string;
  kind: 'IMAGE' | 'DOCUMENT';
  mimeType: string;
  originalName: string;
  sizeBytes: number;
  url: string;
  usageCount: number;
  width: number | null;
  height: number | null;
  createdAt: string;
}

/** 로그인한 컨텍스트로 프록시 경유 관리자 목록을 읽는다. */
export async function fetchMedia(context: BrowserContext, query: string): Promise<MediaItem[]> {
  const response = await context.request.get(`${ADMIN_MEDIA_PATH}?${query}`);
  expect(response.status(), '관리자 미디어 목록').toBe(200);
  return ((await response.json()) as { items: MediaItem[] }).items;
}

/** 시험이 올린 파일을 이름으로 찾아 지운다(다른 시험의 목록을 어지럽히지 않는다). */
export async function removeUploaded(context: BrowserContext, names: string[]): Promise<void> {
  for (const kind of ['image', 'document']) {
    const items = await fetchMedia(context, `kind=${kind}&page=1&size=50`);
    for (const item of items.filter((candidate) => names.includes(candidate.originalName))) {
      await context.request.delete(`${ADMIN_MEDIA_PATH}/${item.id}`, {
        headers: { 'X-Requested-With': 'jblog' },
      });
    }
  }
}

export const mediaList = (page: Page) =>
  page.getByRole('list', { name: '미디어 목록', exact: true });
export const cards = (page: Page) => mediaList(page).getByRole('listitem');
export const cardOf = (page: Page, name: string) =>
  cards(page).filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });
export const imageTab = (page: Page) => page.getByRole('tab', { name: '이미지', exact: true });
export const documentTab = (page: Page) => page.getByRole('tab', { name: '문서', exact: true });
export const previewButton = (page: Page, name: string) =>
  cardOf(page, name).getByRole('button', { name: `${name} 크게 보기`, exact: true });
export const downloadLink = (page: Page, name: string) =>
  cardOf(page, name).getByRole('link', { name: `${name} 다운로드`, exact: true });
export const uploadButton = (page: Page, kind: 'image' | 'document' = 'image') =>
  page.getByRole('button', {
    name: kind === 'image' ? '이미지 올리기' : 'PDF 올리기',
    exact: true,
  });
export const progressRegion = (page: Page) => page.locator('[aria-live="polite"]');
export const failureAlert = (page: Page) =>
  page.getByRole('alert').filter({ hasText: '올리지 못한 파일' });

export async function openMedia(page: Page, search = '') {
  await page.goto(`${MEDIA_UI_PATH}${search}`);
  await expect(page.getByRole('heading', { level: 1, name: '미디어' })).toBeVisible();
}

export async function expectImageLoaded(image: Locator) {
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);
}

export interface UploadFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}
export const pngFile = (name: string): UploadFile => ({
  name,
  mimeType: 'image/png',
  buffer: COVER_PNG,
});
export const pdfFile = (name: string): UploadFile => ({
  name,
  mimeType: 'application/pdf',
  buffer: SMALL_PDF,
});

/** 올리기 버튼을 눌러 파일 고르기 창에 파일을 넣는다. */
export async function chooseViaButton(
  page: Page,
  files: UploadFile[],
  kind: 'image' | 'document' = 'image',
) {
  const chooser = page.waitForEvent('filechooser');
  await uploadButton(page, kind).click();
  await (await chooser).setFiles(files);
}

export interface UploadRecord {
  name: string | undefined;
  kind: string | undefined;
}

/** 페이지가 보낸 올리기(POST /api/admin/media) 요청을 보낸 순서대로 모은다. */
export function recordUploads(page: Page): UploadRecord[] {
  const uploads: UploadRecord[] = [];
  page.on('request', (request: Request) => {
    if (request.method() !== 'POST' || new URL(request.url()).pathname !== ADMIN_MEDIA_PATH) return;
    const body = request.postDataBuffer()?.toString('latin1') ?? '';
    uploads.push({
      name: /name="file"; filename="([^"]*)"/.exec(body)?.[1],
      kind: /name="kind"\r\n\r\n([^\r]*)/.exec(body)?.[1],
    });
  });
  return uploads;
}

/** 올리기 응답을 늦추고 동시에 진행된 요청 수의 최댓값을 센다(순차 올리기 검사). */
export async function delayUploads(page: Page, delayMs: number) {
  const state = { inFlight: 0, maxInFlight: 0 };
  await page.route(
    (url) => url.pathname === ADMIN_MEDIA_PATH,
    async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      state.inFlight += 1;
      state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      state.inFlight -= 1;
      return route.continue();
    },
  );
  return state;
}

/**
 * 지금 보는 목록 요청(GET)만 정해 둔 목록으로 바꾼다. 다른 파일을 끼우지 않고 한 화면을 정확히 시험할 때 쓴다.
 * 서버처럼 `kind`(image·document)와 `unused=true`, `q`(M4-U8d, 이름 부분 일치)를 걸러 주므로 탭을 옮겨도 맞는 목록이 나온다. 한 쪽(20개)에 다 담긴다.
 * 병렬로 도는 다른 시험이 같은 픽스처 서버에 파일을 더해도 이 화면의 목록은 그대로다.
 */
export async function mockMediaList(page: Page, items: Partial<MediaItem>[]) {
  const full = items.map((item, index) => ({
    id: `00000000-0000-4000-8000-${String(900 + index).padStart(12, '0')}`,
    kind: 'IMAGE',
    mimeType: 'image/png',
    originalName: `mock-${index + 1}.png`,
    sizeBytes: 2048,
    url: '/uploads/fixtures/cover-indigo.png',
    usageCount: 0,
    width: 1200,
    height: 630,
    createdAt: '2026-11-30T16:30:00.000Z',
    ...item,
  }));
  await page.route(
    (url) => url.pathname === ADMIN_MEDIA_PATH,
    (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const query = new URL(route.request().url()).searchParams;
      const kind = query.get('kind')?.toUpperCase();
      const unusedOnly = query.get('unused') === 'true';
      const nameQuery = query.get('q') ?? '';
      const shown = full.filter(
        (item) =>
          (!kind || item.kind === kind) &&
          (!unusedOnly || item.usageCount === 0) &&
          mediaNameMatches(item.originalName, nameQuery),
      );
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: shown,
          page: 1,
          size: PAGE_SIZE,
          totalItems: shown.length,
          totalPages: 1,
        }),
      });
    },
  );
  return full;
}

/**
 * 올린 파일이 목록 1쪽 맨 위에 항상 보이게 한다(진짜 서버 응답에 이 화면이 올려서 받은 파일을 맨 앞에 끼운다).
 * 공유 픽스처 서버에 병렬 시험이 파일을 20개 넘게 더하면 방금 올린 파일이 1쪽 밖으로 밀려 "카드가 보인다" 확인이 흔들린다.
 * 올리기 응답은 이 도구가 받아 기록하므로 목록 요청보다 늘 먼저다. 다른 올리기 route는 `route.fallback()`으로 이 도구에 넘긴다.
 * 서버가 목록을 새로 불러오고 화면이 그것을 그리는 흐름은 그대로다("1쪽에 보인다" 자체는 이 도구를 쓰지 않는 시험이 본다).
 */
export async function pinUploadedOnTop(page: Page) {
  const uploaded: MediaItem[] = [];
  await page.route(
    (url) => url.pathname === ADMIN_MEDIA_PATH,
    async (route) => {
      const response = await route.fetch();
      if (route.request().method() === 'POST') {
        if (response.status() === 201) uploaded.unshift((await response.json()) as MediaItem);
        return route.fulfill({ response });
      }
      const query = new URL(route.request().url()).searchParams;
      const kind = query.get('kind')?.toUpperCase();
      const body = (await response.json()) as { items: MediaItem[]; page: number };
      if (body.page !== 1) return route.fulfill({ response });
      const nameQuery = query.get('q') ?? '';
      const mine = uploaded.filter(
        (item) => (!kind || item.kind === kind) && mediaNameMatches(item.originalName, nameQuery),
      );
      const ids = new Set(mine.map((item) => item.id));
      const items = [...mine, ...body.items.filter((item) => !ids.has(item.id))].slice(
        0,
        PAGE_SIZE,
      );
      return route.fulfill({ response, json: { ...body, items } });
    },
  );
}

export interface DragFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/**
 * 끌어 놓기 이벤트를 만들어 보낸다. 돌려주는 값이 false면 화면이 기본 동작(브라우저가 파일을 여는 것)을 막은 것이다.
 * text를 주면 파일이 아닌 글자를 끄는 것이다.
 */
export async function dispatchDrag(
  target: Locator,
  type: 'dragenter' | 'dragover' | 'dragleave' | 'drop',
  payload: { files?: DragFile[]; text?: string } = {},
): Promise<boolean> {
  const files = (payload.files ?? []).map((file) => ({
    name: file.name,
    mimeType: file.mimeType,
    base64: file.buffer.toString('base64'),
  }));
  return target.evaluate(
    (element, { eventType, dragFiles, text }) => {
      const transfer = new DataTransfer();
      for (const file of dragFiles) {
        const bytes = Uint8Array.from(atob(file.base64), (char) => char.charCodeAt(0));
        transfer.items.add(new File([bytes], file.name, { type: file.mimeType }));
      }
      if (text) transfer.setData('text/plain', text);
      return element.dispatchEvent(
        new DragEvent(eventType, { bubbles: true, cancelable: true, dataTransfer: transfer }),
      );
    },
    { eventType: type, dragFiles: files, text: payload.text },
  );
}

/** 화면의 큰 제목 줄에서 <main> 안쪽까지 올라가며 놓을 자리 표시에 쓰일 만한 모양(배경·테두리·그림자·윤곽선)을 읽는다. */
export async function dropZoneLook(page: Page): Promise<string> {
  return page.getByRole('heading', { level: 1, name: '미디어' }).evaluate((heading) => {
    const looks: string[] = [];
    for (let node: Element | null = heading; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      looks.push(
        [
          style.backgroundColor,
          style.borderTopColor,
          style.borderTopStyle,
          style.outlineStyle,
          style.outlineColor,
          style.boxShadow,
        ].join('/'),
      );
      if (node.tagName === 'MAIN') break;
    }
    return looks.join('|');
  });
}

/** 상세 창(크게 보기)의 사용처 영역: `h3` "사용처"가 붙은 region. */
export const usageRegion = (page: Page) =>
  page.getByRole('region', { name: '사용처', exact: true });
export const usageList = (page: Page) =>
  usageRegion(page).getByRole('list', { name: '사용처', exact: true });

/** 사용처 조회 요청(GET /api/admin/media/{id}/usages)인지. */
export const isUsagesRequest = (url: URL, id?: string) =>
  new RegExp(`^${ADMIN_MEDIA_PATH}/${id ?? '[^/]+'}/usages$`).test(url.pathname);

export type UsagesReply =
  { status: 200; items: Array<Required<UsageSeed>> } | { status: number; code: string };

/**
 * 한 파일의 사용처 조회 응답을 정해 둔 것으로 바꾼다(병렬 시험과 겹치지 않게 응답을 고정한다).
 * `reply`가 함수면 요청마다 부르고(지연·실패 뒤 성공 같은 순서를 만들 때), 요청 횟수를 `calls()`로 읽는다.
 */
export async function mockUsages(
  page: Page,
  id: string,
  reply: UsagesReply | (() => UsagesReply | Promise<UsagesReply>),
) {
  let count = 0;
  await page.route(
    (url) => isUsagesRequest(url, id),
    async (route) => {
      count += 1;
      const next = await (typeof reply === 'function' ? reply() : reply);
      if (next.status === 200) {
        return route.fulfill({
          status: 200,
          json: { items: (next as { items: unknown[] }).items },
        });
      }
      return route.fulfill({
        status: next.status,
        json: {
          statusCode: next.status,
          code: (next as { code: string }).code,
          message: 'x',
          path: '/',
          timestamp: new Date(0).toISOString(),
        },
      });
    },
  );
  return { calls: () => count };
}

/** 사용처 항목을 만든다(제목·글 번호는 선택). */
export const usageSeed = (
  ownerType: UsageSeed['ownerType'],
  fields: Partial<Omit<UsageSeed, 'ownerType'>> = {},
): Required<UsageSeed> => ({ ownerType, ownerId: '1', title: null, postId: null, ...fields });
