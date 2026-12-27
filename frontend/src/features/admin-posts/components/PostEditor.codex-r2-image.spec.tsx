import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installHttpMock,
  polyfillDialog,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  mediaItem,
  FakeMediaApi,
  FakePostApi,
  holdNextUpload,
  imageFile,
  installApis,
  installDesktopMatchMedia,
  installNodeFormData,
  pasteFiles,
  selectSource,
  sourceInput,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-12a Codex r2 재현 테스트: 선택 창의 저장 범위 보정.
 * 이미지를 붙여넣어 올리는 동안 본문 글자를 선택해 선택 창을 열고, 앞선 업로드가 성공(글이 늘어남)·실패(줄어듦)한 뒤
 * 선택 창에서 이미지를 고르면, 창을 열 때의 숫자 범위가 낡아 엉뚱한 곳을 덮어 쓴다. 판정: 바뀐 구간만큼 저장 범위를 보정해
 * 원래 선택한 글자만 교체한다(빈 선택에서 바뀐 구간 시작이 커서와 같으면 커서는 그대로).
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
const TAB_UPLOADED = '업로드한 이미지';
const FAILED_MESSAGE = '이미지를 올리지 못했습니다. 다시 시도해 주세요.';
const PLACEHOLDER = /!\[업로드 중\.\.\.\]\(uploading-\d+\)/;

let api: FakePostApi;
let media: FakeMediaApi;
let restoreFormData: () => void;
let picked: ReturnType<typeof mediaItem>;

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const text = async () => (await sourceInput()).value;
const md = (name: string, url: string) => `![${name}](${url})`;

async function openEditor(body: string) {
  api = new FakePostApi({ post: adminPost({ version: 3, contentMd: body }) });
  installApis(http, api, media);
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  render(wrap(<PostEditor postId={POST_ID} />));
  await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
  await sourceInput();
}

/** at 자리에 이미지를 붙여넣어 업로드를 시작한다(응답은 테스트가 푼다). */
async function pasteAt(at: number, name = 'first.png') {
  await selectSource(at, at);
  await pasteFiles([imageFile(name)]);
  await waitFor(async () => expect(await text()).toMatch(PLACEHOLDER));
}

/** 선택을 [from, to]로 두고 도구 모음 [이미지]로 선택 창을 연다. */
async function openPickerWith(from: number, to: number) {
  await selectSource(from, to);
  await user().click(screen.getByRole('button', { name: '이미지' }));
  await screen.findByRole('dialog', { name: '이미지 선택' });
}

async function pickFromList(name: string) {
  const u = user();
  await u.click(await screen.findByRole('tab', { name: TAB_UPLOADED }));
  await u.click(await screen.findByRole('button', { name }));
}

/** 업로드 응답을 풀고 본문이 치환(또는 제거)될 때까지 기다린다. */
async function settleUpload(release: () => void) {
  release();
  await waitFor(async () => expect(await text()).not.toMatch(PLACEHOLDER));
}

beforeEach(async () => {
  http.reset();
  window.localStorage.clear();
  polyfillDialog();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  restoreFormData = await installNodeFormData();
  preview.renderPreview.mockReset();
  preview.renderPreview.mockImplementation(async () => ({ ok: true, node: null }));
  picked = mediaItem({ originalName: 'pick.png', url: '/uploads/2026/12/pick.png' });
  media = new FakeMediaApi([picked]);
});

afterEach(() => {
  restoreFormData();
  vi.useRealTimers();
});

describe('Codex r2: 선택 창을 연 동안 앞선 업로드로 본문이 바뀐 뒤 고르기', () => {
  it('앞 업로드 성공(글이 늘어남): 뒤쪽에서 고른 글자만 교체하고 앞 이미지 Markdown은 온전하다', async () => {
    const release = holdNextUpload(media);
    await openEditor('start TARGET end');
    await pasteAt(0);
    const target = (await text()).indexOf('TARGET');
    await openPickerWith(target, target + 'TARGET'.length);

    await settleUpload(release);
    const first = media.items.find((item) => item.originalName === 'first.png')!;
    await pickFromList('pick.png');

    await waitFor(async () =>
      expect(await text()).toBe(
        `${md('first.png', first.url)}start ${md('pick.png', picked.url)} end`,
      ),
    );
  });

  it('앞 업로드 실패(글이 줄어듦): 표시가 지워진 뒤에도 고른 글자만 교체한다', async () => {
    const release = holdNextUpload(media, () => errorResponse(500, 'INTERNAL_ERROR'));
    await openEditor('start TARGET end');
    await pasteAt(0);
    const target = (await text()).indexOf('TARGET');
    await openPickerWith(target, target + 'TARGET'.length);

    await settleUpload(release);
    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED_MESSAGE);
    await pickFromList('pick.png');

    await waitFor(async () => expect(await text()).toBe(`start ${md('pick.png', picked.url)} end`));
  });

  it('선택한 글자 안에 업로드 중 표시가 있었다면 그 범위 전체가 교체된다(바뀐 길이만큼 범위가 늘어남)', async () => {
    const release = holdNextUpload(media);
    await openEditor('start TARGET end');
    await pasteAt(0);
    const mark = (await text()).match(PLACEHOLDER)![0];
    await openPickerWith(0, mark.length + 'start'.length);

    await settleUpload(release);
    await pickFromList('pick.png');

    await waitFor(async () =>
      expect(await text()).toBe(`${md('pick.png', picked.url)} TARGET end`),
    );
  });

  it('업로드가 선택 범위 뒤에서 치환되면 선택 범위는 그대로다', async () => {
    const release = holdNextUpload(media);
    await openEditor('TARGET start end');
    await pasteAt('TARGET start end'.length);
    await openPickerWith(0, 'TARGET'.length);

    await settleUpload(release);
    const first = media.items.find((item) => item.originalName === 'first.png')!;
    await pickFromList('pick.png');

    await waitFor(async () =>
      expect(await text()).toBe(
        `${md('pick.png', picked.url)} start end${md('first.png', first.url)}`,
      ),
    );
  });

  it('빈 선택(커서)이 업로드 표시 시작과 같은 자리면 커서는 그대로(새 이미지가 앞에 들어간다)', async () => {
    const release = holdNextUpload(media);
    await openEditor('start end');
    await pasteAt('start '.length);
    await openPickerWith('start '.length, 'start '.length);

    await settleUpload(release);
    const first = media.items.find((item) => item.originalName === 'first.png')!;
    await pickFromList('pick.png');

    await waitFor(async () =>
      expect(await text()).toBe(
        `start ${md('pick.png', picked.url)}${md('first.png', first.url)}end`,
      ),
    );
  });

  it('빈 선택(커서)이 바뀐 구간 뒤에 있으면 길이 차만큼 따라 움직인다', async () => {
    const release = holdNextUpload(media);
    await openEditor('start end');
    await pasteAt(0);
    const markLength = (await text()).match(PLACEHOLDER)![0].length;
    const cursor = markLength + 'start end'.length;
    await openPickerWith(cursor, cursor);

    await settleUpload(release);
    const first = media.items.find((item) => item.originalName === 'first.png')!;
    await pickFromList('pick.png');

    await waitFor(async () =>
      expect(await text()).toBe(
        `${md('first.png', first.url)}start end${md('pick.png', picked.url)}`,
      ),
    );
  });
});
