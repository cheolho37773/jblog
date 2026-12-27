import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bodyJsonOf,
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  advance,
  callsOf,
  conflictResponse,
  DRAFT_ID,
  FakePostApi,
  flush,
  injectConflict,
  installDesktopMatchMedia,
  NEXT_DRAFT_ID,
  politeText,
  postDraft,
  postPath,
  publishedPost,
  saveCalls,
  setSource,
  sourceInput,
  useEditorFakeTimers,
  confirmDialog,
  type AdminPostDetail,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-12b1 ① 선작성: 에디터 저장 충돌 확인창 통합 (지시서 동작 규약 1~10, 프론트 §7.3 "충돌 처리").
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
const AUTOSAVE_MS = 30_000;
const BACKUP_KEY = `draft:${POST_ID}`;
const BACKUP_NOTICE = '저장되지 않은 내용이 있습니다';
const NO_DRAFT_BAR = '공개본을 편집합니다. 저장하면 작업본이 만들어집니다';
const LATER_ALERT = '저장 충돌을 해결해야 저장할 수 있습니다.';
const CONFIRM_TITLE = '내 버전으로 덮어쓸까요?';
const CONFIRM_DESCRIPTION = '서버의 변경 내용이 내 버전으로 바뀝니다.';
const FORCE_TITLE = '공개본이 바뀌었습니다';
const RETRIED_TEXT = '그사이 공개본이 또 바뀌었습니다. 다시 확인해 주세요.';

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

const readStored = (key: string) => {
  const raw = window.localStorage.getItem(key);
  return raw === null ? null : (JSON.parse(raw) as { fields: Record<string, unknown> });
};

/** 브라우저가 Esc에 하는 일: cancel 이벤트 뒤 dialog를 닫는다. */
function pressEscape(dialog: HTMLElement) {
  act(() => {
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    (dialog as HTMLDialogElement).close();
  });
}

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

// ───────────────────────── 충돌 4종 × 저장 경로 ─────────────────────────

interface Scenario {
  name: string;
  code: Code;
  initial: { post: ReturnType<typeof adminPost>; draft?: ReturnType<typeof postDraft> | null };
  initialTitle: string;
  method: 'PATCH' | 'PUT';
  latest: AdminPostDetail;
  /** 서버 버전 불러오기 뒤 다음 저장 본문에 있어야 하는 것·없어야 하는 키. */
  next: { has: Record<string, unknown>; absent: string[] };
  /** 내 버전 적용이 보내는 본문에 있어야 하는 것·없어야 하는 키(규약 6). */
  apply: { has: Record<string, unknown>; absent: string[]; exact?: Record<string, unknown> };
}

const savePath = (method: 'PATCH' | 'PUT') =>
  method === 'PATCH' ? postPath(POST_ID) : postPath(POST_ID, '/draft');

const serverDraft = (overrides: Parameters<typeof postDraft>[0] = {}) =>
  postDraft({ title: SERVER_TITLE, contentMd: SERVER_BODY, ...overrides });

const SCENARIOS: Scenario[] = [
  {
    name: 'draft PATCH',
    code: 'VERSION_CONFLICT',
    initial: { post: adminPost({ version: 3 }) },
    initialTitle: '서버 제목',
    method: 'PATCH',
    latest: {
      post: adminPost({ version: 5, title: SERVER_TITLE, contentMd: SERVER_BODY }),
      draft: null,
    },
    next: { has: { expectedVersion: 5 }, absent: [] },
    apply: {
      has: {},
      absent: [],
      exact: { title: MINE_TITLE, contentMd: MINE_BODY, expectedVersion: 5 },
    },
  },
  {
    name: 'revision PUT (작업본 재저장)',
    code: 'VERSION_CONFLICT',
    initial: { post: publishedPost({ version: 3 }), draft: postDraft({ version: 2 }) },
    initialTitle: '작업본 제목',
    method: 'PUT',
    latest: { post: publishedPost({ version: 3 }), draft: serverDraft({ version: 4 }) },
    next: { has: { draftId: DRAFT_ID, expectedVersion: 4 }, absent: ['expectedPostVersion'] },
    apply: {
      has: { draftId: DRAFT_ID, expectedVersion: 4, title: MINE_TITLE, contentMd: MINE_BODY },
      absent: ['expectedPostVersion'],
    },
  },
  {
    name: 'revision PUT (작업본이 폐기·재생성됨)',
    code: 'DRAFT_REPLACED',
    initial: { post: publishedPost({ version: 3 }), draft: postDraft({ version: 2 }) },
    initialTitle: '작업본 제목',
    method: 'PUT',
    latest: {
      post: publishedPost({ version: 3 }),
      draft: serverDraft({ draftId: NEXT_DRAFT_ID, version: 1 }),
    },
    next: { has: { draftId: NEXT_DRAFT_ID, expectedVersion: 1 }, absent: ['expectedPostVersion'] },
    apply: {
      has: { draftId: NEXT_DRAFT_ID, expectedVersion: 1, title: MINE_TITLE, contentMd: MINE_BODY },
      absent: ['expectedPostVersion'],
    },
  },
  {
    name: 'revision PUT (작업본 최초 생성, 다른 곳이 먼저 만듦)',
    code: 'DRAFT_EXISTS',
    initial: { post: publishedPost({ version: 3 }) },
    initialTitle: '서버 제목',
    method: 'PUT',
    latest: {
      post: publishedPost({ version: 3 }),
      draft: serverDraft({ draftId: NEXT_DRAFT_ID, version: 1 }),
    },
    next: { has: { draftId: NEXT_DRAFT_ID, expectedVersion: 1 }, absent: ['expectedPostVersion'] },
    apply: {
      has: { draftId: NEXT_DRAFT_ID, expectedVersion: 1, title: MINE_TITLE, contentMd: MINE_BODY },
      absent: ['expectedPostVersion'],
    },
  },
  {
    name: 'revision PUT (작업본 최초 생성, 공개본이 바뀜)',
    code: 'POST_CHANGED',
    initial: { post: publishedPost({ version: 3 }) },
    initialTitle: '서버 제목',
    method: 'PUT',
    latest: {
      post: publishedPost({ version: 5, title: SERVER_TITLE, contentMd: SERVER_BODY }),
      draft: null,
    },
    next: { has: { expectedPostVersion: 5 }, absent: ['draftId', 'expectedVersion'] },
    apply: {
      has: { expectedPostVersion: 5, title: MINE_TITLE, contentMd: MINE_BODY },
      absent: ['draftId', 'expectedVersion'],
    },
  },
];

