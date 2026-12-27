import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bodyJsonOf, installHttpMock, polyfillDialog } from '../../../../test/admin/browser-mocks';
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
 * M3-11 ① 선작성: 에디터 로컬 백업 (지시서 동작 규약 6, 프론트 §7.3).
 * - 입력 후 2초 debounce로 localStorage `draft:<id>`(새 글 `draft:new`)에 `{ savedAt, fields }`.
 * - 새 글이 생성되면 `draft:new`는 남지 않는다(`draft:<id>`로 옮긴 뒤 같은 내용이면 지운다).
 * - 서버 저장이 성공하면 그 시점 내용과 같은 백업은 지운다.
 * - 열 때 서버 내용과 다른 백업이 있으면 "저장되지 않은 내용이 있습니다" + [복원]·[버리기].
 * - localStorage가 던져도 에디터는 동작한다. 토큰·쿠키는 넣지 않는다.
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

// 미리보기 컨테이너(Prose)가 next/font를 부른다. Vitest에서는 Next 컴파일러가 없어 모의한다.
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
const BACKUP_DEBOUNCE_MS = 2_000;
const KEY = `draft:${POST_ID}`;
const NEW_KEY = 'draft:new';
const BACKUP_NOTICE = '저장되지 않은 내용이 있습니다';
// 쿠키 이름은 실제와 같지만 값은 더미다. 백업에 섞이면 안 된다.
const DUMMY_COOKIE_VALUE = 'dummy-cookie-value-not-a-token';

let api: FakePostApi;

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

async function openEditor(postId: number | 'new', expectedTitle: string) {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  const view = render(wrap(<PostEditor postId={postId} />));
  await waitFor(() => expect(titleInput()).toHaveValue(expectedTitle));
  await sourceInput();
  return view;
}

/** 서버 글(adminPost())을 편집 필드로 바꾼 값. 백업이 서버와 같은지 다른지 만들 때 쓴다. */
const serverFields = () => ({
  title: '서버 제목',
  slug: 'editor-post',
  contentMd: '## 서버 본문\n\n서버 문단',
  excerpt: '서버 요약',
  coverImageUrl: '/uploads/server-cover.webp',
  categoryId: 1,
  tags: ['NestJS'],
  seoTitle: '',
  seoDescription: '',
  isFeatured: false,
});

const storeBackup = (key: string, fields: object) =>
  window.localStorage.setItem(key, JSON.stringify({ savedAt: '2026-12-03T00:50:00.000Z', fields }));

const readStored = (key: string) => {
  const raw = window.localStorage.getItem(key);
  return raw === null
    ? null
    : (JSON.parse(raw) as { savedAt: unknown; fields: Record<string, unknown> });
};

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

describe('입력 → 2초 뒤 백업', () => {
  it('draft: 2초가 되기 전에는 쓰지 않고, 2초 뒤 draft:<id>에 { savedAt, fields }를 쓴다', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');

    await setSource('백업될 본문');
    await advance(BACKUP_DEBOUNCE_MS - 300);
    expect(window.localStorage.getItem(KEY)).toBeNull();

    await advance(500);
    const stored = readStored(KEY);
    expect(stored).not.toBeNull();
    expect(Object.keys(stored!).sort()).toEqual(['fields', 'savedAt']);
    expect(stored!.fields).toMatchObject({ contentMd: '백업될 본문', title: '서버 제목' });
  });

  it('new: draft:new 에 쓴다', async () => {
    nav.pathname = '/admin/posts/new';
    api = new FakePostApi({ post: null });
    api.install(http);
    await openEditor('new', '');

    await setSource('새 글 백업');
    await advance(BACKUP_DEBOUNCE_MS + 300);

    expect(readStored(NEW_KEY)?.fields).toMatchObject({ contentMd: '새 글 백업' });
    nav.pathname = '/admin/posts/12';
  });

  it('백업에는 쿠키 값이 들어가지 않는다', async () => {
    document.cookie = `jb_at=${DUMMY_COOKIE_VALUE}; path=/`;
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');

    await setSource('쿠키 확인');
    await advance(BACKUP_DEBOUNCE_MS + 300);

    expect(window.localStorage.getItem(KEY)).not.toBeNull();
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(DUMMY_COOKIE_VALUE);
    document.cookie = 'jb_at=; path=/; max-age=0';
  });
});

