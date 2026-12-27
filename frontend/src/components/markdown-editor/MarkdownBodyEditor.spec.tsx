import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState, type ComponentType, type ReactNode, type RefObject } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installHttpMock } from '../../../test/admin/browser-mocks';
import {
  FakeMediaApi,
  advance,
  flush,
  holdNextUpload,
  imageFile,
  installDesktopMatchMedia,
  installNodeFormData,
  previewNodeOf,
  selectSource,
  setSource,
  sourceInput,
  sourceReplaceCalls,
  useEditorFakeTimers,
  type MarkdownSourceHandle,
  type PreviewResult,
} from '../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../test/admin/render-admin';

/**
 * M4-10a ① 선작성: 공용 `MarkdownBodyEditor` 단독 동작 (지시서 동작 규약 3, 필수 검증 "성공").
 * 글 에디터(PostEditor) 없이 이 컴포넌트만 그린다. 글 에디터에서 뽑아낸 것이라 화면·동작은 그대로여야 한다.
 * - 도구 모음 명령·이미지 배치·보기 전환(768 미만은 Split 없음)·잠금·업로드 실패 안내·글자가 다른 label
 * - `images.noteText`는 `onChange`보다 먼저 불린다(규약 인터페이스 표 아래 설명)
 * - 실제 `useImageInsertion`과 함께 쓰면 붙여넣기 업로드·치환이 글 에디터와 같이 동작한다
 * 본문 입력은 <textarea> 모의(글 에디터 테스트와 같은 harness)다. 아직 없는 모듈은 동적 import 한다.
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

const preview = vi.hoisted(() => ({
  renderPreview: vi.fn<(markdown: string) => Promise<PreviewResult>>(),
}));
vi.mock('@/lib/markdown-editor/render-preview', () => ({
  renderPreview: (markdown: string) => preview.renderPreview(markdown),
  MAX_PREVIEW_CHARS: 200_000,
}));

// ───────────────────────── 대상 모듈(동적 import) ─────────────────────────

interface FakeImages {
  picker: null;
  uploadMessage: string | null;
  pendingUploads: number;
  noteText: (text: string) => void;
  openBodyPicker: () => void;
  openCoverPicker: () => void;
  closePicker: () => void;
  selectImage: () => void;
  insertFiles: () => void;
}

interface BodyEditorProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  locked: boolean;
  sourceRef: RefObject<MarkdownSourceHandle | null>;
  images: FakeImages;
}

type UseImageInsertion = (options: {
  sourceRef: RefObject<MarkdownSourceHandle | null>;
  contentMd: string;
  locked: boolean;
  onPickCover: (url: string) => void;
}) => FakeImages;

let BodyEditor: ComponentType<BodyEditorProps>;
let useImageInsertion: UseImageInsertion;

async function loadModules() {
  const editorPath = './MarkdownBodyEditor';
  const hookPath = './use-image-insertion';
  const editor = (await import(/* @vite-ignore */ editorPath)) as {
    MarkdownBodyEditor?: ComponentType<BodyEditorProps>;
  };
  const hook = (await import(/* @vite-ignore */ hookPath)) as {
    useImageInsertion?: UseImageInsertion;
  };
  if (!editor.MarkdownBodyEditor) throw new Error('MarkdownBodyEditor가 없다');
  if (!hook.useImageInsertion) throw new Error('useImageInsertion이 없다');
  BodyEditor = editor.MarkdownBodyEditor;
  useImageInsertion = hook.useImageInsertion;
}

// ───────────────────────── 화면 도우미 ─────────────────────────

const DEFAULT_LABEL = '본문';
const DEBOUNCE_MS = 500;
const TYPE_MESSAGE = 'JPG·PNG·WebP·GIF 이미지만 올릴 수 있습니다.';
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const toolbar = () => screen.getByRole('toolbar', { name: 'Markdown 서식' });
const tablist = () => screen.getByRole('tablist', { name: '편집 화면' });
const tabNames = () =>
  within(tablist())
    .getAllByRole('tab')
    .map((tab) => tab.textContent);
