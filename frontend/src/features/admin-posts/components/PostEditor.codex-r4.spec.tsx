import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installHttpMock,
  polyfillDialog,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  advance,
  callsOf,
  chooseEditorAction,
  confirmDialog,
  FakePostApi,
  flush,
  installDesktopMatchMedia,
  politeText,
  postDraft,
  postPath,
  publishedPost,
  setSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-11 Codex r4 회귀 테스트 (docs/reviews/M3-11/r4.codex.md 지적 1, 지시서 오케스트레이터 판정 14).
 * 실제 화면이 쓰는 PostEditorLoader를 같은 트리에서 postId 12 → 13으로 바꾼다(/admin/posts/[id] 사이 이동과 같다).
 * 12번의 저장·발행·작업본 폐기 요청이 진행 중일 때 바꾸고, 그 요청이 성공하거나 실패한 뒤에도 13번 화면은
 * - 상태 문구에 "저장 중…"·"발행 중…"·"작업본 폐기 중…"이 없고
 * - 제목·본문·툴바가 잠기지 않고, [임시저장]·[발행]이 활성이며
 * - 13번에서 저장하면 PATCH /api/admin/posts/13 이 나간다.
 * 이전 세션의 늦은 응답은 판정 12대로 무시된다(13번에 덮이지 않음).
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
vi.mock('@/lib/markdown-editor/render-preview', () => ({
  renderPreview: (markdown: string) => preview.renderPreview(markdown),
  MAX_PREVIEW_CHARS: 200_000,
}));

type LoaderComponent = ComponentType<{ postId: number | 'new' }>;

async function loadLoader(): Promise<LoaderComponent> {
  const loaded = (await import('./PostEditorLoader')) as { PostEditorLoader: LoaderComponent };
  return loaded.PostEditorLoader;
}

const POST_ID = 12;
const OTHER_POST_ID = 13;
const OTHER_TITLE = '다른 글';
const OTHER_BODY = '다른 글 본문';
const BUSY_TEXTS = ['저장 중…', '발행 중…', '작업본 폐기 중…'];

let api: FakePostApi;
let otherApi: FakePostApi;

const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const button = (name: string) => screen.getByRole('button', { name });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

/** 편집할 수 없는 상태인가: disabled·readOnly·aria-disabled·aria-readonly 어느 쪽이든. */
function isLocked(element: HTMLElement): boolean {
  const control = element as HTMLInputElement;
  return (
    control.disabled === true ||
    control.readOnly === true ||
    element.getAttribute('aria-disabled') === 'true' ||
    element.getAttribute('aria-readonly') === 'true'
  );
}

type Outcome = 'success' | 'failure';
interface Hold {
  method: string;
  path: string;
  outcome: Outcome;
}

/** 12번의 다음 요청 하나를 늦춘다. 돌려준 함수를 부르면 성공(가짜 API 응답) 또는 500으로 응답한다. */
function holdOnPost12({ method, path, outcome }: Hold): () => Promise<void> {
  let release: () => void = () => {};
  const gate = new Promise<void>((done) => (release = done));
  api.once(method, path, async (call) => {
    await gate;
    return outcome === 'success' ? api.handle(call) : errorResponse(500, 'INTERNAL_ERROR');
  });
  return async () => {
    release();
    await flush();
  };
}

/** 글 id로 두 가짜 API에 나눠 보낸다. */
function installTwoPosts() {
  http.respondWith((call: RecordedCall) => {
    const path = call.path.split('?')[0]!;
    if (path.startsWith(postPath(OTHER_POST_ID))) return otherApi.handle(call);
    return api.handle(call);
  });
}

async function renderLoader(postId: number) {
  const [PostEditorLoader, wrap] = await Promise.all([loadLoader(), createQueryWrapper()]);
  const element = (id: number) => wrap(<PostEditorLoader postId={id} />) as ReactNode;
  const view = render(element(postId));
  return { showPost: (id: number) => view.rerender(element(id)) };
}