/** 편집기를 열고 충돌이 날 응답을 준비한다. */
async function prepare(scenario: Scenario) {
  api = new FakePostApi(scenario.initial);
  api.install(http);
  injectConflict(api, {
    method: scenario.method,
    path: savePath(scenario.method),
    code: scenario.code,
    latest: scenario.latest,
  });
  await openEditor(scenario.initialTitle);
}

/** 내 편집을 [임시저장]으로 보내 충돌 확인창이 열릴 때까지 기다린다. */
async function conflictOpened(scenario: Scenario) {
  await prepare(scenario);
  await editAsMine();
  await saveNow();
  return dialogNamed(COPY[scenario.code].title);
}

describe.each(SCENARIOS)('충돌 $code · $name', (scenario) => {
  const copy = COPY[scenario.code];

  it('확인창: 제목(이름)·설명·변경 비교(본문 줄 + 필드 목록)·세 버튼을 보이고 "새로고침" 문구 안내는 없다', async () => {
    const dialog = await conflictOpened(scenario);

    expect(dialog).toHaveAttribute('open');
    expect(within(dialog).getByText(copy.description)).toBeInTheDocument();
    const lines = preText(dialog);
    expect(lines).toContain('- 다른 탭 문단');
    expect(lines).toContain('+ 내 문단');
    expect(lines).toContain('  ## 공통 제목');
    expect(compareText(dialog)).toMatch(/제목:?\s*다른 탭 제목\s*→\s*내 제목/);
    const names = within(dialog)
      .getAllByRole('button')
      .map((item) => item.textContent?.trim());
    expect(names).toEqual(['서버 버전 불러오기', '내 버전 적용', '나중에']);
    expect(screen.queryByText(/새로고침/)).toBeNull();
    expect(saveCalls(http)).toHaveLength(1);
  });

  it('내 편집 내용이 2초 debounce를 기다리지 않고 즉시 로컬 백업에 기록된다', async () => {
    await prepare(scenario);
    await editAsMine();
    expect(window.localStorage.getItem(BACKUP_KEY)).toBeNull();

    await saveNow();
    await dialogNamed(copy.title);

    expect(readStored(BACKUP_KEY)?.fields).toMatchObject({
      title: MINE_TITLE,
      contentMd: MINE_BODY,
    });
  });

  it('자동저장·[임시저장]·Ctrl+S가 멈추고, 사용자 선택 없이는 요청이 다시 나가지 않는다', async () => {
    await conflictOpened(scenario);
    expect(nonGetCalls()).toHaveLength(1);

    await setSource('충돌 뒤 계속 쓴 본문');
    await advance(AUTOSAVE_MS * 3);
    await saveNow();
    await user().keyboard('{Control>}s{/Control}');
    await advance(AUTOSAVE_MS * 3);

    expect(nonGetCalls()).toHaveLength(1);
    expect(saveCalls(http)).toHaveLength(1);
  });

  it('[서버 버전 불러오기]: 서버 내용으로 다시 시작하고 요청 없이 복원 안내를 보이며, 자동저장이 다시 켜진다', async () => {
    await conflictOpened(scenario);

    await user().click(button('서버 버전 불러오기'));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(titleInput()).toHaveValue(SERVER_TITLE);
    expect(await sourceInput()).toHaveValue(SERVER_BODY);
    expect(nonGetCalls()).toHaveLength(1);
    expect(await screen.findByText(BACKUP_NOTICE)).toBeInTheDocument();

    await user().type(titleInput(), '!');
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(nonGetCalls()).toHaveLength(2));
    const body = bodyJsonOf(nonGetCalls()[1]!)!;
    expect(body).toMatchObject({ title: `${SERVER_TITLE}!`, ...scenario.next.has });
    for (const key of scenario.next.absent) expect(body).not.toHaveProperty(key);
    expect(nonGetCalls()[1]!.method).toBe(scenario.method);
  });

  it('[서버 버전 불러오기] 뒤 복원 안내의 [복원]으로 내 편집을 되살릴 수 있다', async () => {
    await conflictOpened(scenario);
    await user().click(button('서버 버전 불러오기'));
    await screen.findByText(BACKUP_NOTICE);

    await user().click(button('복원'));

    await waitFor(() => expect(titleInput()).toHaveValue(MINE_TITLE));
    expect(await sourceInput()).toHaveValue(MINE_BODY);
  });

  it('[내 버전 적용]: 확인 단계를 거쳐야 요청이 나가고, 규약 6의 본문으로 저장되며 자동저장이 다시 켜진다', async () => {
    await conflictOpened(scenario);

    await user().click(button('내 버전 적용'));

    const confirm = await dialogNamed(CONFIRM_TITLE);
    expect(within(confirm).getByText(CONFIRM_DESCRIPTION)).toBeInTheDocument();
    await advance(AUTOSAVE_MS * 2);
    expect(nonGetCalls()).toHaveLength(1);

    await user().click(within(confirm).getByRole('button', { name: '확인' }));
    await waitFor(() => expect(nonGetCalls()).toHaveLength(2));
    const [, applied] = nonGetCalls();
    expect(applied!.method).toBe(scenario.method);
    expect(applied!.path.split('?')[0]).toBe(savePath(scenario.method));
    const body = bodyJsonOf(applied!)!;
    if (scenario.apply.exact) expect(body).toEqual(scenario.apply.exact);
    expect(body).toMatchObject(scenario.apply.has);
    for (const key of scenario.apply.absent) expect(body).not.toHaveProperty(key);

    await flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(politeText()).toContain('저장됨');
    expect(titleInput()).toHaveValue(MINE_TITLE);
    expect(await sourceInput()).toHaveValue(MINE_BODY);

    await setSource('적용 뒤 이어 쓴 본문');
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(nonGetCalls()).toHaveLength(3));
  });

  it('[내 버전 적용] 확인 단계에서 취소하면 요청 없이 충돌 확인창으로 돌아간다', async () => {
    await conflictOpened(scenario);
    await user().click(button('내 버전 적용'));
    const confirm = await dialogNamed(CONFIRM_TITLE);

    await user().click(within(confirm).getByRole('button', { name: '취소' }));
    await advance(AUTOSAVE_MS * 2);

    expect(screen.queryByRole('dialog', { name: CONFIRM_TITLE })).toBeNull();
    expect(await dialogNamed(copy.title)).toHaveAttribute('open');
    expect(nonGetCalls()).toHaveLength(1);
  });

  it('[나중에]: 확인창만 닫고 안내 + [충돌 다시 보기]를 보이며, 그동안 저장 요청이 없고 [충돌 다시 보기]로 다시 열린다', async () => {
    await conflictOpened(scenario);

    await user().click(button('나중에'));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByRole('alert')).toHaveTextContent(LATER_ALERT);
    await setSource('나중에 뒤 계속 쓴 본문');
    await advance(AUTOSAVE_MS * 3);
    await saveNow();
    await user().keyboard('{Control>}s{/Control}');
    await advance(AUTOSAVE_MS);
    expect(nonGetCalls()).toHaveLength(1);

    await user().click(button('충돌 다시 보기'));

    const reopened = await dialogNamed(copy.title);
    expect(within(reopened).getByText(copy.description)).toBeInTheDocument();
    expect(preText(reopened)).toContain('- 다른 탭 문단');
    expect(nonGetCalls()).toHaveLength(1);
  });

  it('Esc는 [나중에]와 같다: 안내 + [충돌 다시 보기]', async () => {
    const dialog = await conflictOpened(scenario);

    pressEscape(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByRole('alert')).toHaveTextContent(LATER_ALERT);
    expect(button('충돌 다시 보기')).toBeInTheDocument();
    await advance(AUTOSAVE_MS * 3);
    expect(nonGetCalls()).toHaveLength(1);
  });
});

