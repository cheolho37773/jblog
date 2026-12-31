import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
  type RecordedCall,
} from '../../../test/admin/browser-mocks';
import {
  FakeMediaApi,
  holdNextUpload,
  imageFile,
  installDesktopMatchMedia,
  installNodeFormData,
  MEDIA_PAGE_SIZE,
  MEDIA_PATH,
  mediaItem,
  mediaItems,
  politeText,
} from '../../../test/admin/post-editor-harness';

/**
 * M3-12a ① 선작성: 이미지 선택 창 ImagePickerDialog (지시서 규약 3~6, 필수 검증 "선택 창"·"접근성").
 * - 네이티브 <dialog> 모달(제목 h2 "이미지 선택", [닫기]), 탭 "내 컴퓨터에서"(기본)·"업로드한 이미지".
 * - [내 컴퓨터에서]: [파일 선택]·끌어 놓기. 한 장만, 업로드 중 "업로드 중…"·비활성, 성공이면 목록 캐시 무효화 + onSelect.
 * - [업로드한 이미지]: GET ?kind=image&page=1&size=24, 썸네일 버튼, 이전·다음, "<page> / <totalPages>".
 * jsdom에는 showModal·Esc·포커스 가둠이 없다. Esc·포커스 복귀는 픽스처 E2E(e2e/admin-image-picker.spec.ts)에서 본다.
 * 파일은 Node의 File(node:buffer)이다(jsdom File은 multipart 본문이 비어 요청 내용을 볼 수 없다). 구현은 instanceof File을 검사하지 않는다고 본다.
 */

const http = installHttpMock();

const TYPE_MESSAGE = 'JPG·PNG·WebP·GIF 이미지만 올릴 수 있습니다.';
const SIZE_MESSAGE = '10MB 이하 이미지만 올릴 수 있습니다.';
const FAILED_MESSAGE = '이미지를 올리지 못했습니다. 다시 시도해 주세요.';
const LIST_FAILED_MESSAGE = '업로드한 이미지를 불러오지 못했습니다.';
const LIST_EMPTY_MESSAGE = '업로드한 이미지가 없습니다.';
const UPLOADING_TEXT = '업로드 중…';
const DROP_TEXT = '여기에 이미지를 끌어 놓으세요';
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';
const TEN_MB = 10 * 1024 * 1024;
const TAB_LOCAL = '내 컴퓨터에서';
const TAB_UPLOADED = '업로드한 이미지';
const IMAGE_LIST_KEY = ['admin', 'media', 'image', 1] as const;

type PickerProps = {
  onSelect(media: { url: string; originalName: string }): void;
  onClose(): void;
};

let media: FakeMediaApi;
let client: QueryClient;
let location: LocationMock;
let restoreFormData: () => void;
let onSelect: Mock<PickerProps['onSelect']>;
let onClose: Mock<PickerProps['onClose']>;

async function openPicker() {
  const path = './ImagePickerDialog';
  const { ImagePickerDialog } = (await import(/* @vite-ignore */ path)) as {
    ImagePickerDialog: ComponentType<PickerProps>;
  };
  return render(
    <QueryClientProvider client={client}>
      <ImagePickerDialog onSelect={onSelect} onClose={onClose} />
    </QueryClientProvider>,
  );
}

const dialog = () => screen.getByRole('dialog', { name: '이미지 선택' });
const tab = (name: string) => screen.getByRole('tab', { name });
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const mediaCalls = (method: string) => http.callsTo(MEDIA_PATH, method);
const listQuery = (call: RecordedCall) => new URL(call.path, 'http://localhost').searchParams;
const isDisabled = (element: HTMLElement) =>
  (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';

function chooseFiles(...files: File[]) {
  fireEvent.change(fileInput(), { target: { files } });
}

function dropOnZone(...files: File[]): boolean {
  return fireEvent.drop(screen.getByText(DROP_TEXT), {
    dataTransfer: { files, types: ['Files'] },
  });
}

async function openUploadedTab() {
  await userEvent.setup().click(tab(TAB_UPLOADED));
}

beforeEach(async () => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  installDesktopMatchMedia();
  location = mockLocation('/admin/posts/new');
  restoreFormData = await installNodeFormData();
  media = new FakeMediaApi();
  http.respondWith((call) => media.handle(call));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  onSelect = vi.fn<PickerProps['onSelect']>();
  onClose = vi.fn<PickerProps['onClose']>();
});

