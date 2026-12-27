import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bodyJsonOf,
  errorResponse,
  installHttpMock,
  polyfillDialog,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  advance,
  beforeUnloadBlocked,
  callsOf,
  FakePostApi,
  flush,
  installDesktopMatchMedia,
  postPath,
  setSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-11 Codex r2 회귀 테스트 (docs/reviews/M3-11/r2.codex.md 지적 1, 지시서 오케스트레이터 판정 11).
 * 저장 요청이 진행 중일 때 생긴 변경은 타이머를 예약하지 않고 "남은 변경"으로만 둔다. 응답을 받으면 타이머를 모두 취소하고
 * - 성공 + 남은 변경 → 응답 시점부터 30초 뒤 저장
 * - 실패(413·500·네트워크) → 예약하지 않음. 요청 중 입력은 재시도 근거가 아니고, 응답 뒤 새 입력이 있을 때만 30초
 * 이탈 경고·백업(2초 debounce)은 남은 변경 기준으로 유지한다.
 * 저장 응답은 테스트가 정한 때(가짜 시계 기준)에 풀어 늦춘다. 수동 저장([임시저장])과 자동저장(30초) 두 경로를 모두 본다.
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
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => '/admin/posts/12',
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
  const loaded = (await import('./PostEditor')) as { PostEditor: PostEditorComponent };
  return loaded.PostEditor;
}

const POST_ID = 12;
const AUTOSAVE_MS = 30_000;
const BACKUP_DEBOUNCE_MS = 2_000;
const BACKUP_KEY = `draft:${POST_ID}`;
const SECOND = 1_000;
// 응답 시점부터 30초를 세는지 보는 경계. 가짜 시계는 실제 시간도 조금씩 흐르므로(useEditorFakeTimers) 0.2초 여유를 둔다.
const JUST_BEFORE_AUTOSAVE_MS = AUTOSAVE_MS - 200;
const IN_FLIGHT_TEXT = '요청 중 입력';

let api: FakePostApi;

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const button = (name: string) => screen.getByRole('button', { name });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const patchCalls = () => callsOf(http, 'PATCH', postPath(POST_ID));

async function openEditor() {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  render(wrap(<PostEditor postId={POST_ID} />));
  await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
  await sourceInput();
}

type Outcome = 'success' | 413 | 500 | 'network';

/** 다음 PATCH 한 번을 늦춘다. 돌려준 함수를 부르면 정한 결과로 응답한다. */
function holdNextPatch(outcome: Outcome): () => Promise<void> {
  let release: () => void = () => {};
  const gate = new Promise<void>((done) => (release = done));
  api.once('PATCH', postPath(POST_ID), async (call) => {
    await gate;
    if (outcome === 'success') return api.handle(call);
    if (outcome === 'network') throw new TypeError('Failed to fetch');
    return errorResponse(outcome, outcome === 413 ? 'PAYLOAD_TOO_LARGE' : 'INTERNAL_ERROR');
  });
  return async () => {
    release();
    await flush();
  };
}

type Trigger = 'manual' | 'auto';

/** 0초에 저장 요청을 시작한다(수동: 변경 직후 [임시저장], 자동: 변경 30초 뒤 자동저장). */
async function startSave(trigger: Trigger) {
  await setSource('첫 변경');
  if (trigger === 'manual') await user().click(button('임시저장'));
  else await advance(AUTOSAVE_MS + 100);
  await waitFor(() => expect(patchCalls()).toHaveLength(1));
}

beforeEach(() => {
  http.reset();
  window.localStorage.clear();
  polyfillDialog();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  preview.renderPreview.mockReset();
  preview.renderPreview.mockImplementation(async () => ({ ok: true, node: null }));
  api = new FakePostApi({ post: adminPost() });
  api.install(http);
});

afterEach(() => {
  vi.useRealTimers();
});

const TRIGGERS: Trigger[] = ['manual', 'auto'];
const FAILURES: Outcome[] = [413, 500, 'network'];
const failureCases = TRIGGERS.flatMap((trigger) =>
  FAILURES.map((outcome) => ({ trigger, outcome })),
);

describe('판정 11: 저장 요청 중 입력은 타이머를 예약하지 않는다', () => {
  it.each(failureCases)(
    '(a·c) $trigger 저장 0초 → 1초 입력 → 2초 실패($outcome): 입력 없이 60초를 넘겨도 다시 보내지 않고, 새 입력 30초 뒤에 저장한다',
    async ({ trigger, outcome }) => {
      const respond = holdNextPatch(outcome);
      await openEditor();
      await startSave(trigger);

      await advance(SECOND);
      await setSource(`첫 변경 ${IN_FLIGHT_TEXT}`);
      await advance(SECOND);
      await respond();
      expect(await screen.findByRole('alert')).toBeInTheDocument();

      await advance(AUTOSAVE_MS * 2 + SECOND);
      expect(patchCalls()).toHaveLength(1);

      await setSource(`첫 변경 ${IN_FLIGHT_TEXT} 응답 뒤 입력`);
      await advance(JUST_BEFORE_AUTOSAVE_MS);
      expect(patchCalls()).toHaveLength(1);
      await advance(SECOND);
      await waitFor(() => expect(patchCalls()).toHaveLength(2));
      expect(bodyJsonOf(patchCalls()[1]!)).toMatchObject({
        contentMd: `첫 변경 ${IN_FLIGHT_TEXT} 응답 뒤 입력`,
      });
    },
  );

  it.each(TRIGGERS)(
    '(b·c) %s 저장 0초 → 1초 입력 → 20초 성공: 응답 뒤 30초 직전까지 요청이 없고 30초에 1번 저장한다',
    async (trigger) => {
      const respond = holdNextPatch('success');
      await openEditor();
      await startSave(trigger);

      await advance(SECOND);
      await setSource(`첫 변경 ${IN_FLIGHT_TEXT}`);
      await advance(19 * SECOND);
      await respond();

      await advance(JUST_BEFORE_AUTOSAVE_MS);
      expect(patchCalls()).toHaveLength(1);

      await advance(SECOND);
      await waitFor(() => expect(patchCalls()).toHaveLength(2));
      expect(bodyJsonOf(patchCalls()[1]!)).toMatchObject({
        contentMd: `첫 변경 ${IN_FLIGHT_TEXT}`,
      });
      await advance(AUTOSAVE_MS * 2);
      expect(patchCalls()).toHaveLength(2);
    },
  );
});

describe('판정 11: 요청 중 입력도 이탈 경고·백업에 남는다', () => {
  it.each([
    { name: '성공', outcome: 'success' as const },
    { name: '실패(500)', outcome: 500 as const },
  ])(
    '(d) 수동 저장 중 입력 → 2초 뒤 백업에 그 내용이 있고, 응답($name) 뒤에도 이탈 경고와 백업이 남는다',
    async ({ outcome }) => {
      const respond = holdNextPatch(outcome);
      await openEditor();
      await startSave('manual');

      await advance(SECOND);
      await setSource(`첫 변경 ${IN_FLIGHT_TEXT}`);
      await advance(BACKUP_DEBOUNCE_MS + 100);
      expect(window.localStorage.getItem(BACKUP_KEY)).toContain(IN_FLIGHT_TEXT);
      expect(beforeUnloadBlocked()).toBe(true);

      await respond();
      await flush();

      expect(beforeUnloadBlocked()).toBe(true);
      expect(window.localStorage.getItem(BACKUP_KEY)).toContain(IN_FLIGHT_TEXT);
      expect(await sourceInput()).toHaveValue(`첫 변경 ${IN_FLIGHT_TEXT}`);
    },
  );
});
