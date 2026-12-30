import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bodyJsonOf,
  errorResponse,
  installHttpMock,
  polyfillDialog,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  advance,
  callsOf,
  confirmDialog,
  dropFiles,
  FakeMediaApi,
  FakePostApi,
  flush,
  holdNextUpload,
  imageFile,
  installApis,
  installDesktopMatchMedia,
  installNodeFormData,
  MEDIA_PATH,
  mediaItem,
  mediaItems,
  pasteFiles,
  postPath,
  selectSource,
  setSource,
  sourceInput,
  sourceReplaceCalls,
  useEditorFakeTimers,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M3-12a ① 선작성: 에디터의 이미지 넣기 (지시서 규약 7·8·10·11, 필수 검증 "커버"·"본문"·"붙여넣기·드롭").
 * - 커버: [이미지 선택] → 고른 url이 coverImageUrl, 미리보기 alt "커버 미리보기", "커버 지우기"로 비우기, 잠금 중 비활성.
 * - 도구 모음 [이미지]: 선택 창을 열고, 고르면 창을 열 때의 선택 범위를 `![alt](url)`로 바꾼다(replace 한 번 = 실행 취소 한 번).
 * - 붙여넣기·드롭(MarkdownSourceInput.onFiles): placeholder `![업로드 중...](uploading-n)` → 성공 시 치환, 실패·거부 시 제거+안내.
 * 본문 입력은 <textarea> 모의다(post-editor-harness). 실제 실행 취소(Ctrl+Z)·Esc·포커스 복귀는 픽스처 E2E에서 본다.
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

type PostEditorComponent = ComponentType<{ postId: number | 'new' }>;

async function loadEditor(): Promise<PostEditorComponent> {
  const loaded = (await import('./PostEditor')) as { PostEditor: PostEditorComponent };
  return loaded.PostEditor;
}

const POST_ID = 12;
const AUTOSAVE_MS = 30_000;
const SERVER_COVER = '/uploads/server-cover.webp';
const SERVER_BODY = '## 서버 본문\n\n서버 문단';
const COVER_FIELD = '커버 이미지 URL';
const COVER_PREVIEW = '커버 미리보기';
const PICKER_NAME = '이미지 선택';
const TAB_UPLOADED = '업로드한 이미지';
const TYPE_MESSAGE = 'JPG·PNG·WebP·GIF 이미지만 올릴 수 있습니다.';
const SIZE_MESSAGE = '10MB 이하 이미지만 올릴 수 있습니다.';
const FAILED_MESSAGE = '이미지를 올리지 못했습니다. 다시 시도해 주세요.';
const TEN_MB = 10 * 1024 * 1024;
const PLACEHOLDER_PATTERN = /!\[업로드 중\.\.\.\]\(uploading-(\d+)\)/g;
const PLACEHOLDER_ONE = /^!\[업로드 중\.\.\.\]\(uploading-\d+\)$/;

let api: FakePostApi;
let media: FakeMediaApi;
let restoreFormData: () => void;

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const titleInput = () => screen.getByRole('textbox', { name: '제목' });
const coverInput = () => screen.getByRole('textbox', { name: COVER_FIELD });
const coverPickButton = () => screen.getByRole('button', { name: PICKER_NAME });
const toolbarImage = () => screen.getByRole('button', { name: '이미지' });
const pickerDialog = () => screen.queryByRole('dialog', { name: PICKER_NAME });
const patchCalls = () => callsOf(http, 'PATCH', postPath(POST_ID));
const mediaPosts = () => http.callsTo(MEDIA_PATH, 'POST');
const placeholdersIn = (text: string) => [...text.matchAll(PLACEHOLDER_PATTERN)].map((m) => m[0]);
const isDisabled = (element: HTMLElement) =>
  (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';

async function openEditor() {
  const [PostEditor, wrap] = await Promise.all([loadEditor(), createQueryWrapper()]);
  const view = render(wrap(<PostEditor postId={POST_ID} />));
  await waitFor(() => expect(titleInput()).toHaveValue('서버 제목'));
  await sourceInput();
  return view;
}

async function expectSource(text: string) {
  await waitFor(async () => expect(await sourceInput()).toHaveValue(text));
}

/** 열린 선택 창에서 [업로드한 이미지] 탭의 썸네일을 눌러 고른다. */
async function pickFromList(name: string) {
  const u = user();
  await u.click(await screen.findByRole('tab', { name: TAB_UPLOADED }));
  await u.click(await screen.findByRole('button', { name }));
}

/** 열린 선택 창의 [내 컴퓨터에서]로 파일을 올려 고른다. */
function uploadInDialog(file: File) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [file] } });
}

