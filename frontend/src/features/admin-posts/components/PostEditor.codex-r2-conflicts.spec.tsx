import { render, screen, waitFor } from '@testing-library/react';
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
  FakePostApi,
  injectConflict,
  installDesktopMatchMedia,
  postDraft,
  postPath,
  publishedPost,
  setSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';
import { leavePublishFailure } from '../lib/publish-failure-handoff';

/**
 * M3-12b1 Codex r2 재현: 열 때 A → (서버는 B로 바뀜) → 내가 C로 저장 → 충돌 → 편집을 A로 되돌려도
 * 미해결 충돌 중에는 백업을 지우지 않고(A로 갱신) 이탈 경고를 띄우며, 다시 열면 복원 안내로 A를 되살린다 (지시서 규약 2·7, 판정 Codex r2).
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
const BACKUP_KEY = `draft:${POST_ID}`;
const BACKUP_NOTICE = '저장되지 않은 내용이 있습니다';
const BACKUP_DEBOUNCE_MS = 2_000;

const MINE_TITLE = '내 제목 C';
const MINE_BODY = '## 공통 제목\n\n내 문단 C';
const SERVER_TITLE = '다른 탭 제목 B';
const SERVER_BODY = '## 공통 제목\n\n다른 탭 문단 B';

const CONFLICT_TITLE = '다른 곳에서 먼저 저장했습니다';

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const button = (name: string) => screen.getByRole('button', { name });
const dialogNamed = (name: string) => screen.findByRole('dialog', { name });
const saveNow = () => user().click(button('임시저장'));
const storedFields = () => {
  const raw = window.localStorage.getItem(BACKUP_KEY);
  return raw === null ? null : (JSON.parse(raw) as { fields: Record<string, unknown> }).fields;
};

/** 이탈 경고가 발생했는지(브라우저처럼 취소 가능한 beforeunload를 보낸다) */
function leaveWarningFires() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

async function openEditor(expectedTitle: string) {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  const view = render(wrap(<PostEditor postId={POST_ID} />));
  await waitFor(() => expect(titleInput()).toHaveValue(expectedTitle));
  await sourceInput();
  return view;
}

async function editAs(title: string, body: string) {
  const actor = user();
  await actor.clear(titleInput());
  await actor.type(titleInput(), title);
  await setSource(body);
}

const serverDraft = (overrides: Parameters<typeof postDraft>[0] = {}) =>
  postDraft({ title: SERVER_TITLE, contentMd: SERVER_BODY, ...overrides });

interface Path {
  name: string;
  /** 열 때 내용 A (화면에 보이는 제목) */
  titleA: string;
  bodyA: string;
  /** 편집기를 열고 충돌이 날 응답을 준비한 뒤 C로 저장해 확인창이 열릴 때까지 간다. */
  openConflict(): Promise<{ unmount(): void }>;
  /** 서버가 B인 상태로 다시 열 수 있게 가짜 서버를 새로 만든다. */
  installServerB(): void;
}

const draftPath = postPath(POST_ID, '/draft');

const PATHS: Path[] = [
  {
    name: '초안 PATCH VERSION_CONFLICT',
    titleA: '서버 제목',
    bodyA: '## 서버 본문\n\n서버 문단',
    async openConflict() {
      api = new FakePostApi({ post: adminPost({ version: 3 }) });
      api.install(http);
      injectConflict(api, {
        method: 'PATCH',
        path: postPath(POST_ID),
        code: 'VERSION_CONFLICT',
        latest: {
          post: adminPost({ version: 5, title: SERVER_TITLE, contentMd: SERVER_BODY }),
          draft: null,
        },
      });
      const view = await openEditor('서버 제목');
      await editAs(MINE_TITLE, MINE_BODY);
      await saveNow();
      return view;
    },
    installServerB() {
      http.reset();
      api = new FakePostApi({
        post: adminPost({ version: 5, title: SERVER_TITLE, contentMd: SERVER_BODY }),
      });
      api.install(http);
    },
  },
  {
    name: '작업본 PUT VERSION_CONFLICT',
    titleA: '작업본 제목',
    bodyA: '## 작업본 본문',
    async openConflict() {
      api = new FakePostApi({
        post: publishedPost({ version: 3 }),
        draft: postDraft({ version: 2 }),
      });
      api.install(http);
      injectConflict(api, {
        method: 'PUT',
        path: draftPath,
        code: 'VERSION_CONFLICT',
        latest: { post: publishedPost({ version: 3 }), draft: serverDraft({ version: 4 }) },
      });
      const view = await openEditor('작업본 제목');
      await editAs(MINE_TITLE, MINE_BODY);
      await saveNow();
      return view;
    },
    installServerB() {
      http.reset();
      api = new FakePostApi({
        post: publishedPost({ version: 3 }),
        draft: serverDraft({ version: 4 }),
      });
      api.install(http);
    },
  },
];

let api: FakePostApi;

