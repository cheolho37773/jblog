import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bodyJsonOf,
  errorResponse,
  hasCsrfHeader,
  installHttpMock,
  jsonResponse,
  polyfillDialog,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  advance,
  beforeUnloadBlocked,
  callsOf,
  CREATED_POST_ID,
  deferred,
  DRAFT_ID,
  DRAFT_SAVED_KST_HHMM,
  FakePostApi,
  flush,
  installDesktopMatchMedia,
  NEXT_DRAFT_ID,
  NOW_KST_HHMM,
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

/**
 * M3-11 ① 선작성: 에디터 저장 (지시서 동작 규약 3·4·5·7·8, 프론트 §7.3).
 * - 모드: new(서버에 없음)·draft(post.state DRAFT)·revision(PUBLISHED·SCHEDULED, 작업본 있으면 작업본 내용으로 시작)
 * - 자동저장: 변경이 생긴 때부터 30초 뒤(입력이 계속돼도 미루지 않음). Ctrl+S·[임시저장]은 즉시. 저장은 겹치지 않는다.
 * - new는 제목이 없으면 저장하지 않는다. 생성은 1번만, 성공하면 history.replaceState로 주소만 /admin/posts/{id}로 바꾼다(router.replace 없음, M3-12a Codex r7).
 * - 409는 자동저장을 멈추고 role="alert"(재시도·덮어쓰기 없음). 400·413·5xx·네트워크 오류는 알림 후 다음 변경 때 다시.
 * - beforeunload: 저장 안 된 변경·저장 중이면 preventDefault.
 * MarkdownSourceInput은 <textarea>로, 미리보기 서버 액션은 vi.fn으로 모의한다. 네트워크는 전역 fetch 모의(adminApi 그대로).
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
const AUTOSAVE_MS = 30_000;
const UNSAVED_TEXT = '저장되지 않은 변경이 있습니다';
const SAVING_TEXT = '저장 중…';
const SAVE_FAILED_TEXT = '저장 실패';
// 판정 5: 저장 응답 413(JSON 본문 1MB 초과) 안내.
const TOO_LONG_TEXT = '글이 너무 깁니다. 본문을 줄여 주세요';
const TITLE_REQUIRED_TEXT = '제목을 입력하면 저장됩니다';
const NO_DRAFT_BAR = '공개본을 편집합니다. 저장하면 작업본이 만들어집니다';
const draftBar = (hhmm: string) => `공개본과 다른 작업본을 편집 중입니다 · 마지막 저장 ${hhmm}`;

let api: FakePostApi;

async function renderEditor(postId: number | 'new') {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  return render(wrap(<PostEditor postId={postId} />));
}

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

async function openEditor(postId: number | 'new', expectedTitle: string) {
  const view = await renderEditor(postId);
  await waitFor(() => expect(titleInput()).toHaveValue(expectedTitle));
  await sourceInput();
  return view;
}

async function typeTitle(text: string) {
  const actor = user();
  await actor.clear(titleInput());
  await actor.type(titleInput(), text);
}

const patchCalls = () => callsOf(http, 'PATCH', postPath(POST_ID));
const putDraftCalls = () => callsOf(http, 'PUT', postPath(POST_ID, '/draft'));
const createCalls = () => callsOf(http, 'POST', '/api/admin/posts');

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

describe('불러오기와 모드 (규약 3)', () => {
  it('draft: GET /api/admin/posts/{id}(adminApi)로 불러와 필드를 채운다', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);

    await openEditor(POST_ID, '서버 제목');

    const [load] = callsOf(http, 'GET', postPath(POST_ID));
    expect(load?.credentials).toBe('include');
    expect(hasCsrfHeader(load!)).toBe(true);
    expect(await sourceInput()).toHaveValue('## 서버 본문\n\n서버 문단');
    expect(screen.getByRole('textbox', { name: '요약' })).toHaveValue('서버 요약');
    expect(screen.getByRole('textbox', { name: '커버 이미지 URL' })).toHaveValue(
      '/uploads/server-cover.webp',
    );
    expect(screen.getByRole('textbox', { name: '주소(slug)' })).toHaveValue('editor-post');
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  it('revision(작업본 없음): 공개본 내용으로 시작하고 공개본이 바뀌지 않는다는 상태 바를 보인다', async () => {
    api = new FakePostApi({ post: publishedPost() });
    api.install(http);

    await openEditor(POST_ID, '서버 제목');

    expect(screen.getByText(NO_DRAFT_BAR)).toBeInTheDocument();
  });

  it('revision(작업본 있음): 작업본 내용으로 시작하고 상태 바에 마지막 저장 시각(KST)을 보인다', async () => {
    api = new FakePostApi({ post: publishedPost(), draft: postDraft() });
    api.install(http);

    await openEditor(POST_ID, '작업본 제목');

    expect(await sourceInput()).toHaveValue('## 작업본 본문');
    expect(screen.getByRole('textbox', { name: '요약' })).toHaveValue('작업본 요약');
    expect(screen.getByText(draftBar(DRAFT_SAVED_KST_HHMM))).toBeInTheDocument();
  });

  it('new: 글을 조회하지 않고 빈 제목으로 시작한다', async () => {
    api = new FakePostApi({ post: null });
    api.install(http);

    await openEditor('new', '');

    expect(http.calls.filter((call) => call.path.startsWith('/api/admin/posts/'))).toEqual([]);
  });
});

describe('draft 자동저장: PATCH + expectedVersion (규약 4·5)', () => {
  beforeEach(() => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
  });

  it('변경 후 30초가 되기 전에는 저장하지 않고, 30초에 바뀐 필드만 PATCH 한다', async () => {
    await openEditor(POST_ID, '서버 제목');

    await typeTitle('바뀐 제목');
    await advance(AUTOSAVE_MS - 1_000);
    expect(saveCalls(http)).toEqual([]);

    await advance(1_500);
    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(bodyJsonOf(patchCalls()[0]!)).toEqual({ title: '바뀐 제목', expectedVersion: 3 });
    expect(hasCsrfHeader(patchCalls()[0]!)).toBe(true);
  });

  it('입력이 계속돼도 첫 변경 기준 30초에 저장한다(미루지 않음), 본문은 저장 시점의 최신 값', async () => {
    await openEditor(POST_ID, '서버 제목');

    await setSource('첫 입력');
    await advance(10_000);
    await setSource('둘째 입력');
    await advance(10_000);
    await setSource('셋째 입력');
    await advance(10_500);

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(bodyJsonOf(patchCalls()[0]!)).toEqual({ contentMd: '셋째 입력', expectedVersion: 3 });
  });

  it('다음 저장은 응답의 post.version을 expectedVersion으로 쓰고 새로 바뀐 필드만 보낸다', async () => {
    await openEditor(POST_ID, '서버 제목');
    await typeTitle('첫 저장');
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(patchCalls()).toHaveLength(1));

    await user().clear(screen.getByRole('textbox', { name: '요약' }));
    await advance(AUTOSAVE_MS + 500);

    await waitFor(() => expect(patchCalls()).toHaveLength(2));
    expect(bodyJsonOf(patchCalls()[1]!)).toEqual({ excerpt: null, expectedVersion: 4 });
  });

  it('비울 수 있는 필드를 비우면 null: 커버 없음·카테고리 없음·SEO', async () => {
    await openEditor(POST_ID, '서버 제목');
    const actor = user();

    await actor.click(screen.getByRole('button', { name: '커버 없음' }));
    await actor.selectOptions(screen.getByRole('combobox', { name: '카테고리' }), '카테고리 없음');
    await actor.type(screen.getByRole('textbox', { name: 'SEO 제목' }), '임시');
    await actor.clear(screen.getByRole('textbox', { name: 'SEO 제목' }));
    await actor.click(screen.getByRole('button', { name: '임시저장' }));

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    const body = bodyJsonOf(patchCalls()[0]!);
    expect(body).toMatchObject({ coverImageUrl: null, categoryId: null, expectedVersion: 3 });
    expect(screen.getByRole('textbox', { name: '커버 이미지 URL' })).toHaveValue('');
    if (body && 'seoTitle' in body) expect(body.seoTitle).toBeNull();
  });

  it('변경이 없으면 시간이 지나도 저장하지 않는다', async () => {
    await openEditor(POST_ID, '서버 제목');

    await advance(AUTOSAVE_MS * 3);

    expect(saveCalls(http)).toEqual([]);
  });

  it('[임시저장]은 30초를 기다리지 않고 바로 저장한다', async () => {
    await openEditor(POST_ID, '서버 제목');
    await typeTitle('바로 저장');

    await user().click(screen.getByRole('button', { name: '임시저장' }));

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(bodyJsonOf(patchCalls()[0]!)).toMatchObject({ title: '바로 저장' });
  });

  it('Ctrl+S는 바로 저장한다', async () => {
    await openEditor(POST_ID, '서버 제목');
    await typeTitle('단축키 저장');

    await user().keyboard('{Control>}s{/Control}');

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(bodyJsonOf(patchCalls()[0]!)).toMatchObject({ title: '단축키 저장' });
  });

  it('저장 중에는 다음 저장을 겹쳐 보내지 않고, 끝난 뒤 남은 변경을 다시 30초 뒤 저장한다', async () => {
    const slow = deferred();
    api.once('PATCH', postPath(POST_ID), () => slow.promise);
    await openEditor(POST_ID, '서버 제목');
    await typeTitle('첫 변경');
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(patchCalls()).toHaveLength(1));

    await setSource('저장 중에 바꾼 본문');
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await user().keyboard('{Control>}s{/Control}');
    await advance(AUTOSAVE_MS + 500);
    expect(patchCalls()).toHaveLength(1);

    api.post = { ...api.post!, title: '첫 변경', version: 4 };
    slow.resolve(jsonResponse(200, { post: api.post, draft: null }));
    await flush();
    await advance(AUTOSAVE_MS + 500);

    await waitFor(() => expect(patchCalls()).toHaveLength(2));
    expect(bodyJsonOf(patchCalls()[1]!)).toEqual({
      contentMd: '저장 중에 바꾼 본문',
      expectedVersion: 4,
    });
  });
});

describe('저장 상태 문구 (규약 8, aria-live="polite")', () => {
  it('변경 → "저장되지 않은 변경이 있습니다", 저장 중 → "저장 중…", 성공 → "저장됨 · hh:mm(KST)"', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    const slow = deferred();
    api.once('PATCH', postPath(POST_ID), () => slow.promise);
    await openEditor(POST_ID, '서버 제목');

    await typeTitle('상태 확인');
    await waitFor(() => expect(politeText()).toContain(UNSAVED_TEXT));

    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(politeText()).toContain(SAVING_TEXT));

    const saved = {
      ...api.post!,
      title: '상태 확인',
      version: 4,
      updatedAt: new Date().toISOString(),
    };
    slow.resolve(jsonResponse(200, { post: saved, draft: null }));
    await waitFor(() => expect(politeText()).toContain(`저장됨 · ${NOW_KST_HHMM}`));
    expect(politeText()).not.toContain(UNSAVED_TEXT);
  });
});

describe('new: 첫 저장으로 생성 (규약 4·5)', () => {
  beforeEach(() => {
    nav.pathname = '/admin/posts/new';
    api = new FakePostApi({ post: null });
    api.install(http);
  });

  afterEach(() => {
    nav.pathname = '/admin/posts/12';
  });

  it('제목이 비어 있으면 서버에 저장하지 않고 "제목을 입력하면 저장됩니다"를 알린다', async () => {
    await openEditor('new', '');

    await setSource('제목 없이 쓴 본문');
    await advance(AUTOSAVE_MS * 2);
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await flush();

    expect(saveCalls(http)).toEqual([]);
    expect(politeText()).toContain(TITLE_REQUIRED_TEXT);
  });

  it('제목을 쓰면 30초 뒤 POST /api/admin/posts 로 1번 생성하고 history.replaceState로 편집 주소만 바꾼다(router.replace 없음)', async () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');
    await openEditor('new', '');

    await typeTitle('새 글 제목');
    await setSource('새 글 본문');
    await advance(AUTOSAVE_MS + 500);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    const body = bodyJsonOf(createCalls()[0]!);
    expect(body).toMatchObject({ title: '새 글 제목', contentMd: '새 글 본문', tags: [] });
    expect(body).not.toHaveProperty('slug');
    expect(body).not.toHaveProperty('expectedVersion');
    for (const field of ['excerpt', 'coverImageUrl', 'seoTitle', 'seoDescription', 'categoryId']) {
      expect(body?.[field], field).toBeNull();
    }
    expect(hasCsrfHeader(createCalls()[0]!)).toBe(true);
    // M3-12a Codex r7 판정: 주소만 history.replaceState로 바꾸고 에디터는 다시 마운트하지 않는다.
    await waitFor(() =>
      expect(replaceState.mock.calls.map((call) => String(call[2]))).toContain(
        `/admin/posts/${CREATED_POST_ID}`,
      ),
    );
    expect(nav.router.replace).not.toHaveBeenCalled();
    replaceState.mockRestore();
  });

  it('생성 요청이 진행 중이면 [임시저장]·Ctrl+S·자동저장 모두 두 번째 생성 요청을 보내지 않는다', async () => {
    const slow = deferred();
    api.once('POST', '/api/admin/posts', () => slow.promise);
    await openEditor('new', '');
    await typeTitle('중복 금지');
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(createCalls()).toHaveLength(1));

    await setSource('생성 중 입력');
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await user().keyboard('{Control>}s{/Control}');
    await advance(AUTOSAVE_MS * 2);

    expect(createCalls()).toHaveLength(1);
    expect(patchCalls()).toEqual([]);
    slow.resolve(
      jsonResponse(201, {
        post: adminPost({ id: CREATED_POST_ID, title: '중복 금지', version: 1 }),
        draft: null,
      }),
    );
    await flush();
  });

  it('생성된 뒤(같은 화면에서) 다음 저장은 새 id로 PATCH 하고 다시 생성하지 않는다', async () => {
    await openEditor('new', '');
    await typeTitle('생성 후 이어 쓰기');
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await flush();

    await setSource('생성 뒤 본문');
    await advance(AUTOSAVE_MS + 500);

    await waitFor(() => expect(callsOf(http, 'PATCH', postPath(CREATED_POST_ID))).toHaveLength(1));
    const [patch] = callsOf(http, 'PATCH', postPath(CREATED_POST_ID));
    expect(bodyJsonOf(patch!)).toEqual({ contentMd: '생성 뒤 본문', expectedVersion: 1 });
    expect(createCalls()).toHaveLength(1);
  });
});

describe('revision 자동저장: 작업본 PUT (규약 4)', () => {
  it('첫 저장은 전체 내용 필드 + expectedPostVersion(편집 시작 때의 post.version), 다음은 draftId + expectedVersion', async () => {
    api = new FakePostApi({ post: publishedPost({ version: 3 }) });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');

    await typeTitle('작업본 첫 저장');
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(putDraftCalls()).toHaveLength(1));
    const first = bodyJsonOf(putDraftCalls()[0]!);
    expect(first).toMatchObject({
      title: '작업본 첫 저장',
      contentMd: '## 서버 본문\n\n서버 문단',
      excerpt: '서버 요약',
      coverImageUrl: '/uploads/server-cover.webp',
      categoryId: 1,
      tags: ['NestJS'],
      seoTitle: null,
      seoDescription: null,
      expectedPostVersion: 3,
    });
    expect(first).not.toHaveProperty('draftId');
    expect(first).not.toHaveProperty('expectedVersion');
    expect(first).not.toHaveProperty('isFeatured');
    expect(first).not.toHaveProperty('slug');
    expect(patchCalls()).toEqual([]);
    await waitFor(() => expect(screen.getByText(draftBar(NOW_KST_HHMM))).toBeInTheDocument());

    await setSource('작업본 둘째 저장');
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(putDraftCalls()).toHaveLength(2));
    const second = bodyJsonOf(putDraftCalls()[1]!);
    expect(second).toMatchObject({
      draftId: NEXT_DRAFT_ID,
      expectedVersion: 1,
      contentMd: '작업본 둘째 저장',
    });
    expect(second).not.toHaveProperty('expectedPostVersion');
  });

  it('이미 작업본이 있으면 첫 저장부터 draftId + expectedVersion(draft.version)이다', async () => {
    api = new FakePostApi({
      post: publishedPost({ version: 3 }),
      draft: postDraft({ version: 2 }),
    });
    api.install(http);
    await openEditor(POST_ID, '작업본 제목');

    await setSource('기존 작업본 이어 쓰기');
    await user().click(screen.getByRole('button', { name: '임시저장' }));

    await waitFor(() => expect(putDraftCalls()).toHaveLength(1));
    const body = bodyJsonOf(putDraftCalls()[0]!);
    expect(body).toMatchObject({
      draftId: DRAFT_ID,
      expectedVersion: 2,
      title: '작업본 제목',
      contentMd: '기존 작업본 이어 쓰기',
      tags: ['작업본태그'],
      categoryId: 2,
    });
    expect(body).not.toHaveProperty('expectedPostVersion');
  });
});

describe('저장 실패 (규약 5)', () => {
  it.each([
    ['PATCH', 'VERSION_CONFLICT', () => adminPost()],
    ['PUT', 'POST_CHANGED', () => publishedPost()],
    ['PUT', 'DRAFT_REPLACED', () => publishedPost()],
  ] as const)(
    '%s 409 %s → role="alert"로 알리고 자동저장을 멈춘다(재시도·덮어쓰기 없음)',
    async (method, code, makePost) => {
      api = new FakePostApi({ post: makePost() });
      api.install(http);
      const path = method === 'PATCH' ? postPath(POST_ID) : postPath(POST_ID, '/draft');
      api.once(method, path, () => errorResponse(409, code));
      await openEditor(POST_ID, '서버 제목');

      await typeTitle('충돌 날 변경');
      await advance(AUTOSAVE_MS + 500);
      await waitFor(() => expect(saveCalls(http)).toHaveLength(1));
      expect(await screen.findByRole('alert')).toBeInTheDocument();

      await setSource('충돌 뒤 계속 쓴 본문');
      await advance(AUTOSAVE_MS * 3);
      await typeTitle('충돌 뒤 제목');
      await advance(AUTOSAVE_MS * 3);

      expect(saveCalls(http)).toHaveLength(1);
      expect(http.calls.filter((call) => call.method !== 'GET')).toHaveLength(1);
    },
  );

  it.each([
    [400, 'VALIDATION_FAILED'],
    [413, 'PAYLOAD_TOO_LARGE'],
    [500, 'INTERNAL_ERROR'],
  ])(
    '%i %s → 알리고 바로 재시도하지 않으며, 다음 변경 뒤 30초에 다시 저장한다',
    async (status, code) => {
      api = new FakePostApi({ post: adminPost() });
      api.install(http);
      api.once('PATCH', postPath(POST_ID), () => errorResponse(status, code));
      await openEditor(POST_ID, '서버 제목');

      await typeTitle('실패할 변경');
      await advance(AUTOSAVE_MS + 500);
      await waitFor(() => expect(patchCalls()).toHaveLength(1));
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(politeText()).toContain(SAVE_FAILED_TEXT);

      await advance(AUTOSAVE_MS * 2);
      expect(patchCalls()).toHaveLength(1);

      await setSource('다음 변경');
      await advance(AUTOSAVE_MS + 500);
      await waitFor(() => expect(patchCalls()).toHaveLength(2));
      expect(bodyJsonOf(patchCalls()[1]!)).toMatchObject({
        title: '실패할 변경',
        contentMd: '다음 변경',
        expectedVersion: 3,
      });
    },
  );

  it.each([
    { name: 'draft PATCH', method: 'PATCH', makePost: () => adminPost(), path: postPath(POST_ID) },
    {
      name: 'revision PUT',
      method: 'PUT',
      makePost: () => publishedPost(),
      path: postPath(POST_ID, '/draft'),
    },
  ])(
    '$name 413 → "글이 너무 깁니다. 본문을 줄여 주세요"(role="alert"), 자동 재시도 없음, 다음 변경 때 다시 (M3-11 판정 5)',
    async ({ method, makePost, path }) => {
      api = new FakePostApi({ post: makePost() });
      api.install(http);
      api.once(method, path, () => errorResponse(413, 'PAYLOAD_TOO_LARGE'));
      await openEditor(POST_ID, '서버 제목');

      await setSource('아주 긴 본문(가정)');
      await advance(AUTOSAVE_MS + 500);
      await waitFor(() => expect(callsOf(http, method, path)).toHaveLength(1));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(TOO_LONG_TEXT);
      await advance(AUTOSAVE_MS * 3);
      expect(callsOf(http, method, path)).toHaveLength(1);

      await setSource('줄인 본문');
      await advance(AUTOSAVE_MS + 500);
      await waitFor(() => expect(callsOf(http, method, path)).toHaveLength(2));
    },
  );

  it('네트워크 오류도 알리고 다음 변경 때 다시 저장한다', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    api.once('PATCH', postPath(POST_ID), () => Promise.reject(new TypeError('Failed to fetch')));
    await openEditor(POST_ID, '서버 제목');

    await typeTitle('오프라인 변경');
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    await setSource('다시 연결된 뒤');
    await advance(AUTOSAVE_MS + 500);
    await waitFor(() => expect(patchCalls()).toHaveLength(2));
  });
});

describe('이탈 경고 beforeunload (규약 7)', () => {
  it('변경 없음 → 경고 없음, 저장 안 된 변경·저장 중 → 경고, 저장이 끝나면 해제', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    const slow = deferred();
    api.once('PATCH', postPath(POST_ID), () => slow.promise);
    await openEditor(POST_ID, '서버 제목');
    expect(beforeUnloadBlocked()).toBe(false);

    await typeTitle('떠나기 전 변경');
    expect(beforeUnloadBlocked()).toBe(true);

    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(beforeUnloadBlocked()).toBe(true);

    const saved = { ...api.post!, title: '떠나기 전 변경', version: 4 };
    slow.resolve(jsonResponse(200, { post: saved, draft: null }));
    await waitFor(() => expect(beforeUnloadBlocked()).toBe(false));
  });

  it('new에서 제목 없이 쓴 본문(서버에 저장되지 않음)도 경고한다', async () => {
    api = new FakePostApi({ post: null });
    api.install(http);
    await openEditor('new', '');

    await setSource('저장되지 않을 본문');

    expect(beforeUnloadBlocked()).toBe(true);
  });
});

describe('알림 영역', () => {
  it('정상 저장에는 role="alert"가 없다', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    const view = await openEditor(POST_ID, '서버 제목');

    await typeTitle('정상');
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    await flush();

    expect(within(view.container).queryByRole('alert')).toBeNull();
  });
});
