import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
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
} from '../../../../test/admin/media-library-harness';
import { imageFile, installNodeFormData } from '../../../../test/admin/post-editor-harness';

/**
 * M4-U8a ① 선작성: 미디어 화면에서 크게 보기를 여는 흐름 (지시서 규약 14~17).
 * 창 안의 구조·이전·다음·복사 문구는 MediaPreviewDialog 스펙이 본다. 여기서는 카드에서 여는 것, 이동 범위("지금 쪽의 이미지"),
 * 열려 있는 동안 목록이 바뀌어도 연 때의 목록으로 보이는 것, 닫기를 본다. Esc·포커스 복귀·Tab 순환은 E2E가 본다.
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

let fake: FakeLibraryMedia;
let client: QueryClient;
let location: LocationMock;
let restoreFormData: () => void;
let writeText: ReturnType<typeof vi.fn>;

async function renderLibrary(search = '') {
  nav.searchParams = new URLSearchParams(search);
  const path = './MediaLibrary';
  const { MediaLibrary } = (await import(/* @vite-ignore */ path)) as {
    MediaLibrary: ComponentType;
  };
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <MediaLibrary />
      </QueryClientProvider>,
    );
  });
}

const openButton = (name: string) => screen.findByRole('button', { name: `${name} 크게 보기` });
const dialogNamed = (name: string) => screen.findByRole('dialog', { name });
const cardTitles = () =>
  [...document.querySelectorAll('li h2')].map((heading) => heading.textContent);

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
  fake = new FakeLibraryMedia();
  http.respondWith((call) => fake.handle(call));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});

