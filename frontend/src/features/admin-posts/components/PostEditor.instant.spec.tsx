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
  beforeUnloadBlocked,
  callsOf,
  deferred,
  DRAFT_ID,
  FakePostApi,
  flush,
  injectConflict,
  isEditorActionDisabled,
  politeText,
  postDraft,
  postPath,
  publishedPost,
  saveCalls,
  scheduledPost,
  slugReservedResponse,
} from '../../../../test/admin/post-editor-harness';
import { formatDateTime } from '@/lib/format-date-time';

/**
 * M3-12b2 ① 선작성: 에디터 즉시 반영 필드 Featured·주소·예약 시각 통합 (지시서 동작 규약 1~6·10).
 * - revision(발행·예약 글)에서만: 바꾸면 바로 요청(PATCH .../featured·POST .../slug·POST .../schedule, expectedVersion = 공개본 version).
 *   성공하면 공개본 스냅샷(version+1)과 그 필드의 화면 값만 바꾸고, 작업본·편집 중 내용은 그대로 둔다. 성공 안내는 aria-live="polite".
 * - 실패(규약 3): VERSION_CONFLICT(latest)는 최신 값으로 맞추고 안내(자동 재시도 없음), POST_NOT_PUBLISHED·POST_NOT_SCHEDULED는 문구 안내 + 자동저장 멈춤,
 *   401은 안내 없음, 그 밖은 기존 failureMessage.
 * - 직렬화(규약 2): 요청 중 다른 요청이 나가지 않는다.
 * 초안 모드(규약 1)는 지금처럼 모든 필드를 한 번에 저장하는 회귀로 확인한다.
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

const FEATURED = postPath(POST_ID, '/featured');
const SLUG = postPath(POST_ID, '/slug');
const SCHEDULE = postPath(POST_ID, '/schedule');
const DRAFT_PATH = postPath(POST_ID, '/draft');

const VERSION_CONFLICT_ALERT =
  '다른 곳에서 공개본이 바뀌어 최신 값으로 바꿨습니다. 다시 시도해 주세요.';
const STATE_CHANGED_ALERT = '글 상태가 바뀌었습니다. 새로고침해 최신 상태를 확인하세요.';
const SERVER_ERROR_ALERT = '서버 오류로 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
const SLUG_FORMAT_HINT = '영문 소문자, 숫자, -만 쓸 수 있습니다.';
const RESERVED_ALERT = '이미 쓰였거나 예약된 주소입니다.';
const FUTURE_HINT = '지금보다 뒤의 시각을 고르세요.';

let api: FakePostApi;

function setup(
  post = publishedPost({ version: 3 }),
  draft: ReturnType<typeof postDraft> | null = null,
) {
  api = new FakePostApi({ post, draft });
  api.install(http);
}

const featuredBox = () => screen.getByRole('switch', { name: 'Featured' });
const panel = () => screen.getByRole('complementary', { name: '발행 설정' });
const bodyOf = (call: Parameters<typeof bodyJsonOf>[0]) => bodyJsonOf(call);

async function toggleFeatured() {
  await user().click(featuredBox());
  await flush();
}

async function openSlugDialog() {
  await user().click(button('주소 변경'));
  return screen.findByRole('dialog', { name: '주소 변경' });
}

async function changeSlugTo(slug: string) {
  const dialog = await openSlugDialog();
  fireEvent.change(within(dialog).getByRole('textbox', { name: '새 주소' }), {
    target: { value: slug },
  });
  await user().click(within(dialog).getByRole('button', { name: '변경' }));
  await flush();
}

const localInput = (iso: string) => {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

async function openScheduleDialog() {
  await user().click(button('예약 변경'));
  return screen.findByRole('dialog', { name: '예약 시각 변경' });
}

async function changeScheduleTo(localValue: string) {
  const dialog = await openScheduleDialog();
  fireEvent.change(within(dialog).getByLabelText('예약 시각'), { target: { value: localValue } });
  await user().click(within(dialog).getByRole('button', { name: '변경' }));
  await flush();
}

beforeEach(() => {
  resetEditorEnv(http);
});

afterEach(() => {
  vi.useRealTimers();
});

// ───────────────────────── Featured (규약 4) ─────────────────────────

describe('Featured (발행 글)', () => {
  it('스위치를 쓸 수 있고 "즉시 반영" 라벨과 다른 글 해제 힌트가 보이며 aria-describedby로 이어진다', async () => {
    setup();
    await openEditor('서버 제목');

    expect(featuredBox()).toBeEnabled();
    expect(screen.getByText('다른 글의 Featured는 해제됩니다.')).toBeInTheDocument();
    expect(featuredBox()).toHaveAccessibleDescription(/다른 글의 Featured는 해제됩니다\./);
    expect(within(panel()).getAllByText(/즉시 반영/).length).toBeGreaterThanOrEqual(1);
  });

  it('체크하면 PATCH .../featured { expectedVersion, isFeatured }(CSRF)를 보내고 체크 상태와 성공 안내가 나온다', async () => {
    setup(publishedPost({ version: 3, isFeatured: false }));
    await openEditor('서버 제목');

    await toggleFeatured();

    const calls = callsOf(http, 'PATCH', FEATURED);
    expect(calls).toHaveLength(1);
    expect(bodyOf(calls[0]!)).toEqual({ expectedVersion: 3, isFeatured: true });
    expect(hasCsrfHeader(calls[0]!)).toBe(true);
    expect(featuredBox()).toBeChecked();
    expect(politeText()).toContain('Featured를 바꿨습니다.');
  });

  it('해제도 같은 요청이고, 성공 때마다 공개본 version이 하나씩 올라 다음 요청에 쓰인다', async () => {
    setup(publishedPost({ version: 3, isFeatured: false }));
    await openEditor('서버 제목');

    await toggleFeatured();
    await toggleFeatured();

    const calls = callsOf(http, 'PATCH', FEATURED);
    expect(calls.map((call) => bodyOf(call))).toEqual([
      { expectedVersion: 3, isFeatured: true },
      { expectedVersion: 4, isFeatured: false },
    ]);
    expect(featuredBox()).not.toBeChecked();
  });

  it('성공해도 글·작업본 저장 요청은 나가지 않고 "저장되지 않은 변경"으로 보이지도 않는다', async () => {
    setup(publishedPost({ version: 3 }));
    await openEditor('서버 제목');

    await toggleFeatured();
    await advance(AUTOSAVE_MS * 2);

    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
    expect(saveCalls(http)).toHaveLength(0);
    expect(screen.queryByText('저장되지 않은 변경이 있습니다')).toBeNull();
    expect(beforeUnloadBlocked()).toBe(false);
  });

  it('작업본이 있고 편집 중이어도 작업본·편집 내용은 그대로이고, 다음 저장은 작업본 version을 쓴다', async () => {
    const draft = postDraft({ version: 2, baseVersion: 3 });
    setup(publishedPost({ version: 3 }), draft);
    await openEditor('작업본 제목');
    await typeTitle('내가 고치는 제목');

    await toggleFeatured();

    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
    expect(featuredBox()).toBeChecked();
    expect(titleInput()).toHaveValue('내가 고치는 제목');
    expect(api.draft).toEqual(draft);
    expect(screen.getByText('저장되지 않은 변경이 있습니다')).toBeInTheDocument();
    await user().click(button('임시저장'));
    await flush();
    const [put] = callsOf(http, 'PUT', DRAFT_PATH);
    expect(bodyOf(put!)).toMatchObject({
      draftId: DRAFT_ID,
      expectedVersion: 2,
      title: '내가 고치는 제목',
    });
    expect(bodyOf(put!)).not.toHaveProperty('expectedPostVersion');
  });

  it('작업본이 없을 때 성공 뒤 첫 저장(작업본 생성)은 새 공개본 version(+1)을 expectedPostVersion으로 쓴다', async () => {
    setup(publishedPost({ version: 3 }));
    await openEditor('서버 제목');
    await toggleFeatured();
    await typeTitle('새 제목');

    await user().click(button('임시저장'));
    await flush();

    const [put] = callsOf(http, 'PUT', DRAFT_PATH);
    expect(bodyOf(put!)).toMatchObject({ expectedPostVersion: 4, title: '새 제목' });
    expect(bodyOf(put!)).not.toHaveProperty('draftId');
  });
});

describe('Featured 실패 (규약 3)', () => {
  const latestAfterOtherTab = (draft: ReturnType<typeof postDraft>): AdminPostDetail => ({
    post: publishedPost({
      version: 6,
      slug: 'renamed-elsewhere',
      isFeatured: true,
      title: '다른 곳이 바꾼 공개본 제목',
    }),
    draft,
  });

  it('VERSION_CONFLICT: 최신 값으로 맞추고 안내하며 자동 재시도 없이, 작업본·편집은 건드리지 않는다', async () => {
    const draft = postDraft({ version: 2, baseVersion: 3 });
    setup(publishedPost({ version: 3, isFeatured: true }), draft);
    injectConflict(api, {
      method: 'PATCH',
      path: FEATURED,
      code: 'VERSION_CONFLICT',
      latest: latestAfterOtherTab(draft),
    });
    await openEditor('작업본 제목');
    await typeTitle('내가 고치는 제목');

    await toggleFeatured();

    expect(await screen.findByRole('alert')).toHaveTextContent(VERSION_CONFLICT_ALERT);
    expect(featuredBox()).toBeChecked();
    expect(within(panel()).getByText('/blog/renamed-elsewhere')).toBeInTheDocument();
    expect(titleInput()).toHaveValue('내가 고치는 제목');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(callsOf(http, 'PUT', DRAFT_PATH)).toHaveLength(0);
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
    await advance(AUTOSAVE_MS * 2);
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
  });

  it('VERSION_CONFLICT 뒤 다음 시도는 latest의 공개본 version을 쓴다', async () => {
    const draft = postDraft({ version: 2, baseVersion: 3 });
    setup(publishedPost({ version: 3, isFeatured: true }), draft);
    injectConflict(api, {
      method: 'PATCH',
      path: FEATURED,
      code: 'VERSION_CONFLICT',
      latest: latestAfterOtherTab(draft),
    });
    await openEditor('작업본 제목');
    await toggleFeatured();
    await screen.findByRole('alert');

    await toggleFeatured();

    const calls = callsOf(http, 'PATCH', FEATURED);
    expect(calls).toHaveLength(2);
    expect(bodyOf(calls[1]!)).toEqual({ expectedVersion: 6, isFeatured: false });
  });

  it('POST_NOT_PUBLISHED: 문구 안내 + 자동저장 멈춤(편집해도 저장 요청이 나가지 않는다)', async () => {
    setup(publishedPost({ version: 3 }));
    injectConflict(api, {
      method: 'PATCH',
      path: FEATURED,
      code: 'POST_NOT_PUBLISHED',
      latest: { post: adminPost({ version: 4, state: 'DRAFT' }), draft: null },
    });
    await openEditor('서버 제목');

    await toggleFeatured();

    expect(await screen.findByRole('alert')).toHaveTextContent(STATE_CHANGED_ALERT);
    await typeTitle('멈춘 뒤 편집');
    await advance(AUTOSAVE_MS * 2);
    await user().click(button('임시저장'));
    await flush();
    expect(saveCalls(http)).toHaveLength(0);
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
  });

  it('500: 기존 실패 안내를 보이고 체크 상태는 서버 값으로 돌아온다', async () => {
    setup(publishedPost({ version: 3, isFeatured: false }));
    api.once('PATCH', FEATURED, () => errorResponse(500, 'INTERNAL_ERROR'));
    await openEditor('서버 제목');

    await toggleFeatured();

    expect(await screen.findByRole('alert')).toHaveTextContent(SERVER_ERROR_ALERT);
    expect(featuredBox()).not.toBeChecked();
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
  });

  describe('401', () => {
    let location: LocationMock;
    beforeEach(() => {
      installFakeBroadcastChannel();
      location = mockLocation(`/admin/posts/${POST_ID}`);
    });
    afterEach(() => location.restore());

    it('안내를 보이지 않고 다시 보내지 않는다(체크 상태는 서버 값)', async () => {
      setup(publishedPost({ version: 3, isFeatured: false }));
      http.respondWith((call) =>
        call.path.startsWith('/api/auth/') || call.method === 'PATCH'
          ? errorResponse(401, 'UNAUTHORIZED')
          : api.handle(call),
      );
      await openEditor('서버 제목');

      await toggleFeatured();
      await advance(AUTOSAVE_MS * 2);

      expect(screen.queryByRole('alert')).toBeNull();
      expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
      expect(featuredBox()).not.toBeChecked();
    });
  });
});

// ───────────────────────── 주소 변경 (규약 5) ─────────────────────────

describe('주소 변경', () => {
  it('발행 글의 주소는 읽기 전용 /blog/<slug> 이고 [주소 변경] 버튼이 있다(입력 칸 없음)', async () => {
    setup(publishedPost({ version: 3, slug: 'published-post' }));
    await openEditor('서버 제목');

    expect(within(panel()).getByText('/blog/published-post')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: '주소(slug)' })).toBeNull();
    expect(button('주소 변경')).toBeEnabled();
    expect(within(panel()).getAllByText(/즉시 반영/).length).toBeGreaterThanOrEqual(2);
  });

  it('[주소 변경] → 확인창: 설명, 지금 주소로 채운 "새 주소" 입력(포커스), 같은 주소라 [변경] 비활성', async () => {
    setup(publishedPost({ version: 3, slug: 'published-post' }));
    await openEditor('서버 제목');

    const dialog = await openSlugDialog();

    expect(
      within(dialog).getByText(
        '이전 주소는 새 주소로 이동합니다. 사용한 주소는 다시 쓸 수 없습니다.',
      ),
    ).toBeInTheDocument();
    const input = within(dialog).getByRole('textbox', { name: '새 주소' });
    expect(input).toHaveValue('published-post');
    expect(input).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: '변경' })).toBeDisabled();
  });

  it('형식이 아닌 주소는 [변경]이 비활성이고 안내가 보이며 요청이 없다', async () => {
    setup();
    await openEditor('서버 제목');
    const dialog = await openSlugDialog();

    fireEvent.change(within(dialog).getByRole('textbox', { name: '새 주소' }), {
      target: { value: 'Bad Slug!' },
    });

    expect(within(dialog).getByText(SLUG_FORMAT_HINT)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '변경' })).toBeDisabled();
    await user().click(within(dialog).getByRole('button', { name: '변경' }));
    expect(callsOf(http, 'POST', SLUG)).toHaveLength(0);
  });

  it('[변경] → POST .../slug { expectedVersion, slug }(CSRF), 확인창이 닫히고 새 주소·성공 안내, 포커스는 연 버튼으로', async () => {
    setup(publishedPost({ version: 3, slug: 'published-post' }));
    await openEditor('서버 제목');

    await changeSlugTo('my-new-address');

    const calls = callsOf(http, 'POST', SLUG);
    expect(calls).toHaveLength(1);
    expect(bodyOf(calls[0]!)).toEqual({ expectedVersion: 3, slug: 'my-new-address' });
    expect(hasCsrfHeader(calls[0]!)).toBe(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(panel()).getByText('/blog/my-new-address')).toBeInTheDocument();
    expect(politeText()).toContain('주소를 바꿨습니다.');
    await waitFor(() => expect(button('주소 변경')).toHaveFocus());
    expect(saveCalls(http)).toHaveLength(0);
  });

  it('성공 뒤 공개본 version이 +1 되어 다음 즉시 반영 요청에 쓰이고, 작업본·편집은 그대로다', async () => {
    const draft = postDraft({ version: 2, baseVersion: 3 });
    setup(publishedPost({ version: 3 }), draft);
    await openEditor('작업본 제목');
    await typeTitle('내가 고치는 제목');

    await changeSlugTo('my-new-address');
    await toggleFeatured();

    expect(bodyOf(callsOf(http, 'PATCH', FEATURED)[0]!)).toEqual({
      expectedVersion: 4,
      isFeatured: true,
    });
    expect(titleInput()).toHaveValue('내가 고치는 제목');
    expect(api.draft).toEqual(draft);
  });

  it('SLUG_RESERVED: 확인창 안 alert와 제안 버튼, 눌러도 자동 요청은 없고 [변경]으로만 보낸다', async () => {
    setup(publishedPost({ version: 3 }));
    api.once('POST', SLUG, () => slugReservedResponse(['taken-2', 'taken-3', 'taken-4']));
    await openEditor('서버 제목');

    await changeSlugTo('taken');

    const dialog = screen.getByRole('dialog', { name: '주소 변경' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(RESERVED_ALERT);
    for (const suggestion of ['taken-2', 'taken-3', 'taken-4']) {
      expect(within(dialog).getByRole('button', { name: suggestion })).toBeInTheDocument();
    }
    await user().click(within(dialog).getByRole('button', { name: 'taken-2' }));
    await flush();
    await advance(AUTOSAVE_MS);
    expect(within(dialog).getByRole('textbox', { name: '새 주소' })).toHaveValue('taken-2');
    expect(callsOf(http, 'POST', SLUG)).toHaveLength(1);

    await user().click(within(dialog).getByRole('button', { name: '변경' }));
    await flush();
    const calls = callsOf(http, 'POST', SLUG);
    expect(calls).toHaveLength(2);
    expect(bodyOf(calls[1]!)).toEqual({ expectedVersion: 3, slug: 'taken-2' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(panel()).getByText('/blog/taken-2')).toBeInTheDocument();
  });

  it('VALIDATION_FAILED(400): 확인창을 닫지 않고 안 alert로 형식 안내를 보인다', async () => {
    setup(publishedPost({ version: 3 }));
    api.once('POST', SLUG, () => errorResponse(400, 'VALIDATION_FAILED'));
    await openEditor('서버 제목');

    await changeSlugTo('valid-looking');

    const dialog = screen.getByRole('dialog', { name: '주소 변경' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(SLUG_FORMAT_HINT);
    expect(callsOf(http, 'POST', SLUG)).toHaveLength(1);
  });

  it('VERSION_CONFLICT: 규약 3대로 최신 값으로 맞추고 안내하며 확인창은 닫는다(자동 재시도 없음)', async () => {
    const draft = postDraft({ version: 2, baseVersion: 3 });
    setup(publishedPost({ version: 3 }), draft);
    injectConflict(api, {
      method: 'POST',
      path: SLUG,
      code: 'VERSION_CONFLICT',
      latest: { post: publishedPost({ version: 6, slug: 'renamed-elsewhere' }), draft },
    });
    await openEditor('작업본 제목');

    await changeSlugTo('my-new-address');

    expect(await screen.findByRole('alert')).toHaveTextContent(VERSION_CONFLICT_ALERT);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(panel()).getByText('/blog/renamed-elsewhere')).toBeInTheDocument();
    await advance(AUTOSAVE_MS * 2);
    expect(callsOf(http, 'POST', SLUG)).toHaveLength(1);
  });

  it('POST_NOT_PUBLISHED: 문구 안내 + 자동저장 멈춤', async () => {
    setup(publishedPost({ version: 3 }));
    injectConflict(api, {
      method: 'POST',
      path: SLUG,
      code: 'POST_NOT_PUBLISHED',
      latest: { post: adminPost({ version: 4, state: 'DRAFT' }), draft: null },
    });
    await openEditor('서버 제목');

    await changeSlugTo('my-new-address');

    expect(await screen.findByRole('alert')).toHaveTextContent(STATE_CHANGED_ALERT);
    await typeTitle('멈춘 뒤 편집');
    await advance(AUTOSAVE_MS * 2);
    expect(saveCalls(http)).toHaveLength(0);
  });

  it('[취소]·Esc는 요청 없이 닫고 포커스를 [주소 변경]으로 돌려준다', async () => {
    setup();
    await openEditor('서버 제목');
    const dialog = await openSlugDialog();

    await user().click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(button('주소 변경')).toHaveFocus();
    pressEscape(await openSlugDialog());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(button('주소 변경')).toHaveFocus();
    expect(callsOf(http, 'POST', SLUG)).toHaveLength(0);
  });
});

// ───────────────────────── 예약 시각 변경 (규약 6) ─────────────────────────

describe('예약 시각 변경', () => {
  const newTime = '2027-01-15T09:30';

  it('공개된 글에는 [예약 변경]이 없고 발행일만 표시한다', async () => {
    setup(publishedPost({ version: 3 }));
    await openEditor('서버 제목');

    expect(screen.queryByRole('button', { name: '예약 변경' })).toBeNull();
    expect(within(panel()).getByText('발행일')).toBeInTheDocument();
  });

  it('예약 글에는 [예약 변경]이 있다', async () => {
    setup(scheduledPost({ version: 2 }));
    await openEditor('서버 제목');

    expect(button('예약 변경')).toBeEnabled();
    expect(within(panel()).getByText('예약 시각')).toBeInTheDocument();
  });

  it('[예약 변경] → 확인창: 지금 예약 시각의 지역 시각으로 채운 "예약 시각" 입력, 포커스', async () => {
    const post = scheduledPost({ version: 2, publishedAt: '2026-12-24T00:00:00.000Z' });
    setup(post);
    await openEditor('서버 제목');

    const dialog = await openScheduleDialog();

    const input = within(dialog).getByLabelText('예약 시각') as HTMLInputElement;
    expect(input.type).toBe('datetime-local');
    expect(input).toHaveValue(localInput(post.publishedAt!));
    expect(input).toHaveFocus();
  });

  it('미래가 아니면 [변경]이 비활성이고 "지금보다 뒤의 시각을 고르세요."가 보인다', async () => {
    setup(scheduledPost({ version: 2 }));
    await openEditor('서버 제목');
    const dialog = await openScheduleDialog();

    fireEvent.change(within(dialog).getByLabelText('예약 시각'), {
      target: { value: '2020-01-01T09:00' },
    });

    expect(within(dialog).getByText(FUTURE_HINT)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '변경' })).toBeDisabled();
    await user().click(within(dialog).getByRole('button', { name: '변경' }));
    expect(callsOf(http, 'POST', SCHEDULE)).toHaveLength(0);
  });

  it('[변경] → POST .../schedule { expectedVersion, publishedAt(ISO) }(CSRF), 닫히고 새 시각·성공 안내', async () => {
    setup(scheduledPost({ version: 2 }));
    await openEditor('서버 제목');
    const iso = new Date(newTime).toISOString();

    await changeScheduleTo(newTime);

    const calls = callsOf(http, 'POST', SCHEDULE);
    expect(calls).toHaveLength(1);
    expect(bodyOf(calls[0]!)).toEqual({ expectedVersion: 2, publishedAt: iso });
    expect(hasCsrfHeader(calls[0]!)).toBe(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(panel()).getByText(formatDateTime(iso))).toBeInTheDocument();
    expect(politeText()).toContain('예약 시각을 바꿨습니다.');
    await waitFor(() => expect(button('예약 변경')).toHaveFocus());
    expect(saveCalls(http)).toHaveLength(0);
  });

  it('확인창이 열린 사이 고른 시각이 지나면 [변경]을 눌러도 POST .../schedule 요청이 없다', async () => {
    setup(scheduledPost({ version: 2 }));
    await openEditor('서버 제목');
    const dialog = await openScheduleDialog();
    const nearFuture = new Date(Date.now() + 5 * 60_000);
    fireEvent.change(within(dialog).getByLabelText('예약 시각'), {
      target: { value: localInput(nearFuture.toISOString()) },
    });

    // 입력은 그대로 두고 시계만 고른 시각 이후로 옮긴다(재평가 전 제출 포함).
    vi.setSystemTime(new Date(nearFuture.getTime() + 2 * 60_000));
    await user().click(within(dialog).getByRole('button', { name: '변경' }));
    await flush();

    expect(callsOf(http, 'POST', SCHEDULE)).toHaveLength(0);
    expect(within(dialog).getByText(FUTURE_HINT)).toBeInTheDocument();
  });

  it('성공 뒤 공개본 version +1이 다음 즉시 반영 요청에 쓰이고, 작업본·편집은 그대로다', async () => {
    const draft = postDraft({ version: 2, baseVersion: 2 });
    setup(scheduledPost({ version: 2 }), draft);
    await openEditor('작업본 제목');
    await typeTitle('내가 고치는 제목');

    await changeScheduleTo(newTime);
    await toggleFeatured();

    expect(bodyOf(callsOf(http, 'PATCH', FEATURED)[0]!)).toMatchObject({ expectedVersion: 3 });
    expect(titleInput()).toHaveValue('내가 고치는 제목');
    expect(api.draft).toEqual(draft);
  });

  it('400 VALIDATION_FAILED: 확인창 안 alert로 같은 안내를 보이고 닫지 않는다', async () => {
    setup(scheduledPost({ version: 2 }));
    api.once('POST', SCHEDULE, () => errorResponse(400, 'VALIDATION_FAILED'));
    await openEditor('서버 제목');

    await changeScheduleTo(newTime);

    const dialog = screen.getByRole('dialog', { name: '예약 시각 변경' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(FUTURE_HINT);
    expect(callsOf(http, 'POST', SCHEDULE)).toHaveLength(1);
  });

  it('POST_NOT_SCHEDULED(그사이 공개됨): 문구 안내 + 자동저장 멈춤', async () => {
    setup(scheduledPost({ version: 2 }));
    injectConflict(api, {
      method: 'POST',
      path: SCHEDULE,
      code: 'POST_NOT_SCHEDULED',
      latest: { post: publishedPost({ version: 3 }), draft: null },
    });
    await openEditor('서버 제목');

    await changeScheduleTo(newTime);

    expect(await screen.findByRole('alert')).toHaveTextContent(STATE_CHANGED_ALERT);
    await typeTitle('멈춘 뒤 편집');
    await advance(AUTOSAVE_MS * 2);
    expect(saveCalls(http)).toHaveLength(0);
    expect(callsOf(http, 'POST', SCHEDULE)).toHaveLength(1);
  });

  it('VERSION_CONFLICT: 최신 값으로 맞추고 안내하며 자동 재시도하지 않는다', async () => {
    setup(scheduledPost({ version: 2 }));
    injectConflict(api, {
      method: 'POST',
      path: SCHEDULE,
      code: 'VERSION_CONFLICT',
      latest: {
        post: scheduledPost({ version: 5, publishedAt: '2027-03-01T00:00:00.000Z' }),
        draft: null,
      },
    });
    await openEditor('서버 제목');

    await changeScheduleTo(newTime);

    expect(await screen.findByRole('alert')).toHaveTextContent(VERSION_CONFLICT_ALERT);
    expect(
      within(panel()).getByText(formatDateTime('2027-03-01T00:00:00.000Z')),
    ).toBeInTheDocument();
    await advance(AUTOSAVE_MS * 2);
    expect(callsOf(http, 'POST', SCHEDULE)).toHaveLength(1);
  });
});

// ───────────────────────── 직렬화 (규약 2) ─────────────────────────

describe('요청 직렬화', () => {
  it('Featured 요청 중에는 스위치·다른 즉시 반영·발행·폐기·비공개 버튼이 비활성이고 저장 요청이 나가지 않는다', async () => {
    const draft = postDraft({ version: 2, baseVersion: 3 });
    setup(publishedPost({ version: 3 }), draft);
    const pending = deferred();
    api.once('PATCH', FEATURED, () => pending.promise);
    await openEditor('작업본 제목');
    await typeTitle('요청 중 편집');

    await user().click(featuredBox());
    await flush();

    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
    expect(featuredBox()).toBeDisabled();
    for (const name of ['주소 변경', '수정사항 발행']) expect(button(name)).toBeDisabled();
    for (const name of ['작업본 폐기', '비공개로 전환']) {
      expect(isEditorActionDisabled(name), name).toBe(true);
    }
    await user().click(button('임시저장'));
    await advance(AUTOSAVE_MS);
    expect(saveCalls(http)).toHaveLength(0);

    pending.resolve(
      jsonResponse(200, { post: publishedPost({ version: 4, isFeatured: true }), draft }),
    );
    await flush();
    expect(featuredBox()).toBeEnabled();
    expect(button('주소 변경')).toBeEnabled();
  });

  it('주소 변경 요청 중에는 [변경]을 다시 눌러도 요청이 하나뿐이다', async () => {
    setup(publishedPost({ version: 3 }));
    const pending = deferred();
    api.once('POST', SLUG, () => pending.promise);
    await openEditor('서버 제목');
    const dialog = await openSlugDialog();
    fireEvent.change(within(dialog).getByRole('textbox', { name: '새 주소' }), {
      target: { value: 'my-new-address' },
    });

    await user().click(within(dialog).getByRole('button', { name: '변경' }));
    await flush();
    await user().click(within(dialog).getByRole('button', { name: '변경' }));
    await flush();

    expect(callsOf(http, 'POST', SLUG)).toHaveLength(1);
    expect(within(dialog).getByRole('button', { name: '변경' })).toBeDisabled();
    pending.resolve(
      jsonResponse(200, {
        post: publishedPost({ version: 4, slug: 'my-new-address' }),
        draft: null,
      }),
    );
    await flush();
    expect(callsOf(http, 'POST', SLUG)).toHaveLength(1);
  });

  it('저장 요청 중에는 Featured 요청이 나가지 않는다(체크 상태도 서버 값 그대로)', async () => {
    setup(publishedPost({ version: 3, isFeatured: false }));
    const pending = deferred();
    api.once('PUT', DRAFT_PATH, () => pending.promise);
    await openEditor('서버 제목');
    await typeTitle('저장 중 편집');
    await user().click(button('임시저장'));
    await flush();
    expect(callsOf(http, 'PUT', DRAFT_PATH)).toHaveLength(1);

    await user().click(featuredBox());
    await flush();

    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(0);
    pending.resolve(
      jsonResponse(200, {
        post: publishedPost({ version: 3 }),
        draft: postDraft({ version: 1, baseVersion: 3, title: '저장 중 편집' }),
      }),
    );
    await flush();
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(0);
    expect(featuredBox()).not.toBeChecked();

    // 저장이 끝난 뒤에는 같은 조작이 요청으로 나간다(위 단언이 "비활성 화면" 때문에 우연히 통과한 것이 아님을 확인).
    await toggleFeatured();
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);
  });
});

// ───────────────────────── 초안 모드 회귀 (규약 1) ─────────────────────────

describe('초안 모드는 지금처럼 한 번에 저장한다 (회귀)', () => {
  it('주소 입력 칸이 있고 [주소 변경]·[예약 변경]은 없다', async () => {
    setup(adminPost({ version: 3, state: 'DRAFT', slug: 'draft-slug' }));
    await openEditor('서버 제목');

    expect(screen.getByRole('textbox', { name: '주소(slug)' })).toHaveValue('draft-slug');
    expect(screen.queryByRole('button', { name: '주소 변경' })).toBeNull();
    expect(screen.queryByRole('button', { name: '예약 변경' })).toBeNull();
  });

  it('Featured를 바꾸면 즉시 반영 요청 없이 자동저장 때 PATCH 본문에 isFeatured가 실린다', async () => {
    setup(adminPost({ version: 3, state: 'DRAFT' }));
    await openEditor('서버 제목');

    await user().click(featuredBox());
    await flush();
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(0);
    expect(featuredBox()).toBeChecked();
    await advance(AUTOSAVE_MS);

    const [patch] = callsOf(http, 'PATCH', postPath(POST_ID));
    expect(bodyOf(patch!)).toMatchObject({ expectedVersion: 3, isFeatured: true });
  });
});
