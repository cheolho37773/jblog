import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bodyJsonOf,
  errorResponse,
  installHttpMock,
  jsonResponse,
} from '../../../../test/admin/browser-mocks';
import {
  AUTOSAVE_MS,
  button,
  openEditor,
  POST_ID,
  resetEditorEnv,
  titleInput,
  typeTitle,
  user,
} from '../../../../test/admin/editor-env';
import {
  advance,
  beforeUnloadBlocked,
  callsOf,
  deferred,
  FakePostApi,
  flush,
  injectConflict,
  politeText,
  postDraft,
  postPath,
  publishedPost,
  saveCalls,
  scheduledPost,
  type AdminPostDetail,
} from '../../../../test/admin/post-editor-harness';

/**
 * M3-12b2 ③ 독립 검증 보강: 선작성 단계가 직접 다루지 않은 겹침·세션 끝남·충돌 중 동작.
 * - (b) 자동저장 진행 중·예약 중에 즉시 반영·비공개가 겹쳐 나가지 않고, 끝난 뒤 자동저장이 다시 나간다.
 * - (c) M3-12b1 충돌로 멈춘 동안(확인창·[나중에]) 즉시 반영·비공개가 막히거나 안전하고, 백업·이탈 경고가 유지된다.
 * - (d) 요청 대기 중 언마운트·다른 글로 바뀐 뒤 늦은 응답이 화면을 바꾸지 않는다.
 * - (e) 비공개 성공 뒤 초안 모드의 백업 규칙(합침=응답과 같은 백업만, 버림=항상)과 이후 PATCH 저장.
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

vi.mock('@/lib/markdown-preview/render-preview', () => ({
  renderPreview: async () => ({ ok: true, node: null }),
  MAX_PREVIEW_CHARS: 200_000,
}));

const FEATURED = postPath(POST_ID, '/featured');
const SLUG = postPath(POST_ID, '/slug');
const SCHEDULE = postPath(POST_ID, '/schedule');
const UNPUBLISH = postPath(POST_ID, '/unpublish');
const DRAFT_PATH = postPath(POST_ID, '/draft');
const BACKUP_KEY = `draft:${POST_ID}`;
const OTHER_ID = 13;
const BACKUP_DEBOUNCE_MS = 2_000;

let api: FakePostApi;

function setup(
  post = publishedPost({ version: 3 }),
  draft: ReturnType<typeof postDraft> | null = null,
) {
  api = new FakePostApi({ post, draft });
  api.install(http);
}

const serverDraft = (overrides: Parameters<typeof postDraft>[0] = {}) =>
  postDraft({ version: 2, baseVersion: 3, ...overrides });
const featuredBox = () => screen.getByRole('checkbox', { name: 'Featured' });
const nonGet = () => http.calls.filter((call) => call.method !== 'GET');
const backupOf = () => {
  const raw = window.localStorage.getItem(BACKUP_KEY);
  return raw === null ? null : (JSON.parse(raw) as { fields: Record<string, unknown> });
};

beforeEach(() => {
  resetEditorEnv(http);
});

afterEach(() => {
  vi.useRealTimers();
});

// ───────────────────────── (b) 자동저장과 즉시 반영의 직렬화 ─────────────────────────

describe('자동저장 진행 중에는 즉시 반영·비공개가 겹쳐 나가지 않는다', () => {
  async function holdAutosave(post = publishedPost({ version: 3 })) {
    setup(post);
    const pending = deferred();
    api.once('PUT', DRAFT_PATH, () => pending.promise);
    await openEditor('서버 제목');
    await typeTitle('자동저장되는 편집');
    await advance(AUTOSAVE_MS);
    expect(callsOf(http, 'PUT', DRAFT_PATH)).toHaveLength(1);
    return pending;
  }

  const resolveAutosave = (pending: ReturnType<typeof deferred>, post = publishedPost()) =>
    pending.resolve(
      jsonResponse(200, {
        post,
        draft: serverDraft({ version: 1, title: '자동저장되는 편집' }),
      }),
    );

  it('Featured·[주소 변경]·[비공개로 전환]이 비활성이고, 눌러도 요청이 나가지 않는다', async () => {
    const pending = await holdAutosave();

    for (const name of ['주소 변경', '비공개로 전환']) {
      expect(button(name)).toBeDisabled();
      await user().click(button(name));
    }
    expect(featuredBox()).toBeDisabled();
    await user().click(featuredBox());
    await flush();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(nonGet()).toHaveLength(1);

    resolveAutosave(pending, publishedPost({ version: 3 }));
    await flush();
    expect(nonGet()).toHaveLength(1);
    expect(button('주소 변경')).toBeEnabled();
    expect(featuredBox()).toBeEnabled();
  });

  it('예약 글의 [예약 변경]도 자동저장 중에는 비활성이고 요청이 나가지 않는다', async () => {
    const pending = await holdAutosave(scheduledPost({ version: 3 }));

    expect(button('예약 변경')).toBeDisabled();
    await user().click(button('예약 변경'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(callsOf(http, 'POST', SCHEDULE)).toHaveLength(0);

    resolveAutosave(pending, scheduledPost({ version: 3 }));
    await flush();
    expect(button('예약 변경')).toBeEnabled();
  });

  it('자동저장 시각이 되기 전에 누른 Featured가 진행 중이면 자동저장은 응답 뒤에야 나가고 편집은 보존된다', async () => {
    setup(publishedPost({ version: 3 }));
    const pending = deferred();
    api.once('PATCH', FEATURED, () => pending.promise);
    await openEditor('서버 제목');
    await typeTitle('즉시 반영 중에도 보존');

    await user().click(featuredBox());
    await flush();
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
    await advance(AUTOSAVE_MS * 2);
    expect(saveCalls(http)).toHaveLength(0);

    pending.resolve(
      jsonResponse(200, { post: publishedPost({ version: 4, isFeatured: true }), draft: null }),
    );
    await flush();
    await advance(AUTOSAVE_MS);

    const puts = callsOf(http, 'PUT', DRAFT_PATH);
    expect(puts).toHaveLength(1);
    expect(bodyJsonOf(puts[0]!)).toMatchObject({ title: '즉시 반영 중에도 보존' });
    expect(bodyJsonOf(puts[0]!)).toMatchObject({ expectedPostVersion: 4 });
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
    expect(titleInput()).toHaveValue('즉시 반영 중에도 보존');
  });

  it('즉시 반영 요청 중에 새로 입력한 편집도 끝난 뒤 자동저장이 다시 예약되어 나간다', async () => {
    setup(publishedPost({ version: 3 }));
    const pending = deferred();
    api.once('PATCH', FEATURED, () => pending.promise);
    await openEditor('서버 제목');

    await user().click(featuredBox());
    await flush();
    await typeTitle('요청 중에 쓴 제목');
    await advance(AUTOSAVE_MS);
    expect(saveCalls(http)).toHaveLength(0);

    pending.resolve(
      jsonResponse(200, { post: publishedPost({ version: 4, isFeatured: true }), draft: null }),
    );
    await flush();
    await advance(AUTOSAVE_MS);

    const puts = callsOf(http, 'PUT', DRAFT_PATH);
    expect(puts).toHaveLength(1);
    expect(bodyJsonOf(puts[0]!)).toMatchObject({ title: '요청 중에 쓴 제목' });
  });
});

// ───────────────────────── (c) 충돌로 멈춘 동안 ─────────────────────────

describe('M3-12b1 충돌로 멈춘 동안 즉시 반영·비공개', () => {
  const CONFLICT_TITLE = '다른 곳에서 먼저 저장했습니다';
  const EDIT = '충돌 때 내가 쓰던 제목';

  async function stopByConflict() {
    setup(publishedPost({ version: 3 }), serverDraft());
    const latest: AdminPostDetail = {
      post: publishedPost({ version: 3 }),
      draft: serverDraft({ version: 5, title: '다른 탭 작업본' }),
    };
    injectConflict(api, { method: 'PUT', path: DRAFT_PATH, code: 'VERSION_CONFLICT', latest });
    await openEditor('작업본 제목');
    await typeTitle(EDIT);
    await advance(AUTOSAVE_MS);
    return screen.findByRole('dialog', { name: CONFLICT_TITLE });
  }

  async function laterState() {
    const dialog = await stopByConflict();
    await user().click(within(dialog).getByRole('button', { name: '나중에' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(nonGet()).toHaveLength(1);
  }

  it('[나중에] 뒤 Featured를 바꾸고 [충돌 다시 보기] → [내 버전 적용]은 작업본 version(충돌 때 latest)으로 저장한다', async () => {
    await laterState();
    const featured = featuredBox();
    if ((featured as HTMLInputElement).disabled) return; // 막혀 있으면 그것으로 안전하다
    await user().click(featured);
    await flush();
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);

    await user().click(button('충돌 다시 보기'));
    const dialog = await screen.findByRole('dialog', { name: CONFLICT_TITLE });
    await user().click(within(dialog).getByRole('button', { name: '내 버전 적용' }));
    const confirm = await screen.findByRole('dialog', { name: '내 버전으로 덮어쓸까요?' });
    await user().click(within(confirm).getByRole('button', { name: '확인' }));
    await flush();

    const puts = callsOf(http, 'PUT', DRAFT_PATH);
    expect(puts).toHaveLength(2);
    expect(bodyJsonOf(puts[1]!)).toMatchObject({ title: EDIT, expectedVersion: 5 });
  });

  it('[나중에] 뒤 즉시 반영·비공개를 눌러도 충돌한 작업본 저장은 나가지 않고, 백업·이탈 경고·[충돌 다시 보기]가 유지된다', async () => {
    await laterState();
    expect(backupOf()?.fields).toMatchObject({ title: EDIT });

    const featured = featuredBox();
    if (!(featured as HTMLInputElement).disabled) {
      await user().click(featured);
      await flush();
    }
    const unpublishButton = button('비공개로 전환');
    if (!(unpublishButton as HTMLButtonElement).disabled) {
      await user().click(unpublishButton);
      await flush();
    }
    await advance(AUTOSAVE_MS * 2);

    expect(callsOf(http, 'PUT', DRAFT_PATH)).toHaveLength(1);
    expect(callsOf(http, 'POST', UNPUBLISH)).toHaveLength(0);
    expect(titleInput()).toHaveValue(EDIT);
    expect(backupOf()?.fields).toMatchObject({ title: EDIT });
    expect(beforeUnloadBlocked()).toBe(true);
    expect(button('충돌 다시 보기')).toBeInTheDocument();
  });

  it('[나중에] 뒤 Featured를 바꿔 성공해도 편집 내용·백업·이탈 경고는 그대로다', async () => {
    await laterState();

    const featured = featuredBox();
    if ((featured as HTMLInputElement).disabled) return; // 막혀 있으면 그것으로 안전하다
    await user().click(featured);
    await flush();
    await advance(AUTOSAVE_MS * 2);

    expect(callsOf(http, 'PUT', DRAFT_PATH)).toHaveLength(1);
    expect(titleInput()).toHaveValue(EDIT);
    expect(backupOf()?.fields).toMatchObject({ title: EDIT });
    expect(beforeUnloadBlocked()).toBe(true);
    expect(button('충돌 다시 보기')).toBeInTheDocument();
  });
});

// ───────────────────────── (c) 성공한 즉시 반영은 작업본·편집을 건드리지 않는다 ─────────────────────────

describe('즉시 반영 성공 뒤 이탈 경고·백업', () => {
  it('Featured 성공 뒤에도 저장되지 않은 편집의 이탈 경고와 백업이 그대로다', async () => {
    setup(publishedPost({ version: 3 }), serverDraft());
    await openEditor('작업본 제목');
    await typeTitle('아직 저장 전 편집');
    await advance(BACKUP_DEBOUNCE_MS + 300);
    expect(backupOf()?.fields).toMatchObject({ title: '아직 저장 전 편집' });

    await user().click(featuredBox());
    await flush();

    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
    expect(beforeUnloadBlocked()).toBe(true);
    expect(backupOf()?.fields).toMatchObject({ title: '아직 저장 전 편집' });
    expect(titleInput()).toHaveValue('아직 저장 전 편집');
  });
});

// ───────────────────────── (d) 세션 끝남 ─────────────────────────

describe('응답 대기 중 화면이 사라지면 늦은 응답은 아무것도 바꾸지 않는다', () => {
  it('Featured 응답 대기 중 언마운트 → 늦은 응답 뒤에도 추가 요청·오류가 없다', async () => {
    setup(publishedPost({ version: 3 }));
    const pending = deferred();
    api.once('PATCH', FEATURED, () => pending.promise);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { unmount } = await openEditor('서버 제목');
    await user().click(featuredBox());
    await flush();
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);

    unmount();
    pending.resolve(
      jsonResponse(200, { post: publishedPost({ version: 4, isFeatured: true }), draft: null }),
    );
    await flush();
    await advance(AUTOSAVE_MS * 2);

    expect(nonGet()).toHaveLength(1);
    expect(politeText()).toBe('');
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('Featured 응답 대기 중 다른 글로 바뀌면 늦은 응답이 새 글의 화면 값을 바꾸지 않는다', async () => {
    setup(publishedPost({ version: 3, isFeatured: false }));
    const pending = deferred();
    api.once('PATCH', FEATURED, () => pending.promise);
    const { rerender } = await openEditor('서버 제목');
    await user().click(featuredBox());
    await flush();

    api.post = publishedPost({
      id: OTHER_ID,
      version: 7,
      title: '다른 글 제목',
      isFeatured: false,
      slug: 'other-post',
    });
    api.draft = null;
    const [{ PostEditor }, { createQueryWrapper }] = await Promise.all([
      import('./PostEditor'),
      import('../../../../test/admin/render-admin'),
    ]);
    rerender((await createQueryWrapper())(<PostEditor postId={OTHER_ID} />));
    await waitFor(() => expect(titleInput()).toHaveValue('다른 글 제목'));

    pending.resolve(
      jsonResponse(200, { post: publishedPost({ version: 4, isFeatured: true }), draft: null }),
    );
    await flush();
    await advance(AUTOSAVE_MS);

    expect(titleInput()).toHaveValue('다른 글 제목');
    expect(featuredBox()).not.toBeChecked();
    expect(screen.queryByText('/blog/published-post')).toBeNull();
    expect(politeText()).not.toContain('Featured를 바꿨습니다');
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
  });

  it('비공개 응답 대기 중 언마운트 → 늦은 응답 뒤 백업·요청이 달라지지 않는다', async () => {
    setup(publishedPost({ version: 3 }), serverDraft());
    const pending = deferred();
    api.once('POST', UNPUBLISH, () => pending.promise);
    const { unmount } = await openEditor('작업본 제목');
    await user().click(button('비공개로 전환'));
    const dialog = await screen.findByRole('dialog', { name: '글을 비공개로 바꿀까요?' });
    await user().click(within(dialog).getByRole('radio', { name: '작업본을 버리고 비공개' }));
    await user().click(within(dialog).getByRole('button', { name: '비공개로 전환' }));
    await flush();
    expect(callsOf(http, 'POST', UNPUBLISH)).toHaveLength(1);

    unmount();
    pending.resolve(
      jsonResponse(200, {
        post: { ...publishedPost({ version: 4 }), state: 'DRAFT' },
        draft: null,
      }),
    );
    await flush();
    await advance(AUTOSAVE_MS * 2);

    expect(nonGet()).toHaveLength(1);
    expect(politeText()).toBe('');
  });
});

// ───────────────────────── (e) 비공개 뒤 백업 규칙·저장 ─────────────────────────

describe('비공개 성공 뒤 초안 모드의 백업 규칙', () => {
  async function editedThenUnpublish(choice: 'merge' | 'discard') {
    setup(publishedPost({ version: 3 }), serverDraft());
    await openEditor('작업본 제목');
    await typeTitle('비공개 직전 제목');
    await advance(BACKUP_DEBOUNCE_MS + 300);
    expect(backupOf()).not.toBeNull();

    await user().click(button('비공개로 전환'));
    const dialog = await screen.findByRole('dialog', { name: '글을 비공개로 바꿀까요?' });
    await user().click(
      within(dialog).getByRole('radio', {
        name: choice === 'merge' ? '작업본을 본문에 합치고 비공개' : '작업본을 버리고 비공개',
      }),
    );
    await user().click(within(dialog).getByRole('button', { name: '비공개로 전환' }));
    await flush();
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: '주소(slug)' })).toBeInTheDocument(),
    );
  }

  it('버림이면 백업이 남지 않고, 이후 편집은 PATCH(응답 version)로 저장된다', async () => {
    await editedThenUnpublish('discard');
    expect(window.localStorage.getItem(BACKUP_KEY)).toBeNull();
    expect(callsOf(http, 'PUT', DRAFT_PATH)).toHaveLength(0);

    await typeTitle('초안이 된 뒤 제목');
    await advance(AUTOSAVE_MS);

    const patches = callsOf(http, 'PATCH', postPath(POST_ID));
    expect(patches).toHaveLength(1);
    expect(bodyJsonOf(patches[0]!)).toMatchObject({
      expectedVersion: 4,
      title: '초안이 된 뒤 제목',
    });
    expect(callsOf(http, 'PUT', DRAFT_PATH)).toHaveLength(0);
  });

  it('합침이면 편집이 저장돼 합쳐진 뒤 응답과 같은 백업만 지워지고, 이후 PATCH 저장이 나간다', async () => {
    await editedThenUnpublish('merge');
    expect(titleInput()).toHaveValue('비공개 직전 제목');
    expect(window.localStorage.getItem(BACKUP_KEY)).toBeNull();

    await typeTitle('합친 뒤 다시 편집');
    await advance(BACKUP_DEBOUNCE_MS + 300);
    expect(backupOf()?.fields).toMatchObject({ title: '합친 뒤 다시 편집' });
    await advance(AUTOSAVE_MS);

    const patches = callsOf(http, 'PATCH', postPath(POST_ID));
    expect(patches).toHaveLength(1);
    expect(bodyJsonOf(patches[0]!)).toMatchObject({ expectedVersion: 4 });
  });

  it('합침 응답과 다른 내용의 백업(요청 중 더 쓴 편집)은 지우지 않는다', async () => {
    setup(publishedPost({ version: 3 }), serverDraft());
    const pending = deferred();
    api.once('POST', UNPUBLISH, () => pending.promise);
    await openEditor('작업본 제목');
    await user().click(button('비공개로 전환'));
    const dialog = await screen.findByRole('dialog', { name: '글을 비공개로 바꿀까요?' });
    await user().click(
      within(dialog).getByRole('radio', { name: '작업본을 본문에 합치고 비공개' }),
    );
    await user().click(within(dialog).getByRole('button', { name: '비공개로 전환' }));
    await flush();
    expect(callsOf(http, 'POST', UNPUBLISH)).toHaveLength(1);

    window.localStorage.setItem(
      BACKUP_KEY,
      JSON.stringify({
        savedAt: '2026-12-05T00:00:00.000Z',
        fields: { title: '응답과 다른 백업', contentMd: 'x', slug: 'published-post' },
      }),
    );
    pending.resolve(
      jsonResponse(200, {
        post: publishedPost({
          version: 4,
          state: 'DRAFT',
          title: '작업본 제목',
          publishedAt: null,
        }),
        draft: null,
      }),
    );
    await flush();

    expect(backupOf()?.fields).toMatchObject({ title: '응답과 다른 백업' });
  });
});

// ───────────────────────── (a) 사용자 선택 전 재시도 없음 보강 ─────────────────────────

describe('즉시 반영 실패 뒤 사용자 선택 전에는 요청이 다시 나가지 않는다', () => {
  it('주소 변경이 500이면 시간이 흘러도 요청이 1건이다', async () => {
    setup(publishedPost({ version: 3 }));
    api.once('POST', SLUG, () => errorResponse(500, 'INTERNAL_ERROR'));
    await openEditor('서버 제목');
    await user().click(button('주소 변경'));
    const dialog = await screen.findByRole('dialog', { name: '주소 변경' });
    const input = within(dialog).getByRole('textbox', { name: '새 주소' });
    await user().clear(input);
    await user().type(input, 'next-address');
    await user().click(within(dialog).getByRole('button', { name: '변경' }));
    await flush();

    await advance(AUTOSAVE_MS * 3);
    expect(callsOf(http, 'POST', SLUG)).toHaveLength(1);
  });

  it('작업본 없는 비공개가 500이면 확인창 없이 시간이 흘러도 요청이 1건이다', async () => {
    setup(publishedPost({ version: 3 }));
    api.once('POST', UNPUBLISH, () => errorResponse(500, 'INTERNAL_ERROR'));
    await openEditor('서버 제목');
    await user().click(button('비공개로 전환'));
    const dialog = await screen.findByRole('dialog', { name: '글을 비공개로 바꿀까요?' });
    await user().click(within(dialog).getByRole('button', { name: '확인' }));
    await flush();

    await advance(AUTOSAVE_MS * 3);
    expect(callsOf(http, 'POST', UNPUBLISH)).toHaveLength(1);
  });
});
