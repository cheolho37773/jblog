import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installHttpMock,
  polyfillDialog,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  callsOf,
  confirmDialog,
  FakePostApi,
  flush,
  installDesktopMatchMedia,
  politeText,
  postPath,
  selectSource,
  setSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-11b ① 선작성: 도구 모음 [이미지 배치] 패널과 [갤러리] 버튼 (지시서 동작 규약 11·12).
 * - [이미지 배치]: aria-expanded 버튼 → 패널(폭 라디오 그룹 "폭" 25·33·50·75·100% 기본 50%, 정렬 라디오 그룹 "정렬"
 *   왼쪽·가운데·오른쪽 기본 가운데, [적용]·[취소]). Esc로 닫히고 포커스는 버튼으로 돌아간다.
 *   [적용]은 applyImageLayout으로 본문을 바꾼다. 편집 잠금·Preview 보기에서는 버튼이 비활성이다.
 * - [갤러리]: 선택한 이미지 줄 2~3개를 :::gallery로 감싸거나 틀을 넣는다.
 * 본문 입력은 <textarea> 모의(PostEditor.preview.spec.tsx와 같은 방식)다.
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
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => '/admin/posts/12',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  redirect: vi.fn(),
}));

vi.mock('@/components/markdown-editor/MarkdownSourceInput', async () => {
  const harness = await import('../../../../test/admin/post-editor-harness');
  return {
    MarkdownSourceInput: harness.MockMarkdownSourceInput,
    default: harness.MockMarkdownSourceInput,
  };
});

vi.mock('next/font/google', async () =>
  (await import('../../../../test/admin/post-editor-harness')).nextFontGoogleMock(),
);

const preview = vi.hoisted(() => ({ renderPreview: vi.fn() }));
vi.mock('@/lib/markdown-preview/render-preview', () => ({
  renderPreview: (markdown: string) => preview.renderPreview(markdown),
  MAX_PREVIEW_CHARS: 200_000,
}));

type PostEditorComponent = ComponentType<{ postId: number | 'new' }>;

async function loadEditor(): Promise<PostEditorComponent> {
  const loaded = (await import('./PostEditor')) as { PostEditor: PostEditorComponent };
  return loaded.PostEditor;
}

const POST_ID = 12;
const LAYOUT_BUTTON = '이미지 배치';
const GALLERY_BUTTON = '갤러리';
const WIDTH_GROUP = '폭';
const ALIGN_GROUP = '정렬';
const WIDTH_OPTIONS = ['25%', '33%', '50%', '75%', '100%'];
const ALIGN_OPTIONS = ['왼쪽', '가운데', '오른쪽'];

let api: FakePostApi;

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const layoutButton = () => screen.getByRole('button', { name: LAYOUT_BUTTON });
const galleryButton = () => screen.getByRole('button', { name: GALLERY_BUTTON });
const widthGroup = () => screen.getByRole('radiogroup', { name: WIDTH_GROUP });
const alignGroup = () => screen.getByRole('radiogroup', { name: ALIGN_GROUP });

async function openEditor() {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  const view = render(wrap(<PostEditor postId={POST_ID} />));
  await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
  await sourceInput();
  return view;
}

async function openPanel() {
  await user().click(layoutButton());
  await waitFor(() => expect(layoutButton()).toHaveAttribute('aria-expanded', 'true'));
}

async function choose(width: string, align: string) {
  await user().click(within(widthGroup()).getByRole('radio', { name: width }));
  await user().click(within(alignGroup()).getByRole('radio', { name: align }));
}

/** 다음 한 번의 METHOD path 응답을 테스트가 풀 때까지 늦춘다(편집 잠금을 만들려는 용도). */
function holdNext(method: string, path: string, reply?: (call: RecordedCall) => Response) {
  let release: () => void = () => {};
  const gate = new Promise<void>((done) => (release = done));
  api.once(method, path, async (call) => {
    await gate;
    return reply ? reply(call) : api.handle(call);
  });
  return () => {
    release();
  };
}

