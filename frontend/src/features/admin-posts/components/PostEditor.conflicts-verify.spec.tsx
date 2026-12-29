import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bodyJsonOf, installHttpMock, polyfillDialog } from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  type AdminPostDetail,
  advance,
  callsOf,
  chooseEditorAction,
  confirmDialog,
  conflictResponse,
  deferred,
  DRAFT_ID,
  FakePostApi,
  flush,
  injectConflict,
  installDesktopMatchMedia,
  NEXT_DRAFT_ID,
  postDraft,
  postPath,
  publishedPost,
  setSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-12b1 ③ 독립 검증 보강: 자동 재시도 없음(남은 경로)·[나중에] 뒤 편집 반영·폐기 성공 시 충돌 정리·세션 끝남(ended) (지시서 동작 규약 1~10, 프론트 §7.3 "충돌 처리").
 * - 충돌 4종(VERSION_CONFLICT·DRAFT_REPLACED·DRAFT_EXISTS·POST_CHANGED) × 저장 경로(PATCH·PUT .../draft):
 *   자동저장을 멈추고, 내 편집을 로컬 백업에 즉시 쓰고, 확인창(제목·설명·변경 비교)을 연다. 사용자 선택 없이는 요청이 다시 나가지 않는다.
 * - [서버 버전 불러오기]·[내 버전 적용](확인 단계, 요청 본문 규약 6)·[나중에]/Esc → [충돌 다시 보기].
 * - 폐기·발행·수정사항 발행 중 충돌, 강제 발행(DRAFT_BASE_OUTDATED → [그래도 발행] force·confirmedPostVersion, 재확인).
 * - 거부: latest 없는 409(문구 안내만), 401(확인창 없음).
 * 충돌 409는 PostConflictErrorDto(`latest` = 서버의 지금 AdminPostDetail)로 주입한다(하네스 conflictResponse·injectConflict).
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
vi.mock('@/lib/markdown-editor/render-preview', () => ({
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
const BACKUP_KEY = `draft:${POST_ID}`;
const LATER_ALERT = '저장 충돌을 해결해야 저장할 수 있습니다.';
const CONFIRM_TITLE = '내 버전으로 덮어쓸까요?';

const MINE_TITLE = '내 제목';
const SERVER_TITLE = '다른 탭 제목';
const MINE_BODY = '## 공통 제목\n\n내 문단';
const SERVER_BODY = '## 공통 제목\n\n다른 탭 문단';

type Code = 'VERSION_CONFLICT' | 'DRAFT_REPLACED' | 'DRAFT_EXISTS' | 'POST_CHANGED';
const COPY: Record<Code, { title: string; description: string }> = {
  VERSION_CONFLICT: {
    title: '다른 곳에서 먼저 저장했습니다',
    description: '이 글이 다른 탭이나 기기에서 저장되었습니다. 어느 내용을 쓸지 고르세요.',
  },
  DRAFT_REPLACED: {
    title: '작업본이 새로 만들어졌습니다',
    description:
      '다른 곳에서 작업본이 폐기되고 새로 만들어졌습니다. 내 편집 내용은 이 브라우저에 보관했습니다.',
  },
  DRAFT_EXISTS: {
    title: '이미 작업본이 있습니다',
    description: '다른 곳에서 이 글의 작업본을 먼저 만들었습니다.',
  },
  POST_CHANGED: {
    title: '공개본이 바뀌었습니다',
    description:
      '편집을 시작한 뒤 공개된 글이 바뀌었습니다. 최신 공개본에 내 변경을 다시 적용할지 고르세요.',
  },
};

let api: FakePostApi;

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const button = (name: string) => screen.getByRole('button', { name });
const nonGetCalls = () => http.calls.filter((call) => call.method !== 'GET');
const dialogNamed = (name: string) => screen.findByRole('dialog', { name });
const compareText = (dialog: HTMLElement) =>
  (within(dialog).getByRole('region', { name: '변경 비교' }).textContent ?? '').replace(
    /\s+/g,
    ' ',
  );
const preText = (dialog: HTMLElement) =>
  within(dialog).getByRole('region', { name: '변경 비교' }).querySelector('pre')?.textContent ?? '';

async function openEditor(expectedTitle: string) {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  const view = render(wrap(<PostEditor postId={POST_ID} />));
  await waitFor(() => expect(titleInput()).toHaveValue(expectedTitle));
  await sourceInput();
  return view;
}

async function typeTitle(text: string) {
  const actor = user();
  await actor.clear(titleInput());
  await actor.type(titleInput(), text);
}

/** 내 편집: 제목·본문을 바꾼다. */
async function editAsMine() {
  await typeTitle(MINE_TITLE);
  await setSource(MINE_BODY);
}

const saveNow = () => user().click(button('임시저장'));

/** 수정사항 발행에 확인창이 있으면 [확인]을 누른다(충돌·강제 발행 확인창과 헷갈리지 않게 [확인] 버튼이 있을 때만). */
async function confirmIfAsked() {
  await flush();
  const dialog = screen.queryByRole('dialog');
  const ok = dialog && within(dialog).queryByRole('button', { name: '확인' });
  if (ok) {
    await user().click(ok);
    await flush();
  }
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

const savePath = (method: 'PATCH' | 'PUT') =>
  method === 'PATCH' ? postPath(POST_ID) : postPath(POST_ID, '/draft');
const draftPath = postPath(POST_ID, '/draft');
const draftPublishPath = postPath(POST_ID, '/draft/publish');
const publishPath = postPath(POST_ID, '/publish');

const serverDraft = (overrides: Parameters<typeof postDraft>[0] = {}) =>
  postDraft({ title: SERVER_TITLE, contentMd: SERVER_BODY, ...overrides });

const REVISION_LATEST: AdminPostDetail = {
  post: publishedPost({ version: 3 }),
  draft: serverDraft({ version: 4 }),
};

async function openRevision() {
  api = new FakePostApi({ post: publishedPost({ version: 3 }), draft: postDraft({ version: 2 }) });
  api.install(http);
  await openEditor('작업본 제목');
}

// ───────────────────────── (a) 자동 재시도 없음: 남은 경로 ─────────────────────────

describe('자동 재시도 없음: 발행 전 저장 단계의 충돌', () => {
  it('초안 발행 전 저장(PATCH)이 VERSION_CONFLICT면 확인창만 열고 발행 요청은 나가지 않으며 다시 저장하지도 않는다', async () => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
    injectConflict(api, {
      method: 'PATCH',
      path: postPath(POST_ID),
      code: 'VERSION_CONFLICT',
      latest: { post: adminPost({ version: 5, title: SERVER_TITLE }), draft: null },
    });
    await openEditor('서버 제목');
    await editAsMine();

    await user().click(button('발행'));
    await confirmDialog();

    await dialogNamed(COPY.VERSION_CONFLICT.title);
    await advance(AUTOSAVE_MS * 3);
    expect(callsOf(http, 'POST', publishPath)).toHaveLength(0);
    expect(nonGetCalls()).toHaveLength(1);
    expect(titleInput()).not.toHaveAttribute('readonly');
  });

  it('수정사항 발행 전 저장(PUT)이 VERSION_CONFLICT면 확인창만 열고 발행 요청은 나가지 않는다', async () => {
    await openRevision();
    injectConflict(api, {
      method: 'PUT',
      path: draftPath,
      code: 'VERSION_CONFLICT',
      latest: REVISION_LATEST,
    });
    await editAsMine();

    await user().click(button('수정사항 발행'));
    await confirmIfAsked();

    await dialogNamed(COPY.VERSION_CONFLICT.title);
    await advance(AUTOSAVE_MS * 3);
    expect(callsOf(http, 'POST', draftPublishPath)).toHaveLength(0);
    expect(nonGetCalls()).toHaveLength(1);
  });
});

describe('자동 재시도 없음: 수정사항 발행·폐기 흐름의 나머지 충돌', () => {
  it('수정사항 발행이 DRAFT_REPLACED면 확인창이 열리고 요청은 한 번뿐이다', async () => {
    await openRevision();
    injectConflict(api, {
      method: 'POST',
      path: draftPublishPath,
      code: 'DRAFT_REPLACED',
      latest: {
        post: publishedPost({ version: 3 }),
        draft: serverDraft({ draftId: NEXT_DRAFT_ID, version: 1 }),
      },
    });

    await user().click(button('수정사항 발행'));
    await confirmIfAsked();

    await dialogNamed(COPY.DRAFT_REPLACED.title);
    await advance(AUTOSAVE_MS * 3);
    expect(callsOf(http, 'POST', draftPublishPath)).toHaveLength(1);
    expect(nonGetCalls()).toHaveLength(1);
  });

  it('수정사항 발행 충돌 뒤 [나중에]·[충돌 다시 보기]·[서버 버전 불러오기]를 눌러도 사용자가 다시 누르기 전에는 발행이 나가지 않는다', async () => {
    await openRevision();
    injectConflict(api, {
      method: 'POST',
      path: draftPublishPath,
      code: 'VERSION_CONFLICT',
      latest: REVISION_LATEST,
    });
    await user().click(button('수정사항 발행'));
    await confirmIfAsked();
    await dialogNamed(COPY.VERSION_CONFLICT.title);

    await user().click(button('나중에'));
    await advance(AUTOSAVE_MS * 2);
    await user().click(button('충돌 다시 보기'));
    await dialogNamed(COPY.VERSION_CONFLICT.title);
    await user().click(button('서버 버전 불러오기'));
    await waitFor(() => expect(titleInput()).toHaveValue(SERVER_TITLE));
    await advance(AUTOSAVE_MS * 3);

    expect(callsOf(http, 'POST', draftPublishPath)).toHaveLength(1);
    expect(nonGetCalls()).toHaveLength(1);
  });

  it('폐기 충돌 뒤 [나중에]·[충돌 다시 보기]를 눌러도 폐기 요청은 다시 나가지 않는다', async () => {
    await openRevision();
    injectConflict(api, {
      method: 'DELETE',
      path: draftPath,
      code: 'VERSION_CONFLICT',
      latest: REVISION_LATEST,
    });
    chooseEditorAction('작업본 폐기');
    await confirmDialog();
    await dialogNamed(COPY.VERSION_CONFLICT.title);

    await user().click(button('나중에'));
    await advance(AUTOSAVE_MS * 2);
    await user().click(button('충돌 다시 보기'));
    await dialogNamed(COPY.VERSION_CONFLICT.title);
    await advance(AUTOSAVE_MS * 2);

    expect(callsOf(http, 'DELETE', draftPath)).toHaveLength(1);
    expect(nonGetCalls()).toHaveLength(1);
  });
});

// ───────────────────────── (b) [나중에] 뒤 계속 편집·폐기 성공 시 충돌 정리 ─────────────────────────

describe('[나중에] 뒤 계속 편집한 내용 (구현 결정 3)', () => {
  const LATER_BODY = '## 공통 제목\n\n나중에 뒤 새로 쓴 문단';

  async function postponedWithMoreEdits() {
    await openRevision();
    injectConflict(api, {
      method: 'PUT',
      path: draftPath,
      code: 'VERSION_CONFLICT',
      latest: REVISION_LATEST,
    });
    await editAsMine();
    await saveNow();
    await dialogNamed(COPY.VERSION_CONFLICT.title);
    await user().click(button('나중에'));
    await screen.findByRole('alert');
    await typeTitle('나중에 뒤 제목');
    await setSource(LATER_BODY);
  }

  it('[충돌 다시 보기]의 변경 비교에 [나중에] 뒤 편집이 반영된다', async () => {
    await postponedWithMoreEdits();

    await user().click(button('충돌 다시 보기'));

    const dialog = await dialogNamed(COPY.VERSION_CONFLICT.title);
    expect(compareText(dialog)).toMatch(/제목:?\s*다른 탭 제목\s*→\s*나중에 뒤 제목/);
    expect(preText(dialog)).toContain('+ 나중에 뒤 새로 쓴 문단');
    expect(preText(dialog)).not.toContain('+ 내 문단');
  });

  it('[충돌 다시 보기] → [내 버전 적용]은 [나중에] 뒤 편집을 저장한다', async () => {
    await postponedWithMoreEdits();
    await user().click(button('충돌 다시 보기'));
    await dialogNamed(COPY.VERSION_CONFLICT.title);

    await user().click(button('내 버전 적용'));
    await user().click(
      within(await dialogNamed(CONFIRM_TITLE)).getByRole('button', { name: '확인' }),
    );

    await waitFor(() => expect(nonGetCalls()).toHaveLength(2));
    expect(bodyJsonOf(nonGetCalls()[1]!)).toMatchObject({
      draftId: DRAFT_ID,
      expectedVersion: 4,
      title: '나중에 뒤 제목',
      contentMd: LATER_BODY,
    });
  });
});

describe('[나중에] 뒤 작업본 폐기가 성공하면 남은 충돌을 정리한다 (구현 결정 6)', () => {
  it('안내·[충돌 다시 보기]가 사라지고 자동저장이 다시 켜진다', async () => {
    await openRevision();
    injectConflict(api, {
      method: 'PUT',
      path: draftPath,
      code: 'VERSION_CONFLICT',
      latest: REVISION_LATEST,
    });
    await editAsMine();
    await saveNow();
    await dialogNamed(COPY.VERSION_CONFLICT.title);
    await user().click(button('나중에'));
    expect(await screen.findByRole('alert')).toHaveTextContent(LATER_ALERT);

    chooseEditorAction('작업본 폐기');
    await confirmDialog();

    await waitFor(() => expect(callsOf(http, 'DELETE', draftPath)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText(LATER_ALERT)).toBeNull());
    expect(screen.queryByRole('button', { name: '충돌 다시 보기' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();

    await user().type(titleInput(), '!');
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(nonGetCalls().length).toBeGreaterThanOrEqual(3));
    expect(nonGetCalls().at(-1)!.method).not.toBe('DELETE');
  });
});

// ───────────────────────── (d) 세션 끝남: 늦은 충돌 응답은 확인창을 열지 않는다 ─────────────────────────

describe('세션이 끝난 뒤 도착한 충돌 응답 (ended 규칙)', () => {
  const noDialogAnywhere = () => document.querySelector('dialog[open]');

  async function pendingConflict(
    request: { method: 'PATCH' | 'PUT' | 'POST' | 'DELETE'; path: string },
    latest: AdminPostDetail,
  ) {
    const gate = deferred();
    api.once(request.method, request.path, () => gate.promise);
    return { reply: () => gate.resolve(conflictResponse('VERSION_CONFLICT', latest)) };
  }

  it('저장 응답이 오기 전에 편집 화면을 닫으면(언마운트) 충돌 확인창이 열리지 않고 백업도 새로 쓰지 않는다', async () => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
    const view = await openEditor('서버 제목');
    const { reply } = await pendingConflict(
      { method: 'PATCH', path: savePath('PATCH') },
      {
        post: adminPost({ version: 5, title: SERVER_TITLE }),
        draft: null,
      },
    );
    await editAsMine();
    await saveNow();
    await waitFor(() => expect(nonGetCalls()).toHaveLength(1));

    view.unmount();
    // 떠날 때 기다리던 debounce 백업을 한 번 쓰는 것은 기존 동작이다. 늦은 충돌 응답이 새로 쓰는지만 본다.
    window.localStorage.clear();
    await act(async () => reply());
    await flush();

    expect(noDialogAnywhere()).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.localStorage.getItem(BACKUP_KEY)).toBeNull();
    expect(nonGetCalls()).toHaveLength(1);
  });

  it('다른 글로 이동(postId 변경)한 뒤 도착한 저장 충돌 응답은 확인창을 열지 않는다', async () => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
    const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
    const view = render(wrap(<PostEditor postId={POST_ID} />));
    await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
    await sourceInput();
    const { reply } = await pendingConflict(
      { method: 'PATCH', path: savePath('PATCH') },
      {
        post: adminPost({ version: 5, title: SERVER_TITLE }),
        draft: null,
      },
    );
    await editAsMine();
    await saveNow();
    await waitFor(() => expect(nonGetCalls()).toHaveLength(1));

    view.rerender(wrap(<PostEditor postId={POST_ID + 1} />));
    await flush();
    await act(async () => reply());
    await flush();

    expect(noDialogAnywhere()).toBeNull();
    expect(screen.queryByRole('button', { name: '충돌 다시 보기' })).toBeNull();
    expect(screen.queryByText(LATER_ALERT)).toBeNull();
  });

  it.each([
    {
      name: '수정사항 발행',
      method: 'POST' as const,
      path: draftPublishPath,
    },
    { name: '작업본 폐기', method: 'DELETE' as const, path: draftPath },
  ])('$name 응답이 오기 전에 언마운트하면 충돌 확인창이 열리지 않는다', async (flow) => {
    await openRevision();
    // openRevision이 렌더 결과를 돌려주지 않아 cleanup으로 마운트된 편집기를 내린다.
    const { reply } = await pendingConflict(flow, REVISION_LATEST);
    if (flow.method === 'DELETE') {
      chooseEditorAction(flow.name);
      await confirmDialog();
    } else {
      await user().click(button(flow.name));
      await confirmIfAsked();
    }
    await waitFor(() => expect(nonGetCalls().length).toBeGreaterThanOrEqual(1));

    const { cleanup } = await import('@testing-library/react');
    cleanup();
    await act(async () => reply());
    await flush();

    expect(noDialogAnywhere()).toBeNull();
    expect(nonGetCalls().filter((call) => call.method === flow.method)).toHaveLength(1);
  });
});
