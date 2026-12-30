import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installHttpMock,
  polyfillDialog,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  advance,
  callsOf,
  chooseEditorAction,
  confirmDialog,
  FakePostApi,
  flush,
  installDesktopMatchMedia,
  openSeoFields,
  politeText,
  postDraft,
  postPath,
  publishedPost,
  saveCalls,
  setSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';
import { fieldsFromDetail, type AdminPostDetail } from '../lib/editor-fields';

/**
 * M3-11 Codex r1 회귀 테스트 (docs/reviews/M3-11/r1.codex.md, 지시서 오케스트레이터 판정 8·9).
 * 판정 8 — 발행·수정사항 발행·작업본 폐기 요청 중 편집 잠금:
 *   제목·본문·PublishPanel 입력·툴바를 비활성(읽기 전용)으로, 저장·발행 단축키도 동작하지 않는다.
 *   상태 문구 "발행 중…"·"작업본 폐기 중…". 성공·실패 뒤 잠금을 푼다.
 *   응답으로 다시 시작할 때 로컬 백업은 응답 내용과 같을 때만 지우고, 다르면 남겨 [복원] 안내를 다시 띄운다.
 * 판정 9 — 저장을 시작할 때(수동·단축키·자동) 예약된 자동저장 타이머를 취소하고, 실패하면 새로 예약하지 않는다.
 *   새 변경이 생길 때만 30초 타이머를 다시 예약한다.
 * 본문 입력은 <textarea> 모의(readOnly면 변경을 알리지 않음 — 읽기 전용 CodeMirror와 같다)로 본다.
 * 서식 단축키(Cmd/Ctrl+B 등)는 CodeMirror keymap이라 픽스처 E2E(admin-posts-verify.spec.ts)에서 본다.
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
const BACKUP_KEY = `draft:${POST_ID}`;
const PUBLISHING_TEXT = '발행 중…';
const DISCARDING_TEXT = '작업본 폐기 중…';
const BACKUP_NOTICE = '저장되지 않은 내용이 있습니다';
const TOOLBAR_BUTTONS = [
  '제목 2',
  '제목 3',
  '굵게',
  '기울임',
  '링크',
  '코드',
  '인용',
  '이미지',
  '표',
];

let api: FakePostApi;

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const button = (name: string) => screen.getByRole('button', { name });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const patchCalls = () => callsOf(http, 'PATCH', postPath(POST_ID));

async function openEditor(expectedTitle: string) {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  const view = render(wrap(<PostEditor postId={POST_ID} />));
  await waitFor(() => expect(titleInput()).toHaveValue(expectedTitle));
  await sourceInput();
  return view;
}

async function confirmIfAsked() {
  await flush();
  if (screen.queryByRole('dialog')) await confirmDialog();
}

/** 편집할 수 없는 상태인가: disabled·readOnly·aria-disabled·aria-readonly 어느 쪽이든 인정한다. */
function isLocked(element: HTMLElement): boolean {
  const control = element as HTMLInputElement;
  return (
    control.disabled === true ||
    control.readOnly === true ||
    element.getAttribute('aria-disabled') === 'true' ||
    element.getAttribute('aria-readonly') === 'true'
  );
}

/** 다음 한 번의 METHOD path 응답을 테스트가 풀 때까지 늦춘다. 응답 내용은 가짜 API가 만든다. */
function holdNext(method: string, path: string, reply?: (call: RecordedCall) => Response) {
  let release: () => void = () => {};
  const gate = new Promise<void>((done) => (release = done));
  api.once(method, path, async (call) => {
    await gate;
    return reply ? reply(call) : api.handle(call);
  });
  return () => {
    release();
  };
}

/** 내용 편집 컨트롤 전부(제목·본문·PublishPanel 입력(SEO 칸은 펴 둔 상태)·커버 지우기·툴바). */
function contentControls(): HTMLElement[] {
  const named = (role: 'textbox' | 'combobox' | 'switch') => screen.queryAllByRole(role);
  const toolbar = TOOLBAR_BUTTONS.map((name) => button(name));
  const coverNone = screen.queryAllByRole('button', { name: '커버 지우기' });
  return [...named('textbox'), ...named('combobox'), ...named('switch'), ...coverNone, ...toolbar];
}

const describeControl = (element: HTMLElement) =>
  `${element.tagName.toLowerCase()} ${element.getAttribute('aria-label') ?? element.textContent ?? ''}`;

function expectAllLocked() {
  const controls = contentControls();
  expect(controls.length).toBeGreaterThan(TOOLBAR_BUTTONS.length);
  const unlocked = controls.filter((element) => !isLocked(element)).map(describeControl);
  expect(unlocked, '잠기지 않은 컨트롤').toEqual([]);
}