beforeEach(() => {
  http.reset();
  window.localStorage.clear();
  polyfillDialog();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  preview.renderPreview.mockReset();
  preview.renderPreview.mockImplementation(async () => ({ ok: true, node: null }));
  api = new FakePostApi({ post: adminPost({ version: 3 }) });
  api.install(http);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('[이미지 배치] 패널 (규약 11)', () => {
  it('"이미지 배치"·"갤러리" 버튼이 있고 패널은 닫혀 있다(aria-expanded="false")', async () => {
    await openEditor();

    expect(layoutButton()).toHaveAttribute('aria-expanded', 'false');
    expect(galleryButton()).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: WIDTH_GROUP })).not.toBeInTheDocument();
    // 기존 "이미지" 버튼은 그대로다.
    expect(screen.getByRole('button', { name: '이미지' })).toBeInTheDocument();
  });

  it('누르면 패널이 열린다: 폭 5개(기본 50%)·정렬 3개(기본 가운데)·[적용]·[취소]', async () => {
    await openEditor();
    await openPanel();

    for (const name of WIDTH_OPTIONS) {
      expect(within(widthGroup()).getByRole('radio', { name })).toBeInTheDocument();
    }
    for (const name of ALIGN_OPTIONS) {
      expect(within(alignGroup()).getByRole('radio', { name })).toBeInTheDocument();
    }
    expect(within(widthGroup()).getAllByRole('radio')).toHaveLength(WIDTH_OPTIONS.length);
    expect(within(alignGroup()).getAllByRole('radio')).toHaveLength(ALIGN_OPTIONS.length);
    expect(within(widthGroup()).getByRole('radio', { name: '50%' })).toBeChecked();
    expect(within(alignGroup()).getByRole('radio', { name: '가운데' })).toBeChecked();
    expect(screen.getByRole('button', { name: '적용' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '취소' })).toBeInTheDocument();
  });

  it('라디오는 그룹마다 하나만 선택된다', async () => {
    await openEditor();
    await openPanel();

    await choose('75%', '오른쪽');

    expect(within(widthGroup()).getByRole('radio', { name: '75%' })).toBeChecked();
    expect(within(widthGroup()).getByRole('radio', { name: '50%' })).not.toBeChecked();
    expect(within(alignGroup()).getByRole('radio', { name: '오른쪽' })).toBeChecked();
    expect(within(alignGroup()).getByRole('radio', { name: '가운데' })).not.toBeChecked();
  });

  it('Esc로 닫히고 포커스가 [이미지 배치] 버튼으로 돌아간다', async () => {
    await openEditor();
    await openPanel();

    await user().keyboard('{Escape}');

    await waitFor(() => expect(layoutButton()).toHaveAttribute('aria-expanded', 'false'));
    expect(screen.queryByRole('radiogroup', { name: WIDTH_GROUP })).not.toBeInTheDocument();
    expect(layoutButton()).toHaveFocus();
  });

  it('[취소]는 본문을 바꾸지 않고 닫으며 포커스가 버튼으로 돌아간다', async () => {
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);
    await openPanel();
    await choose('25%', '왼쪽');

    await user().click(screen.getByRole('button', { name: '취소' }));

    await waitFor(() => expect(layoutButton()).toHaveAttribute('aria-expanded', 'false'));
    expect(layoutButton()).toHaveFocus();
    expect(await sourceInput()).toHaveValue('앞 뒤');
  });

  it('닫았다 다시 열면 기본값(50%·가운데)으로 시작한다', async () => {
    await openEditor();
    await openPanel();
    await choose('25%', '왼쪽');
    await user().keyboard('{Escape}');
    await waitFor(() => expect(layoutButton()).toHaveAttribute('aria-expanded', 'false'));

    await openPanel();

    expect(within(widthGroup()).getByRole('radio', { name: '50%' })).toBeChecked();
    expect(within(alignGroup()).getByRole('radio', { name: '가운데' })).toBeChecked();
  });

  it('[적용]: 커서에 이미지가 없으면 ![설명](주소){width=… align=…} 틀을 커서 위치에 넣는다', async () => {
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);
    await openPanel();
    await choose('75%', '오른쪽');

    await user().click(screen.getByRole('button', { name: '적용' }));

    await waitFor(async () =>
      expect(await sourceInput()).toHaveValue('앞 ![설명](주소){width=75% align=right}뒤'),
    );
  });

  it('[적용]: 커서가 이미지 문법 안이면 그 이미지에 표시를 붙인다', async () => {
    await openEditor();
    await setSource('![설명](/uploads/a.png)\n다음 줄');
    await selectSource(4, 4);
    await openPanel();
    await choose('33%', '왼쪽');

    await user().click(screen.getByRole('button', { name: '적용' }));

    await waitFor(async () =>
      expect(await sourceInput()).toHaveValue(
        '![설명](/uploads/a.png){width=33% align=left}\n다음 줄',
      ),
    );
  });

  it('[적용]: 커서가 기존 표시 안이면 width·align을 바꾼다', async () => {
    await openEditor();
    await setSource('![설명](/uploads/a.png){width=25% align=left}');
    await selectSource('![설명](/uploads/a.png){wid'.length, '![설명](/uploads/a.png){wid'.length);
    await openPanel();
    await choose('100%', '가운데');

    await user().click(screen.getByRole('button', { name: '적용' }));

    await waitFor(async () =>
      expect(await sourceInput()).toHaveValue('![설명](/uploads/a.png){width=100% align=center}'),
    );
  });

  it('[적용]한 변경은 저장 요청에 담긴다(본문 변경으로 취급)', async () => {
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);
    await openPanel();
    await user().click(screen.getByRole('button', { name: '적용' }));
    await waitFor(async () =>
      expect(await sourceInput()).toHaveValue('앞 ![설명](주소){width=50% align=center}뒤'),
    );

    await user().click(screen.getByRole('button', { name: '임시저장' }));

    await waitFor(() => expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1));
  });
});