// ───────────────────────── [내 버전 적용] 뒤 또 충돌 ─────────────────────────

describe('[내 버전 적용] 재저장이 다시 409', () => {
  it('새 latest로 충돌 확인창을 다시 연다(자동 재시도·세 번째 요청 없음)', async () => {
    const scenario = SCENARIOS[0]!;
    const newer: AdminPostDetail = {
      post: adminPost({
        version: 6,
        title: '또 다른 제목',
        contentMd: '## 공통 제목\n\n또 다른 문단',
      }),
      draft: null,
    };
    const dialog = await conflictOpened(scenario);
    injectConflict(api, {
      method: 'PATCH',
      path: postPath(POST_ID),
      code: 'VERSION_CONFLICT',
      latest: newer,
    });
    await user().click(within(dialog).getByRole('button', { name: '내 버전 적용' }));
    await user().click(
      within(await dialogNamed(CONFIRM_TITLE)).getByRole('button', { name: '확인' }),
    );

    await waitFor(() => expect(nonGetCalls()).toHaveLength(2));
    expect(bodyJsonOf(nonGetCalls()[1]!)).toMatchObject({ expectedVersion: 5 });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: CONFIRM_TITLE })).toBeNull());
    const reopened = await dialogNamed(COPY.VERSION_CONFLICT.title);
    expect(compareText(reopened)).toMatch(/제목:?\s*또 다른 제목\s*→\s*내 제목/);
    expect(preText(reopened)).toContain('- 또 다른 문단');
    await advance(AUTOSAVE_MS * 3);
    expect(nonGetCalls()).toHaveLength(2);

    await user().click(within(reopened).getByRole('button', { name: '내 버전 적용' }));
    await user().click(
      within(await dialogNamed(CONFIRM_TITLE)).getByRole('button', { name: '확인' }),
    );
    await waitFor(() => expect(nonGetCalls()).toHaveLength(3));
    expect(bodyJsonOf(nonGetCalls()[2]!)).toMatchObject({ expectedVersion: 6, title: MINE_TITLE });
  });

  it('작업본 최초 생성이 다시 POST_CHANGED면 새 공개본 버전으로 확인창을 다시 연다', async () => {
    const scenario = SCENARIOS[4]!;
    const newer: AdminPostDetail = {
      post: publishedPost({ version: 7, title: '또 다른 제목' }),
      draft: null,
    };
    const dialog = await conflictOpened(scenario);
    injectConflict(api, {
      method: 'PUT',
      path: postPath(POST_ID, '/draft'),
      code: 'POST_CHANGED',
      latest: newer,
    });
    await user().click(within(dialog).getByRole('button', { name: '내 버전 적용' }));
    await user().click(
      within(await dialogNamed(CONFIRM_TITLE)).getByRole('button', { name: '확인' }),
    );

    await waitFor(() => expect(nonGetCalls()).toHaveLength(2));
    expect(bodyJsonOf(nonGetCalls()[1]!)).toMatchObject({ expectedPostVersion: 5 });
    const reopened = await dialogNamed(COPY.POST_CHANGED.title);
    expect(compareText(reopened)).toMatch(/제목:?\s*또 다른 제목\s*→\s*내 제목/);
    await advance(AUTOSAVE_MS * 3);
    expect(nonGetCalls()).toHaveLength(2);

    await user().click(within(reopened).getByRole('button', { name: '내 버전 적용' }));
    await user().click(
      within(await dialogNamed(CONFIRM_TITLE)).getByRole('button', { name: '확인' }),
    );
    await waitFor(() => expect(nonGetCalls()).toHaveLength(3));
    expect(bodyJsonOf(nonGetCalls()[2]!)).toMatchObject({ expectedPostVersion: 7 });
  });
});

