import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bodyJsonOf, installHttpMock, polyfillDialog } from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  advance,
  callsOf,
  FakePostApi,
  flush,
  installDesktopMatchMedia,
  postPath,
  previewNodeOf,
  selectSource,
  setSource,
  sourceInput,
  useEditorFakeTimers,
  type PreviewResult,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-11 ① 선작성: 모드 전환·서버 렌더 미리보기·툴바 (지시서 동작 규약 11·12, M3 결정 2).
 * - 모드 탭 [Edit | Split | Preview](tablist/tab, aria-selected)
 * - 미리보기는 서버 액션 renderPreview를 입력이 멈춘 뒤 500ms에 부르고, 늦게 온 이전 응답은 버린다(마지막 요청 결과만).
 *   결과는 Prose(.prose-jblog) 안에. 실패 문구는 role="status".
 * - 툴바: 제목 2·제목 3·굵게·기울임·링크·코드·인용·이미지·표 — applyMarkdownCommand로 바꾼 결과가 본문이 된다.
 * renderPreview는 모듈째 모의한다(서버 액션은 jsdom에서 부를 수 없다). 결과 노드는 `렌더 결과: <입력>` 문단이다.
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

const preview = vi.hoisted(() => ({
  renderPreview: vi.fn<(markdown: string) => Promise<PreviewResult>>(),
}));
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
const DEBOUNCE_MS = 500;
const SERVER_CONTENT = '## 서버 본문\n\n서버 문단';
const TOOLBAR = ['제목 2', '제목 3', '굵게', '기울임', '링크', '코드', '인용', '이미지', '표'];

let api: FakePostApi;

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const titleInput = () => screen.getByRole('textbox', { name: '제목' });

async function openEditor() {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  const view = render(wrap(<PostEditor postId={POST_ID} />));
  await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
  await sourceInput();
  return view;
}

async function chooseMode(name: 'Edit' | 'Split' | 'Preview') {
  await user().click(screen.getByRole('tab', { name }));
  await flush();
}

const previewInputs = () => preview.renderPreview.mock.calls.map(([markdown]) => markdown);

/** .prose-jblog 안에 그려진 미리보기 결과 글자. */
function proseText(container: HTMLElement): string {
  return [...container.querySelectorAll('.prose-jblog')].map((el) => el.textContent).join(' ');
}

interface PendingPreview {
  markdown: string;
  resolve(result: PreviewResult): void;
}