const isDisabled = (element: HTMLElement) =>
  (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';

function fakeImages(overrides: Partial<FakeImages> = {}): FakeImages {
  return {
    picker: null,
    uploadMessage: null,
    pendingUploads: 0,
    noteText: vi.fn(),
    openBodyPicker: vi.fn(),
    openCoverPicker: vi.fn(),
    closePicker: vi.fn(),
    selectImage: vi.fn(),
    insertFiles: vi.fn(),
    ...overrides,
  };
}

interface HostOptions {
  initial?: string;
  label?: string;
  locked?: boolean;
  images?: FakeImages;
  onChange?: (value: string) => void;
}

/** 부모 역할: 본문 상태를 들고 있다. images를 주지 않으면 실제 useImageInsertion을 쓴다. */
function Host({
  initial = '',
  label = DEFAULT_LABEL,
  locked = false,
  images,
  onChange,
}: HostOptions) {
  const [value, setValue] = useState(initial);
  const sourceRef = useRef<MarkdownSourceHandle | null>(null);
  const real = useImageInsertion({
    sourceRef,
    contentMd: value,
    locked,
    onPickCover: () => {},
  });
  return (
    <BodyEditor
      label={label}
      value={value}
      onChange={(next) => {
        onChange?.(next);
        setValue(next);
      }}
      locked={locked}
      sourceRef={sourceRef}
      images={images ?? real}
    />
  );
}

async function renderHost(options: HostOptions = {}) {
  const wrap = await createQueryWrapper();
  const view = render(wrap(<Host {...options} />) as ReactNode);
  await sourceInput();
  return view;
}

async function chooseMode(name: 'Edit' | 'Split' | 'Preview') {
  await user().click(screen.getByRole('tab', { name }));
  await flush();
}

let restoreFormData: () => void;

beforeEach(async () => {
  http.reset();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  restoreFormData = await installNodeFormData();
  sourceReplaceCalls.length = 0;
  preview.renderPreview.mockReset();
  preview.renderPreview.mockImplementation(async (markdown) => ({
    ok: true,
    node: previewNodeOf(markdown),
  }));
  await loadModules();
});

afterEach(() => {
  restoreFormData();
  vi.useRealTimers();
});

describe('MarkdownBodyEditor 접근 가능한 이름 (규약 3)', () => {
  it('도구 모음 "Markdown 서식"·탭 목록 "편집 화면"·탭 Edit·Split·Preview가 있다', async () => {
    await renderHost({ images: fakeImages() });

    expect(toolbar()).toBeInTheDocument();
    expect(tabNames()).toEqual(['Edit', 'Split', 'Preview']);
    expect(screen.getByRole('tab', { name: 'Edit' })).toHaveAttribute('aria-selected', 'true');
  });

  it('제목 입력은 이 컴포넌트에 없다(글 에디터에 남는다)', async () => {
    await renderHost({ images: fakeImages() });

    expect(screen.queryByRole('textbox', { name: '제목' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
  });

  it.each(['본문', '프로젝트 설명'])(
    '입력의 접근 가능한 이름은 넘긴 label("%s")이다',
    async (label) => {
      await renderHost({ label, images: fakeImages() });

      expect(screen.getByRole('textbox', { name: label })).toBe(await sourceInput());
    },
  );

  it('감싸는 요소를 더하지 않는다: 도구 모음·탭 줄이 같은 부모 줄에 나란히 있다', async () => {
    const { container } = await renderHost({ images: fakeImages() });

    // 조각으로 반환하므로 컨테이너의 직접 자식에서 도구 모음 줄과 입력 영역이 바로 보인다.
    const row = toolbar().parentElement!;
    expect(row).toContainElement(tablist());
    expect(container.firstElementChild).toContainElement(row);
    expect(container.querySelectorAll('[role="toolbar"]')).toHaveLength(1);
  });
});

describe('도구 모음 명령 (규약 3)', () => {
  it('"굵게": 선택한 글자를 **로 감싸 onChange로 알린다', async () => {
    const onChange = vi.fn();
    await renderHost({ initial: '앞 글자 뒤', onChange, images: fakeImages() });
    await selectSource(2, 4);

    await user().click(within(toolbar()).getByRole('button', { name: '굵게' }));

    await waitFor(async () => expect(await sourceInput()).toHaveValue('앞 **글자** 뒤'));
    expect(onChange).toHaveBeenLastCalledWith('앞 **글자** 뒤');
  });

  it('"제목 2"·"표" 같은 명령도 본문을 바꾼다', async () => {
    await renderHost({ initial: '문단', images: fakeImages() });
    await selectSource(0, 2);

    await user().click(within(toolbar()).getByRole('button', { name: '제목 2' }));

    await waitFor(async () => expect(await sourceInput()).toHaveValue('## 문단'));
  });

  it('"이미지"는 본문을 바꾸지 않고 이미지 선택 창을 연다(images.openBodyPicker)', async () => {
    const images = fakeImages();
    await renderHost({ initial: '앞 뒤', images });
    await selectSource(2, 2);

    await user().click(within(toolbar()).getByRole('button', { name: '이미지' }));

    expect(images.openBodyPicker).toHaveBeenCalledTimes(1);
    expect(sourceReplaceCalls).toEqual([]);
    expect(await sourceInput()).toHaveValue('앞 뒤');
  });
});

describe('이미지 배치 (규약 3)', () => {
  async function applyLayout(width: string, align: string) {
    const u = user();
    await u.click(screen.getByRole('button', { name: '이미지 배치' }));
    const widthGroup = await screen.findByRole('radiogroup', { name: '폭' });
    await u.click(within(widthGroup).getByRole('radio', { name: width }));
    await u.click(
      within(screen.getByRole('radiogroup', { name: '정렬' })).getByRole('radio', { name: align }),
    );
    await u.click(screen.getByRole('button', { name: '적용' }));
  }

  it('[적용]: 커서에 이미지가 없으면 틀을 커서 위치에 넣는다', async () => {
    await renderHost({ initial: '앞 뒤', images: fakeImages() });
    await selectSource(2, 2);

    await applyLayout('75%', '오른쪽');

    await waitFor(async () =>
      expect(await sourceInput()).toHaveValue('앞 ![설명](주소){width=75% align=right}뒤'),
    );
  });

  it('[적용]: 커서가 이미지 문법 안이면 그 이미지에 표시를 붙인다', async () => {
    await renderHost({ initial: '![설명](/uploads/a.png)\n다음 줄', images: fakeImages() });
    await selectSource(4, 4);

    await applyLayout('33%', '왼쪽');

    await waitFor(async () =>
      expect(await sourceInput()).toHaveValue(
        '![설명](/uploads/a.png){width=33% align=left}\n다음 줄',
      ),
    );
  });

  it('[갤러리] 버튼이 도구 모음에 있다', async () => {
    await renderHost({ images: fakeImages() });

    expect(within(toolbar()).getByRole('button', { name: '갤러리' })).toBeInTheDocument();
  });
});

describe('보기 전환 (규약 3)', () => {
  it('데스크톱 폭: Split은 입력과 미리보기를 함께 보이고, 미리보기는 입력이 멈춘 뒤 500ms에 부른다', async () => {
    await renderHost({ initial: '안녕', images: fakeImages() });

    await chooseMode('Split');
    expect(screen.getByRole('tab', { name: 'Split' })).toHaveAttribute('aria-selected', 'true');
    expect(await sourceInput()).toBeVisible();
    expect(preview.renderPreview).not.toHaveBeenCalled();
    await advance(DEBOUNCE_MS);

    expect(preview.renderPreview).toHaveBeenCalledWith('안녕');
    expect(await screen.findByText('렌더 결과: 안녕')).toBeInTheDocument();
  });

  it('Edit은 미리보기를 부르지 않는다', async () => {
    await renderHost({ initial: '안녕', images: fakeImages() });
    await advance(DEBOUNCE_MS * 2);

    expect(preview.renderPreview).not.toHaveBeenCalled();
    expect(screen.queryByText('렌더 결과: 안녕')).not.toBeInTheDocument();
  });

  it('Preview: 입력은 DOM에 남되 보이지 않고, 도구 모음은 비활성이다', async () => {
    await renderHost({ initial: '안녕', images: fakeImages() });

    await chooseMode('Preview');
    await advance(DEBOUNCE_MS);

    // jsdom은 CSS를 적용하지 않으므로 보이지 않음은 글 에디터가 쓰던 `hidden` 클래스로 본다(입력은 DOM에 남는다).
    expect((await sourceInput()).closest('.hidden')).not.toBeNull();
    expect(await screen.findByText('렌더 결과: 안녕')).toBeInTheDocument();
    expect(isDisabled(within(toolbar()).getByRole('button', { name: '굵게' }))).toBe(true);
    // Edit으로 돌아오면 입력과 본문이 그대로다.
    await chooseMode('Edit');
    expect((await sourceInput()).closest('.hidden')).toBeNull();
    expect(await sourceInput()).toHaveValue('안녕');
  });

  it('768px 미만: Split 탭이 없고 Edit·Preview만 있다', async () => {
    installDesktopMatchMedia(600);
    await renderHost({ images: fakeImages() });

    expect(tabNames()).toEqual(['Edit', 'Preview']);
    expect(screen.queryByRole('tab', { name: 'Split' })).not.toBeInTheDocument();
  });

  it('Split을 고른 채 폭이 768px 미만으로 줄면 Edit 보기로 돌아가고 Split 탭이 사라진다', async () => {
    // 폭 변화를 알릴 수 있는 matchMedia: change 리스너를 모아 두었다가 테스트가 부른다.
    const listeners: Array<() => void> = [];
    const state = { matches: true };
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        get matches() {
          return state.matches;
        },
        media: query,
        addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
        removeEventListener: vi.fn(),
      })),
    );
    await renderHost({ initial: '안녕', images: fakeImages() });
    await chooseMode('Split');
    expect(screen.getByRole('tab', { name: 'Split' })).toHaveAttribute('aria-selected', 'true');

    state.matches = false;
    await act(async () => listeners.forEach((listener) => listener()));

    expect(tabNames()).toEqual(['Edit', 'Preview']);
    expect(screen.getByRole('tab', { name: 'Edit' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('렌더 결과: 안녕')).not.toBeInTheDocument();
  });

  it('미리보기 서버 액션이 거부하면 실패 문구를 role="status"로 보인다', async () => {
    preview.renderPreview.mockResolvedValue({ ok: false, reason: 'unauthorized' });
    await renderHost({ initial: '안녕', images: fakeImages() });

    await chooseMode('Preview');
    await advance(DEBOUNCE_MS);

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('로그인이 만료'));
  });
});

describe('잠금 (규약 3)', () => {
  it('locked면 입력이 읽기 전용이고 도구 모음이 비활성이며 명령이 본문을 바꾸지 않는다', async () => {
    const images = fakeImages();
    await renderHost({ initial: '앞 글자 뒤', locked: true, images });
    await selectSource(2, 4);

    const bold = within(toolbar()).getByRole('button', { name: '굵게' });
    const image = within(toolbar()).getByRole('button', { name: '이미지' });
    await user().click(bold);
    await user().click(image);

    expect(await sourceInput()).toHaveAttribute('readonly');
    expect(isDisabled(bold)).toBe(true);
    expect(isDisabled(image)).toBe(true);
    expect(await sourceInput()).toHaveValue('앞 글자 뒤');
    expect(sourceReplaceCalls).toEqual([]);
    expect(images.openBodyPicker).not.toHaveBeenCalled();
  });

  it('locked가 아니면 입력은 읽기 전용이 아니다', async () => {
    await renderHost({ images: fakeImages() });

    expect(await sourceInput()).not.toHaveAttribute('readonly');
  });
});

describe('업로드 실패 안내 (규약 3)', () => {
  it('images.uploadMessage가 있으면 role="alert"로 보이고, 없으면 그리지 않는다', async () => {
    const { rerender } = await renderHost({ images: fakeImages() });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    const wrap = await createQueryWrapper();
    rerender(
      wrap(
        <Host images={fakeImages({ uploadMessage: '이미지를 올리지 못했습니다.' })} />,
      ) as ReactNode,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('이미지를 올리지 못했습니다.');
  });

  it('Preview에서 입력이 숨겨져도 안내는 보인다', async () => {
    await renderHost({ images: fakeImages({ uploadMessage: '안내 문구' }) });

    await chooseMode('Preview');

    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('안내 문구');
  });
});

describe('noteText 순서 (인터페이스 설명)', () => {
  it('입력이 바뀌면 images.noteText가 onChange보다 먼저, 같은 글자로 불린다', async () => {
    const order: string[] = [];
    const images = fakeImages({ noteText: vi.fn((text: string) => order.push(`note:${text}`)) });
    await renderHost({ images, onChange: (value) => order.push(`change:${value}`) });

    await setSource('새 글');

    expect(order).toEqual(['note:새 글', 'change:새 글']);
  });

  it('도구 모음 명령으로 본문이 바뀔 때도 noteText가 onChange보다 먼저다', async () => {
    const order: string[] = [];
    const images = fakeImages({ noteText: vi.fn((text: string) => order.push(`note:${text}`)) });
    await renderHost({
      initial: '글자',
      images,
      onChange: (value) => order.push(`change:${value}`),
    });
    await selectSource(0, 2);

    await user().click(within(toolbar()).getByRole('button', { name: '굵게' }));

    await waitFor(() => expect(order).toEqual(['note:**글자**', 'change:**글자**']));
  });

  it('onChange는 입력된 글자만 알린다(글 상태·저장은 부모 몫이라 다른 값을 만들지 않는다)', async () => {
    const onChange = vi.fn();
    await renderHost({ images: fakeImages(), onChange });

    await setSource('가');
    await setSource('가나');

    expect(onChange.mock.calls).toEqual([['가'], ['가나']]);
  });
});

describe('실제 useImageInsertion과 함께 (규약 3)', () => {
  it('이미지가 아닌 파일을 붙여넣으면 본문은 그대로이고 실패 안내가 보인다', async () => {
    await renderHost({ initial: '앞 뒤' });
    await selectSource(2, 2);

    fireEvent.paste(await sourceInput(), {
      clipboardData: {
        files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })],
        types: ['Files'],
      },
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(TYPE_MESSAGE);
    expect(await sourceInput()).toHaveValue('앞 뒤');
  });

  it('이미지를 붙여넣으면 자리 표시가 들어가고, 업로드 중 입력한 글자를 지키며 이미지 글자로 바뀐다', async () => {
    const media = new FakeMediaApi();
    http.respondWith((call) => media.handle(call));
    const release = holdNextUpload(media);
    await renderHost({ initial: '앞 뒤' });
    await selectSource(2, 2);

    fireEvent.paste(await sourceInput(), {
      clipboardData: { files: [imageFile('photo.png')], types: ['Files'] },
    });
    await waitFor(async () =>
      expect(await sourceInput()).toHaveValue('앞 ![업로드 중...](uploading-1)뒤'),
    );
    // 업로드가 끝나기 전에 사용자가 뒤에 글자를 더한다. noteText로 알린 최신 글을 기준으로 치환해야 한다.
    await setSource('앞 ![업로드 중...](uploading-1)뒤 추가');
    await act(async () => release());
    await flush();

    const text = (await sourceInput()).value;
    expect(text).toMatch(/^앞 !\[photo\.png\]\(.+\)뒤 추가$/);
    expect(text).not.toContain('uploading');
  });

  it('도구 모음의 "이미지"는 실제 훅에서 본문을 바꾸지 않고 선택 상태만 연다(본문 그대로)', async () => {
    await renderHost({ initial: '앞 뒤' });
    await selectSource(2, 2);

    await user().click(within(toolbar()).getByRole('button', { name: '이미지' }));

    expect(await sourceInput()).toHaveValue('앞 뒤');
    expect(sourceReplaceCalls).toEqual([]);
  });
});
