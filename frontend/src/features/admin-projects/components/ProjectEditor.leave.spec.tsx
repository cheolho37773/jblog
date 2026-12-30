import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import {
  FakeMediaApi,
  installDesktopMatchMedia,
  installNodeFormData,
  beforeUnloadBlocked,
  holdNextUpload,
  imageFile,
  pasteFiles,
  selectSource,
  setSource,
  sourceInput,
} from '../../../../test/admin/post-editor-harness';
import {
  FakeProjects,
  TEXT,
  answerIn,
  bodyOf,
  dialogOf,
  field,
  fillRequired,
  hold,
  installProjectApis,
  newClient,
  normalized,
  openEditor,
  politeText,
  pressShortcut,
  save,
  saveButton,
  saveCalls,
  sleep,
  type,
  workRow,
  updateCalls,
  waitForCalls,
} from '../../../../test/admin/projects-harness';

/**
 * M4-10b ① 선작성: 이미지 업로드 중 잠금·단축키·떠나기 확인 (지시서 동작 규약 24~26).
 * 업로드·저장 응답은 테스트가 문을 열 때까지 오지 않는다(시간 지연을 쓰지 않는다).
 * 관리자 메뉴 링크·실제 이동·브라우저 경고창은 prod E2E가 본다. 여기서는 화면 안 "프로젝트 목록으로" 링크로 본다.
 */

const http = installHttpMock();

const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => nav,
  usePathname: () => '/admin/projects/new',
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
vi.mock('@/lib/markdown-editor/render-preview', async () => {
  const { previewNodeOf } = await import('../../../../test/admin/post-editor-harness');
  return {
    renderPreview: async (markdown: string) => ({ ok: true, node: previewNodeOf(markdown) }),
    MAX_PREVIEW_CHARS: 200_000,
  };
});

vi.mock('server-only', () => ({}));
// 고른 기술 줄의 로고 조회(서버 액션). 지정하지 않은 테스트에서는 조회가 실패해 로고 자리가 빈다.
const iconLookup = vi.hoisted(() => vi.fn());
vi.mock('@/lib/tech-icons/tech-icon-actions', () => ({
  searchTechIconsAction: vi.fn(),
  lookupTechIconsAction: (keys: string[]) => iconLookup(keys),
}));

let server: FakeProjects;
let media: FakeMediaApi;
let client: QueryClient;
let location: LocationMock;
let restoreFormData: () => void;

beforeEach(async () => {
  vi.resetModules();
  iconLookup.mockReset();
  http.reset();
  Object.values(nav).forEach((mock) => mock.mockClear());
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  installDesktopMatchMedia();
  location = mockLocation('/admin/projects/new');
  restoreFormData = await installNodeFormData();
  server = new FakeProjects();
  media = new FakeMediaApi();
  installProjectApis(http, server, media);
  client = newClient();
});

afterEach(() => {
  restoreFormData();
  location.restore();
  client.clear();
  vi.restoreAllMocks();
});

const PICKER = '이미지 선택';
const PLACEHOLDER = /!\[업로드 중\.\.\.\]\(uploading-\d+\)/;

/** 본문 끝에 이미지를 붙여넣어 올리기 시작한다. 돌려주는 함수로 응답을 푼다. */
async function startUpload() {
  const release = holdNextUpload(media);
  const end = (await sourceInput()).value.length;
  await selectSource(end, end);
  await pasteFiles([imageFile('body.png')]);
  await waitFor(async () => expect((await sourceInput()).value).toMatch(PLACEHOLDER));
  return () => act(async () => release());
}

// jsdom이 실제 이동을 시도하지 않게, 화면이 다 처리한 뒤 기본 동작을 막는다.
const swallow = (event: Event) => event.preventDefault();
beforeEach(() => window.addEventListener('click', swallow));
afterEach(() => window.removeEventListener('click', swallow));

const listLink = () => screen.getByRole('link', { name: '프로젝트 목록으로' });

/**
 * 저장이 끝나 이탈 보호까지 풀릴 때를 기다린다. 저장 안내는 이탈 보호(effect)가 풀리기 직전에 먼저 그려질 수 있어,
 * 안내만 기다리면 바로 누른 링크가 아직 켜져 있는 보호에 걸린다 (#290).
 */
async function waitForSavedAndUnguarded() {
  await waitFor(() => expect(politeText()).toContain(TEXT.saved));
  await waitFor(() => expect(beforeUnloadBlocked()).toBe(false));
}

