import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installHttpMock,
  polyfillDialog,
} from '../../../../test/admin/browser-mocks';
import {
  advance,
  callsOf,
  confirmDialog,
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
 * M3-11 Codex r5 회귀 테스트 (docs/reviews/M3-11/r5.codex.md 지적 1, 지시서 오케스트레이터 판정 15).
 * /admin/posts/new의 [발행]에서 생성(POST)은 성공하고 발행(POST .../publish)이 실패하면:
 * - 편집 주소 /admin/posts/{id}로 이동하는 것은 그대로다.
 * - 실패 안내(role="alert")와 409의 자동저장 중단 상태를 새 화면에 넘긴다(같은 탭 메모리, 한 번 읽고 지움).
 * - URL·localStorage에는 넣지 않는다. 발행 성공 경로는 지금과 같다.
 * 라우트 전환은 router.replace를 따라 새 글 화면을 내리고 편집 화면(PostEditorLoader postId={id})을 새로 그려 흉내 낸다.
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
  usePathname: () => '/admin/posts/new',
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

type LoaderComponent = ComponentType<{ postId: number | 'new' }>;

async function loadLoader(): Promise<LoaderComponent> {
  const loaded = (await import('./PostEditorLoader')) as { PostEditorLoader: LoaderComponent };
  return loaded.PostEditorLoader;
}

const NEW_TITLE = '발행 실패할 새 글';
const EDIT_PATH = `/admin/posts/${CREATED_POST_ID}`;
const AUTOSAVE_MS = 30_000;

let api: FakePostApi;

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const button = (name: string) => screen.getByRole('button', { name });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const patchesToCreated = () => callsOf(http, 'PATCH', postPath(CREATED_POST_ID));
const publishCalls = () => callsOf(http, 'POST', postPath(CREATED_POST_ID, '/publish'));

async function mountLoader(postId: number | 'new') {
  const [PostEditorLoader, wrap] = await Promise.all([loadLoader(), createQueryWrapper()]);
  return render(wrap(<PostEditorLoader postId={postId} />) as ReactNode);
}

/** 편집 화면을 새로 그리고 글을 다 불러올 때까지 기다린다(실제 라우트 전환 뒤 새 페이지 마운트). */
async function mountEditPage() {
  const view = await mountLoader(CREATED_POST_ID);
  await waitFor(() => expect(titleInput()).toHaveValue(NEW_TITLE));
  await sourceInput();
  await flush();
  return view;
}

/** 새 글 화면에서 제목·본문을 쓰고 [발행] → 확인. 편집 주소로 replace 될 때까지 기다린 뒤 새 글 화면을 내린다. */
async function publishFromNewThenFollowRoute() {
  const newPage = await mountLoader('new');
  await sourceInput();
  await user().type(titleInput(), NEW_TITLE);
  await setSource('새 글 본문');
  await user().click(button('발행'));
  await confirmDialog();
  await waitFor(() => expect(publishCalls()).toHaveLength(1));
  await waitFor(() => expect(nav.router.replace).toHaveBeenCalled());
  newPage.unmount();
  return mountEditPage();
}

/** 저장소 전체(localStorage·sessionStorage)를 글자로. 오류 정보가 남지 않았는지 본다. */
function storedText(): string {
  const dump = (store: Storage) =>
    Object.fromEntries(
      Array.from({ length: store.length }, (_, i) => store.key(i)!).map((key) => [
        key,
        store.getItem(key),
      ]),
    );
  return JSON.stringify({ local: dump(window.localStorage), session: dump(window.sessionStorage) });
}

beforeEach(() => {
  http.reset();
  window.localStorage.clear();
  window.sessionStorage.clear();
  polyfillDialog();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  nav.router.replace.mockReset();
  nav.router.push.mockReset();
  preview.renderPreview.mockReset();
  preview.renderPreview.mockImplementation(async () => ({ ok: true, node: null }));
  api = new FakePostApi({ post: null });
  api.install(http);
});

afterEach(() => {
  vi.useRealTimers();
});

const FAILURES = [
  { status: 400, code: 'VALIDATION_FAILED', message: /입력 내용/ },
  { status: 409, code: 'VERSION_CONFLICT', message: /다른 곳에서/ },
  { status: 500, code: 'INTERNAL_ERROR', message: /서버 오류/ },
] as const;

describe('판정 15: 새 글 발행 실패 안내를 편집 화면으로 넘긴다', () => {
  it.each(FAILURES)(
    '생성 201 → 발행 $status: 편집 주소로 이동하고, 새로 그린 편집 화면에 실패 안내가 보인다',
    async ({ status, code, message }) => {
      api.once('POST', postPath(CREATED_POST_ID, '/publish'), () => errorResponse(status, code));

      await publishFromNewThenFollowRoute();

      expect(nav.router.replace).toHaveBeenCalledWith(EDIT_PATH);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(message);
    },
  );

  it('발행 409 → 편집 화면에서도 자동저장이 멈춘다(입력 뒤 30초가 지나도 저장 요청 없음)', async () => {
    api.once('POST', postPath(CREATED_POST_ID, '/publish'), () =>
      errorResponse(409, 'VERSION_CONFLICT'),
    );
    await publishFromNewThenFollowRoute();
    await screen.findByRole('alert');

    await setSource('충돌 뒤 편집 화면에서 입력');
    await advance(AUTOSAVE_MS * 3);

    expect(patchesToCreated()).toEqual([]);
  });

  it.each([
    [400, 'VALIDATION_FAILED'],
    [500, 'INTERNAL_ERROR'],
  ] as const)(
    '발행 %i → 편집 화면에서 다음 입력 30초 뒤에 저장한다(자동저장은 멈추지 않음)',
    async (status, code) => {
      api.once('POST', postPath(CREATED_POST_ID, '/publish'), () => errorResponse(status, code));
      await publishFromNewThenFollowRoute();
      await screen.findByRole('alert');

      await setSource('실패 뒤 편집 화면에서 입력');
      await advance(AUTOSAVE_MS - 500);
      expect(patchesToCreated()).toEqual([]);
      await advance(1_000);
      await waitFor(() => expect(patchesToCreated()).toHaveLength(1));
    },
  );

  it('넘긴 안내는 한 번만 쓰인다: 같은 글 편집 화면을 다시 그리면 안내가 없고 자동저장도 동작한다', async () => {
    api.once('POST', postPath(CREATED_POST_ID, '/publish'), () =>
      errorResponse(409, 'VERSION_CONFLICT'),
    );
    const firstEdit = await publishFromNewThenFollowRoute();
    await screen.findByRole('alert');
    firstEdit.unmount();

    await mountEditPage();

    expect(screen.queryByRole('alert')).toBeNull();
    await setSource('다시 연 편집 화면에서 입력');
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(patchesToCreated()).toHaveLength(1));
  });

  it('오류 정보는 URL·브라우저 저장소에 남지 않는다', async () => {
    api.once('POST', postPath(CREATED_POST_ID, '/publish'), () =>
      errorResponse(409, 'VERSION_CONFLICT'),
    );
    await publishFromNewThenFollowRoute();
    const alertText = (await screen.findByRole('alert')).textContent ?? '';

    const navigated = [...nav.router.replace.mock.calls, ...nav.router.push.mock.calls].map(
      ([href]) => String(href),
    );
    expect(navigated).toEqual([EDIT_PATH]);
    const stored = storedText();
    expect(stored).not.toContain('VERSION_CONFLICT');
    expect(stored).not.toContain(alertText);
  });
});

describe('판정 15 회귀: 발행 성공 경로는 그대로다', () => {
  it('생성 201 → 발행 200: 편집 주소로 한 번 이동하고, 편집 화면에 알림이 없으며 발행 글로 열린다', async () => {
    await publishFromNewThenFollowRoute();

    expect(nav.router.replace).toHaveBeenCalledTimes(1);
    expect(nav.router.replace).toHaveBeenCalledWith(EDIT_PATH);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button('수정사항 발행')).toBeInTheDocument();
  });
});
