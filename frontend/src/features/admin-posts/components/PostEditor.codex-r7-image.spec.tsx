import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
  bodyJsonOf,
  errorResponse,
  installHttpMock,
  polyfillDialog,
} from '../../../../test/admin/browser-mocks';
import {
  callsOf,
  flush,
  advance,
  CREATED_POST_ID,
  ADMIN_POSTS_PATH,
  postPath,
  FakeMediaApi,
  FakePostApi,
  holdNextUpload,
  imageFile,
  installApis,
  installDesktopMatchMedia,
  installNodeFormData,
  pasteFiles,
  selectSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-12a Codex r7 재현 테스트 (판정: "다시 그리지 않기").
 * 새 글 첫 저장(수동·자동)이 성공하면 router.replace 대신 window.history.replaceState로 주소만 /admin/posts/<id>로 바꾸고,
 * 에디터·업로드·선택 창은 그대로 유지한다. 그래서 업로드 결과의 치환·제거와 그 뒤 저장이 응답 순서·업로드 경로와 상관없이 이어진다.
 * ① 업로드 성공이 생성 응답보다 먼저 도착 ② 업로드 실패가 먼저 도착 ③ 본문 선택 창 업로드 중 첫 저장 ④ 커버 선택 창 업로드 중 첫 저장
 * ⑤ 주소만 바뀌고 다시 마운트되지 않음(POST 1번). 회귀: r6 순서(생성 응답 뒤 업로드 완료), 업로드 없는 첫 저장.
 * 실제 재마운트·새로고침은 픽스처 E2E(e2e/admin-image-picker.spec.ts)에서 본다.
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

const AUTOSAVE_MS = 30_000;
const MARK = /!\[업로드 중\.\.\.\]\(uploading-\d+\)/;
const EDIT_PATH = `/admin/posts/${CREATED_POST_ID}`;
const PICKER = '이미지 선택';

let api: FakePostApi;
let media: FakeMediaApi;
let restoreFormData: () => void;
let replaceState: MockInstance<History['replaceState']>;

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const text = async () => (await sourceInput()).value;
const createCalls = () => callsOf(http, 'POST', ADMIN_POSTS_PATH);
const patchCalls = () => callsOf(http, 'PATCH', postPath(CREATED_POST_ID));
const routerReplaces = () => nav.router.replace.mock.calls.length;
const addressChanges = () =>
  replaceState.mock.calls
    .map((call) => String(call[2]))
    .filter((url) => url.startsWith('/admin/posts/'));
const picker = () => screen.queryByRole('dialog', { name: PICKER });
const titleBox = () => screen.getByRole('textbox', { name: '제목' });

async function openNewEditor() {
  api = new FakePostApi({ post: null });
  installApis(http, api, media);
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  render(wrap(<PostEditor postId="new" />));
  await sourceInput();
}

async function typeTitleAndBody() {
  fireEvent.change(titleBox(), { target: { value: '새 글 제목' } });
  fireEvent.change(await sourceInput(), { target: { value: 'body' } });
}

/** 본문 끝에 이미지를 붙여넣어 업로드를 시작한다(응답은 테스트가 푼다). */
async function startPasteUpload() {
  await typeTitleAndBody();
  await selectSource(4, 4);
  await pasteFiles([imageFile('first.png')]);
  await waitFor(async () => expect(await text()).toMatch(MARK));
}

/** 다음 생성(POST /api/admin/posts) 응답을 테스트가 풀 때까지 늦춘다. */
function holdNextCreate() {
  let release: () => void = () => {};
  const gate = new Promise<void>((done) => (release = done));
  api.once('POST', ADMIN_POSTS_PATH, async (call) => {
    await gate;
    return api.handle(call);
  });
  return () => release();
}

function pressSave() {
  fireEvent.keyDown(document.body, { key: 's', ctrlKey: true });
}

function uploadInPicker(file: File) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [file] } });
}

beforeEach(async () => {
  http.reset();
  nav.router.replace.mockClear();
  replaceState = vi.spyOn(window.history, 'replaceState');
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
  vi.restoreAllMocks();
});

describe('Codex r7 지적 1: 응답 순서와 상관없이 업로드 결과가 생성된 글에 저장된다', () => {
  it('① 업로드 성공이 생성 응답보다 먼저 도착: 생성 뒤 치환된 본문이 PATCH로 저장되고 placeholder가 남지 않는다(POST 1번)', async () => {
    const releaseUpload = holdNextUpload(media);
    await openNewEditor();
    await startPasteUpload();
    const releaseCreate = holdNextCreate();
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(createCalls()).toHaveLength(1));

    releaseUpload();
    await waitFor(() => expect(media.items).toHaveLength(1));
    const finalBody = `body![first.png](${media.items[0]!.url})`;
    await waitFor(async () => expect(await text()).toBe(finalBody));
    releaseCreate();
    await waitFor(() => expect(addressChanges()).toEqual([EDIT_PATH]));
    await advance(AUTOSAVE_MS + 500);

    await waitFor(() => expect(patchCalls().length).toBeGreaterThan(0));
    expect(bodyJsonOf(patchCalls().at(-1)!)).toMatchObject({ contentMd: finalBody });
    expect(await text()).toBe(finalBody);
    expect(createCalls()).toHaveLength(1);
    expect(routerReplaces()).toBe(0);
  });

  it('② 업로드 실패가 생성 응답보다 먼저 도착: placeholder를 제거한 본문이 PATCH로 저장된다', async () => {
    const releaseUpload = holdNextUpload(media, () => errorResponse(500, 'INTERNAL_ERROR'));
    await openNewEditor();
    await startPasteUpload();
    const releaseCreate = holdNextCreate();
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(createCalls()).toHaveLength(1));

    releaseUpload();
    await waitFor(async () => expect(await text()).toBe('body'));
    releaseCreate();
    await waitFor(() => expect(addressChanges()).toEqual([EDIT_PATH]));
    await advance(AUTOSAVE_MS + 500);

    await waitFor(() => expect(patchCalls().length).toBeGreaterThan(0));
    expect(bodyJsonOf(patchCalls().at(-1)!)).toMatchObject({ contentMd: 'body' });
    expect(await text()).toBe('body');
    expect(createCalls()).toHaveLength(1);
    expect(routerReplaces()).toBe(0);
  });
});