/** noUncheckedIndexedAccess에서 PATHS[n]이 undefined가 될 수 있어, 없으면 바로 실패시키는 접근자 */
function pathAt(index: number): Path {
  const found = PATHS[index];
  if (!found) throw new Error(`PATHS[${index}]가 없다`);
  return found;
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

describe.each(PATHS)('미해결 충돌 중 편집을 A로 되돌리면 ($name)', (path) => {
  /** 충돌 → [나중에] → 편집을 A로 되돌림 → debounce 경과 */
  async function postponeThenRevertToA() {
    const view = await path.openConflict();
    await dialogNamed(CONFLICT_TITLE);
    await user().click(button('나중에'));
    await screen.findByRole('alert');
    await editAs(path.titleA, path.bodyA);
    await advance(BACKUP_DEBOUNCE_MS * 2);
    return view;
  }

  it('백업 debounce 뒤에도 로컬 백업이 지워지지 않고 A로 갱신된다', async () => {
    await postponeThenRevertToA();

    expect(storedFields()).toMatchObject({ title: path.titleA, contentMd: path.bodyA });
  });

  it('이탈 경고(beforeunload)가 발생한다', async () => {
    await postponeThenRevertToA();

    expect(leaveWarningFires()).toBe(true);
  });

  it('언마운트 뒤 다시 열면(서버 B) 복원 안내의 [복원]으로 A를 되살린다', async () => {
    const view = await postponeThenRevertToA();
    view.unmount();
    path.installServerB();

    await openEditor(SERVER_TITLE);
    await screen.findByText(BACKUP_NOTICE);
    await user().click(button('복원'));

    await waitFor(() => expect(titleInput()).toHaveValue(path.titleA));
    expect(await sourceInput()).toHaveValue(path.bodyA);
  });
});

describe('확인창이 열린 채(나중에 누르기 전) 편집을 A로 되돌리면 (초안 PATCH VERSION_CONFLICT)', () => {
  const path = pathAt(0);

  it('백업이 A로 유지되고 이탈 경고가 발생한다', async () => {
    await path.openConflict();
    await dialogNamed(CONFLICT_TITLE);

    await editAs(path.titleA, path.bodyA);
    await advance(BACKUP_DEBOUNCE_MS * 2);

    expect(storedFields()).toMatchObject({ title: path.titleA, contentMd: path.bodyA });
    expect(leaveWarningFires()).toBe(true);
  });
});

describe('회귀: 충돌이 풀린 뒤에는 기존 규칙으로 돌아간다', () => {
  it('서버 버전 불러오기 뒤 서버와 같은 내용이면 백업이 정리되고 이탈 경고가 없다', async () => {
    await pathAt(0).openConflict();
    await dialogNamed(CONFLICT_TITLE);
    await user().click(button('서버 버전 불러오기'));
    await waitFor(() => expect(titleInput()).toHaveValue(SERVER_TITLE));

    await editAs('잠깐 바꿈', '잠깐');
    await editAs(SERVER_TITLE, SERVER_BODY);
    await advance(BACKUP_DEBOUNCE_MS * 2);

    expect(window.localStorage.getItem(BACKUP_KEY)).toBeNull();
    expect(leaveWarningFires()).toBe(false);
  });
});

describe('충돌로 멈춘 다른 경우에도 편집을 이전 스냅샷(A)과 같게 되돌리면 백업이 유지되고 이탈 경고가 발생한다', () => {
  const SAVED_TITLE = '서버 제목';
  const SAVED_BODY = '## 서버 본문\n\n서버 문단';

  async function revertToSaved() {
    await editAs(SAVED_TITLE, SAVED_BODY);
    await advance(BACKUP_DEBOUNCE_MS * 2);
  }

  it('규약 1: latest 없는 409로 멈춘 뒤', async () => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
    api.once('PATCH', postPath(POST_ID), () => errorResponse(409, 'VERSION_CONFLICT'));
    await openEditor(SAVED_TITLE);
    await editAs(MINE_TITLE, MINE_BODY);
    await saveNow();
    expect(await screen.findByRole('alert')).toHaveTextContent(/새로고침/);
    expect(screen.queryByRole('dialog')).toBeNull();

    await revertToSaved();

    expect(storedFields()).toMatchObject({ title: SAVED_TITLE, contentMd: SAVED_BODY });
    expect(leaveWarningFires()).toBe(true);
  });

  it('새 글 화면이 넘긴 409로 멈춘 뒤 (applyHandedOver)', async () => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
    leavePublishFailure(POST_ID, {
      message: '다른 곳에서 먼저 저장했습니다. 새로고침하세요',
      stopped: true,
    });
    await openEditor(SAVED_TITLE);
    await screen.findByRole('alert');
    await editAs(MINE_TITLE, MINE_BODY);

    await revertToSaved();

    expect(storedFields()).toMatchObject({ title: SAVED_TITLE, contentMd: SAVED_BODY });
    expect(leaveWarningFires()).toBe(true);
  });
});
