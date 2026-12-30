import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaListItem } from '@/lib/media/media-api';
import {
  installHttpMock,
  jsonResponse,
  polyfillDialog,
} from '../../../../test/admin/browser-mocks';
import { imageNamed } from '../../../../test/admin/media-library-harness';

/**
 * M4-U8a ① 선작성: 크게 보기 창 MediaPreviewDialog (지시서 규약 14~17).
 * props: { items, initialId, onClose }. items는 지금 쪽의 이미지다. 포커스 복귀·Esc·Tab 순환·폭·비율은
 * jsdom에서 볼 수 없어 E2E가 본다. M4-U8f부터 창 안에 사용처 영역(MediaUsageList)이 있어 요청을 받을 가짜 서버와 QueryClient가 필요하다
 * (여기서는 사용처 없음으로 답한다. 사용처·문서·화살표 키 판정은 MediaPreviewDialog.usages.spec.tsx가 본다). "열린 동안 목록이 바뀌어도 연 때의 목록" 판정은 MediaLibrary 스펙이 본다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/media',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

type Props = { items: MediaListItem[]; initialId: string; onClose: () => void };

async function loadDialog(): Promise<ComponentType<Props>> {
  const path = './MediaPreviewDialog';
  return ((await import(/* @vite-ignore */ path)) as { MediaPreviewDialog: ComponentType<Props> })
    .MediaPreviewDialog;
}

const FIRST = imageNamed('first.JPG', {
  url: '/uploads/2026/12/1-first.webp',
  width: 1600,
  height: 900,
  sizeBytes: 2048,
});
const SECOND = imageNamed('second.png', {
  url: '/uploads/2026/12/2-second.webp',
  width: 640,
  height: 480,
  sizeBytes: 1024 * 1024,
});
const THIRD = imageNamed('third.gif', { url: '/uploads/2026/12/3-third.gif' });
const ITEMS = [FIRST, SECOND, THIRD];

let writeText: ReturnType<typeof vi.fn>;

async function open(props: Partial<Props> = {}) {
  const MediaPreviewDialog = await loadDialog();
  const onClose = vi.fn();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MediaPreviewDialog items={ITEMS} initialId={FIRST.id} onClose={onClose} {...props} />
    </QueryClientProvider>,
  );
  return { onClose };
}

