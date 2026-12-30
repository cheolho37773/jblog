import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  nonGetCalls,
  openEditor,
  POST_ID,
  resetEditorEnv,
  titleInput,
  typeTitle,
  user,
} from '../../../../test/admin/editor-env';
import {
  adminPost,
  advance,
  callsOf,
  chooseEditorAction,
  deferred,
  DRAFT_SAVED_KST_HHMM,
  editorMenuButton,
  editorMenuItem,
  editorStates,
  FakePostApi,
  flush,
  isEditorActionDisabled,
  NOW_KST_HHMM,
  openEditorMenu,
  politeText,
  postDraft,
  postPath,
  publishedPost,
  queryEditorMenuButton,
  scheduledPost,
  sourceInput,
  workRow,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M4-U6 ① 선작성: 글 에디터의 제목(h1)·작업 줄·상태 표시·저장 안내·⋯ 메뉴 (지시서 동작 규약 1~7).
 * 저장·발행·충돌 요청 자체는 PostEditor.save·publish·conflicts·instant·unpublish spec이 본다.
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

const DRAFT_PATH = postPath(POST_ID, '/draft');
const DISCARD = '작업본 폐기';
const UNPUBLISH = '비공개로 전환';
const DISCARD_TITLE = '작업본을 폐기할까요?';
const UNPUBLISH_TITLE = '글을 비공개로 바꿀까요?';

let api: FakePostApi;

function setup(
  post: ReturnType<typeof adminPost> | null,
  draft: ReturnType<typeof postDraft> | null = null,
) {
  api = new FakePostApi({ post, draft });
  api.install(http);
}

async function renderEditor(postId: number | 'new') {
  const [{ PostEditor }, wrap] = await Promise.all([import('./PostEditor'), createQueryWrapper()]);
  return render(wrap(<PostEditor postId={postId} />));
}

async function openNewEditor() {
  setup(null);
  await renderEditor('new');
  await sourceInput();
}

const rowText = () => politeText(workRow());
const rowButtonNames = () =>
  within(workRow())
    .getAllByRole('button')
    .map((item) => item.getAttribute('aria-label') ?? item.textContent?.trim());
const heading = () => screen.getByRole('heading', { level: 1 });

beforeEach(() => {
  resetEditorEnv(http);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('제목 h1 (규약 1)', () => {
  it('편집할 수 있는 화면에서는 "새 글"·"글 편집"을 스크린 리더만 읽는다(sr-only)', async () => {
    await openNewEditor();
    expect(heading()).toHaveTextContent('새 글');
    expect(heading()).toHaveClass('sr-only');
  });

  it('글 편집 화면도 같다', async () => {
    setup(adminPost());
    await openEditor('서버 제목');

    expect(heading()).toHaveTextContent('글 편집');
    expect(heading()).toHaveClass('sr-only');
  });

  it.each([
    ['불러오는 중', () => deferred().promise, '글을 불러오고 있습니다…'],
    ['없는 글', () => errorResponse(404, 'POST_NOT_FOUND'), '글을 찾을 수 없습니다.'],
    [
      '실패',
      () => errorResponse(500, 'INTERNAL_ERROR'),
      '글을 불러오지 못했습니다. 새로고침해 주세요.',
    ],
  ])(
    '%s 화면에서는 h1이 관리자 제목 모양으로 보이고 작업 줄은 없다',
    async (_name, reply, text) => {
      setup(adminPost());
      api.once('GET', postPath(POST_ID), reply);
      await renderEditor(POST_ID);

      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(heading()).toHaveTextContent('글 편집');
      expect(heading()).toHaveClass('text-admin-title');
      expect(heading()).not.toHaveClass('sr-only');
      expect(screen.queryByRole('group', { name: '글 작업' })).toBeNull();
    },
  );
});

describe('작업 줄의 링크·버튼·상태 표시 (규약 2·3)', () => {
  it('새 글: 상태 "새 글", 목록 링크, 임시저장·발행. 미리보기 링크와 ⋯ 메뉴는 없다', async () => {
    await openNewEditor();

    expect(editorStates()).toEqual(['새 글']);
    expect(within(workRow()).getByRole('link', { name: '글 목록으로' })).toHaveAttribute(
      'href',
      '/admin/posts',
    );
    expect(rowButtonNames()).toEqual(['임시저장', '발행']);
    expect(screen.queryByRole('link', { name: '미리보기' })).toBeNull();
    expect(queryEditorMenuButton()).toBeNull();
  });

  it('초안: 상태 "초안", 미리보기는 새 탭 링크이고 ⋯ 메뉴는 없다', async () => {
    setup(adminPost());
    await openEditor('서버 제목');

    expect(editorStates()).toEqual(['초안']);
    const preview = within(workRow()).getByRole('link', { name: '미리보기' });
    expect(preview).toHaveAttribute('href', `/admin/preview/${POST_ID}`);
    expect(preview).toHaveAttribute('target', '_blank');
    expect(preview).toHaveAttribute('rel', 'noopener noreferrer');
    expect(rowButtonNames()).toEqual(['임시저장', '발행']);
    expect(queryEditorMenuButton()).toBeNull();
  });

  it.each([
    { name: '발행 글', post: publishedPost(), state: '발행', primary: '수정사항 발행' },
    { name: '예약 글', post: scheduledPost(), state: '예약', primary: '수정사항 저장(예약 유지)' },
  ])(
    '$name: 상태 표시·버튼, 작업본이 있으면 "편집 중"이 더해지고 주 버튼을 쓸 수 있다',
    async ({ post, state, primary }) => {
      setup(post);
      const { unmount } = await openEditor('서버 제목');
      expect(editorStates()).toEqual([state]);
      expect(rowButtonNames()).toEqual(['임시저장', primary, '글 작업 더 보기']);
      expect(within(workRow()).getByRole('link', { name: '미리보기' })).toBeInTheDocument();
      expect(button(primary)).toBeDisabled();
      unmount();

      setup(post, postDraft());
      await openEditor('작업본 제목');
      expect(editorStates()).toEqual([state, '편집 중']);
      expect(rowButtonNames()).toEqual(['임시저장', primary, '글 작업 더 보기']);
      expect(button(primary)).toBeEnabled();
    },
  );

  it('발행 설정 패널에는 작업 버튼도 상태 글자도 없다(작업 줄로 옮겼다)', async () => {
    setup(publishedPost(), postDraft());
    await openEditor('작업본 제목');
    const panel = within(screen.getByRole('complementary', { name: '발행 설정' }));

    for (const name of ['임시저장', '수정사항 발행', DISCARD, UNPUBLISH]) {
      expect(panel.queryByRole('button', { name }), name).toBeNull();
    }
    expect(panel.queryByText('상태')).toBeNull();
    expect(panel.queryByText('발행')).toBeNull();
  });
});

describe('작업본 안내 바 제거 (규약 5)', () => {
  it.each([
    ['작업본 없음', null, '서버 제목'],
    ['작업본 있음', postDraft(), '작업본 제목'],
  ] as const)('발행 글(%s)에 긴 안내 바가 없다', async (_name, draft, title) => {
    setup(publishedPost(), draft);
    await openEditor(title);

    expect(screen.queryByText(/공개본과 다른 작업본을 편집 중입니다/)).toBeNull();
    expect(screen.queryByText(/공개본을 편집합니다/)).toBeNull();
    // 바가 하던 일은 상태 표시가 한다. 화면이 비어 통과하지 않게 함께 본다.
    expect(editorStates()[0]).toBe('발행');
  });

  it('백업 복원 안내는 작업 줄 안이 아니라 그 아래에 있다', async () => {
    setup(adminPost());
    window.localStorage.setItem(
      `draft:${POST_ID}`,
      JSON.stringify({ savedAt: new Date().toISOString(), fields: { title: '백업 제목' } }),
    );
    await openEditor('서버 제목');

    const notice = await screen.findByText('저장되지 않은 내용이 있습니다');
    expect(workRow()).not.toContainElement(notice);
    expect(
      workRow().compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      notice.compareDocumentPosition(titleInput()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(button('복원')).toBeEnabled();
    expect(button('버리기')).toBeEnabled();
  });
});

describe('저장 안내 (규약 4)', () => {
  it('알릴 것이 없어도 aria-live="polite" 영역은 작업 줄에 있다', async () => {
    setup(adminPost());
    await openEditor('서버 제목');

    expect(workRow().querySelector('[aria-live="polite"]')).not.toBeNull();
    expect(rowText().replace(/[\s|]/g, '')).toBe('');
  });

  it('작업본이 있으면 "마지막 저장 hh:mm"(KST), 고치면 "저장되지 않은 변경이 있습니다"가 대신한다', async () => {
    setup(publishedPost(), postDraft());
    await openEditor('작업본 제목');
    expect(rowText()).toContain(`마지막 저장 ${DRAFT_SAVED_KST_HHMM}`);

    await typeTitle('고친 제목');

    expect(rowText()).toContain('저장되지 않은 변경이 있습니다');
    expect(rowText()).not.toContain('마지막 저장');
  });

  it('작업본이 없는 발행 글에는 "마지막 저장"이 없다', async () => {
    setup(publishedPost());
    await openEditor('서버 제목');

    expect(workRow()).not.toHaveTextContent('마지막 저장');
  });

  it('"저장 중…" → "저장됨 · hh:mm"이 같은 줄에 보인다', async () => {
    setup(publishedPost(), postDraft());
    const pending = deferred();
    api.once('PUT', DRAFT_PATH, () => pending.promise);
    await openEditor('작업본 제목');
    await typeTitle('고친 제목');

    await user().click(button('임시저장'));
    await waitFor(() => expect(rowText()).toContain('저장 중…'));
    pending.resolve(
      jsonResponse(200, {
        post: publishedPost(),
        draft: postDraft({ title: '고친 제목', version: 3 }),
      }),
    );

    await waitFor(() => expect(rowText()).toContain(`저장됨 · ${NOW_KST_HHMM}`));
    expect(rowText()).not.toContain('마지막 저장');
  });

  it('저장에 실패하면 "저장 실패"', async () => {
    setup(adminPost());
    api.once('PATCH', postPath(POST_ID), () => errorResponse(500, 'INTERNAL_ERROR'));
    await openEditor('서버 제목');
    await typeTitle('고친 제목');

    await user().click(button('임시저장'));

    await waitFor(() => expect(rowText()).toContain('저장 실패'));
  });

  it('제목 없는 새 글을 고치면 "제목을 입력하면 저장됩니다"', async () => {
    await openNewEditor();
    fireEvent.change(await sourceInput(), { target: { value: '본문만' } });

    await waitFor(() => expect(rowText()).toContain('제목을 입력하면 저장됩니다'));
  });

  it('즉시 반영 성공 안내도 작업 줄에 보인다', async () => {
    setup(publishedPost());
    await openEditor('서버 제목');

    await user().click(screen.getByRole('switch', { name: 'Featured' }));
    await flush();

    expect(rowText()).toContain('Featured를 바꿨습니다.');
  });
});

describe('⋯ 메뉴 (규약 6)', () => {
  it('항목은 작업본 폐기·비공개로 전환이고 둘 다 위험 색이다', async () => {
    setup(publishedPost(), postDraft());
    await openEditor('작업본 제목');

    const items = within(openEditorMenu()).getAllByRole('menuitem');

    expect(items.map((item) => item.textContent)).toEqual([DISCARD, UNPUBLISH]);
    for (const item of items) expect(item).toHaveClass('text-status-danger-text');
  });

  it('작업본이 없으면 "작업본 폐기"만 꺼져 있고 눌러도 확인창이 열리지 않는다', async () => {
    setup(publishedPost());
    await openEditor('서버 제목');
    expect(isEditorActionDisabled(DISCARD)).toBe(true);
    expect(isEditorActionDisabled(UNPUBLISH)).toBe(false);

    chooseEditorAction(DISCARD);
    await flush();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(nonGetCalls(http)).toEqual([]);
  });

  it('저장 요청 중에는 두 항목이 모두 꺼지고, 끝나면 다시 켜진다', async () => {
    setup(publishedPost(), postDraft());
    const pending = deferred();
    api.once('PUT', DRAFT_PATH, () => pending.promise);
    await openEditor('작업본 제목');
    await typeTitle('고친 제목');
    await advance(AUTOSAVE_MS + 500);
    expect(callsOf(http, 'PUT', DRAFT_PATH)).toHaveLength(1);

    expect(isEditorActionDisabled(DISCARD)).toBe(true);
    expect(isEditorActionDisabled(UNPUBLISH)).toBe(true);
    chooseEditorAction(UNPUBLISH);
    chooseEditorAction(DISCARD);
    expect(screen.queryByRole('dialog')).toBeNull();

    pending.resolve(jsonResponse(200, { post: publishedPost(), draft: postDraft({ version: 3 }) }));
    await flush();
    expect(isEditorActionDisabled(DISCARD)).toBe(false);
    expect(isEditorActionDisabled(UNPUBLISH)).toBe(false);
  });

  it.each([
    [DISCARD, DISCARD_TITLE],
    [UNPUBLISH, UNPUBLISH_TITLE],
  ])(
    '"%s"를 고르면 확인창이 열리고, 취소하면 요청 없이 ⋯ 버튼으로 포커스가 온다',
    async (name, title) => {
      setup(publishedPost(), postDraft());
      await openEditor('작업본 제목');

      chooseEditorAction(name);
      const dialog = await screen.findByRole('dialog', { name: title });
      expect(screen.queryByRole('menu')).toBeNull();
      await user().click(within(dialog).getByRole('button', { name: '취소' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(editorMenuButton()).toHaveFocus();
      expect(nonGetCalls(http)).toEqual([]);
    },
  );

  it('키보드: Enter로 열고 방향키로 골라 Enter로 확인창을 연다. Esc는 메뉴만 닫고 ⋯ 버튼으로 돌아온다', async () => {
    setup(publishedPost(), postDraft());
    await openEditor('작업본 제목');
    const actor = user();
    editorMenuButton().focus();

    await actor.keyboard('{Enter}');
    expect(editorMenuItem(DISCARD)).toHaveFocus();
    await actor.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(editorMenuButton()).toHaveFocus();

    await actor.keyboard('{Enter}{ArrowDown}');
    expect(editorMenuItem(UNPUBLISH)).toHaveFocus();
    await actor.keyboard('{Enter}');

    expect(await screen.findByRole('dialog', { name: UNPUBLISH_TITLE })).toBeInTheDocument();
    expect(nonGetCalls(http)).toEqual([]);
  });
});

describe('Featured 스위치의 포커스 (규약 12)', () => {
  it('키보드로 바꾼 뒤 요청이 끝나면 스위치로 포커스가 돌아온다', async () => {
    setup(publishedPost({ version: 3 }));
    const pending = deferred();
    api.once('PATCH', postPath(POST_ID, '/featured'), () => pending.promise);
    await openEditor('서버 제목');
    const featured = () => screen.getByRole('switch', { name: 'Featured' });
    featured().focus();

    await user().keyboard(' ');
    await flush();
    expect(featured()).toBeDisabled();
    expect(featured()).toBeChecked();
    // 브라우저는 비활성이 된 요소에서 포커스를 뺀다. jsdom은 그러지 않아 같은 상태를 만든다.
    featured().blur();
    pending.resolve(
      jsonResponse(200, { post: publishedPost({ version: 4, isFeatured: true }), draft: null }),
    );
    await flush();

    await waitFor(() => expect(featured()).toHaveFocus());
    const [patch] = callsOf(http, 'PATCH', postPath(POST_ID, '/featured'));
    expect(bodyJsonOf(patch!)).toEqual({ expectedVersion: 3, isFeatured: true });
  });
});
