import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bodyJsonOf,
  errorResponse,
  installHttpMock,
  jsonResponse,
} from '../../../../test/admin/browser-mocks';
import {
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
  callsOf,
  chooseEditorAction,
  confirmDialog,
  deferred,
  editorMenuButton,
  FakePostApi,
  flush,
  injectConflict,
  openSeoFields,
  politeText,
  postDraft,
  postPath,
  publishedPost,
  saveCalls,
  scheduledPost,
  workRow,
} from '../../../../test/admin/post-editor-harness';

/**
 * M4-U6 ③ 독립 검증: 배치를 바꾸며 빠지기 쉬운 자리 (지시서 동작 규약 6·12·13·15·16).
 * 접힌 SEO 칸의 값, 사라지는 버튼 뒤의 포커스, 실패한 즉시 반영, 카드로 옮긴 버튼의 잠금을 본다.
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

const POST_PATH = postPath(POST_ID);
const DRAFT_PATH = postPath(POST_ID, '/draft');
const FEATURED_PATH = postPath(POST_ID, '/featured');
const SAVED_SEO = { seoTitle: '저장된 SEO 제목', seoDescription: '저장된 SEO 설명' };
const BACKUP_SEO = { seoTitle: '백업 SEO 제목', seoDescription: '백업 SEO 설명' };
const SERVER_SEO = { seoTitle: '다른 탭 SEO 제목', seoDescription: '다른 탭 SEO 설명' };

let api: FakePostApi;

function setup(
  post: ReturnType<typeof adminPost>,
  draft: ReturnType<typeof postDraft> | null = null,
) {
  api = new FakePostApi({ post, draft });
  api.install(http);
}

const seoToggle = () => screen.getByRole('button', { name: 'SEO 제목과 설명' });
const featured = () => screen.getByRole('switch', { name: 'Featured' });

function expectSeoValues({ seoTitle, seoDescription }: typeof SAVED_SEO) {
  openSeoFields();
  expect(screen.getByRole('textbox', { name: 'SEO 제목' })).toHaveValue(seoTitle);
  expect(screen.getByRole('textbox', { name: 'SEO 설명' })).toHaveValue(seoDescription);
}

beforeEach(() => {
  resetEditorEnv(http);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('접힌 SEO 칸의 값 (규약 15)', () => {
  it('초안: 제목만 고쳐 저장하면 SEO 값을 지우거나 바꾸는 요청이 나가지 않고 값이 남는다', async () => {
    setup(adminPost({ version: 3, ...SAVED_SEO }));
    await openEditor('서버 제목');
    await typeTitle('제목만 고침');

    await user().click(button('임시저장'));

    await waitFor(() => expect(callsOf(http, 'PATCH', POST_PATH)).toHaveLength(1));
    expect(bodyJsonOf(callsOf(http, 'PATCH', POST_PATH)[0]!)).toEqual({
      title: '제목만 고침',
      expectedVersion: 3,
    });
    expect(api.post).toMatchObject(SAVED_SEO);
    expectSeoValues(SAVED_SEO);
  });

  it('작업본: 다른 칸만 고쳐 다시 저장해도 작업본의 SEO 값이 그대로다', async () => {
    setup(publishedPost(), postDraft(SAVED_SEO));
    await openEditor('작업본 제목');
    await typeTitle('제목만 고침');

    await user().click(button('임시저장'));

    await waitFor(() => expect(callsOf(http, 'PUT', DRAFT_PATH)).toHaveLength(1));
    // 작업본 저장은 모든 내용 필드를 보낸다. SEO 값이 빠지거나 비면 서버의 값이 지워진다.
    expect(bodyJsonOf(callsOf(http, 'PUT', DRAFT_PATH)[0]!)).toMatchObject({
      title: '제목만 고침',
      ...SAVED_SEO,
    });
  });

  it('백업 [복원]: 접힌 채로 복원해 저장하면 백업의 SEO 값이 요청에 들어가고, 펴면 그 값이 보인다', async () => {
    setup(adminPost({ version: 3, ...SAVED_SEO }));
    window.localStorage.setItem(
      `draft:${POST_ID}`,
      JSON.stringify({ savedAt: new Date().toISOString(), fields: BACKUP_SEO }),
    );
    await openEditor('서버 제목');

    await user().click(await screen.findByRole('button', { name: '복원' }));
    expect(seoToggle()).toHaveAttribute('aria-expanded', 'false');
    await user().click(button('임시저장'));

    await waitFor(() => expect(callsOf(http, 'PATCH', POST_PATH)).toHaveLength(1));
    expect(bodyJsonOf(callsOf(http, 'PATCH', POST_PATH)[0]!)).toEqual({
      ...BACKUP_SEO,
      expectedVersion: 3,
    });
    expectSeoValues(BACKUP_SEO);
  });

  it('충돌에서 [서버 버전 불러오기]: 서버의 SEO 값으로 바뀌고, 다음 저장이 옛 값으로 덮지 않는다', async () => {
    setup(adminPost({ version: 3, ...SAVED_SEO }));
    await openEditor('서버 제목');
    openSeoFields();
    fireEvent.change(screen.getByRole('textbox', { name: 'SEO 제목' }), {
      target: { value: '내 SEO 제목' },
    });
    await user().click(seoToggle());
    injectConflict(api, {
      method: 'PATCH',
      path: POST_PATH,
      code: 'VERSION_CONFLICT',
      latest: {
        post: adminPost({ version: 7, title: '다른 탭 제목', ...SERVER_SEO }),
        draft: null,
      },
    });
    await user().click(button('임시저장'));

    await user().click(await screen.findByRole('button', { name: '서버 버전 불러오기' }));
    await waitFor(() => expect(titleInput()).toHaveValue('다른 탭 제목'));
    expectSeoValues(SERVER_SEO);
    await user().click(seoToggle());
    await typeTitle('이어서 고침');
    await user().click(button('임시저장'));

    await waitFor(() => expect(callsOf(http, 'PATCH', POST_PATH)).toHaveLength(2));
    expect(bodyJsonOf(callsOf(http, 'PATCH', POST_PATH)[1]!)).toEqual({
      title: '이어서 고침',
      expectedVersion: 7,
    });
  });
});

describe('⋯ 메뉴에서 실행한 뒤 (규약 6)', () => {
  it('작업본 폐기를 실행하면 포커스가 ⋯ 버튼에 있고, "작업본 폐기"는 다시 꺼진다', async () => {
    setup(publishedPost(), postDraft());
    await openEditor('작업본 제목');

    chooseEditorAction('작업본 폐기');
    await confirmDialog();

    await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
    expect(editorMenuButton()).toHaveFocus();
    expect(callsOf(http, 'DELETE', DRAFT_PATH)).toHaveLength(1);
    chooseEditorAction('작업본 폐기');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('커버 [지우기] (규약 13)', () => {
  it('누르면 [이미지 선택]으로 포커스가 가고, 저장 요청에 coverImageUrl: null이 들어간다', async () => {
    setup(adminPost({ version: 3 }));
    await openEditor('서버 제목');
    button('커버 지우기').focus();

    await user().keyboard('{Enter}');

    expect(button('이미지 선택')).toHaveFocus();
    expect(screen.queryByRole('dialog'), '선택 창이 열리지 않는다').toBeNull();
    await user().click(button('임시저장'));
    await waitFor(() => expect(callsOf(http, 'PATCH', POST_PATH)).toHaveLength(1));
    expect(bodyJsonOf(callsOf(http, 'PATCH', POST_PATH)[0]!)).toEqual({
      coverImageUrl: null,
      expectedVersion: 3,
    });
  });
});

describe('Featured 스위치 (규약 12)', () => {
  it('요청이 실패하면 값이 서버 값으로 돌아오고 안내가 보이며 스위치로 포커스가 돌아온다', async () => {
    setup(publishedPost());
    const pending = deferred();
    api.once('PATCH', FEATURED_PATH, () => pending.promise);
    await openEditor('서버 제목');
    featured().focus();
    await user().keyboard(' ');
    await flush();
    expect(featured()).toBeChecked();
    expect(featured()).toBeDisabled();
    // 브라우저는 비활성이 된 요소에서 포커스를 뺀다. jsdom은 그러지 않아 같은 상태를 만든다.
    featured().blur();

    pending.resolve(errorResponse(500, 'INTERNAL_ERROR'));

    await waitFor(() => expect(featured()).toHaveFocus());
    expect(featured()).not.toBeChecked();
    expect(featured()).toBeEnabled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(callsOf(http, 'PATCH', FEATURED_PATH), '다시 보내지 않는다').toHaveLength(1);
  });

  it('요청 중에 다른 칸으로 옮겨 갔으면 포커스를 빼앗지 않는다', async () => {
    setup(publishedPost());
    const pending = deferred();
    api.once('PATCH', FEATURED_PATH, () => pending.promise);
    await openEditor('서버 제목');
    featured().focus();
    await user().keyboard(' ');
    await flush();
    titleInput().focus();

    pending.resolve(
      jsonResponse(200, { post: publishedPost({ version: 4, isFeatured: true }), draft: null }),
    );
    await waitFor(() => expect(featured()).toBeEnabled());

    expect(titleInput()).toHaveFocus();
  });

  it('초안에서는 즉시 보내지 않고 다음 저장 요청에 들어간다', async () => {
    setup(adminPost({ version: 3 }));
    await openEditor('서버 제목');

    await user().click(featured());
    expect(featured()).toBeChecked();
    expect(nonGetCalls(http)).toEqual([]);
    await user().click(button('임시저장'));

    await waitFor(() => expect(saveCalls(http)).toHaveLength(1));
    expect(bodyJsonOf(saveCalls(http)[0]!)).toEqual({ isFeatured: true, expectedVersion: 3 });
  });
});

describe('요청 중 잠금 (규약 16)', () => {
  it('수정사항 발행 중에는 작업 줄과 카드의 버튼이 모두 꺼지고, SEO 칸은 여닫을 수 있지만 입력은 잠긴다', async () => {
    const draft = postDraft({ coverImageUrl: '/uploads/draft-cover.webp' });
    setup(scheduledPost(), draft);
    const pending = deferred();
    api.once('POST', postPath(POST_ID, '/draft/publish'), () => pending.promise);
    await openEditor('작업본 제목');

    await user().click(button('수정사항 저장(예약 유지)'));
    await confirmDialog();
    await waitFor(() => expect(politeText(workRow())).toContain('발행 중…'));

    const names = [
      '임시저장',
      '수정사항 저장(예약 유지)',
      '예약 변경',
      '작업본태그 태그 삭제',
      '이미지 선택',
      '커버 지우기',
      '주소 변경',
      '이미지',
      '이미지 배치',
    ];
    const enabled = names.filter((name) => !(button(name) as HTMLButtonElement).disabled);
    expect(enabled, '꺼지지 않은 버튼').toEqual([]);
    expect(featured()).toBeDisabled();
    openSeoFields();
    expect(screen.getByRole('textbox', { name: 'SEO 제목' })).toHaveAttribute('readonly');
    expect(screen.getByRole('textbox', { name: 'SEO 설명' })).toHaveAttribute('readonly');
    // 목록으로 나가거나 미리보기를 여는 것은 막지 않는다(전에도 막지 않았다).
    expect(within(workRow()).getByRole('link', { name: '글 목록으로' })).toBeInTheDocument();

    pending.resolve(errorResponse(500, 'INTERNAL_ERROR'));
    await waitFor(() => expect(button('임시저장')).toBeEnabled());
    expect(button('커버 지우기')).toBeEnabled();
  });
});
