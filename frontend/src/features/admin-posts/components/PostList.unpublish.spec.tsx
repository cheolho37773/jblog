import type { ReactElement } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bodyJsonOf,
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  polyfillDialog,
  type LocationMock,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  conflictResponse,
  DRAFT_ID,
  listOf,
  postDraft,
  publishedPost,
  renderSuspended,
  scheduledPost,
  summaryOf,
  type AdminPostDetail,
  type AdminPostSummary,
} from '../../../../test/admin/post-editor-harness';
import {
  menuItemNames,
  openRowMenu,
  rowMenuLabel,
} from '../../../../test/admin/post-list-row-menu';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-12b2 ① 선작성: 글 목록 비공개 전환 (지시서 동작 규약 9, 프론트 §7.2 "발행 토글").
 * M4-U4: 행 버튼이 ⋯ 메뉴("<제목> 작업 더 보기")의 "비공개로 전환" 항목으로 바뀌었다(규약 7·8). 메뉴는 body로 portal된다.
 * - 작업본이 있는 발행·예약 글에도 "비공개로 전환" 항목을 보인다(canUnpublish에서 hasDraft 조건 제거).
 * - 작업본이 있으면 누를 때 GET /api/admin/posts/{id}로 작업본 id·version을 받아 UnpublishDialog(라디오, 기본 선택 없음)를 연다.
 *   합침·버림 모두 저장 없이 { expectedVersion, mergeDraft, draftId, expectedDraftVersion }을 보낸다. 상세 조회 실패는 기존 목록 오류 안내.
 * - 409는 모두 기존처럼 문구 안내 + 목록 다시 불러오기(자동 재시도·확인창 없음). DRAFT_BASE_OUTDATED는 "편집 화면에서 공개본 변경을 확인한 뒤 비공개로 바꿔 주세요.".
 * - 작업본이 없으면 지금 확인창 그대로({ expectedVersion }만).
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
  searchParams: new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => '/admin/posts',
  useSearchParams: () => nav.searchParams,
  redirect: vi.fn(),
}));

const LIST_PATH = '/api/admin/posts';
const TITLE = '글을 비공개로 바꿀까요?';
const MERGE = '작업본을 본문에 합치고 비공개';
const DISCARD = '작업본을 버리고 비공개';

const PLAIN = summaryOf(publishedPost({ id: 2, title: '작업본 없는 발행 글', version: 5 }));
const EDITING = summaryOf(publishedPost({ id: 3, title: '편집 중인 발행 글', version: 7 }), {
  hasDraft: true,
});
const EDITING_SCHEDULED = summaryOf(
  scheduledPost({ id: 4, title: '편집 중인 예약 글', version: 2 }),
  {
    hasDraft: true,
  },
);
const DRAFT_ROW = summaryOf(adminPost({ id: 1, title: '초안 글', version: 2 }));
const ROWS: AdminPostSummary[] = [DRAFT_ROW, PLAIN, EDITING, EDITING_SCHEDULED];

const draftOf = (version = 2) => postDraft({ draftId: DRAFT_ID, version, baseVersion: 7 });
const detailPath = (id: number) => `${LIST_PATH}/${id}`;
const unpublishPath = (id: number) => `${LIST_PATH}/${id}/unpublish`;

let respondOverrides: Array<(call: RecordedCall) => Response | undefined>;

function detailResponse(id: number): Response {
  const row = ROWS.find((item) => item.id === id)!;
  const base = row.state === 'SCHEDULED' ? scheduledPost() : publishedPost();
  const post = { ...base, id: row.id, title: row.title, version: row.version };
  return jsonResponse(200, {
    post,
    draft: row.hasDraft ? draftOf() : null,
  } satisfies AdminPostDetail);
}

function defaultResponse(call: RecordedCall): Response {
  const path = call.path.split('?')[0]!;
  if (call.method === 'GET' && path === LIST_PATH) return jsonResponse(200, listOf(ROWS));
  const detail = /^\/api\/admin\/posts\/(\d+)$/.exec(path);
  if (call.method === 'GET' && detail) return detailResponse(Number(detail[1]));
  if (call.method === 'POST' && path.endsWith('/unpublish')) {
    return jsonResponse(200, { post: adminPost({ state: 'DRAFT' }), draft: null });
  }
  return errorResponse(500, 'UNPLANNED');
}

function respond(call: RecordedCall): Response {
  for (const override of respondOverrides) {
    const response = override(call);
    if (response) return response;
  }
  return defaultResponse(call);
}

const onceFor = (method: string, path: string, reply: () => Response) => {
  let used = false;
  respondOverrides.push((call) => {
    if (used || call.method !== method || call.path.split('?')[0] !== path) return undefined;
    used = true;
    return reply();
  });
};

const callsTo = (method: string, path: string) =>
  http.calls.filter((call) => call.method === method && call.path.split('?')[0] === path);
const listCalls = () => callsTo('GET', LIST_PATH);

async function renderList() {
  const [{ PostList }, wrap] = await Promise.all([import('./PostList'), createQueryWrapper()]);
  const view = await renderSuspended(wrap(<PostList />) as ReactElement);
  await screen.findByRole('link', { name: PLAIN.title });
  return view;
}