afterEach(() => {
  restoreFormData();
  location.restore();
  client.clear();
});

describe('구조·접근성 (규약 4)', () => {
  it('모달 대화상자 "이미지 선택"(h2 제목)과 [닫기] 버튼이 있다', async () => {
    await openPicker();

    expect(dialog()).toBeInTheDocument();
    expect(
      within(dialog()).getByRole('heading', { level: 2, name: '이미지 선택' }),
    ).toBeInTheDocument();
    expect(within(dialog()).getByRole('button', { name: '닫기' })).toBeInTheDocument();
  });

  it('탭 두 개(tablist·tab·tabpanel): "내 컴퓨터에서"가 기본으로 선택된다', async () => {
    await openPicker();

    expect(within(dialog()).getByRole('tablist')).toBeInTheDocument();
    expect(
      within(dialog())
        .getAllByRole('tab')
        .map((item) => item.textContent),
    ).toEqual([TAB_LOCAL, TAB_UPLOADED]);
    expect(tab(TAB_LOCAL)).toHaveAttribute('aria-selected', 'true');
    expect(tab(TAB_UPLOADED)).toHaveAttribute('aria-selected', 'false');
    expect(within(dialog()).getByRole('tabpanel')).toBeInTheDocument();
  });

  it('탭에서 방향키(→/←)로 이동하고 Enter로 고르면 그 탭이 선택된다', async () => {
    const user = userEvent.setup();
    await openPicker();

    tab(TAB_LOCAL).focus();
    await user.keyboard('{ArrowRight}');
    expect(tab(TAB_UPLOADED)).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(tab(TAB_UPLOADED)).toHaveAttribute('aria-selected', 'true'));

    await user.keyboard('{ArrowLeft}');
    expect(tab(TAB_LOCAL)).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(tab(TAB_LOCAL)).toHaveAttribute('aria-selected', 'true'));
  });

  it('[닫기]를 누르면 onClose를 부르고 onSelect는 부르지 않는다', async () => {
    await openPicker();

    await userEvent.setup().click(within(dialog()).getByRole('button', { name: '닫기' }));

    expect(onClose).toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    expect(mediaCalls('POST')).toHaveLength(0);
  });
});

