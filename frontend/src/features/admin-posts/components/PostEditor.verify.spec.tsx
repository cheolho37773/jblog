import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installHttpMock,
  polyfillDialog,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  advance,
  beforeUnloadBlocked,
  callsOf,
  chooseEditorAction,
  confirmDialog,
  FakePostApi,
  flush,
  installDesktopMatchMedia,
  postDraft,
  postPath,
  publishedPost,
  saveCalls,
  setSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-11 ④ 독립 검증: 테스트 대상 표 밖 구현(use-post-editor·error-messages·MarkdownPreview·PostEditor 불러오기)의 실패 경로.
 * - 409 뒤에는 자동저장만이 아니라 [임시저장]·Ctrl+S·발행·수정사항 발행도 요청을 보내지 않는다(덮어쓰기 없음, 규약 5·9).
 *   저장되지 않은 변경은 그대로 남으므로 이탈 경고도 남는다(규약 7).
 * - 발행·작업본 폐기의 409도 자동저장을 멈춘다(규약 9 "409는 규약 5와 같이").
 * - 글을 불러오지 못하면(404·5xx) 편집 화면을 그리지 않고 저장 요청도 보내지 않는다.
 * - 미리보기: 서버 액션 호출 자체가 실패(네트워크 등)해도 결과 대신 status 문구, 200,000자를 넘으면 액션을 부르지 않는다.
 * 모의 방식은 PostEditor.save.spec.tsx와 같다(MarkdownSourceInput → <textarea>, renderPreview → vi.fn, 전역 fetch 모의).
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
vi.mock('@/lib/markdown-editor/render-preview', () => ({
  renderPreview: (markdown: string) => preview.renderPreview(markdown),
  MAX_PREVIEW_CHARS: 200_000,
}));

type PostEditorComponent = ComponentType<{ postId: number | 'new' }>;

async function loadEditor(): Promise<PostEditorComponent> {
  const loaded = (await import('./PostEditor')) as { PostEditor: PostEditorComponent };
  return loaded.PostEditor;
}

const POST_ID = 12;
const AUTOSAVE_MS = 30_000;
const PREVIEW_DEBOUNCE_MS = 500;
const MAX_PREVIEW_CHARS = 200_000;

let api: FakePostApi;

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const button = (name: string) => screen.getByRole('button', { name });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const nonGetCalls = () => http.calls.filter((call) => call.method !== 'GET');

async function renderEditor(postId: number | 'new') {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  return render(wrap(<PostEditor postId={postId} />));
}

async function openEditor(postId: number | 'new', expectedTitle: string) {
  const view = await renderEditor(postId);
  await waitFor(() => expect(titleInput()).toHaveValue(expectedTitle));
  await sourceInput();
  return view;
}

async function typeTitle(text: string) {
  const actor = user();
  await actor.clear(titleInput());
  await actor.type(titleInput(), text);
}

async function confirmIfAsked() {
  await flush();
  if (screen.queryByRole('dialog')) await confirmDialog();
}

