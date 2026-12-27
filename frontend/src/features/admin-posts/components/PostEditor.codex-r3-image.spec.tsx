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
  callsOf,
  confirmDialog,
  flush,
  politeText,
  postDraft,
  postPath,
  publishedPost,
  scheduledPost,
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
 * M3-12a Codex r3 재현 테스트.
 * 판정 1: 본문 업로드가 진행 중이면 "발행"·"수정사항 발행"(예약이면 "수정사항 저장(예약 유지)")이 비활성이고 안내
 *   "이미지 업로드가 끝나면 발행할 수 있습니다."(aria-live polite)가 보인다. 끝나면(성공·실패) 다시 활성. 임시저장·작업본 폐기는 막지 않는다.
 * 판정 2: 잠금(여기서는 작업본 폐기 요청 중) 동안 끝난 업로드 결과는 보관했다가 잠금이 풀리면 현재 본문에 표시가 남아 있을 때만 반영한다.
 *   폐기 성공·언마운트 뒤에는 보관 결과를 버린다(경고·오류 없음).
 * 발행은 판정 1로 막히므로 잠금은 작업본 폐기 요청으로 만든다.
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
const WAIT_MESSAGE = '이미지 업로드가 끝나면 발행할 수 있습니다.';
const FAILED_MESSAGE = '이미지를 올리지 못했습니다. 다시 시도해 주세요.';
const MARK = /!\[업로드 중\.\.\.\]\(uploading-\d+\)/;
const DRAFT_BODY = '작업본 앞 뒤';