/** 다음 한 번의 METHOD path 응답을 테스트가 풀 때까지 늦춘다(편집 잠금을 만들려는 용도). */
function holdNextPost(method: string, path: string) {
  let release: () => void = () => {};
  const gate = new Promise<void>((done) => (release = done));
  api.once(method, path, async (call) => {
    await gate;
    return api.handle(call);
  });
  return () => release();
}

async function lockByPublishing() {
  const release = holdNextPost('POST', postPath(POST_ID, '/publish'));
  await user().click(screen.getByRole('button', { name: '발행' }));
  await confirmDialog();
  await waitFor(() => expect(callsOf(http, 'POST', postPath(POST_ID, '/publish'))).toHaveLength(1));
  return release;
}

beforeEach(async () => {
  http.reset();
  window.localStorage.clear();
  polyfillDialog();
  installDesktopMatchMedia();
  useEditorFakeTimers();
  restoreFormData = await installNodeFormData();
  sourceReplaceCalls.length = 0;
  preview.renderPreview.mockReset();
  preview.renderPreview.mockImplementation(async () => ({ ok: true, node: null }));
  api = new FakePostApi({ post: adminPost({ version: 3 }) });
  media = new FakeMediaApi();
  installApis(http, api, media);
});

afterEach(() => {
  restoreFormData();
  vi.useRealTimers();
});

describe('커버 (규약 7)', () => {
  it('커버 칸에 미리보기·[이미지 선택]·"커버 이미지 URL" 입력·[커버 지우기]이 함께 있다', async () => {
    await openEditor();

    expect(screen.getByRole('img', { name: COVER_PREVIEW })).toHaveAttribute(
      'src',
      expect.stringContaining(SERVER_COVER),
    );
    expect(coverPickButton()).toBeEnabled();
    expect(coverInput()).toHaveValue(SERVER_COVER);
    expect(screen.getByRole('button', { name: '커버 지우기' })).toBeInTheDocument();
    expect(pickerDialog()).not.toBeInTheDocument();
  });

  it('[커버 지우기]을 누르면 입력이 비고 미리보기가 사라진다(값이 있을 때만 미리보기)', async () => {
    await openEditor();

    await user().click(screen.getByRole('button', { name: '커버 지우기' }));

    expect(coverInput()).toHaveValue('');
    expect(screen.queryByRole('img', { name: COVER_PREVIEW })).not.toBeInTheDocument();
  });

  it('직접 입력한 URL도 그대로 쓰이고 미리보기가 따라온다(기존 동작)', async () => {
    await openEditor();

    fireEvent.change(coverInput(), { target: { value: '/uploads/typed.png' } });

    expect(coverInput()).toHaveValue('/uploads/typed.png');
    expect(screen.getByRole('img', { name: COVER_PREVIEW })).toHaveAttribute(
      'src',
      expect.stringContaining('/uploads/typed.png'),
    );
  });

  it('[이미지 선택]은 선택 창을 연다', async () => {
    await openEditor();

    await user().click(coverPickButton());

    expect(pickerDialog()).toBeInTheDocument();
  });

  it('[업로드한 이미지]에서 고르면 창이 닫히고 coverImageUrl·미리보기가 바뀌며 30초 뒤 자동저장에 실린다', async () => {
    const item = mediaItem({
      originalName: 'cover-new.png',
      url: '/uploads/2026/12/cover-new.png',
    });
    media.items = [item];
    await openEditor();
    await user().click(coverPickButton());

    await pickFromList('cover-new.png');

    await waitFor(() => expect(pickerDialog()).not.toBeInTheDocument());
    expect(coverInput()).toHaveValue(item.url);
    expect(screen.getByRole('img', { name: COVER_PREVIEW })).toHaveAttribute(
      'src',
      expect.stringContaining(item.url),
    );
    expect(patchCalls()).toHaveLength(0);

    await advance(AUTOSAVE_MS);

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(bodyJsonOf(patchCalls()[0]!)).toMatchObject({ coverImageUrl: item.url });
  });

  it('[내 컴퓨터에서] 올린 이미지도 커버가 된다', async () => {
    await openEditor();
    await user().click(coverPickButton());

    uploadInDialog(imageFile('fresh-cover.png'));

    await waitFor(() => expect(pickerDialog()).not.toBeInTheDocument());
    expect(mediaPosts()).toHaveLength(1);
    expect(coverInput()).toHaveValue(media.items[0]!.url);
    // 커버로 고른 이미지는 본문에 넣지 않는다.
    expect(await sourceInput()).toHaveValue(SERVER_BODY);
  });

  it('창을 닫기만 하면 커버·본문이 그대로이고 저장 요청도 없다', async () => {
    await openEditor();
    await user().click(coverPickButton());

    await user().click(within(pickerDialog()!).getByRole('button', { name: '닫기' }));

    await waitFor(() => expect(pickerDialog()).not.toBeInTheDocument());
    expect(coverInput()).toHaveValue(SERVER_COVER);
    expect(await sourceInput()).toHaveValue(SERVER_BODY);
    await advance(AUTOSAVE_MS);
    expect(patchCalls()).toHaveLength(0);
    expect(mediaPosts()).toHaveLength(0);
  });

  it('발행 요청 중(잠금)에는 [이미지 선택]·[커버 지우기]이 비활성이다', async () => {
    await openEditor();
    const release = await lockByPublishing();

    expect(isDisabled(coverPickButton())).toBe(true);
    expect(isDisabled(screen.getByRole('button', { name: '커버 지우기' }))).toBe(true);

    release();
    await waitFor(() => expect(isDisabled(coverPickButton())).toBe(false));
  });
});

