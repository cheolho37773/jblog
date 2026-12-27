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
import { fieldsFromDetail, type AdminPostDetail } from '../lib/editor-fields';

/**
 * M3-12a Codex r1 지적 1 재현 테스트: placeholder 번호 충돌.
 * 번호는 화면을 열 때마다 처음부터 세어서, 업로드 중 저장된 글에 `uploading-1`이 남아 있으면 새 붙여넣기도 같은 번호를 받아
 * 새 이미지가 옛 표시 자리에 들어가고 새 자리에는 표시가 남는다.
 * 판정: 번호 n = max(카운터, 본문에 있는 uploading-<숫자> 최댓값) + 1. 옛 표시는 건드리지 않는다.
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
const OLD_MARK = '![업로드 중...](uploading-1)';
const SAVED_BODY = `앞 ${OLD_MARK} 뒤`;
const FAILED_MESSAGE = '이미지를 올리지 못했습니다. 다시 시도해 주세요.';

let api: FakePostApi;
let media: FakeMediaApi;
let restoreFormData: () => void;

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const text = async () => (await sourceInput()).value;
const marksIn = (value: string) =>
  [...value.matchAll(/!\[업로드 중\.\.\.\]\(uploading-\d+\)/g)].map((m) => m[0]);

async function openEditor() {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  render(wrap(<PostEditor postId={POST_ID} />));
  await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
  await sourceInput();
}

/** 본문 끝에 커서를 두고 이미지를 붙여넣는다. */
async function pasteAtEnd(name: string) {
  const end = (await text()).length;
  await selectSource(end, end);
  await pasteFiles([imageFile(name)]);
}

async function expectMarksAfterPaste(): Promise<string> {
  const value = await text();
  const marks = marksIn(value);
  expect(marks).toHaveLength(2);
  expect(marks[0]).toBe(OLD_MARK);
  expect(marks[1], '새 표시는 옛 표시와 다른 번호').not.toBe(OLD_MARK);
  expect(value).toBe(`${SAVED_BODY}${marks[1]}`);
  return marks[1]!;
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
  api = new FakePostApi({ post: adminPost({ version: 3, contentMd: SAVED_BODY }) });
  media = new FakeMediaApi();
  installApis(http, api, media);
});

afterEach(() => {
  restoreFormData();
  vi.useRealTimers();
});

describe('Codex r1 지적 1: 저장본에 uploading-1이 남은 글', () => {
  it('새 이미지를 붙여넣으면 새 표시는 다른 번호를 받고 옛 표시는 그대로다', async () => {
    const release = holdNextUpload(media);
    await openEditor();

    await pasteAtEnd('fresh.png');

    await expectMarksAfterPaste();
    release();
  });

  it('업로드가 성공하면 새 자리만 ![이름](url)로 바뀌고 옛 표시는 그대로 남는다', async () => {
    const release = holdNextUpload(media);
    await openEditor();
    await pasteAtEnd('fresh.png');
    await expectMarksAfterPaste();

    release();

    await waitFor(() => expect(media.items).toHaveLength(1));
    await waitFor(async () =>
      expect(await text()).toBe(`${SAVED_BODY}![fresh.png](${media.items[0]!.url})`),
    );
  });

  it('업로드가 실패하면 새 표시만 지워지고 옛 표시는 그대로 남는다', async () => {
    const release = holdNextUpload(media, () => errorResponse(500, 'INTERNAL_ERROR'));
    await openEditor();
    await pasteAtEnd('fresh.png');
    await expectMarksAfterPaste();

    release();

    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED_MESSAGE);
    await waitFor(async () => expect(await text()).toBe(SAVED_BODY));
  });

  it('로컬 백업을 복원한 뒤 붙여넣어도 새 자리만 치환된다', async () => {
    const detail = { post: api.post!, draft: null } as AdminPostDetail;
    window.localStorage.setItem(
      `draft:${POST_ID}`,
      JSON.stringify({
        savedAt: new Date().toISOString(),
        fields: { ...fieldsFromDetail(detail), contentMd: SAVED_BODY + ' 백업' },
      }),
    );
    const release = holdNextUpload(media);
    await openEditor();
    await user().click(await screen.findByRole('button', { name: '복원' }));
    await waitFor(async () => expect(await text()).toBe(`${SAVED_BODY} 백업`));

    await pasteAtEnd('fresh.png');
    const marks = marksIn(await text());
    expect(marks).toHaveLength(2);
    expect(marks[1]).not.toBe(OLD_MARK);
    release();

    await waitFor(() => expect(media.items).toHaveLength(1));
    await waitFor(async () =>
      expect(await text()).toBe(`${SAVED_BODY} 백업![fresh.png](${media.items[0]!.url})`),
    );
  });
});