afterEach(() => {
  restoreFormData();
  location.restore();
  client.clear();
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('카드에서 크게 보기 열기 (규약 14)', () => {
  it('이미지 카드의 미리보기 버튼을 누르면 그 파일 이름의 대화상자가 열리고 "n / 전체"가 보인다', async () => {
    fake.items = [imageNamed('a.png'), imageNamed('b.png'), imageNamed('c.png')];
    await renderLibrary();

    fireEvent.click(await openButton('b.png'));

    const dialog = await dialogNamed('b.png');
    expect(within(dialog).getByText('2 / 3')).toBeInTheDocument();
  });

  it('문서 카드에는 크게 보기가 없다', async () => {
    fake.items = [documentNamed('resume.pdf')];
    await renderLibrary('kind=document');

    await screen.findByRole('heading', { level: 2, name: 'resume.pdf' });
    expect(screen.queryByRole('button', { name: /크게 보기/ })).toBeNull();
  });

  it('"닫기"를 누르면 창이 닫힌다', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary();
    fireEvent.click(await openButton('a.png'));
    const dialog = await dialogNamed('a.png');

    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('이전·다음은 지금 쪽의 이미지 안에서 옮긴다 (규약 15)', () => {
  it('2쪽의 첫 이미지에서는 "이전 이미지"가 aria-disabled이고 앞 쪽 파일로 가지 않는다', async () => {
    fake.items = numberedImages(25);
    await renderLibrary('page=2');

    fireEvent.click(await openButton('file-21.png'));

    const dialog = await dialogNamed('file-21.png');
    expect(within(dialog).getByText('1 / 5')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '이전 이미지' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('1쪽은 20개 안에서만 옮기고 마지막(20 / 20)에서 "다음 이미지"가 aria-disabled이다', async () => {
    fake.items = numberedImages(25);
    await renderLibrary();
    fireEvent.click(await openButton('file-19.png'));
    const dialog = await dialogNamed('file-19.png');

    fireEvent.click(within(dialog).getByRole('button', { name: '다음 이미지' }));

    const last = await dialogNamed('file-20.png');
    expect(within(last).getByText('20 / 20')).toBeInTheDocument();
    expect(within(last).getByRole('button', { name: '다음 이미지' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});

describe('열려 있는 동안 목록이 바뀌어도 연 때의 목록으로 보인다 (규약 15)', () => {
  it('뒤에서 올리기가 끝나 목록이 새로 불러와져도 "n / 전체"와 이동 범위는 그대로다', async () => {
    fake.items = [imageNamed('a.png'), imageNamed('b.png'), imageNamed('c.png')];
    const gate = deferred();
    fake.onUpload = async (call) => {
      await gate.gate;
      return fake.accept(call);
    };
    await renderLibrary();
    await openButton('a.png');
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, {
      target: { files: [imageFile('fresh.png')] },
    });
    await waitFor(() => expect(http.callsTo(MEDIA_PATH, 'POST')).toHaveLength(1));
    fireEvent.click(await openButton('a.png'));
    const dialog = await dialogNamed('a.png');

    gate.release();
    await waitFor(() => expect(cardTitles()).toContain('fresh.png'));

    expect(within(dialog).getByText('1 / 3')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '이전 이미지' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: '다음 이미지' }));
    fireEvent.click(
      within(await dialogNamed('b.png')).getByRole('button', { name: '다음 이미지' }),
    );
    const last = await dialogNamed('c.png');
    expect(within(last).getByText('3 / 3')).toBeInTheDocument();
    expect(within(last).getByRole('button', { name: '다음 이미지' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});

describe('삭제된 이미지 (규약 15)', () => {
  it('열려 있는 동안 다른 곳에서 지워져 목록에서 빠져도 큰 창은 연 때의 목록 그대로 유지된다', async () => {
    fake.items = [imageNamed('a.png'), imageNamed('b.png'), imageNamed('c.png')];
    await renderLibrary();
    fireEvent.click(await openButton('b.png'));
    const dialog = await dialogNamed('b.png');

    fake.items = fake.items.filter((item) => item.originalName !== 'b.png');
    await act(async () => {
      await client.invalidateQueries();
    });
    await waitFor(() => expect(cardTitles()).not.toContain('b.png'));

    expect(await dialogNamed('b.png')).toBe(dialog);
    expect(within(dialog).getByText('2 / 3')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '다음 이미지' }));
    expect(within(await dialogNamed('c.png')).getByText('3 / 3')).toBeInTheDocument();
  });

  it('지운 뒤에는 그 카드가 없고 다른 이미지의 크게 보기는 지운 파일 없이 "n / 전체"를 센다', async () => {
    fake.items = [imageNamed('a.png'), imageNamed('b.png'), imageNamed('c.png')];
    await renderLibrary();
    fireEvent.click(await screen.findByRole('button', { name: 'b.png 삭제' }));
    const confirm = await screen.findByRole('dialog', { name: '파일을 삭제할까요?' });
    fireEvent.click(within(confirm).getByRole('button', { name: '확인' }));
    await waitFor(() => expect(cardTitles()).toEqual(['a.png', 'c.png']));
    expect(screen.queryByRole('button', { name: 'b.png 크게 보기' })).toBeNull();

    fireEvent.click(await openButton('a.png'));

    const dialog = await dialogNamed('a.png');
    expect(within(dialog).getByText('1 / 2')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '다음 이미지' }));
    expect(await dialogNamed('c.png')).toBeInTheDocument();
  });
});

describe('주소 복사는 창 안에서 알린다 (규약 17)', () => {
  it('창의 "주소 복사"는 지금 보는 파일의 주소를 복사하고 안내를 창 안에 둔다', async () => {
    fake.items = [
      imageNamed('a.png', { url: '/uploads/2026/12/1-a.webp' }),
      imageNamed('b.png', { url: '/uploads/2026/12/2-b.webp' }),
    ];
    await renderLibrary();
    fireEvent.click(await openButton('b.png'));
    const dialog = await dialogNamed('b.png');

    fireEvent.click(within(dialog).getByRole('button', { name: '주소 복사' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('/uploads/2026/12/2-b.webp'));
    await waitFor(() =>
      expect(within(dialog).getByText('주소를 복사했습니다.')).toBeInTheDocument(),
    );
  });
});