describe('도구 모음 [이미지] (규약 8)', () => {
  const BODY = 'AAA BBB CCC';

  it('빈 틀 대신 이미지 선택 창을 열고, 본문은 그대로이며 업로드 요청도 없다', async () => {
    await openEditor();
    await setSource(BODY);
    await selectSource(4, 7);

    await user().click(toolbarImage());

    expect(await screen.findByRole('dialog', { name: PICKER_NAME })).toBeInTheDocument();
    expect(await sourceInput()).toHaveValue(BODY);
    expect(sourceReplaceCalls).toEqual([]);
    expect(mediaPosts()).toHaveLength(0);
  });

  it('고르면 창을 열 때의 선택 범위를 ![이름](url)로 바꾸고 커서를 그 뒤에 둔다', async () => {
    const item = mediaItem({ originalName: 'pic.png', url: '/uploads/2026/12/pic.png' });
    media.items = [item];
    await openEditor();
    await setSource(BODY);
    await selectSource(4, 7);
    await user().click(toolbarImage());

    await pickFromList('pic.png');

    const inserted = `![pic.png](${item.url})`;
    await expectSource(`AAA ${inserted} CCC`);
    const input = await sourceInput();
    expect(input.selectionStart).toBe(4 + inserted.length);
    expect(input.selectionEnd).toBe(4 + inserted.length);
    await waitFor(() => expect(pickerDialog()).not.toBeInTheDocument());
  });

  it('바꾸기는 replace 한 번(= 실행 취소 한 번)으로 한다', async () => {
    media.items = [mediaItem({ originalName: 'pic.png' })];
    await openEditor();
    await setSource(BODY);
    await selectSource(4, 7);
    await user().click(toolbarImage());
    sourceReplaceCalls.length = 0;

    await pickFromList('pic.png');

    await waitFor(() => expect(sourceReplaceCalls).toHaveLength(1));
    expect(sourceReplaceCalls[0]!.text).toBe(`AAA ![pic.png](${media.items[0]!.url}) CCC`);
  });

  it('선택이 비어 있으면 커서 자리에 넣는다', async () => {
    const item = mediaItem({ originalName: 'pic.png', url: '/uploads/2026/12/pic.png' });
    media.items = [item];
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);
    await user().click(toolbarImage());

    await pickFromList('pic.png');

    await expectSource(`앞 ![pic.png](${item.url})뒤`);
  });

  it('창을 연 뒤 본문 선택이 달라져도 열 때의 범위를 바꾼다', async () => {
    const item = mediaItem({ originalName: 'pic.png', url: '/uploads/2026/12/pic.png' });
    media.items = [item];
    await openEditor();
    await setSource(BODY);
    await selectSource(4, 7);
    await user().click(toolbarImage());
    await selectSource(0, 0);

    await pickFromList('pic.png');

    await expectSource(`AAA ![pic.png](${item.url}) CCC`);
  });

  it('창을 닫기만 하면 본문이 그대로다', async () => {
    await openEditor();
    await setSource(BODY);
    await selectSource(4, 7);
    await user().click(toolbarImage());

    await user().click(within(pickerDialog()!).getByRole('button', { name: '닫기' }));

    await waitFor(() => expect(pickerDialog()).not.toBeInTheDocument());
    expect(await sourceInput()).toHaveValue(BODY);
    expect(sourceReplaceCalls).toEqual([]);
  });

  it('[내 컴퓨터에서] 올린 이미지도 같은 자리에 들어간다', async () => {
    await openEditor();
    await setSource(BODY);
    await selectSource(4, 7);
    await user().click(toolbarImage());

    uploadInDialog(imageFile('from-disk.png'));

    await waitFor(() => expect(mediaPosts()).toHaveLength(1));
    await expectSource(`AAA ![from-disk.png](${media.items[0]!.url}) CCC`);
  });

  it('alt는 originalName 그대로이되 \\ [ ]는 이스케이프한다', async () => {
    const item = mediaItem({ originalName: 'a[1]\\b.png', url: '/uploads/2026/12/odd.png' });
    media.items = [item];
    await openEditor();
    await setSource('');
    await user().click(toolbarImage());

    await pickFromList('a[1]\\b.png');

    await expectSource('![a\\[1\\]\\\\b.png](/uploads/2026/12/odd.png)');
  });

  it('고른 뒤의 본문은 사용자 입력과 같은 경로로 반영되어 30초 뒤 자동저장된다', async () => {
    const item = mediaItem({ originalName: 'pic.png', url: '/uploads/2026/12/pic.png' });
    media.items = [item];
    await openEditor();
    await setSource(BODY);
    await selectSource(4, 7);
    await user().click(toolbarImage());
    await pickFromList('pic.png');
    await expectSource(`AAA ![pic.png](${item.url}) CCC`);

    await advance(AUTOSAVE_MS);

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(bodyJsonOf(patchCalls()[0]!)).toMatchObject({
      contentMd: `AAA ![pic.png](${item.url}) CCC`,
    });
  });

  it('발행 요청 중(잠금)에는 도구 모음 [이미지]가 비활성이다', async () => {
    await openEditor();
    const release = await lockByPublishing();

    expect(isDisabled(toolbarImage())).toBe(true);

    release();
    await waitFor(() => expect(isDisabled(toolbarImage())).toBe(false));
  });
});

