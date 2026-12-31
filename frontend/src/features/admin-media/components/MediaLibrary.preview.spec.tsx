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
  usageItem,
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

  // M4-U8f 규약 8: 문서 카드도 상세 창을 연다(예전에는 누를 수 없었다). 버튼 이름만 "상세 보기"다.
  it('문서 카드에는 "크게 보기"가 없고 "상세 보기" 버튼이 그 문서의 창을 연다', async () => {
    fake.items = [documentNamed('resume.pdf'), documentNamed('paper.pdf')];
    await renderLibrary('kind=document');

    await screen.findByRole('heading', { level: 2, name: 'resume.pdf' });
    expect(screen.queryByRole('button', { name: /크게 보기/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'paper.pdf 상세 보기' }));

    const dialog = await dialogNamed('paper.pdf');
    expect(within(dialog).getByText('2 / 2')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '이전 문서' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '이전 이미지' })).toBeNull();
  });

  it('문서 창의 이전·다음은 지금 쪽의 문서 안에서만 옮기고 이미지는 섞이지 않는다', async () => {
    fake.items = [
      imageNamed('photo.png'),
      documentNamed('a.pdf'),
      documentNamed('b.pdf'),
      documentNamed('c.pdf'),
    ];
    await renderLibrary('kind=document');
    fireEvent.click(await screen.findByRole('button', { name: 'b.pdf 상세 보기' }));
    const dialog = await dialogNamed('b.pdf');
    expect(within(dialog).getByText('2 / 3')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: '다음 문서' }));

    const last = await dialogNamed('c.pdf');
    expect(within(last).getByText('3 / 3')).toBeInTheDocument();
    expect(within(last).getByRole('button', { name: '다음 문서' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('상세 창은 그 파일의 사용처를 조회해 보여 주고, 카드의 "사용 N곳"은 그대로다(상세의 수가 더 많을 수 있다)', async () => {
    const item = imageNamed('busy.png', { usageCount: 1 });
    fake.items = [item];
    fake.usagesById.set(item.id, [
      usageItem('post', { ownerId: '1', title: '글 제목', postId: 12 }),
      usageItem('post_draft', { ownerId: '2', title: '글 제목 수정', postId: 12 }),
      usageItem('profile'),
    ]);
    await renderLibrary();

    fireEvent.click(await openButton('busy.png'));

    const dialog = await dialogNamed('busy.png');
    const area = within(dialog).getByRole('region', { name: '사용처' });
    expect(await within(area).findAllByRole('listitem')).toHaveLength(3);
    expect(await within(area).findByRole('link', { name: '글 제목' })).toHaveAttribute(
      'href',
      '/admin/posts/12',
    );
    expect(screen.getByText('사용 1곳')).toBeInTheDocument();
    expect(http.callsTo(`${MEDIA_PATH}/${item.id}/usages`, 'GET')).toHaveLength(1);
  });

  it('창을 닫았다가 다시 열면 사용처를 새로 조회한다(다른 화면에서 고친 뒤 옛 목록이 남지 않게)', async () => {
    const item = imageNamed('busy.png', { usageCount: 1 });
    fake.items = [item];
    fake.usagesById.set(item.id, [usageItem('project', { ownerId: '5', title: '옛 프로젝트' })]);
    await renderLibrary();
    fireEvent.click(await openButton('busy.png'));
    await screen.findByText('옛 프로젝트');
    fireEvent.click(within(await dialogNamed('busy.png')).getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fake.usagesById.set(item.id, [usageItem('project', { ownerId: '6', title: '새 프로젝트' })]);
    fireEvent.click(await openButton('busy.png'));

    expect(await screen.findByText('새 프로젝트')).toBeInTheDocument();
    expect(http.callsTo(`${MEDIA_PATH}/${item.id}/usages`, 'GET')).toHaveLength(2);
    await waitFor(() => expect(screen.queryByText('옛 프로젝트')).toBeNull());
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
