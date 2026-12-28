import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef, useState, type ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installHttpMock, polyfillDialog } from '../../../test/admin/browser-mocks';
import {
  FakeMediaApi,
  installDesktopMatchMedia,
  mediaItem,
  selectSource,
  sourceInput,
  type MarkdownSourceHandle,
} from '../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../test/admin/render-admin';

/**
 * M4-10b ① 선작성: 공용 이미지 선택 창 연결 ImageInsertionDialog (지시서 동작 규약 24·29, 테스트 대상 인터페이스).
 * PostEditor의 ImageDialog를 옮긴 것이다. images.picker가 있을 때만 선택 창을 그리고, 고르기·닫기를 images로 넘긴다.
 * useImageInsertion의 onPickCover는 선택이다(커버가 없는 프로젝트 편집 화면은 주지 않는다).
 */

const http = installHttpMock();

vi.mock('./MarkdownSourceInput', async () => {
  const harness = await import('../../../test/admin/post-editor-harness');
  return {
    MarkdownSourceInput: harness.MockMarkdownSourceInput,
    default: harness.MockMarkdownSourceInput,
  };
});

vi.mock('next/font/google', async () =>
  (await import('../../../test/admin/post-editor-harness')).nextFontGoogleMock(),
);
vi.mock('@/lib/markdown-editor/render-preview', () => ({
  renderPreview: async () => ({ ok: true, node: null }),
  MAX_PREVIEW_CHARS: 200_000,
}));

type Picker = { kind: 'cover' } | { kind: 'body'; from: number; to: number } | null;
interface Images {
  picker: Picker;
  uploadMessage: string | null;
  pendingUploads: number;
  noteText(text: string): void;
  openBodyPicker(): void;
  openCoverPicker(): void;
  closePicker(): void;
  selectImage(media: { url: string; originalName: string }): void;
  insertFiles(files: File[], at: number): void;
}
type UseImageInsertion = (options: {
  sourceRef: { current: MarkdownSourceHandle | null };
  contentMd: string;
  locked: boolean;
  onPickCover?: (url: string) => void;
}) => Images;

const PICKER = '이미지 선택';
const picker = () => screen.queryByRole('dialog', { name: PICKER });
const image = mediaItem({ originalName: 'picked.png' });

async function loadDialog() {
  const path = './ImageInsertionDialog';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    ImageInsertionDialog: ComponentType<{ images: Images }>;
  };
  return loaded.ImageInsertionDialog;
}

const imagesWith = (current: Picker): Images => ({
  picker: current,
  uploadMessage: null,
  pendingUploads: 0,
  noteText: vi.fn(),
  openBodyPicker: vi.fn(),
  openCoverPicker: vi.fn(),
  closePicker: vi.fn(),
  selectImage: vi.fn(),
  insertFiles: vi.fn(),
});

async function pickUploaded() {
  fireEvent.click(await screen.findByRole('tab', { name: '업로드한 이미지' }));
  fireEvent.click(await screen.findByRole('button', { name: /picked\.png/ }));
}

beforeEach(() => {
  http.reset();
  polyfillDialog();
  installDesktopMatchMedia();
  const media = new FakeMediaApi([image]);
  http.respondWith((call) => media.handle(call));
});
afterEach(() => vi.restoreAllMocks());

describe('ImageInsertionDialog', () => {
  it('picker가 없으면 아무것도 그리지 않는다', async () => {
    const [Dialog, wrap] = await Promise.all([loadDialog(), createQueryWrapper()]);

    render(wrap(<Dialog images={imagesWith(null)} />));

    expect(picker()).toBeNull();
  });

  it.each([{ kind: 'body', from: 0, to: 0 }, { kind: 'cover' }] as const)(
    'picker가 있으면 선택 창을 그리고 고른 이미지를 images.selectImage로 넘긴다(%o)',
    async (target) => {
      const images = imagesWith(target);
      const [Dialog, wrap] = await Promise.all([loadDialog(), createQueryWrapper()]);
      render(wrap(<Dialog images={images} />));
      expect(picker()).toBeInTheDocument();

      await pickUploaded();

      expect(images.selectImage).toHaveBeenCalledTimes(1);
      expect(images.selectImage).toHaveBeenCalledWith(
        expect.objectContaining({ url: image.url, originalName: 'picked.png' }),
      );
    },
  );

  it('"닫기"는 images.closePicker를 부르고 고르지 않는다', async () => {
    const images = imagesWith({ kind: 'body', from: 0, to: 0 });
    const [Dialog, wrap] = await Promise.all([loadDialog(), createQueryWrapper()]);
    render(wrap(<Dialog images={images} />));

    fireEvent.click(screen.getByRole('button', { name: '닫기' }));

    expect(images.closePicker).toHaveBeenCalled();
    expect(images.selectImage).not.toHaveBeenCalled();
  });
});

describe('실제 useImageInsertion과 함께 (onPickCover 없이)', () => {
  it('본문의 이미지 버튼으로 연 창에서 고르면 선택한 자리에 이미지 글자가 들어가고 창이 닫힌다', async () => {
    const hookPath = './use-image-insertion';
    const bodyPath = './MarkdownBodyEditor';
    const [Dialog, wrap, { useImageInsertion }, { MarkdownBodyEditor }] = await Promise.all([
      loadDialog(),
      createQueryWrapper(),
      import(/* @vite-ignore */ hookPath) as Promise<{ useImageInsertion: UseImageInsertion }>,
      import(/* @vite-ignore */ bodyPath) as Promise<{
        MarkdownBodyEditor: ComponentType<Record<string, unknown>>;
      }>,
    ]);
    function Host() {
      const [value, setValue] = useState('앞 뒤');
      const sourceRef = useRef<MarkdownSourceHandle | null>(null);
      const images = useImageInsertion({ sourceRef, contentMd: value, locked: false });
      return (
        <>
          <MarkdownBodyEditor
            label="본문"
            value={value}
            onChange={setValue}
            locked={false}
            sourceRef={sourceRef}
            images={images}
          />
          <Dialog images={images} />
        </>
      );
    }
    await act(async () => {
      render(wrap(<Host />));
    });
    await selectSource(2, 2);

    fireEvent.click(screen.getByRole('button', { name: '이미지' }));
    await pickUploaded();

    await waitFor(() => expect(picker()).toBeNull());
    expect(await sourceInput()).toHaveValue(`앞 ![picked.png](${image.url})뒤`);
  });
});