function expectEditable() {
  expect(isLocked(titleInput())).toBe(false);
  expect(isLocked(screen.getByTestId('markdown-source-mock'))).toBe(false);
  expect(button('굵게')).toBeEnabled();
}

function writeBackup(fields: unknown) {
  window.localStorage.setItem(
    BACKUP_KEY,
    JSON.stringify({ savedAt: new Date().toISOString(), fields }),
  );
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

describe('판정 8: 발행·수정사항 발행·작업본 폐기 중 편집 잠금', () => {
  it('draft 발행 요청 중: 제목·본문·PublishPanel·툴바가 잠기고 "발행 중…", 입력이 바뀌지 않으며 성공 뒤 풀린다', async () => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
    const release = holdNext('POST', postPath(POST_ID, '/publish'));
    await openEditor('서버 제목');
    openSeoFields();

    await user().click(button('발행'));
    await confirmDialog();
    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(1),
    );

    await waitFor(() => expect(politeText()).toContain(PUBLISHING_TEXT));
    expect(screen.getByRole('textbox', { name: 'SEO 제목' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Featured' })).toBeInTheDocument();
    expectAllLocked();
    await user().type(titleInput(), ' 잠금 중 입력');
    await setSource('잠금 중 본문');
    expect(titleInput()).toHaveValue('서버 제목');
    expect(await sourceInput()).toHaveValue('## 서버 본문\n\n서버 문단');

    release();
    await waitFor(() => expect(button('수정사항 발행')).toBeInTheDocument());
    await waitFor(() => expect(politeText()).not.toContain(PUBLISHING_TEXT));
    expectEditable();
  });

  it('수정사항 발행 요청 중: 잠기고 "발행 중…", 실패(409)해도 뒤에 잠금이 풀린다', async () => {
    api = new FakePostApi({ post: publishedPost(), draft: postDraft() });
    api.install(http);
    const release = holdNext('POST', postPath(POST_ID, '/draft/publish'), () =>
      errorResponse(409, 'DRAFT_BASE_OUTDATED'),
    );
    await openEditor('작업본 제목');

    await user().click(button('수정사항 발행'));
    await confirmIfAsked();
    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(POST_ID, '/draft/publish'))).toHaveLength(1),
    );

    await waitFor(() => expect(politeText()).toContain(PUBLISHING_TEXT));
    expect(isLocked(titleInput())).toBe(true);
    expect(isLocked(await sourceInput())).toBe(true);
    expect(button('굵게')).toBeDisabled();

    release();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await waitFor(() => expect(politeText()).not.toContain(PUBLISHING_TEXT));
    expectEditable();
  });

  it('작업본 폐기 요청 중: 잠기고 "작업본 폐기 중…", Ctrl+S·Ctrl+Enter도 동작하지 않으며 성공 뒤 풀린다', async () => {
    api = new FakePostApi({ post: publishedPost(), draft: postDraft() });
    api.install(http);
    const release = holdNext('DELETE', postPath(POST_ID, '/draft'));
    await openEditor('작업본 제목');
    // 저장되지 않은 변경을 만든 뒤 폐기한다(폐기는 먼저 저장하지 않는다). 잠금 중 Ctrl+S가 이 변경을 보내면 안 된다.
    await setSource('폐기할 본문');

    chooseEditorAction('작업본 폐기');
    await confirmDialog();
    await waitFor(() =>
      expect(callsOf(http, 'DELETE', postPath(POST_ID, '/draft'))).toHaveLength(1),
    );

    await waitFor(() => expect(politeText()).toContain(DISCARDING_TEXT));
    expect(isLocked(titleInput())).toBe(true);
    expect(isLocked(await sourceInput())).toBe(true);
    expect(button('굵게')).toBeDisabled();
    await user().keyboard('{Control>}s{/Control}');
    await user().keyboard('{Control>}{Enter}{/Control}');
    await advance(AUTOSAVE_MS * 2);
    expect(saveCalls(http)).toEqual([]);
    expect(screen.queryByRole('dialog')).toBeNull();

    release();
    await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
    await waitFor(() => expect(politeText()).not.toContain(DISCARDING_TEXT));
    expectEditable();
  });

  it('응답과 다른 로컬 백업은 남기고 [복원] 안내를 다시 띄운다(draft 발행)', async () => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
    const release = holdNext('POST', postPath(POST_ID, '/publish'));
    await openEditor('서버 제목');

    await user().click(button('발행'));
    await confirmDialog();
    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(1),
    );
    const pending = { ...fieldsFromDetail({ post: api.post!, draft: null } as AdminPostDetail) };
    pending.contentMd = '응답과 다른 백업 본문';
    writeBackup(pending);

    release();
    await waitFor(() => expect(button('수정사항 발행')).toBeInTheDocument());
    await flush();

    const stored = window.localStorage.getItem(BACKUP_KEY);
    expect(stored).not.toBeNull();
    expect(stored).toContain('응답과 다른 백업 본문');
    expect(await screen.findByText(BACKUP_NOTICE)).toBeInTheDocument();
    expect(button('복원')).toBeInTheDocument();
  });

  it('응답과 다른 로컬 백업은 남긴다(수정사항 발행)', async () => {
    api = new FakePostApi({ post: publishedPost(), draft: postDraft() });
    api.install(http);
    const release = holdNext('POST', postPath(POST_ID, '/draft/publish'));
    await openEditor('작업본 제목');

    await user().click(button('수정사항 발행'));
    await confirmIfAsked();
    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(POST_ID, '/draft/publish'))).toHaveLength(1),
    );
    writeBackup({ title: '작업본 제목', contentMd: '발행 중 남은 백업 본문' });

    release();
    await waitFor(() => expect(button('수정사항 발행')).toBeDisabled());
    await flush();

    expect(window.localStorage.getItem(BACKUP_KEY)).toContain('발행 중 남은 백업 본문');
    expect(await screen.findByText(BACKUP_NOTICE)).toBeInTheDocument();
  });

  it('응답과 같은 로컬 백업은 지운다(draft 발행)', async () => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
    const release = holdNext('POST', postPath(POST_ID, '/publish'));
    await openEditor('서버 제목');

    await user().click(button('발행'));
    await confirmDialog();
    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(1),
    );
    // 발행은 내용 필드를 바꾸지 않으므로 지금 글의 편집 필드 = 응답의 편집 필드다.
    writeBackup(fieldsFromDetail({ post: api.post!, draft: null } as AdminPostDetail));

    release();
    await waitFor(() => expect(button('수정사항 발행')).toBeInTheDocument());
    await flush();

    expect(window.localStorage.getItem(BACKUP_KEY)).toBeNull();
    expect(screen.queryByText(BACKUP_NOTICE)).toBeNull();
  });
});