// ───────────────────────── 작업본 폐기 중 충돌 ─────────────────────────

describe('작업본 폐기 중 충돌 (규약 8)', () => {
  const discardPath = postPath(POST_ID, '/draft');

  it.each([
    {
      code: 'DRAFT_REPLACED' as const,
      draft: postDraft({ draftId: NEXT_DRAFT_ID, version: 1, title: SERVER_TITLE }),
      expected: { draftId: NEXT_DRAFT_ID, expectedVersion: '1' },
    },
    {
      code: 'VERSION_CONFLICT' as const,
      draft: postDraft({ version: 4, title: SERVER_TITLE }),
      expected: { draftId: DRAFT_ID, expectedVersion: '4' },
    },
  ])(
    '$code: 같은 확인창을 쓰되 [내 버전 적용]이 없고, 잠금이 풀리며, [서버 버전 불러오기] 뒤 다시 폐기할 수 있다',
    async ({ code, draft, expected }) => {
      api = new FakePostApi({
        post: publishedPost({ version: 3 }),
        draft: postDraft({ version: 2 }),
      });
      api.install(http);
      injectConflict(api, {
        method: 'DELETE',
        path: discardPath,
        code,
        latest: { post: publishedPost({ version: 3 }), draft },
      });
      await openEditor('작업본 제목');
      await setSource(MINE_BODY);

      await user().click(button('작업본 폐기'));
      await confirmDialog();

      const dialog = await dialogNamed(COPY[code].title);
      expect(within(dialog).queryByRole('button', { name: '내 버전 적용' })).toBeNull();
      expect(
        within(dialog).getByRole('button', { name: '서버 버전 불러오기' }),
      ).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: '나중에' })).toBeInTheDocument();
      expect(callsOf(http, 'DELETE', discardPath)).toHaveLength(1);
      expect(readStored(BACKUP_KEY)?.fields).toMatchObject({ contentMd: MINE_BODY });
      await advance(AUTOSAVE_MS * 3);
      expect(nonGetCalls()).toHaveLength(1);
      expect(titleInput()).toBeEnabled();
      expect(titleInput()).not.toHaveAttribute('readonly');
      expect((await sourceInput()).readOnly).toBe(false);

      await user().click(button('서버 버전 불러오기'));
      await waitFor(() => expect(titleInput()).toHaveValue(SERVER_TITLE));
      await user().click(button('작업본 폐기'));
      await confirmDialog();

      await waitFor(() => expect(callsOf(http, 'DELETE', discardPath)).toHaveLength(2));
      const query = new URL(callsOf(http, 'DELETE', discardPath)[1]!.path, 'http://localhost')
        .searchParams;
      expect(query.get('draftId')).toBe(expected.draftId);
      expect(query.get('expectedVersion')).toBe(expected.expectedVersion);
      await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
    },
  );
});

