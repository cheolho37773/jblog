import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
  errorResponse,
  hasCsrfHeader,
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
  setSource,
  sourceInput,
} from '../../../../test/admin/post-editor-harness';
import {
  FakeProjects,
  LIST_KEY,
  LIST_PATH,
  TEXT,
  THUMBNAIL_URL,
  alertTexts,
  answerIn,
  bodyOf,
  button,
  checkbox,
  chosenRow,
  conflict,
  createCalls,
  dialogOf,
  expectFieldError,
  expectNoFieldError,
  field,
  fillRequired,
  formSnapshot,
  hold,
  installProjectApis,
  listItemOf,
  newClient,
  normalized,
  openEditor,
  pickTech,
  politeText,
  pressShortcut,
  projectPath,
  save,
  saveButton,
  saveCalls,
  sleep,
  techCalls,
  toggle,
  type,
  updateCalls,
  waitForCalls,
  type ProjectListItem,
} from '../../../../test/admin/projects-harness';

/**
 * M4-10b ① 선작성: 프로젝트 저장 (지시서 동작 규약 18~23·27).
 * 저장 요청은 hold()로 붙잡아 요청 중 상태를 본다. 새 프로젝트의 서버 id는 5다(가짜 서버의 마지막 id 다음).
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

const CREATED_ID = 5;
const EDIT_PATH = `/admin/projects/${CREATED_ID}`;
let replaceState: MockInstance<History['replaceState']>;
const addressChanges = () =>
  replaceState.mock.calls
    .map((call) => String(call[2]))
    .filter((url) => url.startsWith('/admin/projects'));
const heading = () => screen.getByRole('heading', { level: 1 });

beforeEach(() => {
  replaceState = vi.spyOn(window.history, 'replaceState');
});
afterEach(() => window.history.replaceState(null, '', '/'));

describe('새 프로젝트 저장 (규약 18·20·21)', () => {
  it('전체를 CSRF와 함께 POST로 보내고 비운 선택 필드는 뺀다', async () => {
    await openEditor(client, 'new');
    fillRequired({ title: ' 새 제목 ', summary: '새 요약' });
    pickTech('Docker');
    pickTech('NestJS');
    type('시작일', '2025-03-01');

    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    const [call] = createCalls(http);
    expect(call!.path).toBe(LIST_PATH);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(bodyOf(call!)).toEqual({
      title: '새 제목',
      summary: '새 요약',
      contentMd: expect.stringMatching(/^## 개요[\s\S]*## 회고$/),
      isPublished: false,
      isFeatured: false,
      startedOn: '2025-03-01',
      techStackIds: [14, 12],
    });
  });

  it('성공하면 화면에 남아 주소만 바뀌고(router 이동 없음) h1이 바뀌며, 편집기를 다시 마운트하지 않는다', async () => {
    // 실제 Next는 history.state에 내부 표식을 둔다. jsdom의 처음 값(null)으로는 첫 인자를 확인할 수 없다.
    window.history.replaceState({ __NA: true }, '');
    await openEditor(client, 'new');
    fillRequired();
    const [titleInput, source] = [field('제목'), await sourceInput()];

    save();

    await waitFor(() => expect(addressChanges()).toEqual([EDIT_PATH]));
    await waitFor(() => expect(heading()).toHaveTextContent('프로젝트 편집'));
    // 첫 인자로 지금 history.state를 넘기면 Next가 자기 이동으로 알고 주소를 되돌린다(글 에디터 M3-12a Codex r8).
    expect(replaceState.mock.calls.find((call) => String(call[2]) === EDIT_PATH)![0]).toBeNull();
    expect(nav.replace).not.toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
    expect(field('제목')).toBe(titleInput);
    expect(await sourceInput()).toBe(source);
    expect(politeText()).not.toContain(TEXT.unsaved);
  });

  it('비워 둔 주소는 서버가 만든 주소로 채운다', async () => {
    await openEditor(client, 'new');
    fillRequired();

    save();

    await waitFor(() => expect(field('주소')).toHaveValue(`made-by-server-${CREATED_ID}`));
  });

  it('요청 중 주소를 입력했으면 서버 주소로 덮지 않고 변경으로 남긴다', async () => {
    const create = hold(server, 'create');
    await openEditor(client, 'new');
    fillRequired();
    save();
    await waitForCalls(() => createCalls(http), 1);

    type('주소', 'typed-meanwhile');
    await create.release();

    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    expect(field('주소')).toHaveValue('typed-meanwhile');
    expect(politeText()).toContain(TEXT.unsaved);
  });

  it('입력해 보낸 주소를 요청 중에 지웠으면 서버 주소로 채우지 않는다', async () => {
    const create = hold(server, 'create');
    await openEditor(client, 'new');
    fillRequired();
    type('주소', 'typed-first');
    save();
    await waitForCalls(() => createCalls(http), 1);

    type('주소', '');
    await create.release();

    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    expect(field('주소')).toHaveValue('');
  });

  it('비워 보낸 주소를 요청 중 입력했다가 지웠으면 서버 주소로 채우지 않고 변경으로 남긴다', async () => {
    const create = hold(server, 'create');
    await openEditor(client, 'new');
    fillRequired();
    save();
    await waitForCalls(() => createCalls(http), 1);

    type('주소', 'typed-meanwhile');
    type('주소', '');
    await create.release();

    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    expect(field('주소')).toHaveValue('');
    expect(politeText()).toContain(TEXT.unsaved);
  });

  it('그 뒤 저장은 새 id로 보내는 PATCH이고 바뀐 필드만 싣는다(POST는 1번)', async () => {
    await openEditor(client, 'new');
    fillRequired();
    save();
    await waitFor(() => expect(politeText()).toContain(TEXT.created));

    type('역할', 'Backend');
    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    expect(createCalls(http)).toHaveLength(1);
    expect(updateCalls(http).map((call) => [call.path, bodyOf(call)])).toEqual([
      [projectPath(CREATED_ID), { role: 'Backend' }],
    ]);
  });

  it('요청 중 화면을 떠나면 늦은 응답이 다른 화면의 주소를 바꾸지 않지만 목록 캐시에는 반영된다', async () => {
    client.setQueryData(LIST_KEY, server.items.map(listItemOf));
    const create = hold(server, 'create');
    const view = await openEditor(client, 'new');
    fillRequired({ title: '떠난 뒤 저장됨' });
    save();
    await waitForCalls(() => createCalls(http), 1);
    view.unmount();

    await create.release();

    await waitFor(() =>
      expect(client.getQueryData<ProjectListItem[]>(LIST_KEY)!.at(-1)!.title).toBe(
        '떠난 뒤 저장됨',
      ),
    );
    expect(addressChanges()).toEqual([]);
  });
});

describe('편집 저장 (규약 18·20·21)', () => {
  it('바뀐 필드만 CSRF와 함께 PATCH로 보내고 비운 선택 필드는 null이다', async () => {
    await openEditor(client, 1);
    type('제목', 'Alpha 2');
    type('종료일', '');
    type('데모 주소', '');
    toggle('Featured');

    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    const [call] = updateCalls(http);
    expect(call!.path).toBe(projectPath(1));
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(bodyOf(call!)).toEqual({
      title: 'Alpha 2',
      endedOn: null,
      demoUrl: null,
      isFeatured: false,
    });
    expect(addressChanges()).toEqual([]);
    expect(field('제목')).toHaveValue('Alpha 2');
  });

  it('고른 기술의 순서만 바꿔도 전체 id를 새 순서로 보낸다', async () => {
    await openEditor(client, 1);

    fireEvent.click(button('TypeScript 위로 이동'));
    save();

    await waitForCalls(() => updateCalls(http), 1);
    expect(bodyOf(updateCalls(http)[0]!)).toEqual({ techStackIds: [13, 11, 12] });
  });

  it('바뀐 것이 없으면 요청 없이 "바뀐 내용이 없습니다."를 알린다', async () => {
    await openEditor(client, 1);

    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.unchanged));
    expect(saveCalls(http)).toEqual([]);
  });

  it('성공한 저장이 새 비교 기준이 된다: 이어서 저장하면 바뀐 것이 없다', async () => {
    await openEditor(client, 1);
    type('제목', 'Alpha 2');
    save();
    await waitFor(() => expect(politeText()).toContain(TEXT.saved));

    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.unchanged));
    expect(updateCalls(http)).toHaveLength(1);
  });
});

describe('저장 상태 글자 (규약 23)', () => {
  it('손대지 않으면 비어 있고, 고치면 "저장되지 않은 변경…", 되돌리면 다시 비고, 요청 중 "저장 중…"이다', async () => {
    const update = hold(server, 'update');
    await openEditor(client, 1);
    expect(politeText()).not.toContain(TEXT.unsaved);

    type('제목', 'Alpha 2');
    expect(politeText()).toContain(TEXT.unsaved);
    type('제목', 'Alpha');
    expect(politeText()).not.toContain(TEXT.unsaved);
    type('제목', 'Alpha 2');
    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.saving));
    expect(politeText()).not.toContain(TEXT.unsaved);
    await update.release();
    await waitFor(() => expect(politeText()).not.toContain(TEXT.saving));
    expect(politeText()).not.toContain(TEXT.unsaved);
  });

  it('손대지 않은 템플릿은 변경이 아니다', async () => {
    await openEditor(client, 'new');

    expect(politeText()).not.toContain(TEXT.unsaved);
    await setSource('');
    expect(politeText()).toContain(TEXT.unsaved);
  });
});

describe('요청 중 (규약 20)', () => {
  it.each(['new', 1] as const)(
    '%s: 같은 틱에 두 번 눌러도, 잠긴 뒤 다시 눌러도 요청은 1개다',
    async (projectId) => {
      const held = hold(server, projectId === 'new' ? 'create' : 'update');
      await openEditor(client, projectId);
      fillRequired();

      act(() => {
        saveButton().click();
        saveButton().click();
      });
      await waitFor(() => expect(saveButton()).toBeDisabled());
      save();
      await sleep(30);

      expect(saveCalls(http)).toHaveLength(1);
      await held.release();
      await waitFor(() => expect(saveButton()).toBeEnabled());
      expect(saveCalls(http)).toHaveLength(1);
    },
  );

  it('요청 중 단축키는 검사도 주소 확인도 시작하지 않는다', async () => {
    const update = hold(server, 'update');
    await openEditor(client, 1);
    type('제목', 'Alpha 2');
    save();
    await waitForCalls(() => updateCalls(http), 1);

    type('주소', 'alpha-2');
    pressShortcut('s');
    expect(dialogOf(TEXT.slugTitle)).toBeNull();
    type('제목', '');
    pressShortcut('s');

    expectNoFieldError('제목');
    await update.release();
    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    expect(updateCalls(http)).toHaveLength(1);
  });

  it('입력은 잠기지 않고, 요청 중 더 고친 입력은 응답 뒤에도 남아 다음 저장에 그것만 실린다', async () => {
    const update = hold(server, 'update');
    await openEditor(client, 1);
    type('제목', 'Alpha 2');
    save();
    await waitForCalls(() => updateCalls(http), 1);
    expect(field('제목')).toBeEnabled();
    expect(field('제목')).not.toHaveAttribute('readonly');
    expect(await sourceInput()).not.toHaveAttribute('readonly');

    type('제목', 'Alpha 3');
    await setSource('요청 중 고친 본문');
    pickTech('Docker');
    await update.release();

    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    expect(field('제목')).toHaveValue('Alpha 3');
    expect(await sourceInput()).toHaveValue('요청 중 고친 본문');
    expect(checkbox('Docker')).toBeChecked();
    expect(politeText()).toContain(TEXT.unsaved);
    save();
    await waitForCalls(() => updateCalls(http), 2);
    expect(bodyOf(updateCalls(http)[1]!)).toEqual({
      title: 'Alpha 3',
      contentMd: '요청 중 고친 본문',
      techStackIds: [13, 12, 11, 14],
    });
  });

  it('새 프로젝트: 첫 저장 중 더 고친 입력도 남고 다음 저장은 그것만 담은 PATCH다', async () => {
    const create = hold(server, 'create');
    await openEditor(client, 'new');
    fillRequired();
    save();
    await waitForCalls(() => createCalls(http), 1);

    type('한 줄 요약', '요청 중 고친 요약');
    await create.release();

    await waitFor(() => expect(heading()).toHaveTextContent('프로젝트 편집'));
    expect(field('한 줄 요약')).toHaveValue('요청 중 고친 요약');
    expect(politeText()).toContain(TEXT.unsaved);
    save();
    await waitForCalls(() => updateCalls(http), 1);
    expect(bodyOf(updateCalls(http)[0]!)).toEqual({ summary: '요청 중 고친 요약' });
  });
});

describe('주소 변경 확인 (규약 19)', () => {
  it('요청 전에 묻고, 취소하면 요청하지 않으며 입력은 그대로다', async () => {
    await openEditor(client, 1);
    type('주소', 'alpha-2');
    const before = await formSnapshot();

    save();

    const dialog = await screen.findByRole('dialog', { name: TEXT.slugTitle });
    expect(normalized(dialog)).toContain(TEXT.slugDescription);
    expect(saveCalls(http)).toEqual([]);
    await answerIn(TEXT.slugTitle, '취소');
    await waitFor(() => expect(dialogOf(TEXT.slugTitle)).toBeNull());
    expect(saveCalls(http)).toEqual([]);
    expect(await formSnapshot()).toEqual(before);
    expect(politeText()).toContain(TEXT.unsaved);
  });

  it('확인하면 바뀐 필드를 한 번 보내고 창이 닫힌다', async () => {
    await openEditor(client, 1);
    type('주소', 'alpha-2');
    type('역할', 'Lead');
    save();
    const dialog = await screen.findByRole('dialog', { name: TEXT.slugTitle });
    const confirm = [...dialog.querySelectorAll('button')].find(
      (element) => element.textContent?.trim() === '확인',
    )!;

    act(() => {
      confirm.click();
      confirm.click();
    });

    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    expect(dialogOf(TEXT.slugTitle)).toBeNull();
    expect(updateCalls(http).map(bodyOf)).toEqual([{ slug: 'alpha-2', role: 'Lead' }]);
  });

  it('주소를 바꾸지 않았거나 검사에 걸리면 묻지 않는다. 새 프로젝트의 첫 저장도 묻지 않는다', async () => {
    const view = await openEditor(client, 1);
    type('주소', 'alpha-2');
    type('제목', '');
    save();
    await waitFor(() => expectFieldError('제목', TEXT.title));
    expect(dialogOf(TEXT.slugTitle)).toBeNull();
    view.unmount();

    await openEditor(client, 'new');
    fillRequired();
    type('주소', 'first-address');
    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    expect(dialogOf(TEXT.slugTitle)).toBeNull();
    // 첫 저장 뒤에는 편집이므로 주소를 바꾸면 묻는다.
    type('주소', 'second-address');
    save();
    expect(await screen.findByRole('dialog', { name: TEXT.slugTitle })).toBeInTheDocument();
  });
});

describe('저장 실패 (규약 22): 입력은 항상 그대로다', () => {
  async function editEverything() {
    type('제목', '고친 제목');
    type('한 줄 요약', '고친 요약');
    await setSource('고친 본문');
    toggle('Featured');
    type('썸네일 URL', '/uploads/new.png');
    type('시작일', '2024-01-01');
    type('종료일', '2024-02-01');
    type('역할', '고친 역할');
    type('GitHub 주소', 'https://git.example.com/new');
    type('데모 주소', 'https://demo.example.com/new');
    pickTech('Docker');
    fireEvent.click(button('NestJS 위로 이동'));
  }

  it.each([
    [400, 'VALIDATION_FAILED', TEXT.badRequest],
    [404, 'PROJECT_NOT_FOUND', TEXT.goneOnSave],
    [500, 'INTERNAL_ERROR', TEXT.saveFailed],
  ])(
    '%i: role="alert"로 알리고 모든 입력을 남기며 다시 저장할 수 있다',
    async (status, code, text) => {
      server.on.update = () => errorResponse(status, code);
      await openEditor(client, 1);
      await editEverything();
      const before = await formSnapshot();

      save();

      await waitFor(() => expect(alertTexts()).toContain(text));
      expect(await formSnapshot()).toEqual(before);
      expect(politeText()).toContain(TEXT.unsaved);
      expect(politeText()).not.toContain(TEXT.saved);
      delete server.on.update;
      save();
      await waitFor(() => expect(politeText()).toContain(TEXT.saved));
      expect(alertTexts()).toEqual([]);
      expect(updateCalls(http)).toHaveLength(2);
      expect(bodyOf(updateCalls(http)[1]!)).toEqual(bodyOf(updateCalls(http)[0]!));
    },
  );

  it('400이면 기술스택 목록을 다시 불러온다. 500이면 그러지 않는다', async () => {
    server.on.update = () => errorResponse(500, 'INTERNAL_ERROR');
    await openEditor(client, 1);
    type('제목', '고친 제목');
    save();
    await waitFor(() => expect(alertTexts()).toContain(TEXT.saveFailed));
    expect(techCalls(http)).toHaveLength(1);

    server.on.update = () => errorResponse(400, 'VALIDATION_FAILED');
    save();

    await waitFor(() => expect(alertTexts()).toContain(TEXT.badRequest));
    await waitForCalls(() => techCalls(http), 2);
  });

  it('고른 기술이 그사이 삭제돼 400이면 목록을 다시 불러와 "삭제된 기술"을 보이고, 빼면 저장된다', async () => {
    await openEditor(client, 1);
    // 다른 탭에서 PostgreSQL(13)을 지웠다: 실제 서버처럼 목록에 없는 id가 든 저장은 400이다.
    server.tech = server.tech.filter((tech) => tech.id !== 13);
    server.on.update = (call) => {
      const ids = (bodyOf(call).techStackIds ?? []) as number[];
      return ids.includes(13)
        ? errorResponse(400, 'VALIDATION_FAILED')
        : server.normalReply('update')(call);
    };
    type('제목', 'Alpha 2');
    pickTech('Docker');
    save();
    await waitFor(() => expect(alertTexts()).toContain(TEXT.badRequest));
    await waitFor(() => expect(chosenRow('PostgreSQL')).toHaveTextContent(TEXT.techDeleted));
    expect(field('제목')).toHaveValue('Alpha 2');

    fireEvent.click(button('PostgreSQL 빼기'));
    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    expect(bodyOf(updateCalls(http)[1]!)).toEqual({
      title: 'Alpha 2',
      techStackIds: [12, 11, 14],
    });
    expect(alertTexts()).toEqual([]);
    expect(screen.queryByText(TEXT.techDeleted)).toBeNull();
  });

  it.each(['new', 1] as const)(
    '%s: 409 PROJECT_SLUG_TAKEN은 주소 필드 오류 + 포커스이고, 주소를 고치면 지워진다',
    async (projectId) => {
      const operation = projectId === 'new' ? 'create' : 'update';
      server.on[operation] = () => conflict('PROJECT_SLUG_TAKEN');
      await openEditor(client, projectId);
      fillRequired();
      type('주소', 'taken');
      const before = await formSnapshot();

      save();
      if (projectId !== 'new') await answerIn(TEXT.slugTitle, '확인');

      await waitFor(() => expectFieldError('주소', TEXT.slugTaken));
      await waitFor(() => expect(field('주소')).toHaveFocus());
      expect(await formSnapshot()).toEqual(before);
      expect(addressChanges()).toEqual([]);
      type('주소', 'free');
      expectNoFieldError('주소');
    },
  );

  it('422 THUMBNAIL_REQUIRED는 썸네일 필드 오류 + 포커스다', async () => {
    server.on.update = () => errorResponse(422, 'THUMBNAIL_REQUIRED');
    await openEditor(client, 1);
    type('제목', '고친 제목');
    const before = await formSnapshot();

    save();

    await waitFor(() => expectFieldError('썸네일 URL', TEXT.thumbnailRequired));
    await waitFor(() => expect(field('썸네일 URL')).toHaveFocus());
    expect(field('썸네일 URL')).toHaveValue(THUMBNAIL_URL);
    expect(await formSnapshot()).toEqual(before);
  });

  it('새 프로젝트의 첫 저장이 실패하면 주소·h1은 그대로이고 다시 저장하면 POST다', async () => {
    server.on.create = () => errorResponse(500, 'INTERNAL_ERROR');
    await openEditor(client, 'new');
    fillRequired();
    const before = await formSnapshot();
    save();
    await waitFor(() => expect(alertTexts()).toContain(TEXT.saveFailed));
    expect(await formSnapshot()).toEqual(before);
    expect(heading()).toHaveTextContent('새 프로젝트');
    expect(addressChanges()).toEqual([]);
    delete server.on.create;

    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    expect(createCalls(http)).toHaveLength(2);
    expect(updateCalls(http)).toEqual([]);
  });

  it('주소를 바꾼 저장이 실패하면 새 주소가 남고, 다시 저장할 때 다시 묻는다', async () => {
    server.on.update = () => errorResponse(500, 'INTERNAL_ERROR');
    await openEditor(client, 1);
    type('주소', 'alpha-2');
    save();
    await answerIn(TEXT.slugTitle, '확인');
    await waitFor(() => expect(alertTexts()).toContain(TEXT.saveFailed));
    expect(field('주소')).toHaveValue('alpha-2');
    expect(politeText()).toContain(TEXT.unsaved);
    delete server.on.update;

    save();
    await answerIn(TEXT.slugTitle, '확인');

    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    expect(updateCalls(http).map(bodyOf)).toEqual([{ slug: 'alpha-2' }, { slug: 'alpha-2' }]);
  });

  it('요청 중 더 고친 뒤 실패해도 더 고친 값이 남고 다음 저장에 모두 실린다', async () => {
    const update = hold(server, 'update', () => errorResponse(500, 'INTERNAL_ERROR'));
    await openEditor(client, 1);
    type('제목', '첫 고침');
    save();
    await waitForCalls(() => updateCalls(http), 1);
    type('제목', '둘째 고침');
    await setSource('요청 중 고친 본문');

    await update.release();

    await waitFor(() => expect(alertTexts()).toContain(TEXT.saveFailed));
    expect(field('제목')).toHaveValue('둘째 고침');
    expect(await sourceInput()).toHaveValue('요청 중 고친 본문');
    save();
    await waitForCalls(() => updateCalls(http), 2);
    expect(bodyOf(updateCalls(http)[1]!)).toEqual({
      title: '둘째 고침',
      contentMd: '요청 중 고친 본문',
    });
  });

  it('네트워크 오류도 "저장하지 못했습니다."이고 입력이 남는다', async () => {
    server.on.update = () => Promise.reject(new TypeError('network'));
    await openEditor(client, 1);
    type('제목', '고친 제목');

    save();

    await waitFor(() => expect(alertTexts()).toContain(TEXT.saveFailed));
    expect(field('제목')).toHaveValue('고친 제목');
    expect(saveButton()).toBeEnabled();
  });

  it('401이면 안내하지 않고 입력은 남는다', async () => {
    server.on.update = () => errorResponse(401, 'UNAUTHORIZED');
    await openEditor(client, 1);
    type('제목', '고친 제목');

    save();

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(alertTexts()).toEqual([]);
    expect(field('제목')).toHaveValue('고친 제목');
  });
});

describe('목록 캐시 (규약 27)', () => {
  const cached = () => client.getQueryData<ProjectListItem[]>(LIST_KEY);

  it('편집 저장은 캐시의 그 항목을 바꾸고 무효화한다', async () => {
    client.setQueryData(LIST_KEY, server.items.map(listItemOf));
    await openEditor(client, 1);
    type('제목', 'Alpha 2');

    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    expect(cached()!.map((item) => item.title)).toEqual(['Alpha 2', 'Beta', 'Gamma', 'Delta']);
    expect(client.getQueryState(LIST_KEY)?.isInvalidated).toBe(true);
  });

  it('새 프로젝트는 캐시 맨 뒤에 더하고 무효화한다', async () => {
    client.setQueryData(LIST_KEY, server.items.map(listItemOf));
    await openEditor(client, 'new');
    fillRequired({ title: 'Epsilon' });

    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    expect(cached()!.map((item) => item.title)).toEqual([
      'Alpha',
      'Beta',
      'Gamma',
      'Delta',
      'Epsilon',
    ]);
    expect(client.getQueryState(LIST_KEY)?.isInvalidated).toBe(true);
  });

  it('편집 저장 중 화면을 떠나도 끝난 저장은 목록 캐시에 반영된다', async () => {
    client.setQueryData(LIST_KEY, server.items.map(listItemOf));
    const update = hold(server, 'update');
    const view = await openEditor(client, 1);
    type('제목', '떠난 뒤 저장됨');
    save();
    await waitForCalls(() => updateCalls(http), 1);
    view.unmount();

    await update.release();

    await waitFor(() => expect(cached()![0]!.title).toBe('떠난 뒤 저장됨'));
    expect(client.getQueryState(LIST_KEY)?.isInvalidated).toBe(true);
  });

  it('떠난 뒤 실패(400)하면 기술스택 목록을 다시 부르지 않고 목록 캐시도 그대로다', async () => {
    client.setQueryData(LIST_KEY, server.items.map(listItemOf));
    const update = hold(server, 'update', () => errorResponse(400, 'VALIDATION_FAILED'));
    const view = await openEditor(client, 1);
    type('제목', '실패할 제목');
    save();
    await waitForCalls(() => updateCalls(http), 1);
    view.unmount();

    await update.release();
    await sleep(30);

    expect(cached()![0]!.title).toBe('Alpha');
    expect(techCalls(http)).toHaveLength(1);
  });

  it('목록 캐시에는 목록 필드만 넣는다(본문 등 상세 필드 없음)', async () => {
    client.setQueryData(LIST_KEY, server.items.map(listItemOf));
    await openEditor(client, 1);
    type('제목', 'Alpha 2');

    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    expect(cached()).toEqual(server.items.map(listItemOf));
  });

  it('목록이 캐시에 없으면 만들지 않는다', async () => {
    await openEditor(client, 1);
    type('제목', 'Alpha 2');

    save();

    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    expect(cached()).toBeUndefined();
  });
});
