import { render, screen, waitFor, within } from '@testing-library/react';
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
  adminPost,
  advance,
  callsOf,
  confirmDialog,
  CREATED_POST_ID,
  FakePostApi,
  flush,
  injectConflict,
  installDesktopMatchMedia,
  postPath,
  setSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';
import { takePublishFailure } from '../lib/publish-failure-handoff';

/**
 * M3-12b1 Codex r3 재현: 새 글 화면에서 글 생성 뒤 발행이 VERSION_CONFLICT(+latest)로 실패하면,
 * router.replace로 다시 마운트하지 않고 history.replaceState로 주소만 /admin/posts/<id>로 바꿔
 * 충돌 확인창·내 편집·충돌 상태를 그대로 둔다 (지시서 규약 2 보충, 판정 Codex r3).
 * latest 없는 실패와 발행 성공은 기존대로 router.replace로 이동한다.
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
  pathname: '/admin/posts/new',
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

const AUTOSAVE_MS = 30_000;
const EDIT_ADDRESS = `/admin/posts/${CREATED_POST_ID}`;
const CONFLICT_TITLE = '다른 곳에서 먼저 저장했습니다';
const CONFIRM_TITLE = '내 버전으로 덮어쓸까요?';
const LATER_ALERT = '저장 충돌을 해결해야 저장할 수 있습니다.';
const MINE_TITLE = '새 글 내 제목';
const MINE_BODY = '## 공통 제목\n\n내 문단';
const SERVER_TITLE = '다른 탭 제목';
const SERVER_BODY = '## 공통 제목\n\n다른 탭 문단';
const SERVER_VERSION = 5;

const PUBLISH_PATH = postPath(CREATED_POST_ID, '/publish');

let api: FakePostApi;

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const button = (name: string) => screen.getByRole('button', { name });
const nonGetCalls = () => http.calls.filter((call) => call.method !== 'GET');
const writeNames = () => nonGetCalls().map((call) => `${call.method} ${call.path.split('?')[0]}`);
const serverLatest = () => ({
  post: adminPost({
    id: CREATED_POST_ID,
    version: SERVER_VERSION,
    title: SERVER_TITLE,
    contentMd: SERVER_BODY,
  }),
  draft: null,
});

async function openNewEditor() {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  const view = render(wrap(<PostEditor postId="new" />));
  await waitFor(() => expect(titleInput()).toHaveValue(''));
  await sourceInput();
  return view;
}

/** 제목·본문을 쓰고 [발행] → 확인까지 누른다. */
async function publishNewPost() {
  await user().type(titleInput(), MINE_TITLE);
  await setSource(MINE_BODY);
  await user().click(button('발행'));
  await confirmDialog();
}

let replaceState: MockInstance<History['replaceState']>;

beforeEach(() => {
  http.reset();
  window.localStorage.clear();
  nav.router.replace.mockClear();
  nav.pathname = '/admin/posts/new';
  polyfillDialog();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  preview.renderPreview.mockImplementation(async () => ({ ok: true, node: null }));
  replaceState = vi.spyOn(window.history, 'replaceState');
  api = new FakePostApi({ post: null });
  api.install(http);
});

afterEach(() => {
  replaceState.mockRestore();
  vi.useRealTimers();
  takePublishFailure(CREATED_POST_ID);
});

const replacedAddresses = () => replaceState.mock.calls.map((call) => String(call[2]));