let api: FakePostApi;
let media: FakeMediaApi;
let restoreFormData: () => void;

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const button = (name: string) => screen.getByRole('button', { name });
const text = async () => (await sourceInput()).value;
const isDisabled = (element: HTMLElement) =>
  (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';

async function openEditor(detail: ConstructorParameters<typeof FakePostApi>[0]) {
  api = new FakePostApi(detail);
  installApis(http, api, media);
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  const view = render(wrap(<PostEditor postId={POST_ID} />));
  // 작업본이 있으면 작업본 본문이 화면에 올라올 때까지 기다린다.
  const expected = detail.draft?.contentMd ?? detail.post!.contentMd;
  await waitFor(async () => expect(await text()).toBe(expected));
  return view;
}

async function pasteImage(name = 'first.png') {
  const end = (await text()).length;
  await selectSource(end, end);
  await pasteFiles([imageFile(name)]);
  await waitFor(async () => expect(await text()).toMatch(MARK));
}

/** 다음 한 번의 METHOD path 응답을 테스트가 풀 때까지 늦춘다. reply가 없으면 가짜 API의 정상 응답. */
function holdNextPost(method: string, path: string, reply?: () => Response) {
  let release: () => void = () => {};
  const gate = new Promise<void>((done) => (release = done));
  api.once(method, path, async (call) => {
    await gate;
    return reply ? reply() : api.handle(call);
  });
  return () => release();
}

/** 작업본 폐기를 눌러 확인하고 DELETE 응답이 붙잡힌(잠긴) 상태로 만든다. */
async function lockByDiscarding(reply?: () => Response) {
  const release = holdNextPost('DELETE', postPath(POST_ID, '/draft'), reply);
  await user().click(button('작업본 폐기'));
  await confirmDialog();
  await waitFor(() => expect(callsOf(http, 'DELETE', postPath(POST_ID, '/draft'))).toHaveLength(1));
  await waitFor(() => expect(politeText()).toContain('작업본 폐기 중…'));
  return release;
}

const revisionDetail = () => ({
  post: publishedPost({ id: POST_ID }),
  draft: postDraft({ contentMd: DRAFT_BODY, baseVersion: 3 }),
});

beforeEach(async () => {
  http.reset();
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

describe('Codex r3 판정 1: 업로드 대기 중 발행 막기', () => {
  it('초안 글: 업로드 중에는 [발행]이 비활성이고 안내가 보이며, 성공으로 끝나면 다시 활성·안내가 사라진다', async () => {
    const release = holdNextUpload(media);
    await openEditor({ post: adminPost({ id: POST_ID, version: 3 }) });
    expect(isDisabled(button('발행'))).toBe(false);
    expect(politeText()).not.toContain(WAIT_MESSAGE);

    await pasteImage();

    await waitFor(() => expect(isDisabled(button('발행'))).toBe(true));
    expect(politeText()).toContain(WAIT_MESSAGE);
    // 임시저장은 막지 않는다.
    expect(isDisabled(button('임시저장'))).toBe(false);

    release();

    await waitFor(() => expect(isDisabled(button('발행'))).toBe(false));
    expect(politeText()).not.toContain(WAIT_MESSAGE);
  });

  it('업로드가 실패로 끝나도 다시 활성이 된다', async () => {
    const release = holdNextUpload(media, () => errorResponse(500, 'INTERNAL_ERROR'));
    await openEditor({ post: adminPost({ id: POST_ID, version: 3 }) });
    await pasteImage();
    await waitFor(() => expect(isDisabled(button('발행'))).toBe(true));

    release();

    await screen.findByRole('alert');
    await waitFor(() => expect(isDisabled(button('발행'))).toBe(false));
    expect(politeText()).not.toContain(WAIT_MESSAGE);
    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED_MESSAGE);
  });

  it('업로드가 두 개면 둘 다 끝나야 다시 활성이 된다', async () => {
    const releaseFirst = holdNextUpload(media);
    const releaseSecond = holdNextUpload(media);
    await openEditor({ post: adminPost({ id: POST_ID, version: 3 }) });
    await pasteImage('a.png');
    await pasteImage('b.png');

    releaseFirst();
    await waitFor(() => expect(media.items.length).toBeGreaterThanOrEqual(1));
    await flush();
    expect(isDisabled(button('발행'))).toBe(true);

    releaseSecond();

    await waitFor(() => expect(isDisabled(button('발행'))).toBe(false));
  });

  it('발행 글의 작업본: [수정사항 발행]이 비활성이고 [작업본 폐기]·[임시저장]은 활성이다', async () => {
    const release = holdNextUpload(media);
    await openEditor(revisionDetail());

    await pasteImage();

    await waitFor(() => expect(isDisabled(button('수정사항 발행'))).toBe(true));
    expect(politeText()).toContain(WAIT_MESSAGE);
    expect(isDisabled(button('작업본 폐기'))).toBe(false);
    expect(isDisabled(button('임시저장'))).toBe(false);

    release();

    await waitFor(() => expect(isDisabled(button('수정사항 발행'))).toBe(false));
    expect(politeText()).not.toContain(WAIT_MESSAGE);
  });

  it('예약 글의 작업본: [수정사항 저장(예약 유지)]도 업로드 중에는 비활성이다', async () => {
    const release = holdNextUpload(media);
    await openEditor({
      post: scheduledPost({ id: POST_ID }),
      draft: postDraft({ contentMd: DRAFT_BODY, baseVersion: 3 }),
    });

    await pasteImage();

    await waitFor(() => expect(isDisabled(button('수정사항 저장(예약 유지)'))).toBe(true));
    expect(politeText()).toContain(WAIT_MESSAGE);

    release();

    await waitFor(() => expect(isDisabled(button('수정사항 저장(예약 유지)'))).toBe(false));
  });
});

describe('Codex r3 판정 2: 잠금 중 끝난 업로드 결과는 보관했다가 풀리면 반영', () => {
  it('업로드 성공 → 폐기 실패로 잠금 해제: placeholder가 ![이름](url)로 치환된다', async () => {
    const releaseUpload = holdNextUpload(media);
    await openEditor(revisionDetail());
    await pasteImage();
    const releaseDiscard = await lockByDiscarding(() => errorResponse(500, 'INTERNAL_ERROR'));

    releaseUpload();
    await waitFor(() => expect(media.items).toHaveLength(1));
    await flush();
    releaseDiscard();

    await waitFor(() => expect(politeText()).not.toContain('작업본 폐기 중…'));
    await waitFor(async () =>
      expect(await text()).toBe(`${DRAFT_BODY}![first.png](${media.items[0]!.url})`),
    );
  });

  it('업로드 실패 → 폐기 실패로 잠금 해제: placeholder가 제거되고 안내가 뜬다', async () => {
    const releaseUpload = holdNextUpload(media, () => errorResponse(500, 'INTERNAL_ERROR'));
    await openEditor(revisionDetail());
    await pasteImage();
    const releaseDiscard = await lockByDiscarding(() => errorResponse(500, 'INTERNAL_ERROR'));

    releaseUpload();
    await flush();
    releaseDiscard();

    await waitFor(() => expect(politeText()).not.toContain('작업본 폐기 중…'));
    await waitFor(async () => expect(await text()).toBe(DRAFT_BODY));
    expect(
      screen
        .getAllByRole('alert')
        .map((node) => node.textContent)
        .join(' '),
    ).toContain(FAILED_MESSAGE);
  });

  it('폐기가 성공하면 보관한 결과는 버린다(새로 불러온 본문은 그대로)', async () => {
    const releaseUpload = holdNextUpload(media);
    const detail = revisionDetail();
    await openEditor(detail);
    await pasteImage();
    const releaseDiscard = await lockByDiscarding();

    releaseUpload();
    await waitFor(() => expect(media.items).toHaveLength(1));
    await flush();
    releaseDiscard();

    await waitFor(async () => expect(await text()).toBe(detail.post.contentMd));
    await flush();
    expect(await text()).toBe(detail.post.contentMd);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('업로드 중에 화면을 떠나면(언마운트) 결과가 도착해도 경고·오류가 없다', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warns = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const releaseUpload = holdNextUpload(media);
    const view = await openEditor({ post: adminPost({ id: POST_ID, version: 3 }) });
    await pasteImage();

    view.unmount();
    releaseUpload();
    await waitFor(() => expect(media.items).toHaveLength(1));
    await flush();

    expect(errors).not.toHaveBeenCalled();
    expect(warns).not.toHaveBeenCalled();
  });

  it('잠금이 없을 때의 치환은 그대로 즉시 반영된다(회귀)', async () => {
    const releaseUpload = holdNextUpload(media);
    await openEditor({ post: adminPost({ id: POST_ID, version: 3 }) });
    await pasteImage();

    releaseUpload();

    await waitFor(() => expect(media.items).toHaveLength(1));
    await waitFor(async () => expect(await text()).toMatch(/!\[first\.png\]\(/));
  });
});
