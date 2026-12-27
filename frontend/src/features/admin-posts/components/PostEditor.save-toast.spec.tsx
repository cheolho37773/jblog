import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installHttpMock, polyfillDialog } from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  advance,
  callsOf,
  FakePostApi,
  flush,
  installDesktopMatchMedia,
  postPath,
  saveCalls,
  setSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * FIX-222 ① 선작성: 수동 임시저장 결과 토스트 (지시서 동작 규약 2·3).
 * 토스트 영역은 data-testid="save-toast"(role="status" aria-live="polite", 늘 있고 글자만 바뀐다).
 * [임시저장]·Ctrl/Cmd+S만 토스트를 띄우고, 자동저장·실패·제목 없는 새 글은 띄우지 않는다.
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
  pathname: '/admin/posts/12',
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => nav.pathname,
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
  const path = './PostEditor';
  const loaded = (await import(/* @vite-ignore */ path)) as { PostEditor?: PostEditorComponent };
  if (!loaded.PostEditor) throw new Error('PostEditor가 없다');
  return loaded.PostEditor;
}

const POST_ID = 12;
const AUTOSAVE_MS = 30_000;
const TOAST_MS = 3_000;
const SAVED_TOAST = '임시저장되었습니다';
const UNCHANGED_TOAST = '이미 저장된 상태입니다';

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const toast = () => screen.getByTestId('save-toast');
const saveButton = () => screen.getByRole('button', { name: '임시저장' });
const patchCalls = () => callsOf(http, 'PATCH', postPath(POST_ID));

async function openEditor(postId: number | 'new', expectedTitle: string) {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  const view = render(wrap(<PostEditor postId={postId} />));
  await waitFor(() => expect(titleInput()).toHaveValue(expectedTitle));
  await sourceInput();
  return view;
}

async function typeTitle(text: string) {
  const actor = user();
  await actor.clear(titleInput());
  await actor.type(titleInput(), text);
}

