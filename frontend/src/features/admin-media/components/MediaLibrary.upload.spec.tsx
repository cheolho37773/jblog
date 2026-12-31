import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import {
  deferred,
  documentNamed,
  FakeLibraryMedia,
  imageNamed,
  MEDIA_PATH,
  numberedImages,
  ORIGIN,
  uploadOf,
} from '../../../../test/admin/media-library-harness';
import {
  imageFile,
  installNodeFormData,
  politeText,
} from '../../../../test/admin/post-editor-harness';

/**
 * M4-U8a ① 선작성: 관리자 미디어 화면의 올리기 (지시서 동작 규약 5~12).
 * - 올리기 버튼·끌어 놓기는 같은 길이다. 여러 파일은 고른 순서대로 하나씩 보낸다(동시에 보내지 않는다).
 * - 끌어 놓기는 dataTransfer.types에 "Files"가 있을 때만 반응한다(끄는 동안 files는 비어 있다). 놓을 때는 files를 읽는다.
 * - 보이는 모양(놓을 자리 표시)은 구현에 맡기고, 표시 전후에 화면 내용이 달라지는지만 본다(색·테두리는 E2E).
 * - 끌어 놓는 자리는 화면 안(제목)에서 이벤트를 보낸다. 본문 밖은 document.body로 보낸다.
 */

const http = installHttpMock();

const nav = vi.hoisted(() => ({
  router: {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  },
  pathname: '/admin/media',
  searchParams: new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => nav.pathname,
  useSearchParams: () => nav.searchParams,
  redirect: vi.fn(),
}));

const REFRESH_PATH = '/api/auth/refresh';
const TEN_MB = 10 * 1024 * 1024;
const FILES_ONLY = { types: ['Files'], files: [] as File[] };
const BUSY_NOTICE = '올리는 중입니다. 끝난 뒤 다시 올려 주세요.';
const IMAGE_MESSAGES = {
  invalidType: 'JPG·PNG·WebP·GIF 이미지만 올릴 수 있습니다.',
  tooLarge: '10MB 이하 이미지만 올릴 수 있습니다.',
  uploadFailed: '이미지를 올리지 못했습니다. 다시 시도해 주세요.',
};
const PDF_MESSAGES = {
  invalidType: 'PDF 파일만 올릴 수 있습니다.',
  tooLarge: '10MB 이하 PDF만 올릴 수 있습니다.',
  uploadFailed: 'PDF를 올리지 못했습니다. 다시 시도해 주세요.',
};

let fake: FakeLibraryMedia;
let client: QueryClient;
let location: LocationMock;
let restoreFormData: () => void;
let rerenderLibrary: () => void = () => {};
let unmountLibrary: () => void = () => {};
let container: HTMLElement;

async function renderLibrary(search = '') {
  nav.searchParams = new URLSearchParams(search);
  const path = './MediaLibrary';
  const { MediaLibrary } = (await import(/* @vite-ignore */ path)) as {
    MediaLibrary: ComponentType;
  };
  const element = () => (
    <QueryClientProvider client={client}>
      <MediaLibrary />
    </QueryClientProvider>
  );
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = render(element());
  });
  rerenderLibrary = () => view!.rerender(element());
  unmountLibrary = () => view!.unmount();
  container = view!.container;
}

function followRouter(href: unknown) {
  const url = new URL(String(href), ORIGIN);
  nav.pathname = url.pathname;
  nav.searchParams = new URLSearchParams(url.search);
  queueMicrotask(() => act(() => rerenderLibrary()));
}