describe('이미지 업로드 중 (규약 24)', () => {
  it('"저장"과 단축키를 잠그고 이유를 보이며, 끝나면 풀려 이미지 주소가 든 본문을 저장한다', async () => {
    await openEditor(client, 1);
    expect(screen.queryByText(TEXT.uploadPending)).toBeNull();

    const release = await startUpload();

    expect(saveButton()).toBeDisabled();
    expect(screen.getByText(TEXT.uploadPending)).toBeInTheDocument();
    // M4-U7 규약 5: 업로드 중 안내는 작업 줄 안에 있고 저장 버튼도 그 안이다.
    expect(workRow()).toContainElement(screen.getByText(TEXT.uploadPending));
    expect(workRow()).toContainElement(saveButton());
    save();
    expect(pressShortcut('s')).toBe(true);
    await sleep(30);
    expect(saveCalls(http)).toEqual([]);
    type('제목', '업로드 중에도 고칠 수 있다');
    await release();
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(screen.queryByText(TEXT.uploadPending)).toBeNull();
    save();
    await waitForCalls(() => updateCalls(http), 1);
    expect(bodyOf(updateCalls(http)[0]!)).toEqual({
      title: '업로드 중에도 고칠 수 있다',
      contentMd: `## 저장된 본문![body.png](${media.items[0]!.url})`,
    });
  });
});

