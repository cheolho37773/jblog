import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bodyJsonOf,
  errorResponse,
  hasCsrfHeader,
  installHttpMock,
  polyfillDialog,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  advance,
  callsOf,
  confirmDialog,
  CREATED_POST_ID,
  DRAFT_ID,
  FakePostApi,
  flush,
  installDesktopMatchMedia,
  postDraft,
  postPath,
  publishedPost,
  scheduledPost,
  setSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-11 ① 선작성: 발행 동작과 PublishPanel (지시서 동작 규약 9·10, 프론트 §7.3).
 * - draft·new: [발행] → 확인창(즉시 / 예약 datetime-local, 미래만) → 남은 변경 저장(new면 생성) → POST .../publish → revision으로
 * - revision: [수정사항 발행](예약 글은 "수정사항 저장(예약 유지)") → 남은 변경 저장 → POST .../draft/publish(draftId·expectedVersion)
 *   → 응답(draft: null)으로 다시 시작. 작업본이 없으면 버튼 비활성.
 * - [작업본 폐기] → 확인창 → DELETE .../draft?draftId=&expectedVersion= → 공개본 내용, 로컬 백업 삭제
 * - 409(DRAFT_BASE_OUTDATED 포함)는 알림만. Ctrl+Enter = 발행(수정사항 발행) 확인창.
 * - 패널: slug·Featured는 draft·new에서 입력, revision은 Featured 즉시 반영·slug 읽기 전용 + [주소 변경], 내용 필드에 "수정사항 발행 시 반영".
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
const NO_DRAFT_BAR = '공개본을 편집합니다. 저장하면 작업본이 만들어집니다';
const REFLECT_ON_PUBLISH = '수정사항 발행 시 반영';
const DAY_MS = 86_400_000;

let api: FakePostApi;

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const button = (name: string) => screen.getByRole('button', { name });

async function openEditor(postId: number | 'new', expectedTitle: string) {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  const view = render(wrap(<PostEditor postId={postId} />));
  await waitFor(() => expect(titleInput()).toHaveValue(expectedTitle));
  await sourceInput();
  return view;
}

/** 확인창이 열리면 "확인"을 누른다(수정사항 발행에 확인창이 있든 없든 같은 흐름이 되게). */
async function confirmIfAsked() {
  await flush();
  if (screen.queryByRole('dialog')) await confirmDialog();
}

/** datetime-local 값(브라우저 지역 시각) 문자열. */
function localDateTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const nonGetCalls = () => http.calls.filter((call) => call.method !== 'GET');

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