describe('판정 9: 저장 실패 뒤에는 새 변경이 있어야 다시 저장한다', () => {
  beforeEach(() => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
  });

  it.each([
    ['[임시저장]', 413, 'PAYLOAD_TOO_LARGE'],
    ['[임시저장]', 500, 'INTERNAL_ERROR'],
    ['Ctrl+S', 413, 'PAYLOAD_TOO_LARGE'],
    ['Ctrl+S', 500, 'INTERNAL_ERROR'],
  ] as const)(
    '변경 직후 %s 가 %i로 실패하면 추가 입력 없이 30초를 넘겨도 다시 보내지 않고, 새 변경 30초 뒤에 보낸다',
    async (trigger, status, code) => {
      api.once('PATCH', postPath(POST_ID), () => errorResponse(status, code));
      await openEditor('서버 제목');

      await setSource('변경 직후 저장');
      if (trigger === 'Ctrl+S') await user().keyboard('{Control>}s{/Control}');
      else await user().click(button('임시저장'));
      await waitFor(() => expect(patchCalls()).toHaveLength(1));
      expect(await screen.findByRole('alert')).toBeInTheDocument();

      await advance(AUTOSAVE_MS * 2);
      expect(patchCalls()).toHaveLength(1);

      await setSource('새 변경');
      await advance(AUTOSAVE_MS - 1_000);
      expect(patchCalls()).toHaveLength(1);
      await advance(1_500);
      await waitFor(() => expect(patchCalls()).toHaveLength(2));
    },
  );

  it('변경 직후 [임시저장]이 네트워크 오류로 실패해도 추가 입력 없이는 다시 보내지 않는다', async () => {
    api.once('PATCH', postPath(POST_ID), () => Promise.reject(new TypeError('Failed to fetch')));
    await openEditor('서버 제목');

    await setSource('오프라인 저장');
    await user().click(button('임시저장'));
    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    await advance(AUTOSAVE_MS * 2);
    expect(patchCalls()).toHaveLength(1);
  });

  it('자동저장이 예약된 상태에서 수동 저장이 성공하면 그 타이머는 취소되고, 다음 변경은 그때부터 30초 뒤에 저장한다', async () => {
    await openEditor('서버 제목');

    await setSource('첫 변경');
    await advance(5_000);
    await user().click(button('임시저장'));
    await waitFor(() => expect(patchCalls()).toHaveLength(1));

    // 첫 변경으로 예약된 타이머(30초 시점)가 남아 있으면 이 변경이 10초 만에 저장된다.
    await advance(15_000);
    await setSource('수동 저장 뒤 변경');
    await advance(AUTOSAVE_MS - 5_000);
    expect(patchCalls()).toHaveLength(1);

    await advance(5_500);
    await waitFor(() => expect(patchCalls()).toHaveLength(2));
  });
});
