import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bodyJsonOf, installHttpMock } from '../../../../test/admin/browser-mocks';
import {
  AUTOSAVE_MS,
  button,
  openEditor,
  POST_ID,
  resetEditorEnv,
  typeTitle,
  user,
} from '../../../../test/admin/editor-env';
import {
  advance,
  callsOf,
  FakePostApi,
  flush,
  injectConflict,
  postPath,
  publishedPost,
  scheduledPost,
  type AdminPostDetail,
} from '../../../../test/admin/post-editor-harness';

/**
 * M3-12b2 Codex r2 재현 (지시서 동작 규약 2·3 보충): 공개본 version을 둘로 나눈다.
 * (가) 즉시 반영 요청용(expectedVersion) · (나) 편집 내용의 기준(작업본이 없을 때 첫 작업본 저장의 expectedPostVersion).
 * 즉시 반영 충돌(VERSION_CONFLICT)은 (가)만 latest로 바꾸고 (나)는 편집을 시작할 때의 값을 지킨다 →
 * 다음 첫 작업본 저장이 POST_CHANGED로 M3-12b1 비교·선택 확인창을 탄다. 즉시 반영 성공은 (가)를 올리고,
 * (나)는 요청 직전 (가)와 같았을 때만 함께 올린다.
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
const DRAFT_PATH = postPath(POST_ID, '/draft');

const EDIT_START_VERSION = 3;
const OTHER_TAB_VERSION = 6;
const POST_CHANGED_TITLE = '공개본이 바뀌었습니다';
const OTHER_TAB_TITLE = '다른 탭 제목';
const OTHER_TAB_BODY = '## 다른 탭이 바꾼 본문';
const NEW_TIME = '2027-01-15T09:30';

let api: FakePostApi;

/** 다른 탭이 본문을 바꿔 발행해 공개본이 v6이 되고 작업본이 없는 서버 상태. */
const otherTabDetail = (make: typeof publishedPost): AdminPostDetail => ({
  post: make({ version: OTHER_TAB_VERSION, title: OTHER_TAB_TITLE, contentMd: OTHER_TAB_BODY }),
  draft: null,
});

function setup(post = publishedPost({ version: EDIT_START_VERSION })) {
  api = new FakePostApi({ post });
  api.install(http);
}

const featuredBox = () => screen.getByRole('checkbox', { name: 'Featured' });

async function toggleFeatured() {
  await user().click(featuredBox());
  await flush();
}

async function changeSlugTo(slug: string) {
  await user().click(button('주소 변경'));
  const dialog = await screen.findByRole('dialog', { name: '주소 변경' });
  fireEvent.change(within(dialog).getByRole('textbox', { name: '새 주소' }), {
    target: { value: slug },
  });
  await user().click(within(dialog).getByRole('button', { name: '변경' }));
  await flush();
}

async function changeScheduleTo(localValue: string) {
  await user().click(button('예약 변경'));
  const dialog = await screen.findByRole('dialog', { name: '예약 시각 변경' });
  fireEvent.change(within(dialog).getByLabelText('예약 시각'), { target: { value: localValue } });
  await user().click(within(dialog).getByRole('button', { name: '변경' }));
  await flush();
}

/** 본문(제목)을 편집하고 자동저장이 돌 때까지 시간을 보낸다. */
async function editAndAutosave() {
  await typeTitle('내가 고친 제목');
  await advance(AUTOSAVE_MS + 1_000);
}

const draftCalls = () => callsOf(http, 'PUT', DRAFT_PATH);
const draftBodyAt = (index: number) => bodyJsonOf(draftCalls()[index]!) as Record<string, unknown>;

beforeEach(() => {
  resetEditorEnv(http);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('즉시 반영 충돌 뒤 첫 작업본 저장의 기준 version', () => {
  const conflicts = [
    {
      name: 'Featured',
      method: 'PATCH',
      path: FEATURED,
      make: publishedPost,
      act: toggleFeatured,
    },
    {
      name: '주소 변경',
      method: 'POST',
      path: SLUG,
      make: publishedPost,
      act: () => changeSlugTo('new-address'),
    },
    {
      name: '예약 변경',
      method: 'POST',
      path: SCHEDULE,
      make: scheduledPost,
      act: () => changeScheduleTo(NEW_TIME),
    },
  ];

  for (const scenario of conflicts) {
    it(`${scenario.name} 충돌 뒤 본문 편집의 첫 작업본 저장은 편집 시작 기준 version(3)을 보내고, POST_CHANGED면 공개본이 바뀌었습니다 확인창이 열린다`, async () => {
      setup(scenario.make({ version: EDIT_START_VERSION }));
      const latest = otherTabDetail(scenario.make);
      injectConflict(api, {
        method: scenario.method,
        path: scenario.path,
        code: 'VERSION_CONFLICT',
        latest,
      });
      await openEditor('서버 제목');
      await scenario.act();
      await screen.findByRole('alert');
      injectConflict(api, { method: 'PUT', path: DRAFT_PATH, code: 'POST_CHANGED', latest });

      await editAndAutosave();

      expect(draftCalls()).toHaveLength(1);
      expect(draftBodyAt(0).expectedPostVersion).toBe(EDIT_START_VERSION);
      expect(await screen.findByRole('dialog', { name: POST_CHANGED_TITLE })).toBeInTheDocument();
    });
  }

  it('즉시 반영 충돌 뒤 다음 즉시 반영 요청은 최신 공개본 version(6)을 쓴다', async () => {
    setup();
    injectConflict(api, {
      method: 'PATCH',
      path: FEATURED,
      code: 'VERSION_CONFLICT',
      latest: otherTabDetail(publishedPost),
    });
    await openEditor('서버 제목');
    await toggleFeatured();
    await screen.findByRole('alert');

    await toggleFeatured();

    const calls = callsOf(http, 'PATCH', FEATURED);
    expect(calls).toHaveLength(2);
    expect(bodyJsonOf(calls[0]!)).toMatchObject({ expectedVersion: EDIT_START_VERSION });
    expect(bodyJsonOf(calls[1]!)).toMatchObject({ expectedVersion: OTHER_TAB_VERSION });
  });
});

describe('즉시 반영 성공 뒤 첫 작업본 저장의 기준 version (회귀)', () => {
  it('Featured 성공(v3→v4) 뒤 본문 편집의 첫 작업본 저장은 expectedPostVersion 4이고 성공한다', async () => {
    setup();
    await openEditor('서버 제목');
    await toggleFeatured();
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(1);

    await editAndAutosave();

    expect(draftCalls()).toHaveLength(1);
    expect(draftBodyAt(0).expectedPostVersion).toBe(EDIT_START_VERSION + 1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('충돌 뒤 즉시 반영을 다시 성공시켜도(6→7) 첫 작업본 저장은 여전히 3이다', async () => {
    setup();
    injectConflict(api, {
      method: 'PATCH',
      path: FEATURED,
      code: 'VERSION_CONFLICT',
      latest: otherTabDetail(publishedPost),
    });
    await openEditor('서버 제목');
    await toggleFeatured();
    await screen.findByRole('alert');
    await toggleFeatured();
    expect(callsOf(http, 'PATCH', FEATURED)).toHaveLength(2);

    await editAndAutosave();

    expect(draftCalls()).toHaveLength(1);
    expect(draftBodyAt(0).expectedPostVersion).toBe(EDIT_START_VERSION);
  });
});