describe('업로드와 저장이 겹침 (규약 20·24)', () => {
  it('저장 중 시작한 업로드는 저장이 끝난 뒤에도 저장을 잠그고, 끝나면 그 본문을 저장한다', async () => {
    const update = hold(server, 'update');
    await openEditor(client, 1);
    type('제목', 'Alpha 2');
    save();
    await waitForCalls(() => updateCalls(http), 1);
    const release = await startUpload();

    await update.release();
    await waitFor(() => expect(politeText()).toContain(TEXT.saved));

    expect(saveButton()).toBeDisabled();
    pressShortcut('s');
    await sleep(30);
    expect(updateCalls(http)).toHaveLength(1);
    await release();
    await waitFor(() => expect(saveButton()).toBeEnabled());
    save();
    await waitForCalls(() => updateCalls(http), 2);
    expect(Object.keys(bodyOf(updateCalls(http)[1]!))).toEqual(['contentMd']);
    expect(String(bodyOf(updateCalls(http)[1]!).contentMd)).toMatch(/!\[body\.png\]\(\/uploads\//);
  });

  it('업로드가 실패해도 저장이 풀리고 본문에 자리 표시가 남지 않는다', async () => {
    await openEditor(client, 1);
    const release = holdNextUpload(media, () => errorResponse(500, 'INTERNAL_ERROR'));
    await pasteFiles([imageFile('body.png')]);
    await waitFor(() => expect(saveButton()).toBeDisabled());

    await act(async () => release());

    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect((await sourceInput()).value).not.toMatch(PLACEHOLDER);
    expect(politeText()).not.toContain(TEXT.uploadPending);
  });
});

describe('단축키 (규약 25)', () => {
  it.each(['ctrlKey', 'metaKey'] as const)(
    '%s+S로 저장하고 브라우저 저장 창을 막는다',
    async (key) => {
      await openEditor(client, 1);
      type('제목', 'Alpha 2');

      const allowed = fireEvent.keyDown(field('제목'), { key: 's', [key]: true });

      expect(allowed).toBe(false);
      await waitForCalls(() => updateCalls(http), 1);
    },
  );

  it('본문 입력에 포커스가 있어도 저장한다', async () => {
    await openEditor(client, 1);
    type('제목', 'Alpha 2');

    expect(pressShortcut('s', await sourceInput())).toBe(true);

    await waitForCalls(() => updateCalls(http), 1);
  });

  it('저장 중 다시 눌러도 요청은 1개이고 브라우저 저장 창은 막는다', async () => {
    const update = hold(server, 'update');
    await openEditor(client, 1);
    type('제목', 'Alpha 2');

    act(() => {
      pressShortcut('s');
      pressShortcut('s');
    });
    await waitForCalls(() => updateCalls(http), 1);
    expect(pressShortcut('s')).toBe(true);
    await sleep(30);

    expect(saveCalls(http)).toHaveLength(1);
    await update.release();
    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
  });

  it('Cmd/Ctrl+Enter와 그냥 S는 저장하지 않는다', async () => {
    await openEditor(client, 1);
    type('제목', 'Alpha 2');

    pressShortcut('Enter');
    fireEvent.keyDown(document.body, { key: 's' });
    await sleep(30);

    expect(saveCalls(http)).toEqual([]);
  });

  it('주소 확인창이 열려 있으면 저장하지 않되 브라우저 저장 창은 막는다', async () => {
    await openEditor(client, 1);
    type('주소', 'alpha-2');
    save();
    const dialog = await screen.findByRole('dialog', { name: TEXT.slugTitle });

    expect(pressShortcut('s', dialog)).toBe(true);
    await sleep(30);

    expect(saveCalls(http)).toEqual([]);
    expect(dialogOf(TEXT.slugTitle)).toBeInTheDocument();
  });

  it.each([
    ['본문', () => screen.getByRole('button', { name: '이미지' })],
    [
      '썸네일',
      () =>
        within(screen.getByRole('group', { name: '썸네일' })).getByRole('button', { name: PICKER }),
    ],
  ])('%s 이미지 선택 창이 열려 있어도 같다', async (_name, opener) => {
    await openEditor(client, 1);
    type('제목', 'Alpha 2');
    fireEvent.click(opener());
    const picker = await screen.findByRole('dialog', { name: PICKER });

    expect(pressShortcut('s', picker)).toBe(true);
    await sleep(30);

    expect(saveCalls(http)).toEqual([]);
    expect(picker).toBeInTheDocument();
  });
});

describe('새로고침·탭 닫기 경고 (규약 26)', () => {
  it('변경이 있을 때만 경고하고, 저장하면 경고하지 않는다', async () => {
    await openEditor(client, 1);
    expect(beforeUnloadBlocked()).toBe(false);

    type('제목', 'Alpha 2');
    expect(beforeUnloadBlocked()).toBe(true);
    save();

    await waitForSavedAndUnguarded();
  });

  it('손대지 않은 새 프로젝트(템플릿)는 경고하지 않는다', async () => {
    await openEditor(client, 'new');

    expect(beforeUnloadBlocked()).toBe(false);
  });

  it('저장 요청 중에는 경고한다(아직 저장되지 않았다)', async () => {
    const create = hold(server, 'create');
    await openEditor(client, 'new');
    fillRequired();
    save();
    await waitForCalls(() => saveCalls(http), 1);

    expect(beforeUnloadBlocked()).toBe(true);

    await create.release();
    await waitFor(() => expect(beforeUnloadBlocked()).toBe(false));
  });
});

describe('화면 안 링크 (규약 26)', () => {
  it('변경이 있으면 확인창을 띄우고, 취소하면 남고 입력은 그대로다', async () => {
    await openEditor(client, 1);
    type('제목', 'Alpha 2');

    fireEvent.click(listLink());

    const dialog = await screen.findByRole('dialog', { name: TEXT.leaveTitle });
    expect(normalized(dialog)).toContain(TEXT.leaveDescription);
    await answerIn(TEXT.leaveTitle, '취소');
    await waitFor(() => expect(dialogOf(TEXT.leaveTitle)).toBeNull());
    expect(nav.push).not.toHaveBeenCalled();
    expect(field('제목')).toHaveValue('Alpha 2');
  });

  it('확인하면 누른 링크로 이동한다. 저장 요청은 없다', async () => {
    await openEditor(client, 1);
    type('제목', 'Alpha 2');
    fireEvent.click(listLink());

    await answerIn(TEXT.leaveTitle, '확인');

    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
    expect(String(nav.push.mock.calls[0]![0])).toMatch(/\/admin\/projects$/);
    expect(saveCalls(http)).toEqual([]);
  });

  it('떠나기 확인창이 열려 있으면 단축키로 저장하지 않는다', async () => {
    await openEditor(client, 1);
    type('제목', 'Alpha 2');
    fireEvent.click(listLink());
    const dialog = await screen.findByRole('dialog', { name: TEXT.leaveTitle });

    expect(pressShortcut('s', dialog)).toBe(true);
    await sleep(30);

    expect(saveCalls(http)).toEqual([]);
  });

  it('저장 요청 중에도 묻고, 저장에 실패하면 계속 묻는다', async () => {
    const update = hold(server, 'update', () => errorResponse(500, 'INTERNAL_ERROR'));
    await openEditor(client, 1);
    type('제목', 'Alpha 2');
    save();
    await waitForCalls(() => updateCalls(http), 1);
    fireEvent.click(listLink());
    await answerIn(TEXT.leaveTitle, '취소');

    await update.release();
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(listLink());

    expect(await screen.findByRole('dialog', { name: TEXT.leaveTitle })).toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('입력을 되돌려 바뀐 것이 없어 보여도 업로드 중·저장 요청 중이면 묻고 경고한다', async () => {
    const update = hold(server, 'update');
    await openEditor(client, 1);
    const upload = await startUpload();
    await setSource('## 저장된 본문');
    expect(politeText()).not.toContain(TEXT.unsaved);
    expect(beforeUnloadBlocked()).toBe(true);
    fireEvent.click(listLink());
    await answerIn(TEXT.leaveTitle, '취소');
    await upload();
    await waitFor(() => expect(beforeUnloadBlocked()).toBe(false));

    type('제목', 'Alpha 2');
    save();
    await waitForCalls(() => updateCalls(http), 1);
    type('제목', 'Alpha');

    expect(beforeUnloadBlocked()).toBe(true);
    fireEvent.click(listLink());
    expect(await screen.findByRole('dialog', { name: TEXT.leaveTitle })).toBeInTheDocument();
    await update.release();
  });

  it('저장하고 나면 묻지 않는다', async () => {
    await openEditor(client, 1);
    type('제목', 'Alpha 2');
    save();
    await waitForSavedAndUnguarded();

    fireEvent.click(listLink());

    expect(dialogOf(TEXT.leaveTitle)).toBeNull();
  });

  it('업로드 중에도 묻고 경고한다', async () => {
    await openEditor(client, 1);
    const release = await startUpload();

    expect(beforeUnloadBlocked()).toBe(true);
    fireEvent.click(listLink());

    expect(await screen.findByRole('dialog', { name: TEXT.leaveTitle })).toBeInTheDocument();
    await answerIn(TEXT.leaveTitle, '취소');
    await release();
  });
});