beforeEach(() => {
  http.reset();
  window.localStorage.clear();
  polyfillDialog();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  preview.renderPreview.mockReset();
  preview.renderPreview.mockImplementation(async (markdown) => ({
    ok: true,
    node: previewNodeOf(markdown),
  }));
  api = new FakePostApi({ post: adminPost({ contentMd: SERVER_CONTENT }) });
  api.install(http);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('모드 탭 (규약 11)', () => {
  it('Edit·Split·Preview 탭이 tablist 안에 있고 고른 탭만 aria-selected="true"다', async () => {
    await openEditor();
    const tablist = screen.getByRole('tablist');

    for (const name of ['Edit', 'Split', 'Preview'] as const) {
      await chooseMode(name);
      for (const other of ['Edit', 'Split', 'Preview']) {
        expect(within(tablist).getByRole('tab', { name: other })).toHaveAttribute(
          'aria-selected',
          String(other === name),
        );
      }
    }
  });

  it('Preview는 지금 본문을 서버에서 렌더해 .prose-jblog 안에 보인다', async () => {
    const view = await openEditor();

    await chooseMode('Preview');
    await advance(DEBOUNCE_MS + 100);

    await waitFor(() =>
      expect(proseText(view.container)).toContain(`렌더 결과: ${SERVER_CONTENT}`),
    );
    expect(previewInputs()).toContain(SERVER_CONTENT);
  });
});

describe('미리보기 debounce·늦은 응답 (규약 12)', () => {
  it('Split: 입력이 멈춘 뒤 500ms에 한 번, 마지막 본문으로 요청한다', async () => {
    const view = await openEditor();
    await chooseMode('Split');
    await advance(DEBOUNCE_MS + 100);
    preview.renderPreview.mockClear();

    await setSource('하나');
    await advance(300);
    await setSource('하나 둘');
    await advance(300);
    await setSource('하나 둘 셋');
    await advance(DEBOUNCE_MS - 100);
    expect(previewInputs()).toEqual([]);

    await advance(200);
    await waitFor(() => expect(previewInputs()).toEqual(['하나 둘 셋']));
    await waitFor(() => expect(proseText(view.container)).toContain('렌더 결과: 하나 둘 셋'));
  });

  it('늦게 도착한 이전 응답은 버리고 마지막 요청 결과만 보인다', async () => {
    const pending: PendingPreview[] = [];
    preview.renderPreview.mockImplementation(
      (markdown) => new Promise<PreviewResult>((resolve) => pending.push({ markdown, resolve })),
    );
    const view = await openEditor();
    await chooseMode('Split');
    await advance(DEBOUNCE_MS + 100);
    pending
      .splice(0)
      .forEach((item) => item.resolve({ ok: true, node: previewNodeOf(item.markdown) }));
    await flush();

    await setSource('느린 첫 요청');
    await advance(DEBOUNCE_MS + 100);
    await setSource('빠른 둘째 요청');
    await advance(DEBOUNCE_MS + 100);
    await waitFor(() =>
      expect(pending.map((item) => item.markdown)).toEqual(['느린 첫 요청', '빠른 둘째 요청']),
    );

    const [slow, fast] = pending;
    fast!.resolve({ ok: true, node: previewNodeOf(fast!.markdown) });
    await flush();
    slow!.resolve({ ok: true, node: previewNodeOf(slow!.markdown) });
    await flush();

    await waitFor(() => expect(proseText(view.container)).toContain('렌더 결과: 빠른 둘째 요청'));
    expect(proseText(view.container)).not.toContain('느린 첫 요청');
  });

  it.each(['unauthorized', 'too_large'] as const)(
    '렌더 실패(%s)는 role="status" 문구로 알린다',
    async (reason) => {
      preview.renderPreview.mockImplementation(async () => ({ ok: false, reason }));
      const view = await openEditor();

      await chooseMode('Preview');
      await advance(DEBOUNCE_MS + 100);

      await waitFor(() => {
        const statuses = within(view.container)
          .queryAllByRole('status')
          .map((element) => element.textContent?.trim() ?? '');
        expect(statuses.some((text) => text !== '')).toBe(true);
      });
      expect(proseText(view.container)).not.toContain('렌더 결과');
    },
  );

  it('Edit 모드에서 입력해도 저장은 그대로 동작한다(미리보기와 무관)', async () => {
    await openEditor();
    await chooseMode('Edit');

    await setSource('편집 모드 본문');
    await user().click(screen.getByRole('button', { name: '임시저장' }));

    await waitFor(() => expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1));
  });
});

describe('툴바 (규약 11)', () => {
  it('9개 버튼이 모두 있다', async () => {
    await openEditor();

    for (const name of TOOLBAR) {
      expect(screen.getByRole('button', { name }), name).toBeInTheDocument();
    }
  });

  it('"굵게": 선택한 글자를 **로 감싸 본문이 바뀌고 저장된다', async () => {
    await openEditor();
    await setSource('강조할 단어');
    await selectSource(4, 6);

    await user().click(screen.getByRole('button', { name: '굵게' }));

    await waitFor(async () => expect(await sourceInput()).toHaveValue('강조할 **단어**'));
    await user().click(screen.getByRole('button', { name: '임시저장' }));
    await waitFor(() => expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1));
    expect(bodyJsonOf(callsOf(http, 'PATCH', postPath(POST_ID))[0]!)).toMatchObject({
      contentMd: '강조할 **단어**',
    });
  });

  it('"제목 2": 커서가 있는 줄 앞에 "## "를 붙인다', async () => {
    await openEditor();
    await setSource('첫 줄\n소제목');
    await selectSource(6, 6);

    await user().click(screen.getByRole('button', { name: '제목 2' }));

    await waitFor(async () => expect(await sourceInput()).toHaveValue('첫 줄\n## 소제목'));
  });

  // M3-12a 규약 8로 갱신: 예전에는 빈 틀 `![설명](주소)`을 넣었다. 이제는 이미지 선택 창을 열고, 고르기 전에는 본문을 바꾸지 않는다.
  it('"이미지": 빈 틀을 넣지 않고 이미지 선택 창을 연다(본문 불변, 업로드 요청 없음)', async () => {
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);

    await user().click(screen.getByRole('button', { name: '이미지' }));

    expect(await screen.findByRole('dialog', { name: '이미지 선택' })).toBeInTheDocument();
    expect(await sourceInput()).toHaveValue('앞 뒤');
    expect(http.calls.filter((call) => call.path.startsWith('/api/admin/media'))).toEqual([]);
  });
});