// ───────────────────────── 발행 중 충돌 ─────────────────────────

describe('발행·수정사항 발행 중 충돌 (규약 2)', () => {
  it('초안 발행 VERSION_CONFLICT: 확인창이 열리고 흐름이 끝나며(잠금 해제), 선택 뒤 사용자가 다시 눌러야 발행한다', async () => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
    const latest: AdminPostDetail = {
      post: adminPost({ version: 5, title: SERVER_TITLE, contentMd: SERVER_BODY }),
      draft: null,
    };
    injectConflict(api, {
      method: 'POST',
      path: postPath(POST_ID, '/publish'),
      code: 'VERSION_CONFLICT',
      latest,
    });
    await openEditor('서버 제목');

    await user().click(button('발행'));
    await confirmDialog();

    await dialogNamed(COPY.VERSION_CONFLICT.title);
    expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(1);
    expect(titleInput()).not.toHaveAttribute('readonly');
    expect((await sourceInput()).readOnly).toBe(false);
    await advance(AUTOSAVE_MS * 3);
    expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(1);

    await user().click(button('서버 버전 불러오기'));
    await waitFor(() => expect(titleInput()).toHaveValue(SERVER_TITLE));
    await user().click(button('발행'));
    await confirmDialog();

    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(2),
    );
    expect(bodyJsonOf(callsOf(http, 'POST', postPath(POST_ID, '/publish'))[1]!)).toEqual({
      expectedVersion: 5,
    });
  });

  it('수정사항 발행 VERSION_CONFLICT: 확인창이 열리고 잠금이 풀리며 요청은 한 번뿐이다', async () => {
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
    await confirmIfAsked();

    await dialogNamed(COPY.VERSION_CONFLICT.title);
    await advance(AUTOSAVE_MS * 3);
    expect(callsOf(http, 'POST', postPath(POST_ID, '/draft/publish'))).toHaveLength(1);
    expect(titleInput()).not.toHaveAttribute('readonly');
    expect((await sourceInput()).readOnly).toBe(false);
  });
});

// ───────────────────────── 강제 발행 ─────────────────────────