describe('Codex r7 지적 2: 선택 창 업로드 중 첫 저장', () => {
  it('③ 본문 선택 창에서 올리던 중 Cmd/Ctrl+S 첫 저장: 선택 창이 유지되고, 업로드가 끝나면 이미지가 본문에 삽입된다', async () => {
    const releaseUpload = holdNextUpload(media);
    await openNewEditor();
    await typeTitleAndBody();
    await selectSource(4, 4);
    await user().click(screen.getByRole('button', { name: '이미지' }));
    await screen.findByRole('dialog', { name: PICKER });
    uploadInPicker(imageFile('slow.png'));
    await waitFor(() => expect(http.callsTo('/api/admin/media', 'POST')).toHaveLength(1));

    pressSave();
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await waitFor(() => expect(addressChanges()).toEqual([EDIT_PATH]));
    await flush();

    expect(picker()).toBeInTheDocument();
    expect(routerReplaces()).toBe(0);

    releaseUpload();

    await waitFor(() => expect(media.items).toHaveLength(1));
    const finalBody = `body![slow.png](${media.items[0]!.url})`;
    await waitFor(async () => expect(await text()).toBe(finalBody));
    await waitFor(() => expect(picker()).not.toBeInTheDocument());
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(patchCalls().length).toBeGreaterThan(0));
    expect(bodyJsonOf(patchCalls().at(-1)!)).toMatchObject({ contentMd: finalBody });
    expect(createCalls()).toHaveLength(1);
  });

  it('④ 커버 선택 창에서 올리던 중 첫 저장: 업로드가 끝나면 커버가 반영되고 저장된다', async () => {
    const releaseUpload = holdNextUpload(media);
    await openNewEditor();
    await typeTitleAndBody();
    await user().click(screen.getByRole('button', { name: PICKER }));
    await screen.findByRole('dialog', { name: PICKER });
    uploadInPicker(imageFile('cover.png'));
    await waitFor(() => expect(http.callsTo('/api/admin/media', 'POST')).toHaveLength(1));

    pressSave();
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await waitFor(() => expect(addressChanges()).toEqual([EDIT_PATH]));
    await flush();
    expect(picker()).toBeInTheDocument();

    releaseUpload();

    await waitFor(() => expect(media.items).toHaveLength(1));
    const url = media.items[0]!.url;
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: '커버 이미지 URL' })).toHaveValue(url),
    );
    await waitFor(() => expect(picker()).not.toBeInTheDocument());
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(patchCalls().length).toBeGreaterThan(0));
    expect(bodyJsonOf(patchCalls().at(-1)!)).toMatchObject({ coverImageUrl: url });
    expect(createCalls()).toHaveLength(1);
  });
});

describe('Codex r7 ⑤: 주소만 바뀌고 에디터는 그대로', () => {
  it('첫 저장 뒤 history.replaceState로 /admin/posts/<id>가 되고 router.replace는 없으며, 입력 상자는 같은 요소다(POST 1번)', async () => {
    await openNewEditor();
    await typeTitleAndBody();
    const sameTitleBox = titleBox();
    const sameSource = await sourceInput();

    await user().click(screen.getByRole('button', { name: '임시저장' }));

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await waitFor(() => expect(addressChanges()).toEqual([EDIT_PATH]));
    expect(routerReplaces()).toBe(0);
    expect(titleBox()).toBe(sameTitleBox);
    expect(await sourceInput()).toBe(sameSource);
    expect(within(document.body).getByDisplayValue('새 글 제목')).toBe(sameTitleBox);
    // 이어 쓰기 저장은 생성된 글 기준 PATCH이고 다시 만들지 않는다.
    fireEvent.change(sameSource, { target: { value: 'body 이어 쓰기' } });
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(createCalls()).toHaveLength(1);
  });

  it('회귀: 생성 응답 뒤 업로드가 끝나는 순서(r6)도 치환되고 PATCH로 저장된다', async () => {
    const releaseUpload = holdNextUpload(media);
    await openNewEditor();
    await startPasteUpload();
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await waitFor(() => expect(addressChanges()).toEqual([EDIT_PATH]));

    releaseUpload();

    await waitFor(() => expect(media.items).toHaveLength(1));
    const finalBody = `body![first.png](${media.items[0]!.url})`;
    await waitFor(async () => expect(await text()).toBe(finalBody));
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(patchCalls().length).toBeGreaterThan(0));
    expect(bodyJsonOf(patchCalls().at(-1)!)).toMatchObject({ contentMd: finalBody });
    expect(createCalls()).toHaveLength(1);
    expect(routerReplaces()).toBe(0);
  });
});