const pushed = () => nav.router.push.mock.calls.map(([href]) => String(href));
const replaced = () => nav.router.replace.mock.calls.map(([href]) => String(href));
const navigated = () => [...pushed(), ...replaced()];
const posts = () => http.callsTo(MEDIA_PATH, 'POST');
const postNames = () => posts().map((call) => uploadOf(call).name);
const listCalls = () => http.callsTo(MEDIA_PATH, 'GET');
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const titleRow = () => screen.getByRole('heading', { level: 1, name: '미디어' });
const button = (name: string) => screen.getByRole('button', { name });
const isDisabled = (element: HTMLElement) =>
  (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';
const pdf = (name = 'resume.pdf', size?: number) => imageFile(name, 'application/pdf', size);

function chooseFiles(...files: File[]) {
  fireEvent.change(fileInput(), { target: { files } });
}

/** 놓기. 돌려주는 값이 false면 기본 동작(브라우저가 파일을 여는 것)을 막은 것이다. */
function dropFiles(files: File[], target: Element = titleRow()): boolean {
  return fireEvent.drop(target, { dataTransfer: { types: ['Files'], files } });
}

/** 올리기를 붙잡아 두는 문. 이름별로 풀 때까지 응답을 늦춘다. */
function holdUploads(...names: string[]) {
  const gates = new Map(names.map((name) => [name, deferred()]));
  fake.onUpload = async (call, name) => {
    await gates.get(name)?.gate;
    return fake.accept(call);
  };
  return (name: string) => gates.get(name)!.release();
}

async function idle(ms = 30) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

beforeEach(async () => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/media');
  restoreFormData = await installNodeFormData();
  nav.pathname = '/admin/media';
  nav.searchParams = new URLSearchParams();
  nav.router.push.mockReset();
  nav.router.replace.mockReset();
  nav.router.push.mockImplementation(followRouter);
  nav.router.replace.mockImplementation(followRouter);
  fake = new FakeLibraryMedia();
  http.respondWith((call) => fake.handle(call));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

afterEach(() => {
  restoreFormData();
  location.restore();
  client.clear();
  Reflect.deleteProperty(navigator, 'clipboard');
});

// ───────────────────────── 버튼·파일 고르기 (규약 5) ─────────────────────────

describe('올리기 버튼과 파일 고르기 (규약 5)', () => {
  it('숨긴 파일 입력은 multiple이고 이미지 탭에서는 이미지 형식만 고르게 한다', async () => {
    await renderLibrary();

    const input = fileInput();
    expect(input).toHaveAttribute('multiple');
    expect(input.accept).toContain('image/png');
    expect(input.accept).toContain('image/webp');
    expect(input.accept).not.toContain('application/pdf');
  });

  it('문서 탭에서는 PDF만 고르게 한다', async () => {
    await renderLibrary('kind=document');

    expect(fileInput()).toHaveAttribute('multiple');
    expect(fileInput().accept).toContain('application/pdf');
    expect(fileInput().accept).not.toContain('image/');
  });

  it('"이미지 올리기"를 누르면 파일 고르기 창을 연다', async () => {
    await renderLibrary();
    const open = vi.spyOn(fileInput(), 'click');

    fireEvent.click(button('이미지 올리기'));

    expect(open).toHaveBeenCalledTimes(1);
  });

  it('"PDF 올리기"도 같은 길로 파일 고르기 창을 연다', async () => {
    await renderLibrary('kind=document');
    const open = vi.spyOn(fileInput(), 'click');

    fireEvent.click(button('PDF 올리기'));

    expect(open).toHaveBeenCalledTimes(1);
  });

  it('고른 이미지는 kind=image로, 문서 탭의 PDF는 kind=document로 CSRF 헤더와 함께 보낸다', async () => {
    await renderLibrary();
    chooseFiles(imageFile('one.png'));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(uploadOf(posts()[0]!)).toEqual({ name: 'one.png', kind: 'image' });
    expect(hasCsrfHeader(posts()[0]!)).toBe(true);
    expect(posts()[0]!.credentials).toBe('include');
    unmountLibrary();

    http.calls.length = 0;
    nav.searchParams = new URLSearchParams('kind=document');
    await renderLibrary('kind=document');
    chooseFiles(pdf('resume.pdf'));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(uploadOf(posts()[0]!)).toEqual({ name: 'resume.pdf', kind: 'document' });
  });
});

// ───────────────────────── 순차 올리기·진행 안내 (규약 6·7) ─────────────────────────

describe('여러 파일은 고른 순서대로 하나씩 올린다 (규약 6·7)', () => {
  it('앞 파일이 끝나기 전에는 다음 파일을 보내지 않고, 끝나면 순서대로 보낸다', async () => {
    const release = holdUploads('a.png', 'b.png', 'c.png');
    await renderLibrary();

    chooseFiles(imageFile('a.png'), imageFile('b.png'), imageFile('c.png'));

    await waitFor(() => expect(posts()).toHaveLength(1));
    await idle();
    expect(postNames()).toEqual(['a.png']);
    release('a.png');
    await waitFor(() => expect(posts()).toHaveLength(2));
    await idle();
    expect(postNames()).toEqual(['a.png', 'b.png']);
    release('b.png');
    await waitFor(() => expect(posts()).toHaveLength(3));
    release('c.png');
    await waitFor(() => expect(politeText()).toContain('3개를 올렸습니다.'));
    expect(postNames()).toEqual(['a.png', 'b.png', 'c.png']);
  });

  it('올리는 동안 "N개 중 M번째 파일을 올리는 중…"을 aria-live로 알리고 끝나면 "N개를 올렸습니다."로 바뀐다', async () => {
    const release = holdUploads('a.png', 'b.png');
    await renderLibrary();

    chooseFiles(imageFile('a.png'), imageFile('b.png'));

    await waitFor(() => expect(politeText()).toContain('2개 중 1번째 파일을 올리는 중…'));
    release('a.png');
    await waitFor(() => expect(politeText()).toContain('2개 중 2번째 파일을 올리는 중…'));
    release('b.png');
    await waitFor(() => expect(politeText()).toContain('2개를 올렸습니다.'));
    expect(politeText()).not.toContain('올리는 중…');
  });

  it('모두 성공하면 실패 안내(alert)는 없다', async () => {
    await renderLibrary();

    chooseFiles(imageFile('a.png'), imageFile('b.png'));

    await waitFor(() => expect(politeText()).toContain('2개를 올렸습니다.'));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// ───────────────────────── 거부·실패 (규약 6·8) ─────────────────────────

describe('형식·크기 거부는 요청 없이 실패로 적는다 (규약 6·8)', () => {
  it('이미지 탭: 이미지가 아닌 형식은 요청 없이 "<이름>: 이유"로 적는다', async () => {
    await renderLibrary();

    chooseFiles(imageFile('note.txt', 'text/plain'));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('올리지 못한 파일 1개')).toBeInTheDocument();
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([`note.txt: ${IMAGE_MESSAGES.invalidType}`]);
    expect(posts()).toHaveLength(0);
  });

  it('이미지 탭: 10MB를 넘으면 요청 없이 용량 문구로 적는다', async () => {
    await renderLibrary();

    chooseFiles(imageFile('big.png', 'image/png', TEN_MB + 1));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('listitem')).toHaveTextContent(
      `big.png: ${IMAGE_MESSAGES.tooLarge}`,
    );
    expect(posts()).toHaveLength(0);
  });

  it('문서 탭: PDF가 아니면 PDF 형식 문구로, 10MB를 넘으면 PDF 용량 문구로 요청 없이 적는다', async () => {
    await renderLibrary('kind=document');

    chooseFiles(imageFile('photo.png'), pdf('big.pdf', TEN_MB + 1));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('올리지 못한 파일 2개')).toBeInTheDocument();
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([`photo.png: ${PDF_MESSAGES.invalidType}`, `big.pdf: ${PDF_MESSAGES.tooLarge}`]);
    expect(posts()).toHaveLength(0);
  });

  it('거부된 파일은 건너뛰고 나머지는 계속 올린다', async () => {
    await renderLibrary();

    chooseFiles(imageFile('a.png'), imageFile('note.txt', 'text/plain'), imageFile('c.png'));

    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(postNames()).toEqual(['a.png', 'c.png']);
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('올리지 못한 파일 1개')).toBeInTheDocument();
    expect(within(alert).getByRole('listitem')).toHaveTextContent('note.txt');
  });
});

describe('한 파일이 실패해도 나머지는 계속한다 (규약 6·8)', () => {
  it.each([
    ['413', () => errorResponse(413, 'MEDIA_TOO_LARGE'), IMAGE_MESSAGES.tooLarge],
    ['400 MEDIA_INVALID', () => errorResponse(400, 'MEDIA_INVALID'), IMAGE_MESSAGES.invalidType],
    ['503', () => errorResponse(503, 'SERVICE_UNAVAILABLE'), IMAGE_MESSAGES.uploadFailed],
  ])('두 번째 파일이 %s이면 그 이유로 적고 세 번째까지 보낸다', async (_label, reply, reason) => {
    fake.onUpload = (_call, name) => (name === 'b.png' ? reply() : undefined);
    await renderLibrary();

    chooseFiles(imageFile('a.png'), imageFile('b.png'), imageFile('c.png'));

    await waitFor(() => expect(posts()).toHaveLength(3));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('올리지 못한 파일 1개')).toBeInTheDocument();
    expect(within(alert).getByRole('listitem')).toHaveTextContent(`b.png: ${reason}`);
    expect(postNames()).toEqual(['a.png', 'b.png', 'c.png']);
  });

  it('PDF 올리기 실패(503)는 PDF 문구를 쓴다', async () => {
    fake.onUpload = () => errorResponse(503, 'SERVICE_UNAVAILABLE');
    await renderLibrary('kind=document');

    chooseFiles(pdf('resume.pdf'));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('listitem')).toHaveTextContent(
      `resume.pdf: ${PDF_MESSAGES.uploadFailed}`,
    );
  });

  it('일부만 성공해도 성공한 파일은 목록에 보인다', async () => {
    fake.onUpload = (_call, name) => (name === 'b.png' ? errorResponse(413, 'X') : undefined);
    await renderLibrary();

    chooseFiles(imageFile('a.png'), imageFile('b.png'));

    expect(await screen.findByRole('heading', { level: 2, name: 'a.png' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: 'b.png' })).toBeNull();
  });

  it('모두 실패하면 "올렸습니다" 안내는 없다', async () => {
    fake.onUpload = () => errorResponse(503, 'SERVICE_UNAVAILABLE');
    await renderLibrary();

    chooseFiles(imageFile('a.png'));

    await screen.findByRole('alert');
    expect(politeText()).not.toContain('올렸습니다');
  });

  it('"안내 닫기"를 누르면 실패 안내가 사라진다', async () => {
    await renderLibrary();
    chooseFiles(imageFile('note.txt', 'text/plain'));
    await screen.findByRole('alert');

    fireEvent.click(button('안내 닫기'));

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('다음 올리기를 시작하면 이전 실패 안내가 사라진다', async () => {
    await renderLibrary();
    chooseFiles(imageFile('note.txt', 'text/plain'));
    await screen.findByRole('alert');
    const release = holdUploads('next.png');

    chooseFiles(imageFile('next.png'));

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(screen.queryByRole('alert')).toBeNull();
    release('next.png');
  });
});

// ───────────────────────── 401 (규약 9) ─────────────────────────

describe('401이면 중단한다 (규약 9)', () => {
  it('로그인으로 보내는 중이므로 안내하지 않고 남은 파일을 보내지 않는다', async () => {
    http.respondWith((call) =>
      call.method === 'POST' || call.path.startsWith(REFRESH_PATH)
        ? errorResponse(401, 'UNAUTHORIZED')
        : fake.handle(call),
    );
    await renderLibrary();

    chooseFiles(imageFile('a.png'), imageFile('b.png'), imageFile('c.png'));

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    await idle();
    expect(postNames()).not.toContain('b.png');
    expect(postNames()).not.toContain('c.png');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('앞 파일이 성공한 뒤 401 (규약 9)', () => {
  it('성공한 파일이 있어도 안내·1쪽 이동 없이 로그인으로 가고, 남은 파일은 보내지 않는다', async () => {
    fake.items = numberedImages(25);
    http.respondWith((call) => {
      if (call.path.startsWith(REFRESH_PATH)) return errorResponse(401, 'UNAUTHORIZED');
      if (call.method === 'POST' && uploadOf(call).name === 'b.png') {
        return errorResponse(401, 'UNAUTHORIZED');
      }
      return fake.handle(call);
    });
    await renderLibrary('page=2');
    await screen.findByRole('heading', { level: 2, name: 'file-21.png' });

    chooseFiles(imageFile('a.png'), imageFile('b.png'), imageFile('c.png'));

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    await idle(60);
    expect(postNames()).toEqual(['a.png', 'b.png']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(politeText()).not.toContain('올렸습니다');
    expect(navigated()).toEqual([]);
  });
});

// ───────────────────────── 올리는 중 (규약 10) ─────────────────────────

describe('올리는 동안 (규약 10)', () => {
  it('올리기 버튼은 aria-disabled(포커스 유지)이고 눌러도 파일 고르기 창을 열지 않는다', async () => {
    const release = holdUploads('a.png');
    await renderLibrary();
    const open = vi.spyOn(fileInput(), 'click');
    chooseFiles(imageFile('a.png'));
    await waitFor(() => expect(posts()).toHaveLength(1));

    const upload = button('이미지 올리기');
    expect(upload).toHaveAttribute('aria-disabled', 'true');
    expect(upload).not.toHaveAttribute('disabled');
    upload.focus();
    expect(upload).toHaveFocus();
    fireEvent.click(upload);

    expect(open).not.toHaveBeenCalled();
    release('a.png');
    await waitFor(() =>
      expect(button('이미지 올리기')).not.toHaveAttribute('aria-disabled', 'true'),
    );
  });

  it('끌어 놓은 파일은 받지 않고 "올리는 중입니다. 끝난 뒤 다시 올려 주세요."를 알린다', async () => {
    const release = holdUploads('a.png');
    await renderLibrary();
    chooseFiles(imageFile('a.png'));
    await waitFor(() => expect(posts()).toHaveLength(1));

    dropFiles([imageFile('late.png')]);

    expect(await screen.findByText(BUSY_NOTICE)).toBeInTheDocument();
    release('a.png');
    await waitFor(() => expect(politeText()).toContain('1개를 올렸습니다.'));
    expect(postNames()).toEqual(['a.png']);
  });

  it('탭을 옮길 수 있고, 시작한 종류(이미지)로 남은 파일을 계속 올린다. 끝나도 쪽을 옮기지 않는다', async () => {
    const release = holdUploads('a.png', 'b.png');
    await renderLibrary();
    chooseFiles(imageFile('a.png'), imageFile('b.png'));
    await waitFor(() => expect(posts()).toHaveLength(1));

    fireEvent.click(screen.getByRole('tab', { name: '문서' }));

    expect(pushed()).toEqual(['/admin/media?kind=document']);
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: '문서' })).toHaveAttribute('aria-selected', 'true'),
    );
    expect(isDisabled(button('PDF 올리기'))).toBe(true);
    release('a.png');
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(uploadOf(posts()[1]!)).toEqual({ name: 'b.png', kind: 'image' });
    release('b.png');
    await waitFor(() => expect(isDisabled(button('PDF 올리기'))).toBe(false));
    expect(navigated()).toEqual(['/admin/media?kind=document']);
  });

  it('쪽을 옮길 수 있고, 끝나면 같은 탭의 1쪽으로 돌아온다', async () => {
    fake.items = numberedImages(25);
    const release = holdUploads('a.png');
    await renderLibrary();
    await screen.findByRole('heading', { level: 2, name: 'file-01.png' });
    chooseFiles(imageFile('a.png'));
    await waitFor(() => expect(posts()).toHaveLength(1));

    fireEvent.click(button('다음'));

    expect(pushed()).toEqual(['/admin/media?page=2']);
    release('a.png');
    await waitFor(() => expect(navigated().at(-1)).toBe('/admin/media'));
  });

  it('올리는 동안에는 새로고침·창 닫기에 브라우저 경고가 뜨고, 끝나면 없다', async () => {
    const release = holdUploads('a.png');
    await renderLibrary();
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(false);

    chooseFiles(imageFile('a.png'));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(unload()).toBe(true);

    release('a.png');
    await waitFor(() => expect(politeText()).toContain('1개를 올렸습니다.'));
    expect(unload()).toBe(false);
  });
});

describe('올리는 중 주소가 여러 번 바뀐 뒤의 1쪽 판단 (규약 10·11)', () => {
  const documentTab = () => screen.getByRole('tab', { name: '문서' });
  const imageTab = () => screen.getByRole('tab', { name: '이미지' });
  const selected = (tab: HTMLElement) => expect(tab).toHaveAttribute('aria-selected', 'true');

  it('처음 주소가 아니라 끝났을 때의 주소로 판단한다: 마지막에 이미지 2쪽이면 1쪽으로 옮긴다', async () => {
    fake.items = numberedImages(45);
    const release = holdUploads('a.png');
    await renderLibrary();
    await screen.findByRole('heading', { level: 2, name: 'file-01.png' });
    chooseFiles(imageFile('a.png'));
    await waitFor(() => expect(posts()).toHaveLength(1));

    fireEvent.click(button('다음'));
    await waitFor(() => selected(imageTab()));
    fireEvent.click(documentTab());
    await waitFor(() => selected(documentTab()));
    fireEvent.click(imageTab());
    await waitFor(() => selected(imageTab()));
    fireEvent.click(await screen.findByRole('button', { name: '다음' }));
    await waitFor(() => expect(nav.searchParams.get('page')).toBe('2'));
    const before = navigated().length;

    release('a.png');

    await waitFor(() => expect(navigated().length).toBe(before + 1));
    expect(navigated().at(-1)).toBe('/admin/media');
  });

  it('마지막에 이미 같은 탭의 1쪽이면 더 옮기지 않는다(처음 주소가 2쪽이었어도)', async () => {
    fake.items = numberedImages(45);
    const release = holdUploads('a.png');
    await renderLibrary('page=2');
    await screen.findByRole('heading', { level: 2, name: 'file-21.png' });
    chooseFiles(imageFile('a.png'));
    await waitFor(() => expect(posts()).toHaveLength(1));
    fireEvent.click(documentTab());
    await waitFor(() => selected(documentTab()));
    fireEvent.click(imageTab());
    await waitFor(() => selected(imageTab()));
    expect(nav.searchParams.get('page')).toBeNull();
    const before = navigated().length;

    release('a.png');
    await waitFor(() => expect(politeText()).toContain('1개를 올렸습니다.'));
    await idle(60);

    expect(navigated().length).toBe(before);
  });
});

describe('다른 탭을 보고 있을 때 끝나면 (규약 11)', () => {
  it('다른 탭의 2쪽 이상을 보고 있어도 주소를 옮기지 않는다', async () => {
    fake.items = [
      ...numberedImages(2),
      ...Array.from({ length: 25 }, (_, at) => documentNamed(`doc-${at}.pdf`)),
    ];
    const release = holdUploads('a.png');
    await renderLibrary();
    await screen.findByRole('heading', { level: 2, name: 'file-01.png' });
    chooseFiles(imageFile('a.png'));
    await waitFor(() => expect(posts()).toHaveLength(1));
    fireEvent.click(screen.getByRole('tab', { name: '문서' }));
    await screen.findByRole('heading', { level: 2, name: 'doc-0.pdf' });
    fireEvent.click(button('다음'));
    await waitFor(() => expect(nav.searchParams.get('page')).toBe('2'));
    expect(nav.searchParams.get('kind')).toBe('document');
    const before = navigated().length;

    release('a.png');
    await waitFor(() => expect(politeText()).toContain('1개를 올렸습니다.'));
    await idle(60);

    expect(navigated().length).toBe(before);
    expect(nav.searchParams.get('page')).toBe('2');
  });
});

describe('같은 틱에 두 번 놓기·고르기 (규약 10)', () => {
  it('첫 묶음만 올리고 두 번째는 받지 않고 "올리는 중입니다"를 알린다', async () => {
    const release = holdUploads('first.png');
    await renderLibrary();

    act(() => {
      dropFiles([imageFile('first.png')]);
      dropFiles([imageFile('second.png')]);
    });

    expect(await screen.findByText(BUSY_NOTICE)).toBeInTheDocument();
    release('first.png');
    await waitFor(() => expect(politeText()).toContain('1개를 올렸습니다.'));
    await idle(60);
    expect(postNames()).toEqual(['first.png']);
  });

  it('고르기 두 번이 같은 틱이어도 첫 묶음만 올린다', async () => {
    const release = holdUploads('first.png');
    await renderLibrary();

    act(() => {
      chooseFiles(imageFile('first.png'));
      chooseFiles(imageFile('second.png'));
    });

    release('first.png');
    await waitFor(() => expect(politeText()).toContain('1개를 올렸습니다.'));
    await idle(60);
    expect(postNames()).toEqual(['first.png']);
  });
});

// ───────────────────────── 끝난 뒤 (규약 11) ─────────────────────────

describe('끝난 뒤 목록 (규약 11)', () => {
  it('성공이 1개 이상이면 목록을 새로 불러오고 올린 파일이 맨 위에 보인다. 1쪽이면 주소는 그대로다', async () => {
    fake.items = [imageNamed('old.png')];
    await renderLibrary();
    await screen.findByRole('heading', { level: 2, name: 'old.png' });
    const listsBefore = listCalls().length;

    chooseFiles(imageFile('fresh.png'));

    await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
    const names = await waitFor(() => {
      const cards = within(screen.getByRole('list', { name: '미디어 목록' })).getAllByRole(
        'listitem',
      );
      const found = cards.map(
        (card) => within(card).getByRole('heading', { level: 2 }).textContent,
      );
      expect(found[0]).toBe('fresh.png');
      return found;
    });
    expect(names).toEqual(['fresh.png', 'old.png']);
    expect(navigated()).toEqual([]);
  });

  it('2쪽 이상에서 끝나면 같은 탭의 1쪽으로 옮기고 "미사용만"은 유지한다', async () => {
    fake.items = Array.from({ length: 25 }, (_, index) =>
      documentNamed(`doc-${String(index + 1).padStart(2, '0')}.pdf`),
    );
    const release = holdUploads('a.pdf', 'b.pdf');
    await renderLibrary('kind=document&unused=true&page=2');
    await screen.findByRole('heading', { level: 2, name: 'doc-21.pdf' });

    chooseFiles(pdf('a.pdf'), pdf('b.pdf'));
    await waitFor(() => expect(posts()).toHaveLength(1));
    release('a.pdf');
    await waitFor(() => expect(posts()).toHaveLength(2));
    // 파일이 남아 있는 동안에는 옮기지 않는다.
    expect(navigated()).toEqual([]);
    release('b.pdf');

    await waitFor(() => expect(navigated()).toEqual(['/admin/media?kind=document&unused=true']));
  });

  it('모두 실패하면 쪽을 옮기지 않는다', async () => {
    fake.items = numberedImages(25);
    fake.onUpload = () => errorResponse(503, 'SERVICE_UNAVAILABLE');
    await renderLibrary('page=2');
    await screen.findByRole('heading', { level: 2, name: 'file-21.png' });

    chooseFiles(imageFile('a.png'));

    await screen.findByRole('alert');
    await idle();
    expect(navigated()).toEqual([]);
  });

  it('화면을 떠나면 남은 파일을 보내지 않고 주소도 바꾸지 않는다', async () => {
    fake.items = numberedImages(25);
    const release = holdUploads('a.png', 'b.png');
    await renderLibrary('page=2');
    await screen.findByRole('heading', { level: 2, name: 'file-21.png' });
    chooseFiles(imageFile('a.png'), imageFile('b.png'));
    await waitFor(() => expect(posts()).toHaveLength(1));

    unmountLibrary();
    release('a.png');
    await idle(60);

    expect(postNames()).toEqual(['a.png']);
    expect(navigated()).toEqual([]);
  });
});

// ───────────────────────── 끌어 놓기 (규약 5·12) ─────────────────────────

describe('끌어 놓기 (규약 5·12)', () => {
  it('파일을 놓으면 고르기와 같은 길로 올라간다(순서대로, 이미지 탭이면 kind=image)', async () => {
    await renderLibrary();

    dropFiles([imageFile('a.png'), imageFile('b.png')]);

    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts().map(uploadOf)).toEqual([
      { name: 'a.png', kind: 'image' },
      { name: 'b.png', kind: 'image' },
    ]);
  });

  it('문서 탭에 PDF를 놓으면 kind=document로 올라간다', async () => {
    await renderLibrary('kind=document');

    dropFiles([pdf('resume.pdf')]);

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(uploadOf(posts()[0]!)).toEqual({ name: 'resume.pdf', kind: 'document' });
  });

  it('종류는 보고 있는 탭이 정한다: 이미지 탭에 PDF를 놓으면 요청 없이 형식 거부로 적는다', async () => {
    await renderLibrary();

    dropFiles([pdf('resume.pdf'), imageFile('ok.png')]);

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(postNames()).toEqual(['ok.png']);
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('listitem')).toHaveTextContent(
      `resume.pdf: ${IMAGE_MESSAGES.invalidType}`,
    );
  });

  it('파일을 끄는 동안 놓을 자리를 표시하고, 화면을 벗어나면 되돌린다', async () => {
    await renderLibrary();
    await screen.findByText('업로드한 파일이 없습니다.');
    const before = container.innerHTML;

    fireEvent.dragEnter(titleRow(), { dataTransfer: FILES_ONLY });
    fireEvent.dragOver(titleRow(), { dataTransfer: FILES_ONLY });
    expect(container.innerHTML).not.toBe(before);

    fireEvent.dragLeave(titleRow(), { dataTransfer: FILES_ONLY, relatedTarget: null });
    expect(container.innerHTML).toBe(before);
  });

  it('파일이 아닌 것(글자·링크)을 끌면 반응하지 않는다: 표시도 업로드도 없고 기본 동작도 막지 않는다', async () => {
    await renderLibrary();
    await screen.findByText('업로드한 파일이 없습니다.');
    const before = container.innerHTML;
    const text = { types: ['text/plain', 'text/uri-list'], files: [] as File[] };

    fireEvent.dragEnter(titleRow(), { dataTransfer: text });
    const overNotPrevented = fireEvent.dragOver(titleRow(), { dataTransfer: text });
    const dropNotPrevented = fireEvent.drop(titleRow(), { dataTransfer: text });

    expect(container.innerHTML).toBe(before);
    expect(overNotPrevented).toBe(true);
    expect(dropNotPrevented).toBe(true);
    expect(posts()).toHaveLength(0);
  });

  it('사이드바처럼 본문 밖에 파일을 놓아도 브라우저가 그 파일을 열지 않는다(기본 동작을 막는다)', async () => {
    await renderLibrary();

    const overNotPrevented = fireEvent.dragOver(document.body, { dataTransfer: FILES_ONLY });
    const dropNotPrevented = fireEvent.drop(document.body, {
      dataTransfer: { types: ['Files'], files: [imageFile('x.png')] },
    });

    expect(overNotPrevented).toBe(false);
    expect(dropNotPrevented).toBe(false);
  });

  it('화면을 떠나면 본문 밖 놓기를 더는 가로채지 않는다', async () => {
    await renderLibrary();
    unmountLibrary();

    const overNotPrevented = fireEvent.dragOver(document.body, { dataTransfer: FILES_ONLY });

    expect(overNotPrevented).toBe(true);
  });

  it('큰 창(크게 보기)이 열려 있으면 놓은 파일을 받지 않는다', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary();
    fireEvent.click(await screen.findByRole('button', { name: 'a.png 크게 보기' }));
    const dialog = await screen.findByRole('dialog', { name: 'a.png' });

    dropFiles([imageFile('late.png')], dialog);
    await idle();

    expect(posts()).toHaveLength(0);
  });

  it('삭제 확인창이 열려 있으면 놓은 파일을 받지 않는다', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary();
    fireEvent.click(await screen.findByRole('button', { name: 'a.png 삭제' }));
    const dialog = await screen.findByRole('dialog', { name: '파일을 삭제할까요?' });

    dropFiles([imageFile('late.png')], dialog);
    await idle();

    expect(posts()).toHaveLength(0);
  });

  it('큰 창이 열린 채 끌어 놓는 영역 안(제목)에 놓아도 요청 없이 받지 않고 브라우저가 파일을 열지 않게 막는다', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary();
    fireEvent.click(await screen.findByRole('button', { name: 'a.png 크게 보기' }));
    await screen.findByRole('dialog', { name: 'a.png' });

    const notPrevented = dropFiles([imageFile('late.png')], titleRow());
    await idle();

    expect(posts()).toHaveLength(0);
    expect(notPrevented, '기본 동작을 막는다').toBe(false);
  });

  it('삭제 확인창이 열린 채 끌어 놓는 영역 안(제목)에 놓아도 요청 없이 받지 않고 기본 동작을 막는다', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary();
    fireEvent.click(await screen.findByRole('button', { name: 'a.png 삭제' }));
    await screen.findByRole('dialog', { name: '파일을 삭제할까요?' });

    const notPrevented = dropFiles([imageFile('late.png')], titleRow());
    await idle();

    expect(posts()).toHaveLength(0);
    expect(notPrevented, '기본 동작을 막는다').toBe(false);
  });
});