/** 행 ⋯ 메뉴의 "비공개로 전환" 항목을 누른다. 메뉴가 열렸다 닫힌 ⋯ 버튼을 돌려준다. */
const UNPUBLISH_ITEM = '비공개로 전환';

async function clickUnpublishItem(title: string) {
  const { menu, trigger } = await openRowMenu(title);
  await userEvent.click(within(menu).getByRole('menuitem', { name: UNPUBLISH_ITEM }));
  return trigger;
}

/** 작업본이 있는 행에서 메뉴의 "비공개로 전환" → 선택 확인창에서 고르고 [비공개로 전환]. */
async function unpublishRow(title: string, choice: 'merge' | 'discard') {
  await clickUnpublishItem(title);
  const dialog = await screen.findByRole('dialog', { name: TITLE });
  await userEvent.click(
    within(dialog).getByRole('radio', { name: choice === 'merge' ? MERGE : DISCARD }),
  );
  await userEvent.click(within(dialog).getByRole('button', { name: '비공개로 전환' }));
}

beforeEach(() => {
  http.reset();
  respondOverrides = [];
  http.respondWith((call) => respond(call));
  polyfillDialog();
  nav.searchParams = new URLSearchParams();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('"비공개로 전환" 메뉴 항목 표시 (규약 9)', () => {
  it('작업본이 있는 발행·예약 글에도 "비공개로 전환" 항목이 있다', async () => {
    await renderList();

    for (const title of [EDITING.title, EDITING_SCHEDULED.title, PLAIN.title]) {
      const { menu } = await openRowMenu(title);
      expect(menuItemNames(menu)).toEqual(['미리보기', UNPUBLISH_ITEM, '삭제']);
      await userEvent.keyboard('{Escape}');
    }
  });

  it('초안의 메뉴에는 "비공개로 전환"이 없고 "발행"이 있다(회귀)', async () => {
    await renderList();

    const { menu } = await openRowMenu(DRAFT_ROW.title);

    expect(menuItemNames(menu)).toEqual(['미리보기', '발행', '삭제']);
  });
});

describe('작업본이 있는 행 (규약 9)', () => {
  it('[비공개] → 상세 조회로 작업본 id·version을 받아 선택 확인창을 연다(기본 선택 없음, 아직 요청 없음)', async () => {
    await renderList();

    await clickUnpublishItem(EDITING.title);

    const dialog = await screen.findByRole('dialog', { name: TITLE });
    expect(callsTo('GET', detailPath(EDITING.id))).toHaveLength(1);
    const group = within(dialog).getByRole('radiogroup', { name: '작업본 처리' });
    for (const radio of within(group).getAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(within(dialog).getByRole('button', { name: '비공개로 전환' })).toBeDisabled();
    expect(callsTo('POST', unpublishPath(EDITING.id))).toHaveLength(0);
  });

  it('합침 → POST .../unpublish { expectedVersion, mergeDraft: true, draftId, expectedDraftVersion }(저장 없음, CSRF) → 목록을 다시 조회한다', async () => {
    await renderList();
    const listsBefore = listCalls().length;

    await unpublishRow(EDITING.title, 'merge');

    await waitFor(() => expect(callsTo('POST', unpublishPath(EDITING.id))).toHaveLength(1));
    const [call] = callsTo('POST', unpublishPath(EDITING.id));
    expect(bodyJsonOf(call!)).toEqual({
      expectedVersion: EDITING.version,
      mergeDraft: true,
      draftId: DRAFT_ID,
      expectedDraftVersion: 2,
    });
    expect(hasCsrfHeader(call!)).toBe(true);
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
    expect(http.calls.filter((item) => item.method === 'PUT')).toHaveLength(0);
  });

  it('버림 → mergeDraft: false 로 보낸다(예약 글도 같다)', async () => {
    await renderList();

    await unpublishRow(EDITING_SCHEDULED.title, 'discard');

    await waitFor(() =>
      expect(callsTo('POST', unpublishPath(EDITING_SCHEDULED.id))).toHaveLength(1),
    );
    expect(bodyJsonOf(callsTo('POST', unpublishPath(EDITING_SCHEDULED.id))[0]!)).toEqual({
      expectedVersion: EDITING_SCHEDULED.version,
      mergeDraft: false,
      draftId: DRAFT_ID,
      expectedDraftVersion: 2,
    });
  });

  it('선택 확인창에서 [취소]하면 비공개 요청을 보내지 않는다', async () => {
    await renderList();
    const trigger = await clickUnpublishItem(EDITING.title);
    const dialog = await screen.findByRole('dialog', { name: TITLE });

    await userEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(http.calls.filter((call) => call.method !== 'GET')).toEqual([]);
    // 규약 8: 상세 조회를 기다린 뒤 열린 확인창도 취소하면 그 행의 ⋯ 버튼으로 돌아온다.
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(trigger).toHaveAccessibleName(rowMenuLabel(EDITING.title));
  });

  it('상세 조회가 실패하면 기존 목록 오류 안내(role="alert")를 보이고 확인창·비공개 요청은 없다', async () => {
    onceFor('GET', detailPath(EDITING.id), () => errorResponse(500, 'INTERNAL_ERROR'));
    await renderList();

    const trigger = await clickUnpublishItem(EDITING.title);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '서버 오류로 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(callsTo('POST', unpublishPath(EDITING.id))).toHaveLength(0);
    // 실패해도 메뉴는 닫혀 있고 포커스는 ⋯ 버튼에 남는다.
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it.each([
    ['VERSION_CONFLICT', '다른 곳에서 글이 바뀌었습니다. 새로고침해 최신 내용을 확인하세요.'],
    [
      'DRAFT_REPLACED',
      '다른 곳에서 작업본이 폐기되거나 새로 만들어졌습니다. 새로고침해 최신 내용을 확인하세요.',
    ],
    ['DRAFT_EXISTS', '다른 곳에서 이미 작업본을 만들었습니다. 새로고침해 최신 내용을 확인하세요.'],
    ['DRAFT_BASE_OUTDATED', '편집 화면에서 공개본 변경을 확인한 뒤 비공개로 바꿔 주세요.'],
  ])(
    '409 %s → 문구 안내 + 목록 다시 불러오기, 확인창 없이 자동 재시도하지 않는다',
    async (code, message) => {
      const latest: AdminPostDetail = {
        post: publishedPost({ id: EDITING.id, version: 9 }),
        draft: draftOf(3),
      };
      onceFor('POST', unpublishPath(EDITING.id), () => conflictResponse(code, latest));
      await renderList();
      const listsBefore = listCalls().length;

      await unpublishRow(EDITING.title, 'merge');

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(callsTo('POST', unpublishPath(EDITING.id))).toHaveLength(1);
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  it('409 POST_NOT_PUBLISHED 도 문구 안내 + 목록 다시 불러오기', async () => {
    const latest: AdminPostDetail = {
      post: adminPost({ id: EDITING.id, state: 'DRAFT' }),
      draft: null,
    };
    onceFor('POST', unpublishPath(EDITING.id), () =>
      conflictResponse('POST_NOT_PUBLISHED', latest),
    );
    await renderList();
    const listsBefore = listCalls().length;

    await unpublishRow(EDITING.title, 'discard');

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
    expect(callsTo('POST', unpublishPath(EDITING.id))).toHaveLength(1);
  });

  describe('401', () => {
    let location: LocationMock;
    beforeEach(() => {
      installFakeBroadcastChannel();
      location = mockLocation('/admin/posts');
    });
    afterEach(() => location.restore());

    it('비공개 요청이 401이면 안내를 보이지 않는다', async () => {
      respondOverrides.push((call) =>
        call.path.startsWith('/api/auth/') || call.path === unpublishPath(EDITING.id)
          ? errorResponse(401, 'UNAUTHORIZED')
          : undefined,
      );
      await renderList();

      await unpublishRow(EDITING.title, 'merge');

      await waitFor(() => expect(callsTo('POST', unpublishPath(EDITING.id))).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });
});

describe('작업본이 없는 행 (회귀)', () => {
  it('상세 조회 없이 지금 확인창 → POST .../unpublish { expectedVersion } 만 보낸다', async () => {
    await renderList();

    await clickUnpublishItem(PLAIN.title);
    const dialog = await screen.findByRole('dialog', { name: TITLE });
    expect(within(dialog).queryByRole('radiogroup')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    await waitFor(() => expect(callsTo('POST', unpublishPath(PLAIN.id))).toHaveLength(1));
    expect(bodyJsonOf(callsTo('POST', unpublishPath(PLAIN.id))[0]!)).toEqual({
      expectedVersion: PLAIN.version,
    });
    expect(callsTo('GET', detailPath(PLAIN.id))).toHaveLength(0);
  });

  it('409 VERSION_CONFLICT → 문구 안내 + 목록 다시 불러오기(기존 동작)', async () => {
    onceFor('POST', unpublishPath(PLAIN.id), () => errorResponse(409, 'VERSION_CONFLICT'));
    await renderList();
    const listsBefore = listCalls().length;

    await clickUnpublishItem(PLAIN.title);
    await userEvent.click(
      within(await screen.findByRole('dialog', { name: TITLE })).getByRole('button', {
        name: '확인',
      }),
    );

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
    expect(callsTo('POST', unpublishPath(PLAIN.id))).toHaveLength(1);
  });
});

describe('작업본이 사라진 뒤 400 (오케스트레이터 판정)', () => {
  it('작업본 선택으로 보낸 비공개가 400이면 "작업본 상태가 바뀌었습니다. 목록을 새로 불러왔습니다." + 목록 다시 불러오기, 재시도 없음', async () => {
    onceFor('POST', unpublishPath(EDITING.id), () => errorResponse(400, 'VALIDATION_FAILED'));
    await renderList();
    const listsBefore = listCalls().length;

    await unpublishRow(EDITING.title, 'merge');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '작업본 상태가 바뀌었습니다. 목록을 새로 불러왔습니다.',
    );
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(callsTo('POST', unpublishPath(EDITING.id))).toHaveLength(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