const dialogNamed = (name: string) => screen.getByRole('dialog', { name });
const shownImage = (dialog: HTMLElement) => dialog.querySelector('img');
const isDisabled = (element: HTMLElement) =>
  (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';

beforeEach(() => {
  http.reset();
  http.respondWith(() => jsonResponse(200, { items: [] }));
  polyfillDialog();
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('구조 (규약 14)', () => {
  it('대화상자 이름이 지금 보는 파일 이름이고 "가로 × 세로 · 크기"와 "n / 전체"가 있다', async () => {
    await open();

    const dialog = dialogNamed('first.JPG');
    expect(dialog.textContent).toContain('1600 × 900 · 2.0 KB');
    expect(within(dialog).getByText('1 / 3')).toBeInTheDocument();
  });

  it('큰 이미지는 저장된 주소를 그대로 보인다', async () => {
    await open();

    expect(shownImage(dialogNamed('first.JPG'))).toHaveAttribute('src', FIRST.url);
  });

  it('initialId가 가운데 파일이면 거기서 시작한다("2 / 3")', async () => {
    await open({ initialId: SECOND.id });

    const dialog = dialogNamed('second.png');
    expect(within(dialog).getByText('2 / 3')).toBeInTheDocument();
    expect(dialog.textContent).toContain('640 × 480 · 1.0 MB');
  });

  it('다운로드 링크는 저장된 주소를 download 속성으로 열고 이름은 확장자만 바꾼다', async () => {
    await open();

    const link = within(dialogNamed('first.JPG')).getByRole('link', { name: '다운로드' });
    expect(link).toHaveAttribute('href', FIRST.url);
    expect(link).toHaveAttribute('download', 'first.webp');
  });

  it('닫기·주소 복사·이전 이미지·다음 이미지 버튼이 있다', async () => {
    await open({ initialId: SECOND.id });

    const dialog = dialogNamed('second.png');
    for (const name of ['닫기', '주소 복사', '이전 이미지', '다음 이미지']) {
      expect(within(dialog).getByRole('button', { name })).toBeInTheDocument();
    }
  });
});

describe('이전·다음 (규약 15)', () => {
  it('"다음 이미지"는 이름·메타·"n / 전체"·큰 이미지를 다음 파일로 바꾼다', async () => {
    await open();

    fireEvent.click(within(dialogNamed('first.JPG')).getByRole('button', { name: '다음 이미지' }));

    const dialog = dialogNamed('second.png');
    expect(within(dialog).getByText('2 / 3')).toBeInTheDocument();
    expect(dialog.textContent).toContain('640 × 480');
    expect(shownImage(dialog)).toHaveAttribute('src', SECOND.url);
    expect(within(dialog).getByRole('link', { name: '다운로드' })).toHaveAttribute(
      'download',
      'second.webp',
    );
  });

  it('"이전 이미지"는 앞 파일로 돌아간다', async () => {
    await open({ initialId: THIRD.id });

    fireEvent.click(within(dialogNamed('third.gif')).getByRole('button', { name: '이전 이미지' }));

    expect(within(dialogNamed('second.png')).getByText('2 / 3')).toBeInTheDocument();
  });

  it('첫 이미지에서는 "이전 이미지"가, 마지막 이미지에서는 "다음 이미지"가 aria-disabled이고 눌러도 그대로다', async () => {
    await open();
    const previous = within(dialogNamed('first.JPG')).getByRole('button', { name: '이전 이미지' });
    expect(isDisabled(previous)).toBe(true);
    fireEvent.click(previous);
    expect(dialogNamed('first.JPG')).toBeInTheDocument();

    fireEvent.click(within(dialogNamed('first.JPG')).getByRole('button', { name: '다음 이미지' }));
    fireEvent.click(within(dialogNamed('second.png')).getByRole('button', { name: '다음 이미지' }));
    const last = within(dialogNamed('third.gif')).getByRole('button', { name: '다음 이미지' });
    expect(isDisabled(last)).toBe(true);
    fireEvent.click(last);
    expect(dialogNamed('third.gif')).toBeInTheDocument();
  });

  it('비활성 버튼은 포커스를 받는다(disabled 속성이 아니라 aria-disabled)', async () => {
    await open();

    const previous = within(dialogNamed('first.JPG')).getByRole('button', { name: '이전 이미지' });

    expect(previous).not.toHaveAttribute('disabled');
    previous.focus();
    expect(previous).toHaveFocus();
  });

  it('왼쪽·오른쪽 화살표 키도 이전·다음이고, 처음과 끝에서는 움직이지 않는다', async () => {
    await open();
    const dialog = () => screen.getByRole('dialog');

    fireEvent.keyDown(dialog(), { key: 'ArrowLeft' });
    expect(dialogNamed('first.JPG')).toBeInTheDocument();
    fireEvent.keyDown(dialog(), { key: 'ArrowRight' });
    expect(dialogNamed('second.png')).toBeInTheDocument();
    fireEvent.keyDown(dialog(), { key: 'ArrowRight' });
    expect(dialogNamed('third.gif')).toBeInTheDocument();
    fireEvent.keyDown(dialog(), { key: 'ArrowRight' });
    expect(dialogNamed('third.gif')).toBeInTheDocument();
    fireEvent.keyDown(dialog(), { key: 'ArrowLeft' });
    expect(dialogNamed('second.png')).toBeInTheDocument();
  });

  it('이미지가 하나면 이전·다음 버튼을 그리지 않는다', async () => {
    await open({ items: [FIRST] });

    const dialog = dialogNamed('first.JPG');
    expect(within(dialog).queryByRole('button', { name: '이전 이미지' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: '다음 이미지' })).toBeNull();
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(dialogNamed('first.JPG')).toBeInTheDocument();
  });
});

describe('불러오기 (규약 16)', () => {
  it('다음 이미지로 옮긴 직후 새 이름 옆에 이전 이미지가 그대로 보이지 않는다', async () => {
    await open();
    const dialog = dialogNamed('first.JPG');
    const first = shownImage(dialog)!;
    fireEvent.load(first);

    fireEvent.click(within(dialog).getByRole('button', { name: '다음 이미지' }));

    const sources = [...dialogNamed('second.png').querySelectorAll('img')].map((image) =>
      image.getAttribute('src'),
    );
    expect(sources).not.toContain(FIRST.url);
    expect(sources.length === 0 || sources.every((src) => src === SECOND.url)).toBe(true);
  });

  it('이미지를 불러오지 못하면 "이미지를 불러오지 못했습니다."를 보이고, 다른 이미지로 옮기면 사라진다', async () => {
    await open();
    const dialog = dialogNamed('first.JPG');
    expect(within(dialog).queryByText('이미지를 불러오지 못했습니다.')).toBeNull();

    fireEvent.error(shownImage(dialog)!);

    expect(within(dialog).getByText('이미지를 불러오지 못했습니다.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '다음 이미지' }));
    expect(
      within(dialogNamed('second.png')).queryByText('이미지를 불러오지 못했습니다.'),
    ).toBeNull();
  });
});

describe('주소 복사 (규약 17)', () => {
  it('지금 보는 파일의 주소를 복사하고 결과를 창 안에서 알린다', async () => {
    await open({ initialId: SECOND.id });
    const dialog = dialogNamed('second.png');

    fireEvent.click(within(dialog).getByRole('button', { name: '주소 복사' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SECOND.url));
    await waitFor(() =>
      expect(within(dialog).getByText('주소를 복사했습니다.')).toBeInTheDocument(),
    );
  });

  it('클립보드 쓰기가 거부되면 "주소를 복사하지 못했습니다."를 창 안에서 알린다', async () => {
    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    await open();
    const dialog = dialogNamed('first.JPG');

    fireEvent.click(within(dialog).getByRole('button', { name: '주소 복사' }));

    await waitFor(() =>
      expect(within(dialog).getByText('주소를 복사하지 못했습니다.')).toBeInTheDocument(),
    );
  });
});

describe('닫기', () => {
  it('"닫기"를 누르면 onClose를 한 번 부른다', async () => {
    const { onClose } = await open();

    await act(async () => {
      fireEvent.click(within(dialogNamed('first.JPG')).getByRole('button', { name: '닫기' }));
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
