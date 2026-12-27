import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installHttpMock,
  jsonResponse,
  polyfillDialog,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  advance,
  callsOf,
  CREATED_POST_ID,
  FakePostApi,
  flush,
  installDesktopMatchMedia,
  postPath,
  setSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-11 Codex r3 회귀 테스트 (docs/reviews/M3-11/r3.codex.md 지적 1, 지시서 오케스트레이터 판정 12).
 * 에디터가 언마운트되면(또는 다른 글로 바뀌면) 그 편집 세션은 끝난다. 진행 중이던 요청의 응답이 나중에 와도
 * 타이머 예약·후속 저장·상태 갱신·이동을 하지 않는다. 로컬 백업은 이미 기록된 것을 그대로 둔다.
 * 저장 응답은 테스트가 정한 때에 풀어 늦춘다(가짜 시계).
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
const OTHER_POST_ID = 13;
const AUTOSAVE_MS = 30_000;
const SECOND = 1_000;
const AFTER_LEAVING_MS = AUTOSAVE_MS * 2;

let api: FakePostApi;
let otherApi: FakePostApi;

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const button = (name: string) => screen.getByRole('button', { name });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const writesTo = (id: number) =>
  http.calls.filter((call) => call.method !== 'GET' && call.path.startsWith(postPath(id)));
const nonGetCalls = () => http.calls.filter((call) => call.method !== 'GET');

type Outcome = 'success' | 500 | 'network';

/** 다음 METHOD path 한 번을 늦춘다. 돌려준 함수를 부르면 정한 결과로 응답한다. */
function holdNext({
  target,
  method,
  path,
  outcome,
}: {
  target: FakePostApi;
  method: string;
  path: string;
  outcome: Outcome;
}): () => Promise<void> {
  let release: () => void = () => {};
  const gate = new Promise<void>((done) => (release = done));
  target.once(method, path, async (call) => {
    await gate;
    if (outcome === 'success') return target.handle(call);
    if (outcome === 'network') throw new TypeError('Failed to fetch');
    return errorResponse(outcome, 'INTERNAL_ERROR');
  });
  return async () => {
    release();
    await flush();
  };
}

/** 글 id로 두 가짜 API에 나눠 보낸다(다른 글로 바뀌는 경우). */
function installTwoPosts() {
  http.respondWith((call: RecordedCall) => {
    const path = call.path.split('?')[0]!;
    if (path.startsWith(postPath(OTHER_POST_ID))) return otherApi.handle(call);
    return api.handle(call);
  });
}

async function renderEditor(postId: number | 'new') {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  const element = (id: number | 'new') => wrap(<PostEditor postId={id} />) as ReactNode;
  const view = render(element(postId));
  return { view, showPost: (id: number | 'new') => view.rerender(element(id)) };
}

/** 0초 [임시저장](응답 대기) → 1초 추가 입력. */
async function saveThenTypeDuringRequest() {
  await setSource('저장할 본문');
  await user().click(button('임시저장'));
  await waitFor(() => expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1));
  await advance(SECOND);
  await setSource('저장할 본문 요청 중 입력');
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  http.reset();
  window.localStorage.clear();
  polyfillDialog();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  nav.router.replace.mockReset();
  nav.router.push.mockReset();
  preview.renderPreview.mockReset();
  preview.renderPreview.mockImplementation(async () => ({ ok: true, node: null }));
  api = new FakePostApi({ post: adminPost() });
  otherApi = new FakePostApi({
    post: adminPost({ id: OTHER_POST_ID, title: '다른 글', contentMd: '다른 글 본문' }),
  });
  consoleError = vi.spyOn(console, 'error');
});

afterEach(() => {
  consoleError.mockRestore();
  vi.useRealTimers();
});

describe('판정 12: 언마운트 뒤에는 저장 세션이 끝난다', () => {
  it.each(['success', 500, 'network'] as const)(
    '저장 중 추가 입력 → 언마운트 → 응답(%s) → 60초: 추가 저장 요청 0건, 상태 갱신 경고 없음',
    async (outcome) => {
      api.install(http);
      const respond = holdNext({ target: api, method: 'PATCH', path: postPath(POST_ID), outcome });
      const { view } = await renderEditor(POST_ID);
      await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
      await sourceInput();
      await saveThenTypeDuringRequest();
      consoleError.mockClear();

      view.unmount();
      // 언마운트 때 기다리던 백업이 바로 기록된다(기존 동작). 그 뒤의 응답은 이 백업을 지우거나 바꾸지 않는다.
      const backupBefore = window.localStorage.getItem(`draft:${POST_ID}`);
      expect(backupBefore).toContain('요청 중 입력');
      await respond();
      await advance(AFTER_LEAVING_MS);

      expect(nonGetCalls()).toHaveLength(1);
      expect(nav.router.replace).not.toHaveBeenCalled();
      expect(nav.router.push).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
      expect(window.localStorage.getItem(`draft:${POST_ID}`)).toBe(backupBefore);
    },
  );

  it('new: 생성 요청 중 언마운트 → 201 응답 → 편집 주소로 이동하지 않고, 이후 저장 요청도 없다', async () => {
    api = new FakePostApi({ post: null });
    api.install(http);
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => (release = done));
    api.once('POST', '/api/admin/posts', async () => {
      await gate;
      return jsonResponse(201, {
        post: adminPost({ id: CREATED_POST_ID, title: '떠난 새 글', version: 1 }),
        draft: null,
      });
    });
    const { view } = await renderEditor('new');
    await sourceInput();
    const actor = user();
    await actor.type(titleInput(), '떠난 새 글');
    await actor.click(button('임시저장'));
    await waitFor(() => expect(callsOf(http, 'POST', '/api/admin/posts')).toHaveLength(1));
    await advance(SECOND);
    await setSource('생성 중 입력');
    consoleError.mockClear();

    view.unmount();
    release();
    await flush();
    await advance(AFTER_LEAVING_MS);

    expect(nav.router.replace).not.toHaveBeenCalled();
    expect(nonGetCalls()).toHaveLength(1);
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe('판정 12: 다른 글로 바뀐 뒤 이전 세션의 응답', () => {
  it.each(['success', 500] as const)(
    '12번 저장 중 추가 입력 → 13번으로 바뀜 → 12번 응답(%s): 13번 화면이 덮이지 않고 60초 동안 저장 요청이 없다',
    async (outcome) => {
      installTwoPosts();
      const respond = holdNext({ target: api, method: 'PATCH', path: postPath(POST_ID), outcome });
      const { showPost } = await renderEditor(POST_ID);
      await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
      await sourceInput();
      await saveThenTypeDuringRequest();

      showPost(OTHER_POST_ID);
      await waitFor(() => expect(titleInput()).toHaveValue('다른 글'));
      await waitFor(async () => expect(await sourceInput()).toHaveValue('다른 글 본문'));
      await respond();
      await advance(AFTER_LEAVING_MS);

      expect(titleInput()).toHaveValue('다른 글');
      expect(await sourceInput()).toHaveValue('다른 글 본문');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(writesTo(POST_ID)).toHaveLength(1);
      expect(writesTo(OTHER_POST_ID)).toEqual([]);
    },
  );
});
