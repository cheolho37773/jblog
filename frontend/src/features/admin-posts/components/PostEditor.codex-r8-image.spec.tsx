import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
  errorResponse,
  installHttpMock,
  polyfillDialog,
} from '../../../../test/admin/browser-mocks';
import {
  callsOf,
  CREATED_POST_ID,
  ADMIN_POSTS_PATH,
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
 * M3-12a Codex r8 재현 테스트.
 * 지적 1: 첫 저장 뒤 주소 변경은 window.history.replaceState(null, '', '/admin/posts/<id>')여야 한다. 첫 인자로 현재 history.state를 넘기면
 *   Next 내부 표식(__NA)이 함께 가서 App Router가 경로 동기화(usePathname)를 건너뛴다. (실제 usePathname 동기화는 jsdom에서 볼 수 없다:
 *   next/navigation을 모의하므로 호출 인자로 확인하고, 에디터 유지·새로고침·뒤로가기는 픽스처 E2E가 본다.)
 * 지적 2: 업로드 응답을 붙잡고 Preview로 바꾼 뒤 413·500이면 role="alert" 안내가 보기 모드와 상관없이 보이는 자리(숨겨지는 본문 입력 영역 밖)에 있고 placeholder는 제거된다.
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

const MARK = /!\[업로드 중\.\.\.\]\(uploading-\d+\)/;
const EDIT_PATH = `/admin/posts/${CREATED_POST_ID}`;
const SIZE_MESSAGE = '10MB 이하 이미지만 올릴 수 있습니다.';
const FAILED_MESSAGE = '이미지를 올리지 못했습니다. 다시 시도해 주세요.';

let api: FakePostApi;
let media: FakeMediaApi;
let restoreFormData: () => void;
let replaceState: MockInstance<History['replaceState']>;

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const text = async () => (await sourceInput()).value;
const createCalls = () => callsOf(http, 'POST', ADMIN_POSTS_PATH);

async function openNewEditor() {
  api = new FakePostApi({ post: null });
  installApis(http, api, media);
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  render(wrap(<PostEditor postId="new" />));
  await sourceInput();
}

async function startPasteUpload() {
  fireEvent.change(screen.getByRole('textbox', { name: '제목' }), {
    target: { value: '새 글 제목' },
  });
  fireEvent.change(await sourceInput(), { target: { value: 'body' } });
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

describe('Codex r8 지적 1: 첫 저장 주소 변경이 Next 경로 동기화를 타게 한다', () => {
  it('replaceState 첫 인자는 null이다(history.state의 Next 표식 __NA를 넘기지 않는다). 주소는 편집 주소, router.replace는 없다', async () => {
    // 실제 브라우저처럼 Next가 history.state에 표식을 남겨 둔 상태.
    window.history.replaceState({ __NA: true, tree: [] }, '');
    replaceState.mockClear();
    await openNewEditor();
    fireEvent.change(screen.getByRole('textbox', { name: '제목' }), {
      target: { value: '새 글 제목' },
    });

    await user().click(screen.getByRole('button', { name: '임시저장' }));

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await waitFor(() =>
      expect(replaceState.mock.calls.some((call) => String(call[2]) === EDIT_PATH)).toBe(true),
    );
    const addressCall = replaceState.mock.calls.find((call) => String(call[2]) === EDIT_PATH)!;
    expect(addressCall[0]).toBeNull();
    expect(nav.router.replace).not.toHaveBeenCalled();
  });
});

describe('Codex r8 지적 2: Preview에서도 업로드 실패 안내가 보인다', () => {
  it.each([
    ['413', () => errorResponse(413, 'MEDIA_TOO_LARGE'), SIZE_MESSAGE],
    ['500', () => errorResponse(500, 'INTERNAL_ERROR'), FAILED_MESSAGE],
  ])(
    '업로드를 붙잡고 Preview로 바꾼 뒤 서버 %s: alert 안내가 숨겨지는 영역 밖에 있고 placeholder는 제거된다',
    async (_name, reply, message) => {
      const release = holdNextUpload(media, reply);
      await openNewEditor();
      await startPasteUpload();
      await user().click(screen.getByRole('tab', { name: 'Preview' }));

      release();

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(message);
      // 본문 입력 영역은 Preview에서 `hidden`이다. 안내가 그 안에 있으면 보이지 않는다.
      expect(alert.closest('.hidden')).toBeNull();
      await waitFor(async () => expect(await text()).toBe('body'));
    },
  );

  it('회귀: Edit 모드에서의 실패 안내는 그대로 보인다', async () => {
    const release = holdNextUpload(media, () => errorResponse(500, 'INTERNAL_ERROR'));
    await openNewEditor();
    await startPasteUpload();

    release();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(FAILED_MESSAGE);
    expect(alert.closest('.hidden')).toBeNull();
    await waitFor(async () => expect(await text()).toBe('body'));
  });
});