describe('붙여넣기·드롭 (규약 10)', () => {
  it('이미지를 붙여넣으면 기본 동작을 막고 커서 자리에 placeholder를 넣은 뒤 업로드가 끝나면 ![이름](url)로 바꾼다', async () => {
    const release = holdNextUpload(media);
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);

    const notPrevented = await pasteFiles([imageFile('shot.png')]);

    expect(notPrevented).toBe(false);
    await expectSource(`앞 ![업로드 중...](uploading-${placeholderNumber(await text())})뒤`);
    const [placeholder] = placeholdersIn(await text());
    expect(placeholder).toMatch(PLACEHOLDER_ONE);
    await waitFor(() => expect(mediaPosts()).toHaveLength(1));
    expect(mediaPosts()[0]!.body).toContain('filename="shot.png"');

    release();

    await waitFor(() => expect(media.items).toHaveLength(1));
    await expectSource(`앞 ![shot.png](${media.items[0]!.url})뒤`);
  });

  it('치환된 본문도 자동저장된다(placeholder가 아닌 최종 글)', async () => {
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);

    await pasteFiles([imageFile('shot.png')]);

    await waitFor(() => expect(media.items).toHaveLength(1));
    const finalText = `앞 ![shot.png](${media.items[0]!.url})뒤`;
    await expectSource(finalText);
    await advance(AUTOSAVE_MS);
    await waitFor(() => expect(patchCalls().length).toBeGreaterThan(0));
    const last = patchCalls()[patchCalls().length - 1]!;
    expect(bodyJsonOf(last)).toMatchObject({ contentMd: finalText });
  });

  it('드롭은 놓은 위치(at)에 placeholder를 넣고 선택 위치는 쓰지 않는다', async () => {
    const release = holdNextUpload(media);
    await openEditor();
    await setSource('가나다라마바');
    await selectSource(0, 0);

    const notPrevented = await dropFiles([imageFile('dropped.png')], 3);

    expect(notPrevented).toBe(false);
    const current = await text();
    expect(current.startsWith('가나다![업로드 중...](uploading-')).toBe(true);
    expect(current.endsWith(')라마바')).toBe(true);

    release();

    await waitFor(() => expect(media.items).toHaveLength(1));
    await expectSource(`가나다![dropped.png](${media.items[0]!.url})라마바`);
  });

  it('여러 장은 줄바꿈으로 구분한 placeholder(번호 증가)를 넣고 업로드 순서와 상관없이 자기 자리에 치환한다', async () => {
    let releaseFirst: () => void = () => {};
    const firstGate = new Promise<void>((done) => (releaseFirst = done));
    http.respondWith(async (call: RecordedCall) => {
      if (
        media.matches(call) &&
        call.method === 'POST' &&
        call.body?.includes('filename="a.png"')
      ) {
        await firstGate;
      }
      return media.matches(call) ? media.handle(call) : api.handle(call);
    });
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);

    await pasteFiles([imageFile('a.png'), imageFile('b.png')]);

    const [first, second] = placeholdersIn(await text());
    expect(placeholdersIn(await text())).toHaveLength(2);
    expect(await text()).toBe(`앞 ${first}\n${second}뒤`);
    expect(placeholderNumber(second!)).toBeGreaterThan(placeholderNumber(first!));

    // b(둘째)가 먼저 끝나도 a(첫째)가 끝나기 전에는 첫째 자리가 그대로다.
    await waitFor(() =>
      expect(media.items.some((item) => item.originalName === 'b.png')).toBe(true),
    );
    await flush();
    releaseFirst();

    await waitFor(() => expect(media.items).toHaveLength(2));
    const urlOf = (name: string) => media.items.find((item) => item.originalName === name)!.url;
    await expectSource(`앞 ![a.png](${urlOf('a.png')})\n![b.png](${urlOf('b.png')})뒤`);
    expect(mediaPosts()).toHaveLength(2);
  });

  it('여러 장 중 앞 장이 실패하면 그 placeholder만 지우고 뒤 장은 자기 자리에 치환한다', async () => {
    let releaseFirst: () => void = () => {};
    const firstGate = new Promise<void>((done) => (releaseFirst = done));
    http.respondWith(async (call: RecordedCall) => {
      if (!media.matches(call)) return api.handle(call);
      if (call.method === 'POST' && call.body?.includes('filename="a.png"')) {
        await firstGate;
        return errorResponse(500, 'INTERNAL_ERROR');
      }
      return media.handle(call);
    });
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);

    await pasteFiles([imageFile('a.png'), imageFile('b.png')]);
    expect(placeholdersIn(await text())).toHaveLength(2);
    await waitFor(() =>
      expect(media.items.some((item) => item.originalName === 'b.png')).toBe(true),
    );
    releaseFirst();

    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED_MESSAGE);
    // 지운 placeholder 자리에 줄 구분(\n)이 남는 것은 허용한다.
    await waitFor(async () =>
      expect((await sourceInput()).value).toMatch(
        new RegExp(`^앞 \\n?!\\[b\\.png\\]\\(${media.items[0]!.url.replace(/[.]/g, '\\.')}\\)뒤$`),
      ),
    );
  });

  it('업로드하는 동안 앞부분 본문이 바뀌어도 placeholder가 있던 자리를 치환한다', async () => {
    const release = holdNextUpload(media);
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);
    await pasteFiles([imageFile('late.png')]);
    await setSource(`머리말 ${await text()}`);

    release();

    await waitFor(() => expect(media.items).toHaveLength(1));
    await expectSource(`머리말 앞 ![late.png](${media.items[0]!.url})뒤`);
  });

  it('사용자가 업로드 중에 placeholder를 지우면 성공해도 아무것도 넣지 않는다(파일은 올라간 채)', async () => {
    const release = holdNextUpload(media);
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);
    await pasteFiles([imageFile('removed.png')]);
    await setSource('앞 뒤');

    release();

    await waitFor(() => expect(media.items).toHaveLength(1));
    await flush();
    expect(await sourceInput()).toHaveValue('앞 뒤');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['413', () => errorResponse(413, 'MEDIA_TOO_LARGE'), SIZE_MESSAGE],
    ['400 MEDIA_INVALID', () => errorResponse(400, 'MEDIA_INVALID'), TYPE_MESSAGE],
    ['500', () => errorResponse(500, 'INTERNAL_ERROR'), FAILED_MESSAGE],
  ])(
    '서버 %s: placeholder를 지우고 안내한다(본문은 붙여넣기 전으로)',
    async (_name, reply, message) => {
      media.once('POST', reply);
      await openEditor();
      await setSource('앞 뒤');
      await selectSource(2, 2);

      await pasteFiles([imageFile('fail.png')]);

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      await expectSource('앞 뒤');
    },
  );

  it('업로드 실패 때 사용자가 이미 placeholder를 지웠으면 본문을 건드리지 않는다', async () => {
    const release = holdNextUpload(media, () => errorResponse(500, 'INTERNAL_ERROR'));
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);
    await pasteFiles([imageFile('fail.png')]);
    await setSource('앞 뒤 새로 쓴 글');

    release();

    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED_MESSAGE);
    await expectSource('앞 뒤 새로 쓴 글');
  });

  it('10MB를 넘는 이미지는 요청 없이 placeholder를 지우고 용량 안내를 한다', async () => {
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);

    await pasteFiles([imageFile('huge.png', 'image/png', TEN_MB + 1)]);

    expect(await screen.findByRole('alert')).toHaveTextContent(SIZE_MESSAGE);
    await expectSource('앞 뒤');
    expect(mediaPosts()).toHaveLength(0);
  });

  it('형식 밖 이미지(image/*이지만 SVG)는 요청 없이 placeholder를 지우고 형식 안내를 한다', async () => {
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);

    await pasteFiles([imageFile('icon.svg', 'image/svg+xml')]);

    expect(await screen.findByRole('alert')).toHaveTextContent(TYPE_MESSAGE);
    await expectSource('앞 뒤');
    expect(mediaPosts()).toHaveLength(0);
  });

  it('이미지가 아닌 파일만 붙여넣으면 placeholder 없이 형식 안내만 한다', async () => {
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);

    await pasteFiles([imageFile('doc.pdf', 'application/pdf')]);

    expect(await screen.findByRole('alert')).toHaveTextContent(TYPE_MESSAGE);
    expect(await sourceInput()).toHaveValue('앞 뒤');
    expect(sourceReplaceCalls.filter((call) => call.text.includes('uploading-'))).toEqual([]);
    expect(mediaPosts()).toHaveLength(0);
  });

  it('텍스트 붙여넣기는 건드리지 않는다(기본 동작 유지, 업로드·안내 없음)', async () => {
    await openEditor();
    await setSource('앞 뒤');
    await selectSource(2, 2);

    const notPrevented = await pasteFiles([]);

    expect(notPrevented).toBe(true);
    expect(await sourceInput()).toHaveValue('앞 뒤');
    expect(mediaPosts()).toHaveLength(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('발행 요청 중(잠금)에는 붙여넣기·드롭을 무시한다', async () => {
    await openEditor();
    await setSource('앞 뒤');
    const release = await lockByPublishing();

    await pasteFiles([imageFile('locked.png')]);
    await dropFiles([imageFile('locked-too.png')], 1);
    await flush();

    expect(mediaPosts()).toHaveLength(0);
    expect(await sourceInput()).toHaveValue('앞 뒤');

    release();
  });

  it('붙여넣은 이미지는 선택 창에서도 다시 볼 수 있다(업로드한 이미지 목록에 쌓인다)', async () => {
    await openEditor();
    await setSource('');
    await pasteFiles([imageFile('listed.png')]);
    await waitFor(() => expect(media.items).toHaveLength(1));
    await flush();

    await user().click(toolbarImage());
    await user().click(await screen.findByRole('tab', { name: TAB_UPLOADED }));

    expect(await screen.findByRole('button', { name: 'listed.png' })).toBeInTheDocument();
  });
});

describe('회귀: 선택 창 목록은 최신순 24장씩 (규약 6)', () => {
  it('에디터의 선택 창도 size=24로 첫 쪽을 불러온다', async () => {
    media.items = mediaItems(3);
    await openEditor();
    await user().click(coverPickButton());

    await user().click(await screen.findByRole('tab', { name: TAB_UPLOADED }));

    await screen.findByRole('button', { name: 'photo-01.png' });
    const listCall = http.callsTo(MEDIA_PATH, 'GET')[0]!;
    const query = new URL(listCall.path, 'http://localhost').searchParams;
    expect([query.get('kind'), query.get('page'), query.get('size')]).toEqual(['image', '1', '24']);
  });
});

/** 지금 본문 글자(모의 입력 상자). */
async function text(): Promise<string> {
  return (await sourceInput()).value;
}

/** placeholder 글자에서 번호 n을 읽는다. */
function placeholderNumber(placeholderOrText: string): number {
  const match = /uploading-(\d+)/.exec(placeholderOrText);
  if (!match) throw new Error(`placeholder가 없다: ${placeholderOrText}`);
  return Number(match[1]);
}