describe('강제 발행 DRAFT_BASE_OUTDATED (규약 9)', () => {
  const publishPath = postPath(POST_ID, '/draft/publish');
  const latestAt = (version: number, title: string): AdminPostDetail => ({
    post: publishedPost({ version, title, contentMd: '## 서버 본문\n\n최신 공개본 문단' }),
    draft: postDraft({ version: 2 }),
  });

  async function openOutdated(version = 5) {
    api = new FakePostApi({
      post: publishedPost({ version: 3 }),
      draft: postDraft({ version: 2 }),
    });
    api.install(http);
    injectConflict(api, {
      method: 'POST',
      path: publishPath,
      code: 'DRAFT_BASE_OUTDATED',
      latest: latestAt(version, '최신 공개본 제목'),
    });
    await openEditor('작업본 제목');
    await user().click(button('수정사항 발행'));
    await confirmIfAsked();
    return dialogNamed(FORCE_TITLE);
  }

  it('강제 발행 확인창: 제목·설명·최신 공개본 → 내 작업본 비교·[그래도 발행]/[취소], 아직 force 요청은 없다', async () => {
    const dialog = await openOutdated();

    expect(
      within(dialog).getByText(
        '작업본을 만든 뒤 공개된 글이 바뀌었습니다. 발행하면 아래 공개본이 내 작업본으로 바뀝니다.',
      ),
    ).toBeInTheDocument();
    expect(preText(dialog)).toContain('- 최신 공개본 문단');
    expect(preText(dialog)).toContain('+ ## 작업본 본문');
    expect(compareText(dialog)).toMatch(/제목:?\s*최신 공개본 제목\s*→\s*작업본 제목/);
    expect(within(dialog).getByRole('button', { name: '그래도 발행' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '취소' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '내 버전 적용' })).toBeNull();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await advance(AUTOSAVE_MS * 3);
    const publishes = callsOf(http, 'POST', publishPath);
    expect(publishes).toHaveLength(1);
    expect(bodyJsonOf(publishes[0]!)).not.toHaveProperty('force');
  });

  it('[그래도 발행] → force: true·confirmedPostVersion(확인창에 본 공개본 버전)·draftId·expectedVersion으로 발행하고 공개본 내용으로 다시 시작한다', async () => {
    await openOutdated(5);

    await user().click(button('그래도 발행'));

    await waitFor(() => expect(callsOf(http, 'POST', publishPath)).toHaveLength(2));
    expect(bodyJsonOf(callsOf(http, 'POST', publishPath)[1]!)).toEqual({
      draftId: DRAFT_ID,
      expectedVersion: 2,
      force: true,
      confirmedPostVersion: 5,
    });
    await waitFor(() => expect(screen.getByText(NO_DRAFT_BAR)).toBeInTheDocument());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('그사이 공개본이 또 바뀌어 다시 DRAFT_BASE_OUTDATED면 새 latest로 내용을 바꾸고 재확인 문구를 role="alert"로 보인다(자동 재발행 없음)', async () => {
    await openOutdated(5);
    injectConflict(api, {
      method: 'POST',
      path: publishPath,
      code: 'DRAFT_BASE_OUTDATED',
      latest: latestAt(6, '또 바뀐 공개본 제목'),
    });

    await user().click(button('그래도 발행'));

    await waitFor(() => expect(callsOf(http, 'POST', publishPath)).toHaveLength(2));
    const dialog = await dialogNamed(FORCE_TITLE);
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent(RETRIED_TEXT));
    expect(compareText(dialog)).toMatch(/제목:?\s*또 바뀐 공개본 제목\s*→\s*작업본 제목/);
    await advance(AUTOSAVE_MS * 3);
    expect(callsOf(http, 'POST', publishPath)).toHaveLength(2);

    await user().click(within(dialog).getByRole('button', { name: '그래도 발행' }));
    await waitFor(() => expect(callsOf(http, 'POST', publishPath)).toHaveLength(3));
    expect(bodyJsonOf(callsOf(http, 'POST', publishPath)[2]!)).toEqual({
      draftId: DRAFT_ID,
      expectedVersion: 2,
      force: true,
      confirmedPostVersion: 6,
    });
    await waitFor(() => expect(screen.getByText(NO_DRAFT_BAR)).toBeInTheDocument());
  });

  it('[취소]는 닫기만 한다: 요청 없음, 충돌 안내 없음, 자동저장은 멈추지 않는다', async () => {
    await openOutdated(5);

    await user().click(button('취소'));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(LATER_ALERT)).toBeNull();
    expect(screen.queryByRole('button', { name: '충돌 다시 보기' })).toBeNull();
    expect(callsOf(http, 'POST', publishPath)).toHaveLength(1);

    await user().type(titleInput(), ' 이어 씀');
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(callsOf(http, 'PUT', postPath(POST_ID, '/draft'))).toHaveLength(1));
    expect(callsOf(http, 'POST', publishPath)).toHaveLength(1);
  });

  it('Esc는 [취소]와 같다(요청 없음)', async () => {
    const dialog = await openOutdated(5);

    pressEscape(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await advance(AUTOSAVE_MS * 2);
    expect(callsOf(http, 'POST', publishPath)).toHaveLength(1);
  });

  it('[그래도 발행]이 다른 충돌(VERSION_CONFLICT)이면 규약 3의 충돌 확인창으로 바뀐다', async () => {
    await openOutdated(5);
    injectConflict(api, {
      method: 'POST',
      path: publishPath,
      code: 'VERSION_CONFLICT',
      latest: { post: publishedPost({ version: 5 }), draft: serverDraft({ version: 4 }) },
    });

    await user().click(button('그래도 발행'));

    await dialogNamed(COPY.VERSION_CONFLICT.title);
    expect(screen.queryByRole('dialog', { name: FORCE_TITLE })).toBeNull();
    await advance(AUTOSAVE_MS * 2);
    expect(callsOf(http, 'POST', publishPath)).toHaveLength(2);
  });
});

// ───────────────────────── 발행 글 충돌의 즉시 반영 필드(slug·Featured)는 서버 값 (자체 검사 1 판정) ─────────────────────────

const SERVER_SLUG = 'server-new-slug';
const IMMEDIATE_FIELDS = /주소|Featured|slug/;

/** 서버(latest)에서 즉시 반영 필드가 내 화면과 다르게 바뀐 상태. */
const withServerImmediateFields = (latest: AdminPostDetail): AdminPostDetail => ({
  ...latest,
  post: { ...latest.post, slug: SERVER_SLUG, isFeatured: true },
});

const REVISION_SCENARIOS = SCENARIOS.filter(
  (scenario) => scenario.initial.post.state === 'PUBLISHED',
);

