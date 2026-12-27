import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
 * M3-12a Codex r6 재현 테스트: 새 글에서 업로드 중에 첫 저장(수동·자동)이 성공해도, 본문 업로드가 끝날 때까지는
 * (r7 판정으로 갱신) 주소만 history.replaceState로 /admin/posts/<id>로 바꾸고 router.replace는 부르지 않는다(에디터를 다시 마운트하지 않아 업로드 결과가 유실되지 않는다).
 * 그동안 에디터는 유지되어 업로드 결과가 치환·제거되고, 치환된 본문은 생성된 글에 PATCH로 저장된다(두 번째 생성 없음).
 * 업로드가 모두 끝나면(성공·실패 무관) 그때 이동한다. 이동 전까지 발행 버튼은 비활성이다.
 * r6 원래 기대("업로드가 끝날 때까지 router.replace 미룸")는 r7 판정과 충돌해, "router.replace 없음 + 첫 저장 직후 주소 변경"으로 고쳤다. 치환·PATCH·POST 1번 기대는 그대로다.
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

let api: FakePostApi;
let media: FakeMediaApi;
let restoreFormData: () => void;

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const text = async () => (await sourceInput()).value;
const createCalls = () => callsOf(http, 'POST', ADMIN_POSTS_PATH);
const patchCalls = () => callsOf(http, 'PATCH', postPath(CREATED_POST_ID));
/** router.replace 호출(r7 판정 뒤에는 새 글 첫 저장에서 부르지 않는다). */
const replaced = () => nav.router.replace.mock.calls.map((call) => String(call[0]));
/** history.replaceState로 바꾼 편집 주소(r7 판정: 주소만 바꾸고 에디터는 다시 마운트하지 않는다). */
let replaceState: MockInstance<History['replaceState']>;
const addressChanges = () =>
  replaceState.mock.calls
    .map((call) => String(call[2]))
    .filter((url) => url.startsWith('/admin/posts/'));
const publishButton = () => screen.getByRole('button', { name: '발행' });
const isDisabled = (element: HTMLElement) =>
  (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';

async function openNewEditor() {
  api = new FakePostApi({ post: null });
  installApis(http, api, media);
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  render(wrap(<PostEditor postId="new" />));
  await sourceInput();
}

/** 제목·본문을 쓰고 본문 끝에 이미지를 붙여넣어 업로드를 시작한다(응답은 테스트가 푼다). */
async function startUpload() {
  fireEvent.change(screen.getByRole('textbox', { name: '제목' }), {
    target: { value: '새 글 제목' },
  });
  const input = await sourceInput();
  fireEvent.change(input, { target: { value: 'body' } });
  await selectSource(4, 4);
  await pasteFiles([imageFile('first.png')]);
  await waitFor(async () => expect(await text()).toMatch(MARK));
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

describe('Codex r6 → r7: 새 글 첫 저장 뒤 업로드 결과 유지(에디터 유지, 주소만 변경)', () => {
  it('수동 첫 저장 성공 후에도 업로드 중에는 router.replace 없이 주소만 바뀌고 발행은 비활성이며, 업로드 성공 뒤 치환·후속 PATCH가 일어난다', async () => {
    const release = holdNextUpload(media);
    await openNewEditor();
    await startUpload();

    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await flush();

    expect(replaced()).toEqual([]);
    expect(addressChanges()).toEqual([EDIT_PATH]);
    expect(isDisabled(publishButton())).toBe(true);
    expect(await text()).toMatch(MARK);

    release();

    await waitFor(() => expect(media.items).toHaveLength(1));
    await waitFor(async () =>
      expect(await text()).toBe(`body![first.png](${media.items[0]!.url})`),
    );
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(patchCalls().length).toBeGreaterThan(0));
    expect(bodyJsonOf(patchCalls().at(-1)!)).toMatchObject({
      contentMd: `body![first.png](${media.items[0]!.url})`,
    });
    expect(createCalls()).toHaveLength(1);
    await waitFor(() => expect(addressChanges()).toEqual([EDIT_PATH]));
    expect(replaced()).toEqual([]);
  });

  it('업로드가 실패해도 placeholder가 지워지고 router.replace는 없다(두 번째 생성 없음)', async () => {
    const release = holdNextUpload(media, () => errorResponse(500, 'INTERNAL_ERROR'));
    await openNewEditor();
    await startUpload();
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await flush();
    expect(replaced()).toEqual([]);
    expect(addressChanges()).toEqual([EDIT_PATH]);

    release();

    await waitFor(async () => expect(await text()).toBe('body'));
    await waitFor(() => expect(addressChanges()).toEqual([EDIT_PATH]));
    expect(replaced()).toEqual([]);
    expect(createCalls()).toHaveLength(1);
  });

  it('첫 저장이 자동저장인 경우도 같다(router.replace 없음, 끝난 뒤 치환)', async () => {
    const release = holdNextUpload(media);
    await openNewEditor();
    await startUpload();

    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await flush();

    expect(replaced()).toEqual([]);
    expect(addressChanges()).toEqual([EDIT_PATH]);
    expect(isDisabled(publishButton())).toBe(true);

    release();

    await waitFor(() => expect(media.items).toHaveLength(1));
    await waitFor(async () =>
      expect(await text()).toBe(`body![first.png](${media.items[0]!.url})`),
    );
    await waitFor(() => expect(addressChanges()).toEqual([EDIT_PATH]));
    expect(replaced()).toEqual([]);
    expect(createCalls()).toHaveLength(1);
  });

  it('이동 뒤(업로드 끝난 뒤)에는 발행 버튼이 다시 활성이다', async () => {
    const release = holdNextUpload(media);
    await openNewEditor();
    await startUpload();
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await flush();

    release();

    await waitFor(() => expect(addressChanges()).toEqual([EDIT_PATH]));
    expect(replaced()).toEqual([]);
    expect(isDisabled(publishButton())).toBe(false);
  });

  it('회귀: 업로드가 없으면 첫 저장 직후 주소만 바뀐다', async () => {
    await openNewEditor();
    fireEvent.change(screen.getByRole('textbox', { name: '제목' }), {
      target: { value: '새 글 제목' },
    });

    await user().click(screen.getByRole('button', { name: '임시저장' }));

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await waitFor(() => expect(addressChanges()).toEqual([EDIT_PATH]));
    expect(replaced()).toEqual([]);
  });
});