beforeEach(() => {
  http.reset();
  window.localStorage.clear();
  polyfillDialog();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  preview.renderPreview.mockImplementation(async () => ({ ok: true, node: null }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('수동 임시저장 토스트 (FIX-222 규약 2·3)', () => {
  it('토스트 영역은 처음부터 role="status" aria-live="polite"로 있고 비어 있다', async () => {
    new FakePostApi({ post: adminPost() }).install(http);
    await openEditor(POST_ID, '서버 제목');

    expect(toast()).toHaveAttribute('role', 'status');
    expect(toast()).toHaveAttribute('aria-live', 'polite');
    expect(toast()).toHaveTextContent('');
  });

  it('[임시저장]으로 저장에 성공하면 "임시저장되었습니다"를 보인다', async () => {
    new FakePostApi({ post: adminPost() }).install(http);
    await openEditor(POST_ID, '서버 제목');
    await typeTitle('바뀐 제목');

    await user().click(saveButton());

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    await waitFor(() => expect(toast()).toHaveTextContent(SAVED_TOAST));
  });

  it('Ctrl+S로 저장에 성공해도 같은 토스트를 보인다', async () => {
    new FakePostApi({ post: adminPost() }).install(http);
    await openEditor(POST_ID, '서버 제목');
    await typeTitle('단축키 제목');

    await user().keyboard('{Control>}s{/Control}');

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    await waitFor(() => expect(toast()).toHaveTextContent(SAVED_TOAST));
  });

  it('Cmd+S(Meta)로 저장해도 같은 토스트를 보인다', async () => {
    new FakePostApi({ post: adminPost() }).install(http);
    await openEditor(POST_ID, '서버 제목');
    await typeTitle('맥 단축키 제목');

    await user().keyboard('{Meta>}s{/Meta}');

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    await waitFor(() => expect(toast()).toHaveTextContent(SAVED_TOAST));
  });

  it('바뀐 내용이 없어 요청을 보내지 않으면 "이미 저장된 상태입니다"를 보인다', async () => {
    new FakePostApi({ post: adminPost() }).install(http);
    await openEditor(POST_ID, '서버 제목');

    await user().click(saveButton());
    await flush();

    expect(saveCalls(http)).toEqual([]);
    await waitFor(() => expect(toast()).toHaveTextContent(UNCHANGED_TOAST));
  });

  it('Ctrl+S도 바뀐 내용이 없으면 "이미 저장된 상태입니다"를 보인다', async () => {
    new FakePostApi({ post: adminPost() }).install(http);
    await openEditor(POST_ID, '서버 제목');

    await user().keyboard('{Control>}s{/Control}');
    await flush();

    expect(saveCalls(http)).toEqual([]);
    await waitFor(() => expect(toast()).toHaveTextContent(UNCHANGED_TOAST));
  });

  it('토스트는 3초 뒤 사라지지만 영역은 남는다', async () => {
    new FakePostApi({ post: adminPost() }).install(http);
    await openEditor(POST_ID, '서버 제목');
    await typeTitle('사라질 토스트');
    await user().click(saveButton());
    await waitFor(() => expect(toast()).toHaveTextContent(SAVED_TOAST));

    await advance(TOAST_MS - 500);
    expect(toast()).toHaveTextContent(SAVED_TOAST);

    await advance(1_000);
    expect(toast()).toHaveTextContent('');
    expect(toast()).toBeInTheDocument();
  });

  it('3초 안에 다시 저장하면 새 글자로 바꾸고 3초를 처음부터 다시 센다', async () => {
    new FakePostApi({ post: adminPost() }).install(http);
    await openEditor(POST_ID, '서버 제목');
    await typeTitle('첫 저장');
    await user().click(saveButton());
    await waitFor(() => expect(toast()).toHaveTextContent(SAVED_TOAST));

    await advance(2_000);
    await user().click(saveButton());
    await flush();
    await waitFor(() => expect(toast()).toHaveTextContent(UNCHANGED_TOAST));

    // 첫 토스트 기준 3초(=두 번째 이후 1초)가 지나도 남아 있어야 한다.
    await advance(1_500);
    expect(toast()).toHaveTextContent(UNCHANGED_TOAST);

    await advance(TOAST_MS);
    expect(toast()).toHaveTextContent('');
  });

  it('저장 실패(500)에는 토스트가 없다', async () => {
    const api = new FakePostApi({ post: adminPost() });
    api.install(http);
    api.once(
      'PATCH',
      postPath(POST_ID),
      () =>
        new Response(JSON.stringify({ code: 'INTERNAL_ERROR' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    await openEditor(POST_ID, '서버 제목');
    await typeTitle('실패할 저장');

    await user().click(saveButton());

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(toast()).toHaveTextContent('');
  });

  it('제목 없는 새 글은 저장하지 않고 토스트도 없다', async () => {
    nav.pathname = '/admin/posts/new';
    new FakePostApi({ post: null }).install(http);
    await openEditor('new', '');
    await setSource('제목 없는 본문');

    await user().click(saveButton());
    await flush();

    expect(saveCalls(http)).toEqual([]);
    expect(toast()).toHaveTextContent('');
    nav.pathname = '/admin/posts/12';
  });

  it('아무것도 입력하지 않은 새 글에서 [임시저장]을 눌러도 저장 요청과 토스트가 없다 (Codex r1)', async () => {
    nav.pathname = '/admin/posts/new';
    try {
      new FakePostApi({ post: null }).install(http);
      await openEditor('new', '');

      await user().click(saveButton());
      await flush();

      expect(saveCalls(http)).toEqual([]);
      expect(toast()).toHaveTextContent('');
    } finally {
      nav.pathname = '/admin/posts/12';
    }
  });

  it('아무것도 입력하지 않은 새 글에서 Ctrl+S를 눌러도 저장 요청과 토스트가 없다 (Codex r1)', async () => {
    nav.pathname = '/admin/posts/new';
    try {
      new FakePostApi({ post: null }).install(http);
      await openEditor('new', '');

      await user().keyboard('{Control>}s{/Control}');
      await flush();

      expect(saveCalls(http)).toEqual([]);
      expect(toast()).toHaveTextContent('');
    } finally {
      nav.pathname = '/admin/posts/12';
    }
  });

  it('자동저장(30초)에는 토스트가 없다', async () => {
    new FakePostApi({ post: adminPost() }).install(http);
    await openEditor(POST_ID, '서버 제목');
    await typeTitle('자동저장될 제목');

    await advance(AUTOSAVE_MS + 500);

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    await flush();
    expect(toast()).toHaveTextContent('');
  });

  it('토스트가 떠 있어도 포커스를 옮기지 않는다', async () => {
    new FakePostApi({ post: adminPost() }).install(http);
    await openEditor(POST_ID, '서버 제목');
    await typeTitle('포커스 확인');
    const button = saveButton();
    await user().click(button);

    await waitFor(() => expect(toast()).toHaveTextContent(SAVED_TOAST));

    expect(button).toHaveFocus();
  });

  it('편집 화면을 떠나(언마운트) 3초가 지나도 오류 없이 정리된다', async () => {
    new FakePostApi({ post: adminPost() }).install(http);
    const view = await openEditor(POST_ID, '서버 제목');
    await typeTitle('떠날 때');
    await user().click(saveButton());
    await waitFor(() => expect(toast()).toHaveTextContent(SAVED_TOAST));

    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    view.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TOAST_MS + 500);
    });

    expect(vi.getTimerCount()).toBe(0);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});