describe('[내 컴퓨터에서] (규약 5)', () => {
  it('[파일 선택] 버튼, 허용 형식만 받는 파일 입력, 끌어 놓기 영역이 있다', async () => {
    await openPicker();

    expect(screen.getByRole('button', { name: '파일 선택' })).toBeInTheDocument();
    expect(fileInput()).toHaveAttribute('accept', ACCEPT);
    expect(fileInput()).not.toHaveAttribute('multiple');
    expect(screen.getByText(DROP_TEXT)).toBeInTheDocument();
  });

  it('[파일 선택]은 숨긴 파일 입력의 선택 창을 연다', async () => {
    await openPicker();
    const open = vi.spyOn(fileInput(), 'click');

    await userEvent.setup().click(screen.getByRole('button', { name: '파일 선택' }));

    expect(open).toHaveBeenCalledTimes(1);
  });

  it('파일을 고르면 multipart(file·kind=image)·CSRF 헤더로 1회 올리고 onSelect를 한 번 부른다', async () => {
    await openPicker();

    chooseFiles(imageFile('first.png'));

    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(mediaCalls('POST')).toHaveLength(1);
    const [call] = mediaCalls('POST');
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.headers.get('content-type')).toMatch(/^multipart\/form-data; ?boundary=/);
    expect(call!.body).toContain('filename="first.png"');
    expect(call!.body).toMatch(/name="kind"\r?\n\r?\nimage\r?\n/);
    const [selected] = onSelect.mock.calls[0]!;
    expect(selected).toMatchObject({ originalName: 'first.png', url: media.items[0]!.url });
  });

  it('성공하면 업로드한 이미지 목록 캐시(admin·media·image)를 무효화한다', async () => {
    const stale = { items: [], page: 1, size: MEDIA_PAGE_SIZE, totalItems: 0, totalPages: 0 };
    client.setQueryData(IMAGE_LIST_KEY, stale);
    await openPicker();

    chooseFiles(imageFile('first.png'));

    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(client.getQueryState(IMAGE_LIST_KEY)?.isInvalidated).toBe(true);
  });

  it('끌어 놓아도 올린다: 기본 동작을 막고 여러 장이면 첫 장만 올린다', async () => {
    await openPicker();

    const notPrevented = dropOnZone(imageFile('one.png'), imageFile('two.png'));

    expect(notPrevented).toBe(false);
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(mediaCalls('POST')).toHaveLength(1);
    expect(mediaCalls('POST')[0]!.body).toContain('filename="one.png"');
    expect(mediaCalls('POST')[0]!.body).not.toContain('two.png');
  });

  it('파일 입력에 여러 장이 들어와도 첫 장만 올린다', async () => {
    await openPicker();

    chooseFiles(imageFile('one.png'), imageFile('two.png'));

    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(mediaCalls('POST')).toHaveLength(1);
    expect(mediaCalls('POST')[0]!.body).toContain('filename="one.png"');
  });

  it('업로드 중에는 "업로드 중…"(aria-live polite)을 보이고 파일 선택·탭 전환을 비활성으로 둔다', async () => {
    const release = holdNextUpload(media);
    await openPicker();

    chooseFiles(imageFile('slow.png'));

    await waitFor(() => expect(politeText(dialog())).toContain(UPLOADING_TEXT));
    expect(isDisabled(screen.getByRole('button', { name: '파일 선택' }))).toBe(true);
    expect(isDisabled(tab(TAB_UPLOADED))).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();

    release();
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
  });

  it('10MB를 넘는 파일은 요청 없이 용량 안내(role=alert)만 한다', async () => {
    await openPicker();

    chooseFiles(imageFile('big.png', 'image/png', TEN_MB + 1));

    expect(await screen.findByRole('alert')).toHaveTextContent(SIZE_MESSAGE);
    expect(mediaCalls('POST')).toHaveLength(0);
    expect(onSelect).not.toHaveBeenCalled();
    expect(dialog()).toBeInTheDocument();
  });

  it('정확히 10MB인 파일은 올린다', async () => {
    await openPicker();

    chooseFiles(imageFile('edge.png', 'image/png', TEN_MB));

    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(mediaCalls('POST')).toHaveLength(1);
  });

  it.each([
    ['SVG', 'icon.svg', 'image/svg+xml'],
    ['PDF', 'doc.pdf', 'application/pdf'],
    ['형식을 알 수 없는 파일', 'noext', ''],
  ])('형식 밖 파일(%s)은 요청 없이 형식 안내만 한다', async (_name, name, type) => {
    await openPicker();

    chooseFiles(imageFile(name, type));

    expect(await screen.findByRole('alert')).toHaveTextContent(TYPE_MESSAGE);
    expect(mediaCalls('POST')).toHaveLength(0);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('끌어 놓은 형식 밖 파일도 같은 형식 안내다', async () => {
    await openPicker();

    dropOnZone(imageFile('doc.pdf', 'application/pdf'));

    expect(await screen.findByRole('alert')).toHaveTextContent(TYPE_MESSAGE);
    expect(mediaCalls('POST')).toHaveLength(0);
  });

  it.each([
    ['서버 413 MEDIA_TOO_LARGE', () => errorResponse(413, 'MEDIA_TOO_LARGE'), SIZE_MESSAGE],
    ['서버 400 MEDIA_INVALID', () => errorResponse(400, 'MEDIA_INVALID'), TYPE_MESSAGE],
    ['서버 500', () => errorResponse(500, 'INTERNAL_ERROR'), FAILED_MESSAGE],
    ['서버 403 CSRF_REQUIRED', () => errorResponse(403, 'CSRF_REQUIRED'), FAILED_MESSAGE],
  ])(
    '%s: 창을 연 채 같은 문구로 안내하고 onSelect·onClose는 부르지 않는다',
    async (_name, reply, message) => {
      media.once('POST', reply);
      await openPicker();

      chooseFiles(imageFile('ok-by-client.png'));

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(onSelect).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      expect(dialog()).toBeInTheDocument();
      // 실패 뒤에는 다시 고를 수 있다.
      expect(isDisabled(screen.getByRole('button', { name: '파일 선택' }))).toBe(false);
    },
  );

  it('네트워크 실패도 일반 실패 문구로 안내한다', async () => {
    media.once('POST', () => {
      throw new TypeError('Failed to fetch');
    });
    await openPicker();

    chooseFiles(imageFile('offline.png'));

    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED_MESSAGE);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('401이면 로그인으로 이동하는 중이므로 안내 문구를 띄우지 않는다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    await openPicker();

    chooseFiles(imageFile('signed-out.png'));

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('실패 안내 뒤 다시 올려 성공하면 선택된다', async () => {
    media.once('POST', () => errorResponse(500, 'INTERNAL_ERROR'));
    await openPicker();
    chooseFiles(imageFile('retry.png'));
    await screen.findByRole('alert');

    chooseFiles(imageFile('retry.png'));

    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(mediaCalls('POST')).toHaveLength(2);
  });
});

describe('[업로드한 이미지] (규약 6)', () => {
  it('탭을 처음 열 때 GET ?kind=image&page=1&size=24를 한 번 부르고, [내 컴퓨터에서]만 보는 동안은 부르지 않는다', async () => {
    media.items = mediaItems(3);
    await openPicker();
    expect(mediaCalls('GET')).toHaveLength(0);

    await openUploadedTab();

    await screen.findByRole('button', { name: 'photo-01.png' });
    expect(mediaCalls('GET')).toHaveLength(1);
    const query = listQuery(mediaCalls('GET')[0]!);
    expect(query.get('kind')).toBe('image');
    expect(query.get('page')).toBe('1');
    expect(query.get('size')).toBe('24');
    expect(hasCsrfHeader(mediaCalls('GET')[0]!)).toBe(true);
  });

  it('불러오는 동안 aria-live="polite" 안내가 있다', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => (release = done));
    media.once('GET', async (call) => {
      await gate;
      return media.handle(call);
    });
    await openPicker();

    await openUploadedTab();

    await waitFor(() => expect(politeText(dialog()).trim()).not.toBe(''));
    release();
    await waitFor(() => expect(screen.getByText(LIST_EMPTY_MESSAGE)).toBeInTheDocument());
  });

  it('썸네일은 버튼(이름=originalName)이고 안의 img는 alt=""·loading="lazy"다', async () => {
    media.items = [mediaItem({ originalName: 'cat.png', url: '/uploads/2026/12/cat.png' })];
    await openPicker();

    await openUploadedTab();

    const thumbnail = await screen.findByRole('button', { name: 'cat.png' });
    const image = thumbnail.querySelector('img')!;
    expect(image).toHaveAttribute('alt', '');
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveAttribute('src', expect.stringContaining('/uploads/2026/12/cat.png'));
  });

  it('썸네일을 누르면 onSelect를 한 번 부른다(url·originalName)', async () => {
    media.items = [
      mediaItem({ originalName: 'dog.png', url: '/uploads/2026/12/dog.png' }),
      mediaItem({ originalName: 'cat.png', url: '/uploads/2026/12/cat.png' }),
    ];
    await openPicker();
    await openUploadedTab();

    await userEvent.setup().click(await screen.findByRole('button', { name: 'cat.png' }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]![0]).toMatchObject({
      originalName: 'cat.png',
      url: '/uploads/2026/12/cat.png',
    });
    expect(mediaCalls('POST')).toHaveLength(0);
  });

  it('30장이면 첫 쪽은 24장·"1 / 2", [이전]은 비활성, [다음]으로 2쪽(6장·"2 / 2")에서는 [다음]이 비활성이다', async () => {
    media.items = mediaItems(30);
    const user = userEvent.setup();
    await openPicker();
    await openUploadedTab();

    await screen.findByRole('button', { name: 'photo-01.png' });
    const thumbnails = () => within(dialog()).getAllByRole('button', { name: /^photo-\d+\.png$/ });
    expect(thumbnails()).toHaveLength(24);
    expect(within(dialog()).getByText('1 / 2')).toBeInTheDocument();
    expect(isDisabled(screen.getByRole('button', { name: '이전' }))).toBe(true);
    expect(isDisabled(screen.getByRole('button', { name: '다음' }))).toBe(false);

    await user.click(screen.getByRole('button', { name: '다음' }));

    await screen.findByRole('button', { name: 'photo-25.png' });
    expect(thumbnails()).toHaveLength(6);
    expect(within(dialog()).getByText('2 / 2')).toBeInTheDocument();
    expect(isDisabled(screen.getByRole('button', { name: '다음' }))).toBe(true);
    expect(isDisabled(screen.getByRole('button', { name: '이전' }))).toBe(false);
    const secondPage = mediaCalls('GET').map((call) => listQuery(call).get('page'));
    expect(secondPage).toContain('2');

    await user.click(screen.getByRole('button', { name: '이전' }));

    await screen.findByRole('button', { name: 'photo-01.png' });
    expect(within(dialog()).getByText('1 / 2')).toBeInTheDocument();
  });

  it('쪽이 하나뿐이면 [이전]·[다음]이 모두 비활성이다', async () => {
    media.items = mediaItems(2);
    await openPicker();

    await openUploadedTab();

    await screen.findByRole('button', { name: 'photo-01.png' });
    expect(within(dialog()).getByText('1 / 1')).toBeInTheDocument();
    expect(isDisabled(screen.getByRole('button', { name: '이전' }))).toBe(true);
    expect(isDisabled(screen.getByRole('button', { name: '다음' }))).toBe(true);
  });

  it('목록이 비었으면 "업로드한 이미지가 없습니다."를 보인다', async () => {
    await openPicker();

    await openUploadedTab();

    expect(await screen.findByText(LIST_EMPTY_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('목록을 못 불러오면 role=alert로 "업로드한 이미지를 불러오지 못했습니다."를 보인다', async () => {
    media.once('GET', () => errorResponse(500, 'INTERNAL_ERROR'));
    await openPicker();

    await openUploadedTab();

    expect(await screen.findByRole('alert')).toHaveTextContent(LIST_FAILED_MESSAGE);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe('M4-U9b 관리자 모양 (규약 1·4)', () => {
  it('[닫기]는 이름이 "닫기"인 44 아이콘 버튼(X)이다: 글자 없이 아이콘만 있다', async () => {
    await openPicker();

    const close = within(dialog()).getByRole('button', { name: '닫기' });
    expect(close.className).toMatch(/\bsize-11\b/);
    expect(close.querySelector('svg')).not.toBeNull();
    expect(close.textContent?.trim()).toBe('');
  });

  it('[닫기]를 누르면 onClose를 부르고 onSelect는 부르지 않는다(모양을 바꿔도 동작은 그대로)', async () => {
    await openPicker();

    await userEvent.setup().click(within(dialog()).getByRole('button', { name: '닫기' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('[파일 선택]과 쪽 이동 [이전]·[다음]은 secondary 모양(흰 바탕·border-strong·rounded-admin-control·최소 높이 44)이다', async () => {
    media.items = mediaItems(30);
    await openPicker();
    expect(screen.getByRole('button', { name: '파일 선택' }).className).toMatch(/\bbg-surface\b/);
    await openUploadedTab();
    await screen.findByRole('button', { name: 'photo-01.png' });

    for (const name of ['파일 선택', '이전', '다음']) {
      const button = screen.queryByRole('button', { name });
      if (!button) continue;
      expect(button.className, name).toMatch(/\bborder-border-strong\b/);
      expect(button.className, name).toMatch(/\brounded-admin-control\b/);
      expect(button.className, name).toMatch(/\bmin-h-11\b/);
    }
    expect(screen.getByRole('button', { name: '이전' }).className).toMatch(/\bbg-surface\b/);
    expect(screen.getByRole('button', { name: '다음' }).className).toMatch(/\bbg-surface\b/);
  });

  it('탭은 최소 높이 44이다', async () => {
    await openPicker();

    for (const element of within(dialog()).getAllByRole('tab')) {
      expect(element.className).toMatch(/\bmin-h-11\b/);
    }
  });
});