describe('[적용] 뒤 상태 (판정 4)', () => {
  const caret = async () => {
    const box = (await sourceInput()) as HTMLTextAreaElement;
    return { from: box.selectionStart, to: box.selectionEnd };
  };

  it('기존 이미지를 바꾸면 패널이 닫히고 포커스가 본문 입력으로 가며 커서는 } 바로 뒤(빈 선택)다', async () => {
    await openEditor();
    await setSource('![설명](/uploads/a.png) 뒤');
    await selectSource(4, 4);
    await openPanel();
    await user().click(screen.getByRole('button', { name: '적용' }));

    const laid = '![설명](/uploads/a.png){width=50% align=center}';
    await waitFor(async () => expect(await sourceInput()).toHaveValue(`${laid} 뒤`));
    expect(layoutButton()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('radiogroup', { name: WIDTH_GROUP })).not.toBeInTheDocument();
    expect(await sourceInput()).toHaveFocus();
    expect(await caret()).toEqual({ from: laid.length, to: laid.length });
  });

  it('새 틀을 넣으면 패널이 닫히고 포커스가 본문 입력으로 가며 "설명"이 선택된다', async () => {
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);
    await openPanel();
    await user().click(screen.getByRole('button', { name: '적용' }));

    await waitFor(async () =>
      expect(await sourceInput()).toHaveValue('앞 ![설명](주소){width=50% align=center}뒤'),
    );
    expect(layoutButton()).toHaveAttribute('aria-expanded', 'false');
    expect(await sourceInput()).toHaveFocus();
    expect(await caret()).toEqual({ from: '앞 !['.length, to: '앞 ![설명'.length });
  });

  it('[취소]·Esc는 본문을 바꾸지 않고 닫으며 포커스는 [이미지 배치] 버튼이다', async () => {
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);

    await openPanel();
    await user().click(screen.getByRole('button', { name: '취소' }));
    await waitFor(() => expect(layoutButton()).toHaveAttribute('aria-expanded', 'false'));
    expect(layoutButton()).toHaveFocus();
    expect(await sourceInput()).toHaveValue('앞 뒤');

    await openPanel();
    await user().keyboard('{Escape}');
    await waitFor(() => expect(layoutButton()).toHaveAttribute('aria-expanded', 'false'));
    expect(layoutButton()).toHaveFocus();
    expect(await sourceInput()).toHaveValue('앞 뒤');
  });
});

describe('[갤러리] 버튼 (규약 12)', () => {
  it('이미지 줄 2개를 선택하고 누르면 :::gallery ~ :::로 감싼다', async () => {
    await openEditor();
    const lines = '![a](/uploads/a.png)\n![b](/uploads/b.png)';
    await setSource(lines);
    await selectSource(0, lines.length);

    await user().click(galleryButton());

    await waitFor(async () => expect(await sourceInput()).toHaveValue(`:::gallery\n${lines}\n:::`));
  });

  it('감쌀 줄이 없으면 커서 줄 다음에 틀을 넣는다', async () => {
    await openEditor();
    await setSource('문단');
    await selectSource(1, 1);

    await user().click(galleryButton());

    await waitFor(async () =>
      expect(await sourceInput()).toHaveValue(
        '문단\n\n:::gallery\n![설명](주소)\n![설명](주소)\n:::',
      ),
    );
  });
});

describe('편집 잠금·Preview 보기에서는 비활성 (규약 11·12)', () => {
  it('Preview 보기에서는 [이미지 배치]·[갤러리]가 비활성이다', async () => {
    await openEditor();
    expect(layoutButton()).toBeEnabled();
    expect(galleryButton()).toBeEnabled();

    await user().click(screen.getByRole('tab', { name: 'Preview' }));
    await flush();

    expect(layoutButton()).toBeDisabled();
    expect(galleryButton()).toBeDisabled();
  });

  it('발행 요청 중 편집 잠금에서는 [이미지 배치]·[갤러리]가 비활성이고 풀리면 다시 활성이다', async () => {
    const release = holdNext('POST', postPath(POST_ID, '/publish'));
    await openEditor();

    await user().click(screen.getByRole('button', { name: '발행' }));
    await confirmDialog();
    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(1),
    );
    await waitFor(() => expect(politeText()).toContain('발행 중…'));

    expect(layoutButton()).toBeDisabled();
    expect(galleryButton()).toBeDisabled();

    release();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '수정사항 발행' })).toBeInTheDocument(),
    );
    await waitFor(() => expect(politeText()).not.toContain('발행 중…'));
    expect(layoutButton()).toBeEnabled();
    expect(galleryButton()).toBeEnabled();
  });
});
