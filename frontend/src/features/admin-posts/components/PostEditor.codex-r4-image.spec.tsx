import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installHttpMock, polyfillDialog } from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  callsOf,
  flush,
  postPath,
  FakeMediaApi,
  FakePostApi,
  holdNextUpload,
  imageFile,
  installApis,
  installDesktopMatchMedia,
  installNodeFormData,
  selectSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-12a Codex r4 재현 테스트: 이미지 선택 창이 열려 있으면(본문·커버 모두) Cmd/Ctrl+Enter 발행 단축키는 아무것도 하지 않는다.
 * 선택 창의 [내 컴퓨터에서] 업로드는 창이 열린 동안에만 진행되므로, 그 사이 발행으로 잠기면 업로드 결과(이미지 삽입)가 유실된다.
 * 창을 닫으면 다시 발행할 수 있고, Cmd/Ctrl+S 임시저장은 창이 열려 있어도 지금처럼 동작한다(현재 동작 고정).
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
const BODY = '앞 뒤';
const PICKER = '이미지 선택';
const PUBLISH_TITLE = '글을 발행할까요?';

let api: FakePostApi;
let media: FakeMediaApi;
let restoreFormData: () => void;

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const text = async () => (await sourceInput()).value;
const picker = () => screen.queryByRole('dialog', { name: PICKER });
const publishDialog = () => screen.queryByRole('dialog', { name: PUBLISH_TITLE });
const patchCalls = () => callsOf(http, 'PATCH', postPath(POST_ID));
const publishCalls = () => callsOf(http, 'POST', postPath(POST_ID, '/publish'));

async function openEditor() {
  api = new FakePostApi({ post: adminPost({ id: POST_ID, version: 3, contentMd: BODY }) });
  installApis(http, api, media);
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  render(wrap(<PostEditor postId={POST_ID} />));
  await waitFor(async () => expect(await text()).toBe(BODY));
}

/** 발행 단축키(Cmd/Ctrl+Enter). */
function pressPublishShortcut() {
  fireEvent.keyDown(document.body, { key: 'Enter', ctrlKey: true });
}

/** 저장 단축키(Cmd/Ctrl+S). */
function pressSaveShortcut() {
  fireEvent.keyDown(document.body, { key: 's', ctrlKey: true });
}

async function openBodyPicker() {
  await selectSource(1, 2);
  await user().click(screen.getByRole('button', { name: '이미지' }));
  await screen.findByRole('dialog', { name: PICKER });
}

async function openCoverPicker() {
  await user().click(screen.getByRole('button', { name: PICKER }));
  await screen.findByRole('dialog', { name: PICKER });
}

function uploadInPicker(file: File) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [file] } });
}

beforeEach(async () => {
  http.reset();
  window.localStorage.clear();
  polyfillDialog();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  restoreFormData = await installNodeFormData();
  preview.renderPreview.mockReset();
  preview.renderPreview.mockImplementation(async () => ({ ok: true, node: null }));
  media = new FakeMediaApi();
});

afterEach(() => {
  restoreFormData();
  vi.useRealTimers();
});

describe('Codex r4: 선택 창이 열려 있으면 발행 진입을 막는다', () => {
  it('본문 선택 창에서 업로드 응답을 붙잡은 채 Cmd/Ctrl+Enter: 발행 확인창이 열리지 않고, 업로드가 끝나 고르면 이미지가 본문에 들어간다', async () => {
    const release = holdNextUpload(media);
    await openEditor();
    await openBodyPicker();
    uploadInPicker(imageFile('slow.png'));
    await waitFor(() => expect(http.callsTo('/api/admin/media', 'POST')).toHaveLength(1));

    pressPublishShortcut();
    await flush();

    expect(publishDialog()).not.toBeInTheDocument();
    expect(publishCalls()).toHaveLength(0);
    expect(picker()).toBeInTheDocument();

    release();

    await waitFor(() => expect(media.items).toHaveLength(1));
    await waitFor(async () => expect(await text()).toBe(`앞![slow.png](${media.items[0]!.url})뒤`));
  });

  it('커버 선택 창이 열린 상태의 Cmd/Ctrl+Enter도 발행 확인창을 열지 않는다', async () => {
    await openEditor();
    await openCoverPicker();

    pressPublishShortcut();
    await flush();

    expect(publishDialog()).not.toBeInTheDocument();
    expect(picker()).toBeInTheDocument();
  });

  it('본문 선택 창이 열린 상태(업로드 없음)에서도 같다', async () => {
    await openEditor();
    await openBodyPicker();

    pressPublishShortcut();
    await flush();

    expect(publishDialog()).not.toBeInTheDocument();
  });
});

describe('Codex r4 회귀 고정', () => {
  it('선택 창을 닫은 뒤에는 Cmd/Ctrl+Enter로 발행 확인창이 열린다', async () => {
    await openEditor();
    await openBodyPicker();
    await user().click(within(picker()!).getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(picker()).not.toBeInTheDocument());

    pressPublishShortcut();

    expect(await screen.findByRole('dialog', { name: PUBLISH_TITLE })).toBeInTheDocument();
  });

  it('선택 창이 없을 때 Cmd/Ctrl+Enter는 발행 확인창을 연다(기존 동작)', async () => {
    await openEditor();

    pressPublishShortcut();

    expect(await screen.findByRole('dialog', { name: PUBLISH_TITLE })).toBeInTheDocument();
  });

  it('선택 창이 열린 상태의 Cmd/Ctrl+S는 지금처럼 임시저장을 한다', async () => {
    await openEditor();
    await openCoverPicker();
    fireEvent.change(screen.getByRole('textbox', { name: '제목' }), {
      target: { value: '바뀐 제목' },
    });

    pressSaveShortcut();

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(picker()).toBeInTheDocument();
  });
});