describe('서버 저장과 백업 정리', () => {
  it('서버 저장이 성공하면 그 내용과 같은 백업을 지운다', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');
    await setSource('저장할 본문');
    await advance(BACKUP_DEBOUNCE_MS + 300);
    expect(window.localStorage.getItem(KEY)).not.toBeNull();

    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1));
    await flush();

    await waitFor(() => expect(window.localStorage.getItem(KEY)).toBeNull());
  });

  it('새 글이 생성되면 draft:new 는 남지 않는다', async () => {
    nav.pathname = '/admin/posts/new';
    api = new FakePostApi({ post: null });
    api.install(http);
    await openEditor('new', '');
    await user().type(titleInput(), '생성될 글');
    await advance(BACKUP_DEBOUNCE_MS + 300);
    expect(window.localStorage.getItem(NEW_KEY)).not.toBeNull();

    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(callsOf(http, 'POST', '/api/admin/posts')).toHaveLength(1));
    await flush();

    await waitFor(() => expect(window.localStorage.getItem(NEW_KEY)).toBeNull());
    const moved = readStored(`draft:${CREATED_POST_ID}`);
    if (moved) expect(moved.fields).toMatchObject({ title: '생성될 글' });
    nav.pathname = '/admin/posts/12';
  });
});

describe('열 때 백업 복원·버리기', () => {
  it('서버와 다른 백업이 있으면 안내와 [복원]·[버리기]를 보인다', async () => {
    storeBackup(KEY, { ...serverFields(), title: '백업 제목' });
    api = new FakePostApi({ post: adminPost() });
    api.install(http);

    await openEditor(POST_ID, '서버 제목');

    expect(await screen.findByText(BACKUP_NOTICE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '복원' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '버리기' })).toBeInTheDocument();
  });

  it('[복원] → 백업 내용으로 바뀌고, 서버에 저장되지 않은 변경이라 자동저장으로 PATCH 한다', async () => {
    storeBackup(KEY, { ...serverFields(), title: '백업 제목', contentMd: '백업 본문' });
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');

    await user().click(await screen.findByRole('button', { name: '복원' }));

    await waitFor(() => expect(titleInput()).toHaveValue('백업 제목'));
    expect(await sourceInput()).toHaveValue('백업 본문');
    expect(screen.queryByText(BACKUP_NOTICE)).toBeNull();
    await advance(30_500);
    await waitFor(() => expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1));
    expect(bodyJsonOf(callsOf(http, 'PATCH', postPath(POST_ID))[0]!)).toEqual({
      title: '백업 제목',
      contentMd: '백업 본문',
      expectedVersion: 3,
    });
  });

  it('[버리기] → 서버 내용을 그대로 두고 백업을 지운다', async () => {
    storeBackup(KEY, { ...serverFields(), title: '버릴 제목' });
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');

    await user().click(await screen.findByRole('button', { name: '버리기' }));

    expect(titleInput()).toHaveValue('서버 제목');
    expect(screen.queryByText(BACKUP_NOTICE)).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull();
    await advance(30_500);
    expect(callsOf(http, 'PATCH', postPath(POST_ID))).toEqual([]);
  });

  it('백업이 서버 내용과 같으면 안내하지 않는다', async () => {
    storeBackup(KEY, serverFields());
    api = new FakePostApi({ post: adminPost() });
    api.install(http);

    await openEditor(POST_ID, '서버 제목');
    await flush();

    expect(screen.queryByText(BACKUP_NOTICE)).toBeNull();
  });

  it('new: draft:new 백업이 있으면 안내한다', async () => {
    nav.pathname = '/admin/posts/new';
    storeBackup(NEW_KEY, { ...serverFields(), title: '쓰다 만 새 글' });
    api = new FakePostApi({ post: null });
    api.install(http);

    await openEditor('new', '');

    expect(await screen.findByText(BACKUP_NOTICE)).toBeInTheDocument();
    await user().click(screen.getByRole('button', { name: '복원' }));
    await waitFor(() => expect(titleInput()).toHaveValue('쓰다 만 새 글'));
    nav.pathname = '/admin/posts/12';
  });

  it('깨진 백업(JSON 아님)은 무시한다', async () => {
    window.localStorage.setItem(KEY, '{broken');
    api = new FakePostApi({ post: adminPost() });
    api.install(http);

    await openEditor(POST_ID, '서버 제목');
    await flush();

    expect(screen.queryByText(BACKUP_NOTICE)).toBeNull();
  });
});

describe('localStorage를 쓸 수 없을 때', () => {
  it('getItem·setItem·removeItem이 던져도 편집·저장이 된다', async () => {
    const quota = () => {
      throw new DOMException('quota', 'QuotaExceededError');
    };
    const spies = [
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(quota),
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(quota),
      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(quota),
    ];
    api = new FakePostApi({ post: adminPost() });
    api.install(http);

    try {
      await openEditor(POST_ID, '서버 제목');
      await setSource('저장소 없이 편집');
      await advance(BACKUP_DEBOUNCE_MS + 300);
      await user().click(screen.getByRole('button', { name: '임시저장' }));

      await waitFor(() => expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1));
      expect(screen.queryByRole('alert')).toBeNull();
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});
