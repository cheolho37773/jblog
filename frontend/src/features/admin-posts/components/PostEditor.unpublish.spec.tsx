import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bodyJsonOf,
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import {
  AUTOSAVE_MS,
  button,
  openEditor,
  POST_ID,
  pressEscape,
  resetEditorEnv,
  titleInput,
  typeTitle,
  user,
} from '../../../../test/admin/editor-env';
import {
  adminPost,
  type AdminPostDetail,
  advance,
  callsOf,
  chooseEditorAction,
  deferred,
  DRAFT_ID,
  editorMenuButton,
  editorStates,
  FakePostApi,
  flush,
  injectConflict,
  isEditorActionDisabled,
  NEXT_DRAFT_ID,
  politeText,
  postDraft,
  postPath,
  publishedPost,
  queryEditorMenuButton,
  saveCalls,
  scheduledPost,
  setSource,
  sourceInput,
} from '../../../../test/admin/post-editor-harness';

/**
 * M3-12b2 ① 선작성: 에디터 비공개 전환 (지시서 동작 규약 7·8·2·10).
 * - revision 동작 줄의 [비공개로 전환]. 작업본이 없으면 확인창("글을 비공개로 바꿀까요?") → { expectedVersion }.
 * - 작업본이 있으면 UnpublishDialog: 합침이면 남은 편집을 먼저 작업본에 저장한 뒤 { expectedVersion, mergeDraft: true, draftId, expectedDraftVersion },
 *   버림이면 대기 중인 자동저장을 취소하고 저장 없이 { ..., mergeDraft: false, ... }. 흐름 전체를 잠근다.
 * - 성공 → 초안 모드로 다시 시작(PATCH 저장, 주소 칸·Featured가 초안 입력). 백업: 합침은 발행과 같은 규칙, 버림은 항상 지움.
 * - DRAFT_BASE_OUTDATED(합침) → 비공개용 강제 확인창 → force·confirmedPostVersion 재요청, 재 409(VERSION_CONFLICT+같은 작업본)면 재확인.
 * - VERSION_CONFLICT·DRAFT_REPLACED·DRAFT_EXISTS → M3-12b1 충돌 확인창(버림 흐름이면 [내 버전 적용] 없음). POST_NOT_PUBLISHED → 문구 안내 + 자동저장 멈춤. 401 안내 없음.
 */

const http = installHttpMock();

vi.mock('next/navigation', async () =>
  (await import('../../../../test/admin/editor-env')).nextNavigationMock(),
);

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

vi.mock('@/lib/markdown-editor/render-preview', () => ({
  renderPreview: async () => ({ ok: true, node: null }),
  MAX_PREVIEW_CHARS: 200_000,
}));

const UNPUBLISH = postPath(POST_ID, '/unpublish');
const DRAFT_PATH = postPath(POST_ID, '/draft');
const FEATURED = postPath(POST_ID, '/featured');
const BACKUP_KEY = `draft:${POST_ID}`;
const TITLE = '글을 비공개로 바꿀까요?';
const MERGE = '작업본을 본문에 합치고 비공개';
const DISCARD = '작업본을 버리고 비공개';
const STATE_CHANGED_ALERT = '글 상태가 바뀌었습니다. 새로고침해 최신 상태를 확인하세요.';
const FORCE_TITLE = '공개본이 바뀌었습니다';
const FORCE_DESCRIPTION =
  '작업본을 만든 뒤 공개된 글이 바뀌었습니다. 비공개로 바꾸면 아래 공개본 대신 내 작업본이 초안 본문이 됩니다.';
const RETRIED_TEXT = '그사이 공개본이 또 바뀌었습니다. 다시 확인해 주세요.';
const MINE_TITLE = '내가 고친 제목';
const MINE_BODY = '## 합칠 본문\n\n내 문단';

let api: FakePostApi;