describe('새 글 발행이 VERSION_CONFLICT(+latest)로 실패하면', () => {
  async function conflictAfterCreate() {
    injectConflict(api, {
      method: 'POST',
      path: PUBLISH_PATH,
      code: 'VERSION_CONFLICT',
      latest: serverLatest(),
    });
    const view = await openNewEditor();
    const titleBefore = titleInput();
    await publishNewPost();
    await screen.findByRole('dialog', { name: CONFLICT_TITLE });
    await flush();
    return { view, titleBefore };
  }

  it('router.replace 없이 history.replaceState로 주소만 /admin/posts/<id>로 바꾸고, 충돌 확인창이 그대로 열려 있으며 에디터를 다시 마운트하지 않는다', async () => {
    const { titleBefore } = await conflictAfterCreate();

    await waitFor(() => expect(replacedAddresses()).toContain(EDIT_ADDRESS));
    expect(nav.router.replace).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: CONFLICT_TITLE })).toHaveAttribute('open');
    expect(titleInput()).toBe(titleBefore);
    expect(titleInput()).toHaveValue(MINE_TITLE);
    expect(await sourceInput()).toHaveValue(MINE_BODY);
  });

  it('실패 안내를 편집 화면으로 넘기지 않는다(takePublishFailure가 비어 있다)', async () => {
    await conflictAfterCreate();
    await waitFor(() => expect(replacedAddresses()).toContain(EDIT_ADDRESS));

    expect(takePublishFailure(CREATED_POST_ID)).toBeUndefined();
  });

  it('자동 재시도가 없다: 생성 1번·발행 1번만 나가고 시간이 지나도 늘지 않는다', async () => {
    await conflictAfterCreate();

    await advance(AUTOSAVE_MS * 3);

    expect(writeNames()).toEqual(['POST /api/admin/posts', `POST ${PUBLISH_PATH}`]);
  });

  it('[서버 버전 불러오기]: 서버 내용으로 다시 시작하고 추가 요청 없이 확인창이 닫힌다', async () => {
    await conflictAfterCreate();

    await user().click(button('서버 버전 불러오기'));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(titleInput()).toHaveValue(SERVER_TITLE);
    expect(await sourceInput()).toHaveValue(SERVER_BODY);
    expect(writeNames()).toHaveLength(2);
    expect(nav.router.replace).not.toHaveBeenCalled();
  });

  it('[내 버전 적용]: 확인 뒤 PATCH(최신 version, 내 제목·본문)로 저장되고 성공한다', async () => {
    await conflictAfterCreate();

    await user().click(button('내 버전 적용'));
    const confirm = await screen.findByRole('dialog', { name: CONFIRM_TITLE });
    await user().click(within(confirm).getByRole('button', { name: '확인' }));

    await waitFor(() => expect(callsOf(http, 'PATCH', postPath(CREATED_POST_ID))).toHaveLength(1));
    const body = bodyJsonOf(callsOf(http, 'PATCH', postPath(CREATED_POST_ID))[0]!);
    expect(body).toMatchObject({
      expectedVersion: SERVER_VERSION,
      title: MINE_TITLE,
      contentMd: MINE_BODY,
    });
    await flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(titleInput()).toHaveValue(MINE_TITLE);
    expect(nav.router.replace).not.toHaveBeenCalled();
  });

  it('[나중에] → 안내와 [충돌 다시 보기], 누르면 같은 확인창이 다시 열리고 그동안 저장 요청이 없다', async () => {
    await conflictAfterCreate();

    await user().click(button('나중에'));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByRole('alert')).toHaveTextContent(LATER_ALERT);
    await advance(AUTOSAVE_MS * 3);
    expect(writeNames()).toHaveLength(2);

    await user().click(button('충돌 다시 보기'));

    expect(await screen.findByRole('dialog', { name: CONFLICT_TITLE })).toHaveAttribute('open');
    expect(writeNames()).toHaveLength(2);
    expect(nav.router.replace).not.toHaveBeenCalled();
  });
});

describe('회귀: latest 없는 실패·발행 성공은 기존대로 router.replace로 이동한다', () => {
  it('새 글 발행이 성공하면 편집 주소로 router.replace 한다', async () => {
    await openNewEditor();
    await publishNewPost();

    await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith(EDIT_ADDRESS));
    expect(takePublishFailure(CREATED_POST_ID)).toBeUndefined();
  });

  it('새 글 발행이 500이면 실패 안내를 넘기고(stopped 아님) 편집 주소로 router.replace 한다', async () => {
    api.once('POST', PUBLISH_PATH, () => errorResponse(500, 'INTERNAL_SERVER_ERROR'));
    await openNewEditor();
    await publishNewPost();

    await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith(EDIT_ADDRESS));
    expect(screen.queryByRole('dialog')).toBeNull();
    const notice = takePublishFailure(CREATED_POST_ID);
    expect(notice).toBeDefined();
    expect(notice?.stopped).toBe(false);
  });

  it('새 글 발행이 latest 없는 409이면 stopped 안내를 넘기고 편집 주소로 router.replace 한다', async () => {
    api.once('POST', PUBLISH_PATH, () => errorResponse(409, 'VERSION_CONFLICT'));
    await openNewEditor();
    await publishNewPost();

    await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith(EDIT_ADDRESS));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(takePublishFailure(CREATED_POST_ID)?.stopped).toBe(true);
    expect(replacedAddresses()).not.toContain(EDIT_ADDRESS);
  });
});