describe('draft 발행 (규약 9)', () => {
  beforeEach(() => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
  });

  it('[발행] → 확인창(즉시가 기본) → 확인 → POST .../publish { expectedVersion } → revision 화면으로 바뀐다', async () => {
    await openEditor(POST_ID, '서버 제목');

    await user().click(button('발행'));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await confirmDialog();

    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(1),
    );
    const [publish] = callsOf(http, 'POST', postPath(POST_ID, '/publish'));
    expect(bodyJsonOf(publish!)).toEqual({ expectedVersion: 3 });
    expect(hasCsrfHeader(publish!)).toBe(true);
    await waitFor(() => expect(button('수정사항 발행')).toBeDisabled());
    expect(screen.queryByRole('button', { name: '발행' })).toBeNull();
    expect(screen.getByText(NO_DRAFT_BAR)).toBeInTheDocument();
  });

  it('발행 전에 남은 변경을 먼저 PATCH 하고, 발행은 그 응답의 버전을 쓴다', async () => {
    await openEditor(POST_ID, '서버 제목');
    await setSource('발행 직전 본문');

    await user().click(button('발행'));
    await confirmDialog();

    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(1),
    );
    const writes = nonGetCalls().map((call) => `${call.method} ${call.path.split('?')[0]}`);
    expect(writes).toEqual([`PATCH ${postPath(POST_ID)}`, `POST ${postPath(POST_ID, '/publish')}`]);
    expect(bodyJsonOf(nonGetCalls()[0]!)).toEqual({
      contentMd: '발행 직전 본문',
      expectedVersion: 3,
    });
    expect(bodyJsonOf(nonGetCalls()[1]!)).toEqual({ expectedVersion: 4 });
  });

  it('예약: 미래 시각을 고르면 publishedAt(ISO)을 함께 보내고 "수정사항 저장(예약 유지)" 화면이 된다', async () => {
    await openEditor(POST_ID, '서버 제목');
    const future = new Date(Date.now() + 7 * DAY_MS);
    future.setSeconds(0, 0);

    await user().click(button('발행'));
    const dialog = await screen.findByRole('dialog');
    await user().click(within(dialog).getByRole('radio', { name: '예약' }));
    const input = dialog.querySelector<HTMLInputElement>('input[type="datetime-local"]');
    expect(input, '예약 시각 입력(datetime-local)').not.toBeNull();
    fireEvent.change(input!, { target: { value: localDateTime(future) } });
    await confirmDialog();

    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(1),
    );
    const body = bodyJsonOf(callsOf(http, 'POST', postPath(POST_ID, '/publish'))[0]!);
    expect(body?.expectedVersion).toBe(3);
    expect(new Date(String(body?.publishedAt)).toISOString()).toBe(future.toISOString());
    await waitFor(() => expect(button('수정사항 저장(예약 유지)')).toBeInTheDocument());
  });

  it('예약 시각이 지금보다 과거면 발행 요청을 보내지 않는다', async () => {
    await openEditor(POST_ID, '서버 제목');
    const past = new Date(Date.now() - DAY_MS);

    await user().click(button('발행'));
    const dialog = await screen.findByRole('dialog');
    await user().click(within(dialog).getByRole('radio', { name: '예약' }));
    const input = dialog.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
    fireEvent.change(input, { target: { value: localDateTime(past) } });
    await user().click(within(dialog).getByRole('button', { name: '확인' }));
    await flush();

    expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toEqual([]);
  });

  it('확인창에서 "취소"하면 아무 요청도 보내지 않는다', async () => {
    await openEditor(POST_ID, '서버 제목');

    await user().click(button('발행'));
    const dialog = await screen.findByRole('dialog');
    await user().click(within(dialog).getByRole('button', { name: '취소' }));
    await flush();

    expect(nonGetCalls()).toEqual([]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Ctrl+Enter는 발행 확인창을 연다', async () => {
    await openEditor(POST_ID, '서버 제목');
    titleInput().focus();

    await user().keyboard('{Control>}{Enter}{/Control}');

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(nonGetCalls()).toEqual([]);
  });

  it('발행 409는 role="alert"로 알리고 다시 보내지 않는다', async () => {
    api.once('POST', postPath(POST_ID, '/publish'), () => errorResponse(409, 'VERSION_CONFLICT'));
    await openEditor(POST_ID, '서버 제목');

    await user().click(button('발행'));
    await confirmDialog();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await advance(60_000);
    expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(1);
  });
});

describe('new 발행 (규약 9)', () => {
  it('[발행] → 확인 → 먼저 생성(POST /api/admin/posts) 뒤 새 id로 publish(expectedVersion 1)', async () => {
    nav.pathname = '/admin/posts/new';
    api = new FakePostApi({ post: null });
    api.install(http);
    await openEditor('new', '');
    await user().type(titleInput(), '바로 발행할 글');

    await user().click(button('발행'));
    await confirmDialog();

    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(CREATED_POST_ID, '/publish'))).toHaveLength(1),
    );
    const writes = nonGetCalls().map((call) => `${call.method} ${call.path.split('?')[0]}`);
    expect(writes).toEqual([
      'POST /api/admin/posts',
      `POST ${postPath(CREATED_POST_ID, '/publish')}`,
    ]);
    expect(bodyJsonOf(nonGetCalls()[1]!)).toEqual({ expectedVersion: 1 });
    nav.pathname = '/admin/posts/12';
  });
});