async function confirmIfAsked() {
  await flush();
  if (screen.queryByRole('dialog')) await confirmDialog();
}

interface Scenario {
  name: string;
  firstPost: () => FakePostApi;
  firstTitle: string;
  hold: Omit<Hold, 'outcome'>;
  start: () => Promise<void>;
}

const SCENARIOS: Scenario[] = [
  {
    name: '저장',
    firstPost: () => new FakePostApi({ post: adminPost() }),
    firstTitle: '서버 제목',
    hold: { method: 'PATCH', path: postPath(POST_ID) },
    start: async () => {
      await setSource('12번 저장 중인 본문');
      await user().click(button('임시저장'));
    },
  },
  {
    name: '발행',
    firstPost: () => new FakePostApi({ post: adminPost() }),
    firstTitle: '서버 제목',
    hold: { method: 'POST', path: postPath(POST_ID, '/publish') },
    start: async () => {
      await user().click(button('발행'));
      await confirmDialog();
    },
  },
  {
    name: '작업본 폐기',
    firstPost: () => new FakePostApi({ post: publishedPost(), draft: postDraft() }),
    firstTitle: '작업본 제목',
    hold: { method: 'DELETE', path: postPath(POST_ID, '/draft') },
    start: async () => {
      chooseEditorAction('작업본 폐기');
      await confirmIfAsked();
    },
  },
];

const cases = SCENARIOS.flatMap((scenario) =>
  (['success', 'failure'] as const).map((outcome) => ({ ...scenario, outcome })),
);

beforeEach(() => {
  http.reset();
  window.localStorage.clear();
  polyfillDialog();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  preview.renderPreview.mockReset();
  preview.renderPreview.mockImplementation(async () => ({ ok: true, node: null }));
  otherApi = new FakePostApi({
    post: adminPost({ id: OTHER_POST_ID, title: OTHER_TITLE, contentMd: OTHER_BODY }),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('판정 14: 진행 중 요청이 있는 채로 다른 글로 바꾸면 새 글은 처음 상태로 열린다', () => {
  it.each(cases)(
    '12번 $name 중 13번으로 전환 → 12번 요청 $outcome: 13번은 진행 문구·잠금 없이 편집·저장·발행할 수 있다',
    async ({ firstPost, firstTitle, hold, start, outcome }) => {
      api = firstPost();
      installTwoPosts();
      const respond = holdOnPost12({ ...hold, outcome });
      const { showPost } = await renderLoader(POST_ID);
      await waitFor(() => expect(titleInput()).toHaveValue(firstTitle));
      await sourceInput();

      await start();
      await waitFor(() => expect(callsOf(http, hold.method, hold.path)).toHaveLength(1));

      showPost(OTHER_POST_ID);
      await waitFor(() => expect(titleInput()).toHaveValue(OTHER_TITLE));
      await waitFor(async () => expect(await sourceInput()).toHaveValue(OTHER_BODY));
      await respond();
      await advance(1_000);

      const status = politeText();
      for (const text of BUSY_TEXTS) expect(status, `상태 문구에 "${text}"`).not.toContain(text);
      expect(isLocked(titleInput()), '제목 잠김').toBe(false);
      expect(isLocked(await sourceInput()), '본문 잠김').toBe(false);
      expect(button('굵게')).toBeEnabled();
      expect(button('임시저장')).toBeEnabled();
      expect(button('발행')).toBeEnabled();
      expect(titleInput()).toHaveValue(OTHER_TITLE);

      await setSource(`${OTHER_BODY} 이어 쓰기`);
      await user().click(button('임시저장'));
      await waitFor(() => expect(callsOf(http, 'PATCH', postPath(OTHER_POST_ID))).toHaveLength(1));
      expect(callsOf(http, hold.method, hold.path)).toHaveLength(1);
    },
  );
});