const serverDraft = (overrides: Parameters<typeof postDraft>[0] = {}) =>
  postDraft({ version: 2, baseVersion: 3, ...overrides });

function setup(
  post = publishedPost({ version: 3 }),
  draft: ReturnType<typeof postDraft> | null = null,
) {
  api = new FakePostApi({ post, draft });
  api.install(http);
}

const unpublishCalls = () => callsOf(http, 'POST', UNPUBLISH);
const bodyOf = (index = 0) => bodyJsonOf(unpublishCalls()[index]!);
const dialogNamed = (name: string) => screen.findByRole('dialog', { name });

async function openUnpublishDialog() {
  chooseEditorAction('비공개로 전환');
  return dialogNamed(TITLE);
}

/** 작업본이 있을 때: 라디오를 고르고 [비공개로 전환]을 누른다. */
async function unpublishWith(choice: 'merge' | 'discard') {
  const dialog = await openUnpublishDialog();
  await user().click(
    within(dialog).getByRole('radio', { name: choice === 'merge' ? MERGE : DISCARD }),
  );
  await user().click(within(dialog).getByRole('button', { name: '비공개로 전환' }));
  await flush();
}

/** 작업본이 없을 때: 확인창의 [확인]. */
async function unpublishConfirmed() {
  const dialog = await openUnpublishDialog();
  await user().click(within(dialog).getByRole('button', { name: '확인' }));
  await flush();
}

const becameDraftMode = () =>
  waitFor(() => expect(screen.getByRole('textbox', { name: '주소(slug)' })).toBeInTheDocument());

beforeEach(() => {
  resetEditorEnv(http);
});

afterEach(() => {
  vi.useRealTimers();
});

// ───────────────────────── 작업본이 없을 때 (규약 7·8) ─────────────────────────