describe('revision 수정사항 발행·작업본 폐기 (규약 9)', () => {
  it('작업본이 없으면 [수정사항 발행]이 비활성이다', async () => {
    api = new FakePostApi({ post: publishedPost() });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');

    expect(button('수정사항 발행')).toBeDisabled();
    expect(screen.queryByRole('button', { name: '발행' })).toBeNull();
  });

  it('[수정사항 발행] → POST .../draft/publish { draftId, expectedVersion } → 공개본으로 다시 시작하고 다음 저장은 expectedPostVersion', async () => {
    api = new FakePostApi({
      post: publishedPost({ version: 3 }),
      draft: postDraft({ version: 2 }),
    });
    api.install(http);
    await openEditor(POST_ID, '작업본 제목');

    await user().click(button('수정사항 발행'));
    await confirmIfAsked();

    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(POST_ID, '/draft/publish'))).toHaveLength(1),
    );
    const [publish] = callsOf(http, 'POST', postPath(POST_ID, '/draft/publish'));
    expect(bodyJsonOf(publish!)).toEqual({ draftId: DRAFT_ID, expectedVersion: 2 });
    expect(hasCsrfHeader(publish!)).toBe(true);
    await waitFor(() => expect(screen.getByText(NO_DRAFT_BAR)).toBeInTheDocument());
    expect(titleInput()).toHaveValue('작업본 제목');

    await setSource('발행 뒤 새 편집');
    await user().click(button('임시저장'));
    await waitFor(() => expect(callsOf(http, 'PUT', postPath(POST_ID, '/draft'))).toHaveLength(1));
    const next = bodyJsonOf(callsOf(http, 'PUT', postPath(POST_ID, '/draft'))[0]!);
    expect(next).toMatchObject({ expectedPostVersion: 4 });
    expect(next).not.toHaveProperty('draftId');
  });

  it('남은 변경이 있으면 먼저 PUT으로 저장하고, 수정사항 발행은 그 응답의 작업본 버전을 쓴다', async () => {
    api = new FakePostApi({
      post: publishedPost({ version: 3 }),
      draft: postDraft({ version: 2 }),
    });
    api.install(http);
    await openEditor(POST_ID, '작업본 제목');
    await setSource('발행 직전 작업본');

    await user().click(button('수정사항 발행'));
    await confirmIfAsked();

    await waitFor(() =>
      expect(callsOf(http, 'POST', postPath(POST_ID, '/draft/publish'))).toHaveLength(1),
    );
    const writes = nonGetCalls().map((call) => `${call.method} ${call.path.split('?')[0]}`);
    expect(writes).toEqual([
      `PUT ${postPath(POST_ID, '/draft')}`,
      `POST ${postPath(POST_ID, '/draft/publish')}`,
    ]);
    expect(bodyJsonOf(nonGetCalls()[1]!)).toEqual({ draftId: DRAFT_ID, expectedVersion: 3 });
  });

  it('예약 글은 "수정사항 저장(예약 유지)" 버튼이고 "수정사항 발행"은 없다', async () => {
    api = new FakePostApi({ post: scheduledPost(), draft: postDraft() });
    api.install(http);
    await openEditor(POST_ID, '작업본 제목');

    expect(button('수정사항 저장(예약 유지)')).toBeEnabled();
    expect(screen.queryByRole('button', { name: '수정사항 발행' })).toBeNull();
  });

  it('409 DRAFT_BASE_OUTDATED는 알림만 하고 강제 발행(force)·재시도를 하지 않는다', async () => {
    api = new FakePostApi({ post: publishedPost(), draft: postDraft() });
    api.install(http);
    api.once('POST', postPath(POST_ID, '/draft/publish'), () =>
      errorResponse(409, 'DRAFT_BASE_OUTDATED'),
    );
    await openEditor(POST_ID, '작업본 제목');

    await user().click(button('수정사항 발행'));
    await confirmIfAsked();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await advance(60_000);
    const publishes = callsOf(http, 'POST', postPath(POST_ID, '/draft/publish'));
    expect(publishes).toHaveLength(1);
    expect(bodyJsonOf(publishes[0]!)).not.toHaveProperty('force');
  });

  it('Ctrl+Enter는 수정사항 발행 확인창을 연다', async () => {
    api = new FakePostApi({ post: publishedPost(), draft: postDraft() });
    api.install(http);
    await openEditor(POST_ID, '작업본 제목');
    titleInput().focus();

    await user().keyboard('{Control>}{Enter}{/Control}');

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('[작업본 폐기] → 확인 → DELETE .../draft?draftId=&expectedVersion= → 공개본 내용으로 돌아가고 로컬 백업을 지운다', async () => {
    api = new FakePostApi({
      post: publishedPost({ version: 3 }),
      draft: postDraft({ version: 2 }),
    });
    api.install(http);
    window.localStorage.setItem(
      `draft:${POST_ID}`,
      JSON.stringify({ savedAt: new Date().toISOString(), fields: { title: '작업본 제목' } }),
    );
    await openEditor(POST_ID, '작업본 제목');
    // 백업 안내가 떠 있으면 닫는다(이 테스트는 폐기 흐름만 본다).
    const discardBackup = screen.queryByRole('button', { name: '버리기' });
    if (discardBackup) await user().click(discardBackup);

    await user().click(button('작업본 폐기'));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await confirmDialog();

    await waitFor(() =>
      expect(callsOf(http, 'DELETE', postPath(POST_ID, '/draft'))).toHaveLength(1),
    );
    const [discard] = callsOf(http, 'DELETE', postPath(POST_ID, '/draft'));
    const query = new URL(discard!.path, 'http://localhost').searchParams;
    expect(query.get('draftId')).toBe(DRAFT_ID);
    expect(query.get('expectedVersion')).toBe('2');
    expect(hasCsrfHeader(discard!)).toBe(true);
    await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
    expect(await sourceInput()).toHaveValue('## 서버 본문\n\n서버 문단');
    expect(screen.getByText(NO_DRAFT_BAR)).toBeInTheDocument();
    expect(window.localStorage.getItem(`draft:${POST_ID}`)).toBeNull();
  });

  it('작업본 폐기 확인창에서 취소하면 DELETE를 보내지 않는다', async () => {
    api = new FakePostApi({ post: publishedPost(), draft: postDraft() });
    api.install(http);
    await openEditor(POST_ID, '작업본 제목');

    await user().click(button('작업본 폐기'));
    const dialog = await screen.findByRole('dialog');
    await user().click(within(dialog).getByRole('button', { name: '취소' }));
    await flush();

    expect(callsOf(http, 'DELETE', postPath(POST_ID, '/draft'))).toEqual([]);
  });
});

