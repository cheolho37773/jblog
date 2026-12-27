import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installHttpMock, polyfillDialog } from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  advance,
  FakePostApi,
  flush,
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

/**
 * M3-12b1 Codex r1 재현: 충돌 → [나중에] → 추가 편집 → 백업 debounce(2초) 전에 [충돌 다시 보기] → [서버 버전 불러오기]를 해도
 * 추가 편집까지 포함한 내 내용이 로컬 백업에 남고 [복원]으로 돌아와야 한다 (지시서 동작 규약 2·5).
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
/** 마지막 입력 뒤 백업 debounce가 끝나기 전 */
const BEFORE_DEBOUNCE_MS = 500;

const MINE_TITLE = '내 제목';
const MINE_BODY = '## 공통 제목\n\n내 문단';
const LATER_TITLE = '나중에 뒤 제목';
const LATER_BODY = '## 공통 제목\n\n나중에 뒤 새로 쓴 문단';
const SERVER_TITLE = '다른 탭 제목';
const SERVER_BODY = '## 공통 제목\n\n다른 탭 문단';

const CONFLICT_TITLE = '다른 곳에서 먼저 저장했습니다';
const POST_CHANGED_TITLE = '공개본이 바뀌었습니다';

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const button = (name: string) => screen.getByRole('button', { name });
const dialogNamed = (name: string) => screen.findByRole('dialog', { name });
const saveNow = () => user().click(button('임시저장'));
const storedFields = () => {
  const raw = window.localStorage.getItem(BACKUP_KEY);
  return raw === null ? null : (JSON.parse(raw) as { fields: Record<string, unknown> }).fields;
};

async function openEditor(expectedTitle: string) {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  render(wrap(<PostEditor postId={POST_ID} />));
  await waitFor(() => expect(titleInput()).toHaveValue(expectedTitle));
  await sourceInput();
}

async function typeTitle(text: string) {
  const actor = user();
  await actor.clear(titleInput());
  await actor.type(titleInput(), text);
}

async function editAs(title: string, body: string) {
  await typeTitle(title);
  await setSource(body);
}

const serverDraft = (overrides: Parameters<typeof postDraft>[0] = {}) =>
  postDraft({ title: SERVER_TITLE, contentMd: SERVER_BODY, ...overrides });

interface Path {
  name: string;
  conflictTitle: string;
  /** 편집기를 열고 충돌이 날 응답을 준비한 뒤 충돌 확인창이 열릴 때까지 간다. */
  openConflict(): Promise<void>;
}

const draftPath = postPath(POST_ID, '/draft');

const PATHS: Path[] = [
  {
    name: '초안 PATCH VERSION_CONFLICT',
    conflictTitle: CONFLICT_TITLE,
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
      await openEditor('서버 제목');
      await editAs(MINE_TITLE, MINE_BODY);
      await saveNow();
    },
  },
  {
    name: '작업본 PUT VERSION_CONFLICT',
    conflictTitle: CONFLICT_TITLE,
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
      await openEditor('작업본 제목');
      await editAs(MINE_TITLE, MINE_BODY);
      await saveNow();
    },
  },
  {
    name: '작업본 최초 생성 PUT POST_CHANGED',
    conflictTitle: POST_CHANGED_TITLE,
    async openConflict() {
      api = new FakePostApi({ post: publishedPost({ version: 3 }) });
      api.install(http);
      injectConflict(api, {
        method: 'PUT',
        path: draftPath,
        code: 'POST_CHANGED',
        latest: {
          post: publishedPost({ version: 5, title: SERVER_TITLE, contentMd: SERVER_BODY }),
          draft: null,
        },
      });
      await openEditor('서버 제목');
      await editAs(MINE_TITLE, MINE_BODY);
      await saveNow();
    },
  },
  {
    name: '수정사항 발행 중 VERSION_CONFLICT',
    conflictTitle: CONFLICT_TITLE,
    async openConflict() {
      api = new FakePostApi({
        post: publishedPost({ version: 3 }),
        draft: postDraft({ version: 2 }),
      });
      api.install(http);
      injectConflict(api, {
        method: 'POST',
        path: postPath(POST_ID, '/draft/publish'),
        code: 'VERSION_CONFLICT',
        latest: { post: publishedPost({ version: 3 }), draft: serverDraft({ version: 4 }) },
      });
      await openEditor('작업본 제목');
      await user().click(button('수정사항 발행'));
      await flush();
      const dialog = screen.queryByRole('dialog');
      const ok = dialog && within(dialog).queryByRole('button', { name: '확인' });
      if (ok) await user().click(ok);
    },
  },
];

let api: FakePostApi;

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

/** [나중에] → 추가 편집 → debounce 전에 [충돌 다시 보기] → [서버 버전 불러오기] */
async function postponeEditThenLoadServer(path: Path) {
  await path.openConflict();
  await dialogNamed(path.conflictTitle);
  await user().click(button('나중에'));
  await screen.findByRole('alert');
  await editAs(LATER_TITLE, LATER_BODY);
  await advance(BEFORE_DEBOUNCE_MS);
  expect(BEFORE_DEBOUNCE_MS).toBeLessThan(BACKUP_DEBOUNCE_MS);
  await user().click(button('충돌 다시 보기'));
  await dialogNamed(path.conflictTitle);
  await user().click(button('서버 버전 불러오기'));
  await waitFor(() => expect(titleInput()).toHaveValue(SERVER_TITLE));
}

describe.each(PATHS)('[나중에] 뒤 추가 편집을 백업 전에 서버 버전으로 바꿔도 ($name)', (path) => {
  it('로컬 백업에 추가 편집까지 포함한 내 내용이 남는다', async () => {
    await postponeEditThenLoadServer(path);

    expect(storedFields()).toMatchObject({ title: LATER_TITLE, contentMd: LATER_BODY });
  });

  it('복원 안내의 [복원]으로 추가 편집까지 돌아온다', async () => {
    await postponeEditThenLoadServer(path);
    await screen.findByText(BACKUP_NOTICE);

    await user().click(button('복원'));

    await waitFor(() => expect(titleInput()).toHaveValue(LATER_TITLE));
    expect(await sourceInput()).toHaveValue(LATER_BODY);
  });

  it('debounce가 지나도 서버 화면이 백업을 지우거나 덮어쓰지 않는다', async () => {
    await postponeEditThenLoadServer(path);

    await advance(BACKUP_DEBOUNCE_MS * 2);

    expect(storedFields()).toMatchObject({ title: LATER_TITLE, contentMd: LATER_BODY });
  });
});

describe('회귀: 서버 내용과 같은 백업은 서버 버전 불러오기 뒤 지워진다', () => {
  it('내 편집이 서버 내용과 같으면 백업도 복원 안내도 남지 않는다', async () => {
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
    await openEditor('작업본 제목');
    await editAs(SERVER_TITLE, SERVER_BODY);
    await saveNow();
    await dialogNamed(CONFLICT_TITLE);

    await user().click(button('서버 버전 불러오기'));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(titleInput()).toHaveValue(SERVER_TITLE);
    expect(window.localStorage.getItem(BACKUP_KEY)).toBeNull();
    expect(screen.queryByText(BACKUP_NOTICE)).toBeNull();
  });
});