describe.each(REVISION_SCENARIOS)('발행 글 충돌 $code · $name: slug·Featured는 서버 값', (base) => {
  const scenario: Scenario = { ...base, latest: withServerImmediateFields(base.latest) };
  const copy = COPY[scenario.code];

  it('변경 비교 목록에 주소·Featured가 나오지 않고 제목·본문 차이는 그대로 나온다', async () => {
    const dialog = await conflictOpened(scenario);

    expect(compareText(dialog)).not.toMatch(IMMEDIATE_FIELDS);
    expect(compareText(dialog)).toMatch(/제목:?\s*다른 탭 제목\s*→\s*내 제목/);
    expect(preText(dialog)).toContain('- 다른 탭 문단');
    expect(preText(dialog)).toContain('+ 내 문단');
  });

  it('[서버 버전 불러오기] 뒤 화면의 주소·Featured는 서버 값이다', async () => {
    await conflictOpened(scenario);

    await user().click(button('서버 버전 불러오기'));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText(`/blog/${SERVER_SLUG}`)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Featured' })).toBeChecked();
  });

  it('[내 버전 적용] 요청 본문은 지금과 같고(slug·isFeatured 없음), 적용 뒤 화면의 주소·Featured는 서버 값이다', async () => {
    await conflictOpened(scenario);

    await user().click(button('내 버전 적용'));
    await user().click(
      within(await dialogNamed(CONFIRM_TITLE)).getByRole('button', { name: '확인' }),
    );

    await waitFor(() => expect(nonGetCalls()).toHaveLength(2));
    const body = bodyJsonOf(nonGetCalls()[1]!)!;
    expect(body).toMatchObject(scenario.apply.has);
    for (const key of [...scenario.apply.absent, 'slug', 'isFeatured']) {
      expect(body).not.toHaveProperty(key);
    }
    await flush();
    expect(titleInput()).toHaveValue(MINE_TITLE);
    expect(screen.getByText(`/blog/${SERVER_SLUG}`)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Featured' })).toBeChecked();
  });

  it('[나중에] 뒤 [충돌 다시 보기]로 다시 열어도 주소·Featured는 비교에 나오지 않는다', async () => {
    await conflictOpened(scenario);
    await user().click(button('나중에'));
    await user().click(await screen.findByRole('button', { name: '충돌 다시 보기' }));

    const reopened = await dialogNamed(copy.title);

    expect(compareText(reopened)).not.toMatch(IMMEDIATE_FIELDS);
  });
});

describe('발행 글 강제 발행 확인창: slug·Featured는 비교에 나오지 않는다', () => {
  it('최신 공개본의 주소·Featured가 작업본(내 화면)과 달라도 비교 목록에는 제목 차이만 나온다', async () => {
    const publishPath = postPath(POST_ID, '/draft/publish');
    api = new FakePostApi({
      post: publishedPost({ version: 3 }),
      draft: postDraft({ version: 2 }),
    });
    api.install(http);
    injectConflict(api, {
      method: 'POST',
      path: publishPath,
      code: 'DRAFT_BASE_OUTDATED',
      latest: withServerImmediateFields({
        post: publishedPost({ version: 5, title: '최신 공개본 제목' }),
        draft: postDraft({ version: 2 }),
      }),
    });
    await openEditor('작업본 제목');
    await user().click(button('수정사항 발행'));
    await confirmIfAsked();

    const dialog = await dialogNamed(FORCE_TITLE);

    expect(compareText(dialog)).not.toMatch(IMMEDIATE_FIELDS);
    expect(compareText(dialog)).toMatch(/제목:?\s*최신 공개본 제목\s*→\s*작업본 제목/);
    await user().click(within(dialog).getByRole('button', { name: '그래도 발행' }));
    await waitFor(() => expect(callsOf(http, 'POST', publishPath)).toHaveLength(2));
    expect(bodyJsonOf(callsOf(http, 'POST', publishPath)[1]!)).toEqual({
      draftId: DRAFT_ID,
      expectedVersion: 2,
      force: true,
      confirmedPostVersion: 5,
    });
  });
});

describe('초안 충돌(PATCH VERSION_CONFLICT): slug·Featured는 지금처럼 비교하고 적용한다 (회귀)', () => {
  const draftScenario: Scenario = {
    ...SCENARIOS[0]!,
    latest: {
      post: adminPost({
        version: 5,
        title: SERVER_TITLE,
        contentMd: SERVER_BODY,
        slug: SERVER_SLUG,
        isFeatured: false,
      }),
      draft: null,
    },
  };
  const MY_SLUG = 'my-own-slug';

  async function openWithMyImmediateFields() {
    await prepare(draftScenario);
    await editAsMine();
    const actor = user();
    const slugBox = screen.getByRole('textbox', { name: '주소(slug)' });
    await actor.clear(slugBox);
    await actor.type(slugBox, MY_SLUG);
    await actor.click(screen.getByRole('checkbox', { name: 'Featured' }));
    await saveNow();
    return dialogNamed(COPY.VERSION_CONFLICT.title);
  }

  it('비교 목록에 주소·Featured 차이가 서버 값 → 내 값으로 나온다', async () => {
    const dialog = await openWithMyImmediateFields();

    expect(compareText(dialog)).toMatch(new RegExp(`주소:?\\s*${SERVER_SLUG}\\s*→\\s*${MY_SLUG}`));
    expect(compareText(dialog)).toMatch(/Featured:?\s*아니오\s*→\s*예/);
  });

  it('[내 버전 적용]은 PATCH에 slug·isFeatured를 싣고 화면 값도 내 값이다', async () => {
    await openWithMyImmediateFields();

    await user().click(button('내 버전 적용'));
    await user().click(
      within(await dialogNamed(CONFIRM_TITLE)).getByRole('button', { name: '확인' }),
    );

    await waitFor(() => expect(nonGetCalls()).toHaveLength(2));
    expect(bodyJsonOf(nonGetCalls()[1]!)).toEqual({
      title: MINE_TITLE,
      contentMd: MINE_BODY,
      slug: MY_SLUG,
      isFeatured: true,
      expectedVersion: 5,
    });
    await flush();
    expect(screen.getByRole('textbox', { name: '주소(slug)' })).toHaveValue(MY_SLUG);
    expect(screen.getByRole('checkbox', { name: 'Featured' })).toBeChecked();
  });
});

// ───────────────────────── 거부: latest 없음·401 ─────────────────────────

describe('409인데 latest가 없다 (규약 1)', () => {
  it.each([
    {
      name: 'draft PATCH VERSION_CONFLICT',
      post: () => adminPost(),
      draft: null,
      method: 'PATCH',
      path: postPath(POST_ID),
      code: 'VERSION_CONFLICT',
    },
    {
      name: 'revision PUT DRAFT_EXISTS',
      post: () => publishedPost(),
      draft: null,
      method: 'PUT',
      path: postPath(POST_ID, '/draft'),
      code: 'DRAFT_EXISTS',
    },
    {
      name: 'revision PUT POST_CHANGED',
      post: () => publishedPost(),
      draft: null,
      method: 'PUT',
      path: postPath(POST_ID, '/draft'),
      code: 'POST_CHANGED',
    },
  ])(
    '$name → 문구 안내(role="alert")만, 확인창 없음, 자동저장 멈춤',
    async ({ post, draft, method, path, code }) => {
      api = new FakePostApi({ post: post(), draft });
      api.install(http);
      api.once(method, path, () => errorResponse(409, code));
      await openEditor('서버 제목');
      await editAsMine();

      await saveNow();

      expect(await screen.findByRole('alert')).toHaveTextContent(/새로고침/);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByRole('button', { name: '충돌 다시 보기' })).toBeNull();
      await setSource('충돌 뒤 본문');
      await advance(AUTOSAVE_MS * 3);
      expect(nonGetCalls()).toHaveLength(1);
    },
  );

  it('수정사항 발행 DRAFT_BASE_OUTDATED → 강제 발행 확인창 없이 문구 안내만, force 요청 없음', async () => {
    api = new FakePostApi({ post: publishedPost(), draft: postDraft() });
    api.install(http);
    api.once('POST', postPath(POST_ID, '/draft/publish'), () =>
      errorResponse(409, 'DRAFT_BASE_OUTDATED'),
    );
    await openEditor('작업본 제목');

    await user().click(button('수정사항 발행'));
    await confirmIfAsked();

    expect(await screen.findByRole('alert')).toHaveTextContent(/공개본이 바뀌었습니다/);
    expect(screen.queryByRole('dialog')).toBeNull();
    await advance(AUTOSAVE_MS * 2);
    expect(callsOf(http, 'POST', postPath(POST_ID, '/draft/publish'))).toHaveLength(1);
  });
});