describe('PublishPanel 필드 (규약 10)', () => {
  it('draft: slug는 입력 상자, Featured는 체크박스로 편집하고 PATCH에 실린다', async () => {
    api = new FakePostApi({ post: adminPost({ version: 3 }) });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');
    const actor = user();

    const slug = screen.getByRole('textbox', { name: '주소(slug)' });
    await actor.clear(slug);
    await actor.type(slug, 'renamed-slug');
    await actor.click(screen.getByRole('checkbox', { name: 'Featured' }));
    await actor.click(button('임시저장'));

    await waitFor(() => expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1));
    expect(bodyJsonOf(callsOf(http, 'PATCH', postPath(POST_ID))[0]!)).toEqual({
      slug: 'renamed-slug',
      isFeatured: true,
      expectedVersion: 3,
    });
    expect(screen.queryByText(REFLECT_ON_PUBLISH)).toBeNull();
  });

  it('revision: Featured는 활성, 주소는 읽기 전용 표시 + [주소 변경] 버튼, 내용 필드 옆에 "수정사항 발행 시 반영"이 있다', async () => {
    api = new FakePostApi({ post: publishedPost({ slug: 'published-post', isFeatured: true }) });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');

    expect(screen.queryByRole('textbox', { name: '주소(slug)' })).toBeNull();
    expect(screen.getAllByText(/published-post/).length).toBeGreaterThan(0);
    expect(button('주소 변경')).toBeEnabled();
    const featured = screen.getByRole('checkbox', { name: 'Featured' });
    expect(featured).toBeEnabled();
    expect(featured).toBeChecked();
    expect(screen.getAllByText(REFLECT_ON_PUBLISH).length).toBeGreaterThan(0);
  });

  it('카테고리는 관리자 카테고리 목록에서 고르고 "카테고리 없음"이 있다', async () => {
    api = new FakePostApi({ post: adminPost({ categoryId: null }) });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');
    const select = screen.getByRole('combobox', { name: '카테고리' });

    await waitFor(() =>
      expect(
        within(select)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(expect.arrayContaining(['카테고리 없음', '백엔드', '프론트엔드'])),
    );
    await user().selectOptions(select, '프론트엔드');
    await user().click(button('임시저장'));

    await waitFor(() => expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1));
    expect(bodyJsonOf(callsOf(http, 'PATCH', postPath(POST_ID))[0]!)).toMatchObject({
      categoryId: 2,
    });
  });

  it('태그: Enter·쉼표로 추가, 중복은 무시, 칩 삭제가 저장에 반영된다', async () => {
    api = new FakePostApi({ post: adminPost({ tags: [] }) });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');
    const actor = user();
    const tagInput = screen.getByRole('textbox', { name: '태그' });

    await actor.type(tagInput, 'NestJS{Enter}');
    await actor.type(tagInput, '캐시,');
    await actor.type(tagInput, 'NestJS{Enter}');
    await actor.type(tagInput, '지울태그{Enter}');
    await actor.click(screen.getByRole('button', { name: /지울태그/ }));
    await actor.click(button('임시저장'));

    await waitFor(() => expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1));
    expect(bodyJsonOf(callsOf(http, 'PATCH', postPath(POST_ID))[0]!)).toMatchObject({
      tags: ['NestJS', '캐시'],
    });
    expect(tagInput).toHaveValue('');
  });

  it('요약은 글자 수를 n/300 으로 보인다', async () => {
    api = new FakePostApi({ post: adminPost({ excerpt: '' }) });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');

    await user().type(screen.getByRole('textbox', { name: '요약' }), '열 글자 요약입니다');

    expect(screen.getByText(/10\s*\/\s*300/)).toBeInTheDocument();
  });

  it('SEO 제목·설명, 커버 이미지 URL 입력이 있다', async () => {
    api = new FakePostApi({ post: adminPost() });
    api.install(http);
    await openEditor(POST_ID, '서버 제목');

    for (const name of ['SEO 제목', 'SEO 설명', '커버 이미지 URL']) {
      expect(screen.getByRole('textbox', { name })).toBeInTheDocument();
    }
    expect(button('커버 없음')).toBeInTheDocument();
  });
});