beforeEach(() => {
  http.reset();
  window.localStorage.clear();
  polyfillDialog();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  preview.renderPreview.mockReset();
  preview.renderPreview.mockImplementation(async () => ({ ok: true, node: null }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('409 뒤에는 어떤 저장·발행도 보내지 않는다 (규약 5·9, 덮어쓰기 없음)', () => {
  it('draft PATCH 409 뒤 [임시저장]·Ctrl+S·[발행]을 눌러도 요청이 없고, 저장 안 된 변경이라 이탈 경고는 남는다', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    api.once('PATCH', postPath(POST_ID), () => errorResponse(409, 'VERSION_CONFLICT'));
    await openEditor(POST_ID, '서버 제목');

    await typeTitle('충돌 날 변경');
    await user().click(button('임시저장'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(nonGetCalls()).toHaveLength(1);

    await setSource('충돌 뒤 본문');
    await user().click(button('임시저장'));
    await user().keyboard('{Control>}s{/Control}');
    await user().click(button('발행'));
    await confirmIfAsked();
    await advance(AUTOSAVE_MS * 3);

    expect(nonGetCalls()).toHaveLength(1);
    expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toEqual([]);
    expect(beforeUnloadBlocked()).toBe(true);
  });

  it('revision PUT 409(DRAFT_REPLACED) 뒤 [수정사항 발행]은 작업본 저장·발행 요청을 보내지 않는다', async () => {
    api = new FakePostApi({ post: publishedPost(), draft: postDraft() });
    api.install(http);
    api.once('PUT', postPath(POST_ID, '/draft'), () => errorResponse(409, 'DRAFT_REPLACED'));
    await openEditor(POST_ID, '작업본 제목');

    await setSource('다른 탭과 겹친 작업본 본문');
    await user().click(button('임시저장'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    await user().click(button('수정사항 발행'));
    await confirmIfAsked();
    await advance(AUTOSAVE_MS * 3);

    expect(callsOf(http, 'PUT', postPath(POST_ID, '/draft'))).toHaveLength(1);
    expect(callsOf(http, 'POST', postPath(POST_ID, '/draft/publish'))).toEqual([]);
  });

  it('발행 409 뒤에 고친 내용은 자동저장하지 않는다', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    api.once('POST', postPath(POST_ID, '/publish'), () => errorResponse(409, 'VERSION_CONFLICT'));
    await openEditor(POST_ID, '서버 제목');

    await user().click(button('발행'));
    await confirmDialog();
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    await setSource('발행 충돌 뒤 본문');
    await advance(AUTOSAVE_MS * 3);

    expect(saveCalls(http)).toEqual([]);
    expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(1);
  });

  it('작업본 폐기 409는 알리고 다시 보내지 않으며, 이후 변경도 자동저장하지 않는다', async () => {
    api = new FakePostApi({ post: publishedPost(), draft: postDraft() });
    api.install(http);
    api.once('DELETE', postPath(POST_ID, '/draft'), () => errorResponse(409, 'DRAFT_REPLACED'));
    await openEditor(POST_ID, '작업본 제목');

    chooseEditorAction('작업본 폐기');
    await confirmDialog();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(titleInput()).toHaveValue('작업본 제목');

    await setSource('폐기 실패 뒤 본문');
    await advance(AUTOSAVE_MS * 3);

    expect(callsOf(http, 'DELETE', postPath(POST_ID, '/draft'))).toHaveLength(1);
    expect(saveCalls(http)).toEqual([]);
  });
});

describe('글을 불러오지 못하면 편집 화면을 그리지 않는다', () => {
  it('404 → "찾을 수 없" 안내, 제목 입력 없음, 저장 요청 없음', async () => {
    api = new FakePostApi({ post: null });
    api.install(http);
    await renderEditor(POST_ID);

    expect(await screen.findByText(/찾을 수 없/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: '제목' })).toBeNull();
    await advance(AUTOSAVE_MS * 2);
    expect(nonGetCalls()).toEqual([]);
  });

  it('500 → role="alert" 안내, 제목 입력 없음, 저장 요청 없음', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    api.once('GET', postPath(POST_ID), () => errorResponse(500, 'INTERNAL_ERROR'));
    await renderEditor(POST_ID);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: '제목' })).toBeNull();
    await advance(AUTOSAVE_MS * 2);
    expect(nonGetCalls()).toEqual([]);
  });
});

describe('미리보기 실패 경로 (MarkdownPreview)', () => {
  const statusTexts = (container: HTMLElement) =>
    within(container)
      .queryAllByRole('status')
      .map((element) => element.textContent?.trim() ?? '')
      .filter((text) => text !== '');

  it('서버 액션 호출이 던지면(네트워크 등) 결과 대신 비어 있지 않은 role="status" 문구를 보인다', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    preview.renderPreview.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    const view = await openEditor(POST_ID, '서버 제목');

    await user().click(screen.getByRole('tab', { name: '미리보기' }));
    await advance(PREVIEW_DEBOUNCE_MS + 100);

    await waitFor(() => expect(statusTexts(view.container)).not.toEqual([]));
    expect(view.container.querySelector('.prose-jblog')).toBeNull();
  });

  it('본문이 200,000자를 넘으면 서버 액션을 부르지 않고 too_large 안내를 보인다', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    const view = await openEditor(POST_ID, '서버 제목');
    await user().click(screen.getByRole('tab', { name: '미리보기' }));
    await advance(PREVIEW_DEBOUNCE_MS + 100);
    preview.renderPreview.mockClear();

    await setSource('가'.repeat(MAX_PREVIEW_CHARS + 1));
    await advance(PREVIEW_DEBOUNCE_MS + 100);

    await waitFor(() => expect(statusTexts(view.container)).not.toEqual([]));
    expect(preview.renderPreview).not.toHaveBeenCalled();
  });
});