describe('작업본이 없는 발행 글', () => {
  it('발행 글의 ⋯ 메뉴에 [비공개로 전환]이 있고, 초안 모드에는 ⋯ 메뉴가 없다', async () => {
    setup();
    const { unmount } = await openEditor('서버 제목');
    expect(isEditorActionDisabled('비공개로 전환')).toBe(false);
    unmount();

    setup(adminPost({ state: 'DRAFT', version: 3 }));
    await openEditor('서버 제목');
    expect(queryEditorMenuButton()).toBeNull();
  });

  it('예약 글의 ⋯ 메뉴에도 [비공개로 전환]이 있다', async () => {
    setup(scheduledPost({ version: 2 }));
    await openEditor('서버 제목');

    expect(isEditorActionDisabled('비공개로 전환')).toBe(false);
  });

  it('확인창 제목·설명을 보이고 [확인] → POST .../unpublish { expectedVersion } 만 보낸다(CSRF)', async () => {
    setup(publishedPost({ version: 3 }));
    await openEditor('서버 제목');

    const dialog = await openUnpublishDialog();
    expect(within(dialog).getByText('공개 사이트에서 내려가고 초안이 됩니다.')).toBeInTheDocument();
    await user().click(within(dialog).getByRole('button', { name: '확인' }));
    await flush();

    expect(unpublishCalls()).toHaveLength(1);
    expect(bodyOf()).toEqual({ expectedVersion: 3 });
    expect(hasCsrfHeader(unpublishCalls()[0]!)).toBe(true);
  });

  it('성공하면 초안 모드로 다시 시작한다: 주소 입력 칸, [주소 변경]·[비공개로 전환] 없음, 성공 안내', async () => {
    setup(publishedPost({ version: 3 }));
    await openEditor('서버 제목');

    await unpublishConfirmed();

    await becameDraftMode();
    expect(screen.getByRole('textbox', { name: '주소(slug)' })).toHaveValue('published-post');
    expect(screen.queryByRole('button', { name: '주소 변경' })).toBeNull();
    expect(queryEditorMenuButton()).toBeNull();
    expect(politeText()).toContain('글을 비공개로 바꿨습니다.');
    expect(editorStates()).toEqual(['초안']);
  });

  it('초안 모드로 바뀐 뒤 저장은 PATCH(공개본 version +1)이고 PUT 작업본이 아니다', async () => {
    setup(publishedPost({ version: 3 }));
    await openEditor('서버 제목');
    await unpublishConfirmed();
    await becameDraftMode();

    await typeTitle('초안이 된 뒤 제목');
    await user().click(button('임시저장'));
    await flush();

    const [patch] = callsOf(http, 'PATCH', postPath(POST_ID));
    expect(bodyJsonOf(patch!)).toMatchObject({ expectedVersion: 4, title: '초안이 된 뒤 제목' });
    expect(callsOf(http, 'PUT', DRAFT_PATH)).toHaveLength(0);
  });

  it('[취소]·Esc는 요청 없이 닫는다', async () => {
    setup();
    await openEditor('서버 제목');
    const dialog = await openUnpublishDialog();

    await user().click(within(dialog).getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    const again = await openUnpublishDialog();
    pressEscape(again);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(unpublishCalls()).toHaveLength(0);
    expect(screen.getByRole('textbox', { name: '제목' })).toBeInTheDocument();
  });

  it('POST_NOT_PUBLISHED: 문구 안내 + 자동저장 멈춤', async () => {
    setup();
    injectConflict(api, {
      method: 'POST',
      path: UNPUBLISH,
      code: 'POST_NOT_PUBLISHED',
      latest: { post: adminPost({ version: 4, state: 'DRAFT' }), draft: null },
    });
    await openEditor('서버 제목');

    await unpublishConfirmed();

    expect(await screen.findByRole('alert')).toHaveTextContent(STATE_CHANGED_ALERT);
    await typeTitle('멈춘 뒤 편집');
    await advance(AUTOSAVE_MS * 2);
    expect(saveCalls(http)).toHaveLength(0);
    expect(unpublishCalls()).toHaveLength(1);
  });

  it('작업본 없는 비공개 확인창을 [취소]로 닫으면 포커스가 ⋯ 버튼으로 돌아오고 요청은 없다', async () => {
    setup();
    await openEditor('서버 제목');

    const dialog = await openUnpublishDialog();
    await user().click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(editorMenuButton()).toHaveFocus();
    expect(unpublishCalls()).toHaveLength(0);
  });

  it('작업본 없는 비공개 확인창을 Esc로 닫아도 포커스가 ⋯ 버튼으로 돌아온다', async () => {
    setup();
    await openEditor('서버 제목');

    const dialog = await openUnpublishDialog();
    // 브라우저의 showModal은 첫 버튼(취소)으로 포커스를 옮긴다. jsdom은 그러지 않아 같은 상태를 만든다.
    within(dialog).getByRole('button', { name: '취소' }).focus();
    // jsdom은 Esc로 <dialog>를 닫지 않는다. 브라우저가 Esc에 보내는 close 이벤트를 직접 보낸다.
    fireEvent(dialog, new Event('close'));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(editorMenuButton()).toHaveFocus();
  });

  it('작업본 없는 글의 VERSION_CONFLICT도 충돌 확인창으로 알리고 다시 보내지 않는다', async () => {
    setup();
    injectConflict(api, {
      method: 'POST',
      path: UNPUBLISH,
      code: 'VERSION_CONFLICT',
      latest: { post: publishedPost({ version: 5, title: '다른 곳이 바꾼 제목' }), draft: null },
    });
    await openEditor('서버 제목');

    await unpublishConfirmed();

    expect(await dialogNamed('다른 곳에서 먼저 저장했습니다')).toBeInTheDocument();
    await advance(AUTOSAVE_MS * 2);
    expect(unpublishCalls()).toHaveLength(1);
  });

  describe('401', () => {
    let location: LocationMock;
    beforeEach(() => {
      installFakeBroadcastChannel();
      location = mockLocation(`/admin/posts/${POST_ID}`);
    });
    afterEach(() => location.restore());

    it('안내도 확인창도 없고 다시 보내지 않는다', async () => {
      setup();
      http.respondWith((call) =>
        call.path.startsWith('/api/auth/') || call.path === UNPUBLISH
          ? errorResponse(401, 'UNAUTHORIZED')
          : api.handle(call),
      );
      await openEditor('서버 제목');

      await unpublishConfirmed();
      await advance(AUTOSAVE_MS * 2);

      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(unpublishCalls()).toHaveLength(1);
    });
  });
});

// ───────────────────────── 작업본이 있을 때 (규약 7·8) ─────────────────────────

describe('작업본이 있는 발행 글: UnpublishDialog', () => {
  it('라디오 그룹 "작업본 처리"에 선택이 없고 [비공개로 전환]이 비활성이다', async () => {
    setup(publishedPost({ version: 3 }), serverDraft());
    await openEditor('작업본 제목');

    const dialog = await openUnpublishDialog();

    const group = within(dialog).getByRole('radiogroup', { name: '작업본 처리' });
    for (const radio of within(group).getAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(within(dialog).getByRole('button', { name: '비공개로 전환' })).toBeDisabled();
    expect(unpublishCalls()).toHaveLength(0);
  });

  it('고르지 않고 [취소]·Esc하면 어떤 요청도 나가지 않는다', async () => {
    setup(publishedPost({ version: 3 }), serverDraft());
    await openEditor('작업본 제목');
    const dialog = await openUnpublishDialog();

    await user().click(within(dialog).getByRole('button', { name: '취소' }));
    pressEscape(await openUnpublishDialog());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(http.calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });
});

describe('합침 (mergeDraft: true)', () => {
  it('편집한 내용을 먼저 작업본에 저장(PUT)한 뒤 저장된 작업본 version으로 비공개 요청을 보낸다', async () => {
    setup(publishedPost({ version: 3 }), serverDraft());
    await openEditor('작업본 제목');
    await typeTitle(MINE_TITLE);
    await setSource(MINE_BODY);

    await unpublishWith('merge');

    await waitFor(() => expect(unpublishCalls()).toHaveLength(1));
    const puts = callsOf(http, 'PUT', DRAFT_PATH);
    expect(puts).toHaveLength(1);
    expect(bodyJsonOf(puts[0]!)).toMatchObject({
      draftId: DRAFT_ID,
      expectedVersion: 2,
      title: MINE_TITLE,
      contentMd: MINE_BODY,
    });
    expect(http.calls.indexOf(puts[0]!)).toBeLessThan(http.calls.indexOf(unpublishCalls()[0]!));
    expect(bodyOf()).toEqual({
      expectedVersion: 3,
      mergeDraft: true,
      draftId: DRAFT_ID,
      expectedDraftVersion: 3,
    });
  });

  it('저장할 편집이 없으면 저장 없이 지금 작업본 version으로 보낸다', async () => {
    setup(publishedPost({ version: 3 }), serverDraft());
    await openEditor('작업본 제목');

    await unpublishWith('merge');

    await waitFor(() => expect(unpublishCalls()).toHaveLength(1));
    expect(saveCalls(http)).toHaveLength(0);
    expect(bodyOf()).toEqual({
      expectedVersion: 3,
      mergeDraft: true,
      draftId: DRAFT_ID,
      expectedDraftVersion: 2,
    });
  });

  it('성공하면 초안 모드가 되어 합쳐진 내용이 보이고, 같은 내용의 백업은 남지 않는다', async () => {
    setup(publishedPost({ version: 3 }), serverDraft());
    await openEditor('작업본 제목');
    await typeTitle(MINE_TITLE);
    await setSource(MINE_BODY);
    await advance(2_100);
    expect(window.localStorage.getItem(BACKUP_KEY)).not.toBeNull();

    await unpublishWith('merge');

    await becameDraftMode();
    expect(titleInput()).toHaveValue(MINE_TITLE);
    expect(await sourceInput()).toHaveValue(MINE_BODY);
    expect(politeText()).toContain('글을 비공개로 바꿨습니다.');
    expect(window.localStorage.getItem(BACKUP_KEY)).toBeNull();
    expect(screen.queryByText('저장되지 않은 내용이 있습니다')).toBeNull();
  });

  it('합침 전 저장이 충돌하면 충돌 확인창으로 끝나고 비공개 요청은 나가지 않는다', async () => {
    setup(publishedPost({ version: 3 }), serverDraft());
    injectConflict(api, {
      method: 'PUT',
      path: DRAFT_PATH,
      code: 'VERSION_CONFLICT',
      latest: {
        post: publishedPost({ version: 3 }),
        draft: serverDraft({ version: 4, title: '다른 탭 작업본' }),
      },
    });
    await openEditor('작업본 제목');
    await typeTitle(MINE_TITLE);

    await unpublishWith('merge');

    expect(await dialogNamed('다른 곳에서 먼저 저장했습니다')).toBeInTheDocument();
    expect(unpublishCalls()).toHaveLength(0);
  });
});

describe('버림 (mergeDraft: false)', () => {
  it('저장 없이 보내고(편집 중이어도) 대기 중이던 자동저장도 나가지 않는다', async () => {
    setup(publishedPost({ version: 3 }), serverDraft());
    await openEditor('작업본 제목');
    await typeTitle(MINE_TITLE);

    await unpublishWith('discard');
    await advance(AUTOSAVE_MS * 2);

    expect(saveCalls(http)).toHaveLength(0);
    expect(unpublishCalls()).toHaveLength(1);
    expect(bodyOf()).toEqual({
      expectedVersion: 3,
      mergeDraft: false,
      draftId: DRAFT_ID,
      expectedDraftVersion: 2,
    });
  });

  it('성공하면 초안 모드가 되어 편집 내용 대신 마지막 공개본 내용이 보이고, 백업은 항상 지워진다', async () => {
    setup(publishedPost({ version: 3, title: '마지막 공개본 제목' }), serverDraft());
    await openEditor('작업본 제목');
    await typeTitle(MINE_TITLE);
    await advance(2_100);
    expect(window.localStorage.getItem(BACKUP_KEY)).not.toBeNull();

    await unpublishWith('discard');

    await becameDraftMode();
    expect(titleInput()).toHaveValue('마지막 공개본 제목');
    expect(politeText()).toContain('글을 비공개로 바꿨습니다.');
    expect(window.localStorage.getItem(BACKUP_KEY)).toBeNull();
    expect(screen.queryByText('저장되지 않은 내용이 있습니다')).toBeNull();
  });
});

// ───────────────────────── 직렬화·잠금 (규약 2·7) ─────────────────────────

describe('요청 중 잠금', () => {
  it('비공개 요청 중에는 입력·즉시 반영·발행·폐기 버튼이 잠기고 다른 요청이 나가지 않는다', async () => {
    setup(publishedPost({ version: 3 }), serverDraft());
    const pending = deferred();
    api.once('POST', UNPUBLISH, () => pending.promise);
    await openEditor('작업본 제목');

    await unpublishWith('discard');

    expect(unpublishCalls()).toHaveLength(1);
    expect(titleInput()).toHaveAttribute('readonly');
    expect(screen.getByRole('switch', { name: 'Featured' })).toBeDisabled();
    for (const name of ['주소 변경', '수정사항 발행', '임시저장']) {
      expect(button(name)).toBeDisabled();
    }
    for (const name of ['작업본 폐기', '비공개로 전환']) {
      expect(isEditorActionDisabled(name), name).toBe(true);
    }
    await user().click(button('임시저장'));
    await advance(AUTOSAVE_MS);
    expect(http.calls.filter((call) => call.method !== 'GET')).toHaveLength(1);

    pending.resolve(
      jsonResponse(200, { post: adminPost({ version: 4, state: 'DRAFT' }), draft: null }),
    );
    await flush();
    await becameDraftMode();
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(0);
  });
});

// ───────────────────────── 강제 비공개 (규약 8) ─────────────────────────

describe('DRAFT_BASE_OUTDATED → 강제 확인', () => {
  /** 직접 Featured를 바꿔 공개본 version이 작업본 기준(3)보다 새로워진 상태(서버가 합침을 거부하는 상황). */
  async function openOutdated() {
    const draft = serverDraft();
    setup(publishedPost({ version: 3 }), draft);
    await openEditor('작업본 제목');
    await user().click(screen.getByRole('switch', { name: 'Featured' }));
    await flush();
    return draft;
  }

  const latestWith = (draft: ReturnType<typeof postDraft>, version: number): AdminPostDetail => ({
    post: publishedPost({ version, isFeatured: true, title: `최신 공개본 제목 ${version}` }),
    draft,
  });

  it('합침이 거부되면 비공개용 강제 확인창(제목·설명·[그래도 비공개]·[취소])과 최신 공개본 비교를 연다', async () => {
    const draft = await openOutdated();
    injectConflict(api, {
      method: 'POST',
      path: UNPUBLISH,
      code: 'DRAFT_BASE_OUTDATED',
      latest: latestWith(draft, 4),
    });

    await unpublishWith('merge');

    const dialog = await dialogNamed(FORCE_TITLE);
    expect(within(dialog).getByText(FORCE_DESCRIPTION)).toBeInTheDocument();
    const names = within(dialog)
      .getAllByRole('button')
      .map((item) => item.textContent?.trim())
      .sort();
    expect(names).toEqual(['그래도 비공개', '취소']);
    expect(within(dialog).getByRole('region', { name: '변경 비교' })).toHaveTextContent(
      '최신 공개본 제목 4',
    );
    expect(unpublishCalls()).toHaveLength(1);
    await advance(AUTOSAVE_MS * 2);
    expect(unpublishCalls()).toHaveLength(1);
  });

  it('[그래도 비공개] → force·confirmedPostVersion(확인창에 보인 공개본 version)으로 다시 보내고 성공하면 초안 모드', async () => {
    const draft = await openOutdated();
    injectConflict(api, {
      method: 'POST',
      path: UNPUBLISH,
      code: 'DRAFT_BASE_OUTDATED',
      latest: latestWith(draft, 4),
    });
    await unpublishWith('merge');
    const dialog = await dialogNamed(FORCE_TITLE);

    await user().click(within(dialog).getByRole('button', { name: '그래도 비공개' }));
    await flush();

    await waitFor(() => expect(unpublishCalls()).toHaveLength(2));
    expect(bodyOf(1)).toEqual({
      expectedVersion: 4,
      mergeDraft: true,
      draftId: DRAFT_ID,
      expectedDraftVersion: 2,
      force: true,
      confirmedPostVersion: 4,
    });
    await becameDraftMode();
    expect(politeText()).toContain('글을 비공개로 바꿨습니다.');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('그사이 공개본이 또 바뀌면(재 409) 새 내용과 재확인 안내로 다시 열리고, 사용자가 다시 고르기 전에는 보내지 않는다', async () => {
    const draft = await openOutdated();
    injectConflict(api, {
      method: 'POST',
      path: UNPUBLISH,
      code: 'DRAFT_BASE_OUTDATED',
      latest: latestWith(draft, 4),
    });
    // 실제 서버는 공개본 version을 작업본보다 먼저 검사한다(M3-06 규약 6). 강제 요청의 expectedVersion은 확인창의
    // 공개본 version(4)이라 공개본이 또 바뀌면 DRAFT_BASE_OUTDATED가 아니라 VERSION_CONFLICT(+같은 작업본)가 온다(Codex r3).
    injectConflict(api, {
      method: 'POST',
      path: UNPUBLISH,
      code: 'VERSION_CONFLICT',
      latest: latestWith(draft, 6),
    });
    await unpublishWith('merge');
    await user().click(
      within(await dialogNamed(FORCE_TITLE)).getByRole('button', { name: '그래도 비공개' }),
    );
    await flush();

    const again = await dialogNamed(FORCE_TITLE);
    expect(within(again).getByRole('alert')).toHaveTextContent(RETRIED_TEXT);
    expect(within(again).getByRole('region', { name: '변경 비교' })).toHaveTextContent(
      '최신 공개본 제목 6',
    );
    await advance(AUTOSAVE_MS * 2);
    expect(unpublishCalls()).toHaveLength(2);

    await user().click(within(again).getByRole('button', { name: '그래도 비공개' }));
    await flush();
    await waitFor(() => expect(unpublishCalls()).toHaveLength(3));
    expect(bodyOf(2)).toMatchObject({ force: true, confirmedPostVersion: 6, mergeDraft: true });
    await becameDraftMode();
  });

  it('[취소]하면 보내지 않고 닫으며, 작업본 자동저장은 멈추지 않는다', async () => {
    const draft = await openOutdated();
    injectConflict(api, {
      method: 'POST',
      path: UNPUBLISH,
      code: 'DRAFT_BASE_OUTDATED',
      latest: latestWith(draft, 4),
    });
    await unpublishWith('merge');
    const dialog = await dialogNamed(FORCE_TITLE);

    await user().click(within(dialog).getByRole('button', { name: '취소' }));
    await typeTitle('취소 뒤 편집');
    await advance(AUTOSAVE_MS + 1_000);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(unpublishCalls()).toHaveLength(1);
    expect(callsOf(http, 'PUT', DRAFT_PATH)).toHaveLength(1);
  });
});

// ───────────────────────── 충돌 → M3-12b1 확인창 (규약 8) ─────────────────────────

describe('비공개 중 충돌은 충돌 확인창으로', () => {
  const COPY = {
    VERSION_CONFLICT: '다른 곳에서 먼저 저장했습니다',
    DRAFT_REPLACED: '작업본이 새로 만들어졌습니다',
    DRAFT_EXISTS: '이미 작업본이 있습니다',
  } as const;

  const replaced = () =>
    serverDraft({ draftId: NEXT_DRAFT_ID, version: 1, title: '다른 탭 작업본' });
  const latestOf = (): AdminPostDetail => ({
    post: publishedPost({ version: 3 }),
    draft: replaced(),
  });

  it.each(
    (['VERSION_CONFLICT', 'DRAFT_REPLACED', 'DRAFT_EXISTS'] as const).flatMap((code) =>
      (['merge', 'discard'] as const).map((choice) => [code, choice] as const),
    ),
  )('%s (%s): 확인창을 열고 자동으로 다시 보내지 않는다', async (code, choice) => {
    setup(publishedPost({ version: 3 }), serverDraft());
    injectConflict(api, { method: 'POST', path: UNPUBLISH, code, latest: latestOf() });
    await openEditor('작업본 제목');

    await unpublishWith(choice);

    const dialog = await dialogNamed(COPY[code]);
    const apply = within(dialog).queryByRole('button', { name: '내 버전 적용' });
    if (choice === 'merge') expect(apply).toBeInTheDocument();
    else expect(apply).toBeNull();
    expect(within(dialog).getByRole('button', { name: '서버 버전 불러오기' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '나중에' })).toBeInTheDocument();
    await advance(AUTOSAVE_MS * 2);
    expect(unpublishCalls()).toHaveLength(1);
  });

  it('버림 흐름의 충돌에서 [서버 버전 불러오기]는 서버 작업본으로 다시 시작한다', async () => {
    setup(publishedPost({ version: 3 }), serverDraft());
    injectConflict(api, {
      method: 'POST',
      path: UNPUBLISH,
      code: 'DRAFT_REPLACED',
      latest: latestOf(),
    });
    await openEditor('작업본 제목');
    await unpublishWith('discard');
    const dialog = await dialogNamed(COPY.DRAFT_REPLACED);

    await user().click(within(dialog).getByRole('button', { name: '서버 버전 불러오기' }));

    await waitFor(() => expect(titleInput()).toHaveValue('다른 탭 작업본'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(unpublishCalls()).toHaveLength(1);
  });
});

// ───────────────────────── 작업본이 사라진 뒤 비공개 400 (오케스트레이터 판정) ─────────────────────────

describe('작업본 선택으로 보낸 비공개가 400이면 최신 상태를 다시 읽어 판정한다', () => {
  const BAD_REQUEST_ALERT = '입력 내용을 확인해 주세요. 형식에 맞지 않는 값이 있습니다.';
  const detailGets = () => callsOf(http, 'GET', postPath(POST_ID));

  /** 다른 곳이 작업본을 폐기했거나(draft null) 새로 만든(다른 draftId) 상태에서 400이 난다. */
  async function failWith400(
    afterOtherSide: ReturnType<typeof postDraft> | null,
    choice: 'merge' | 'discard',
  ) {
    setup(publishedPost({ version: 3 }), serverDraft());
    api.once('POST', UNPUBLISH, () => {
      api.draft = afterOtherSide;
      return errorResponse(400, 'VALIDATION_FAILED');
    });
    await openEditor('작업본 제목');
    await unpublishWith(choice);
  }

  it.each([
    ['작업본이 폐기됨', null],
    [
      '작업본이 다른 draftId로 다시 만들어짐',
      postDraft({ draftId: NEXT_DRAFT_ID, version: 1, title: '다른 탭 작업본' }),
    ],
  ] as const)(
    '%s → DRAFT_REPLACED 충돌 확인창, 합침이면 [내 버전 적용] 있음',
    async (_name, other) => {
      await failWith400(other, 'merge');

      const dialog = await dialogNamed('작업본이 새로 만들어졌습니다');
      expect(within(dialog).getByRole('button', { name: '내 버전 적용' })).toBeInTheDocument();
      expect(unpublishCalls()).toHaveLength(1);
      expect(detailGets()).toHaveLength(2);
      await advance(AUTOSAVE_MS * 2);
      expect(unpublishCalls()).toHaveLength(1);
      expect(detailGets()).toHaveLength(2);
    },
  );

  it.each([
    ['작업본이 폐기됨', null],
    ['작업본이 다른 draftId로 다시 만들어짐', postDraft({ draftId: NEXT_DRAFT_ID, version: 1 })],
  ] as const)('%s + 버림 → 확인창에 [내 버전 적용]이 없다', async (_name, other) => {
    await failWith400(other, 'discard');

    const dialog = await dialogNamed('작업본이 새로 만들어졌습니다');
    expect(within(dialog).queryByRole('button', { name: '내 버전 적용' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: '서버 버전 불러오기' })).toBeInTheDocument();
    expect(unpublishCalls()).toHaveLength(1);
    expect(detailGets()).toHaveLength(2);
  });

  it('작업본이 그대로면 기존 400 안내(확인창 없음), 자동 재시도 없음', async () => {
    await failWith400(serverDraft(), 'discard');

    expect(await screen.findByRole('alert')).toHaveTextContent(BAD_REQUEST_ALERT);
    expect(screen.queryByRole('dialog')).toBeNull();
    await advance(AUTOSAVE_MS * 2);
    expect(unpublishCalls()).toHaveLength(1);
    expect(detailGets()).toHaveLength(2);
  });
});