describe('401 (기존 동작)', () => {
  let location: LocationMock;

  beforeEach(() => {
    installFakeBroadcastChannel();
    location = mockLocation('/admin/posts/12');
  });

  afterEach(() => {
    location.restore();
  });

  it('저장 중 401이면 충돌 확인창을 열지 않고 요청을 다시 보내지 않는다', async () => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    http.respondWith((call) =>
      call.path.startsWith('/api/auth/')
        ? errorResponse(401, 'UNAUTHORIZED')
        : call.method === 'PATCH'
          ? errorResponse(401, 'UNAUTHORIZED')
          : api.handle(call),
    );
    await openEditor('서버 제목');
    await editAsMine();

    await saveNow();
    await flush();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: '충돌 다시 보기' })).toBeNull();
    expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1);
    await advance(AUTOSAVE_MS * 2);
    expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1);
  });
});

// conflictResponse는 하네스 도구 자체의 모양을 한 번 확인한다(테스트 도구 회귀).
describe('하네스 conflictResponse', () => {
  it('상태 409와 오류 본문(code)·latest를 담는다', async () => {
    const latest: AdminPostDetail = { post: adminPost({ version: 9 }), draft: null };

    const response = conflictResponse('VERSION_CONFLICT', latest);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      statusCode: 409,
      code: 'VERSION_CONFLICT',
      latest,
    });
  });
});
