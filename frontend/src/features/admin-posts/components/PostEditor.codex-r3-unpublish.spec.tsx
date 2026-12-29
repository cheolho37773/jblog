import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bodyJsonOf, installHttpMock } from '../../../../test/admin/browser-mocks';
import {
  AUTOSAVE_MS,
  openEditor,
  POST_ID,
  resetEditorEnv,
  user,
} from '../../../../test/admin/editor-env';
import {
  type AdminPostDetail,
  advance,
  callsOf,
  chooseEditorAction,
  DRAFT_ID,
  FakePostApi,
  flush,
  injectConflict,
  NEXT_DRAFT_ID,
  postDraft,
  postPath,
  publishedPost,
} from '../../../../test/admin/post-editor-harness';

/**
 * M3-12b2 Codex r3 재현: 강제 비공개([그래도 비공개]) 재요청의 공개본 버전 충돌.
 * 서버는 공개본 version을 작업본보다 먼저 검사한다(백엔드 unpublish: 404 → POST_NOT_PUBLISHED → 공개본 version → 작업본).
 * 강제 요청은 expectedVersion=confirmedPostVersion=확인창의 공개본 version이므로, 그사이 공개본이 또 바뀌면
 * DRAFT_BASE_OUTDATED가 아니라 VERSION_CONFLICT가 온다.
 * - 같은 작업본(draftId·version 동일)이면 강제 확인창을 최신 공개본으로 갱신하고 재확인 문구를 보인다.
 * - 작업본까지 달라졌으면 M3-12b1 일반 충돌 확인창.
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
const TITLE = '글을 비공개로 바꿀까요?';
const MERGE = '작업본을 본문에 합치고 비공개';
const FORCE_TITLE = '공개본이 바뀌었습니다';
const CONFLICT_TITLE = '다른 곳에서 먼저 저장했습니다';
const RETRIED_TEXT = '그사이 공개본이 또 바뀌었습니다. 다시 확인해 주세요.';

let api: FakePostApi;

const serverDraft = () => postDraft({ version: 2, baseVersion: 3 });
const unpublishCalls = () => callsOf(http, 'POST', UNPUBLISH);
const dialogNamed = (name: string) => screen.findByRole('dialog', { name });
const latestWith = (version: number, draft = serverDraft()): AdminPostDetail => ({
  post: publishedPost({ version, isFeatured: true, title: `최신 공개본 제목 ${version}` }),
  draft,
});

/** 합침 비공개 → DRAFT_BASE_OUTDATED(공개본 v4) → 강제 확인창이 열린 상태. */
async function openForceDialog() {
  api = new FakePostApi({ post: publishedPost({ version: 3 }), draft: serverDraft() });
  api.install(http);
  await openEditor('작업본 제목');
  await user().click(screen.getByRole('switch', { name: 'Featured' }));
  await flush();
  injectConflict(api, {
    method: 'POST',
    path: UNPUBLISH,
    code: 'DRAFT_BASE_OUTDATED',
    latest: latestWith(4),
  });
  chooseEditorAction('비공개로 전환');
  const choose = await dialogNamed(TITLE);
  await user().click(within(choose).getByRole('radio', { name: MERGE }));
  await user().click(within(choose).getByRole('button', { name: '비공개로 전환' }));
  await flush();
  return dialogNamed(FORCE_TITLE);
}

beforeEach(() => {
  resetEditorEnv(http);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('강제 비공개 재요청의 VERSION_CONFLICT', () => {
  it('공개본만 v6으로 바뀐 VERSION_CONFLICT면 강제 확인창이 v6 비교·재확인 문구로 갱신되고, 일반 충돌 확인창이 아니며, 자동으로 다시 보내지 않는다', async () => {
    const dialog = await openForceDialog();
    injectConflict(api, {
      method: 'POST',
      path: UNPUBLISH,
      code: 'VERSION_CONFLICT',
      latest: latestWith(6),
    });

    await user().click(within(dialog).getByRole('button', { name: '그래도 비공개' }));
    await flush();

    const again = await dialogNamed(FORCE_TITLE);
    expect(within(again).getByRole('alert')).toHaveTextContent(RETRIED_TEXT);
    expect(within(again).getByRole('region', { name: '변경 비교' })).toHaveTextContent(
      '최신 공개본 제목 6',
    );
    expect(screen.queryByRole('dialog', { name: CONFLICT_TITLE })).toBeNull();
    await advance(AUTOSAVE_MS * 2);
    expect(unpublishCalls()).toHaveLength(2);
  });

  it('재확인 뒤 다시 [그래도 비공개]하면 expectedVersion·confirmedPostVersion이 최신 공개본 6이다', async () => {
    const dialog = await openForceDialog();
    injectConflict(api, {
      method: 'POST',
      path: UNPUBLISH,
      code: 'VERSION_CONFLICT',
      latest: latestWith(6),
    });
    await user().click(within(dialog).getByRole('button', { name: '그래도 비공개' }));
    await flush();
    const again = await dialogNamed(FORCE_TITLE);

    await user().click(within(again).getByRole('button', { name: '그래도 비공개' }));
    await flush();

    expect(unpublishCalls()).toHaveLength(3);
    expect(bodyJsonOf(unpublishCalls()[2]!)).toEqual({
      expectedVersion: 6,
      mergeDraft: true,
      draftId: DRAFT_ID,
      expectedDraftVersion: 2,
      force: true,
      confirmedPostVersion: 6,
    });
  });

  it.each([
    ['draftId가 다름', postDraft({ draftId: NEXT_DRAFT_ID, version: 1, baseVersion: 3 })],
    ['작업본 version이 다름', postDraft({ version: 3, baseVersion: 3 })],
  ])('작업본까지 달라졌으면(%s) M3-12b1 일반 충돌 확인창을 연다', async (_name, changed) => {
    const dialog = await openForceDialog();
    injectConflict(api, {
      method: 'POST',
      path: UNPUBLISH,
      code: 'VERSION_CONFLICT',
      latest: latestWith(6, changed),
    });

    await user().click(within(dialog).getByRole('button', { name: '그래도 비공개' }));
    await flush();

    await dialogNamed(CONFLICT_TITLE);
    expect(screen.queryByRole('dialog', { name: FORCE_TITLE })).toBeNull();
    await advance(AUTOSAVE_MS * 2);
    expect(unpublishCalls()).toHaveLength(2);
  });
});
