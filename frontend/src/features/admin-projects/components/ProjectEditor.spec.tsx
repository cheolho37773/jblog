import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  pendingForever,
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
  mediaItem,
  setSource,
  sourceInput,
} from '../../../../test/admin/post-editor-harness';
import {
  FakeProjects,
  TECH_PATH,
  TEXT,
  THUMBNAIL_URL,
  button,
  checkbox,
  chosenRow,
  chosenTechs,
  describedBy,
  field,
  formSnapshot,
  hold,
  installProjectApis,
  isTechPickerOpen,
  newClient,
  openEditor,
  openTechPicker,
  pickTech,
  projectPath,
  renderEditor,
  saveButton,
  saveCalls,
  sleep,
  switchOf,
  techCalls,
  techGroup,
  techOption,
  techToggle,
  type,
  waitForCalls,
} from '../../../../test/admin/projects-harness';

/**
 * M4-10b ① 선작성: 프로젝트 편집 화면 ProjectEditor — 화면·필드·썸네일·기술스택·불러오기 (지시서 동작 규약 9~15·27).
 * 입력 검사는 .validation, 저장은 .save, 업로드 중·단축키·떠나기는 .leave 스펙이 본다.
 * 본문 입력(CodeMirror)은 <textarea> 모의다. 실제 입력은 prod E2E(e2e/admin-projects.spec.ts)가 본다.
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

const TEMPLATE_HEADINGS = [
  '## 개요',
  '## 해결한 문제',
  '## 기술 선택 이유',
  '## 내가 맡은 부분',
  '## 트러블슈팅',
  '## 성과',
  '## 회고',
];
const heading = (name: string) => screen.getByRole('heading', { level: 1, name });
const thumbnailGroup = () => screen.getByRole('group', { name: '썸네일' });
const detailCalls = (id: number) => http.callsTo(projectPath(id), 'GET');

describe('화면·불러오기 (규약 9)', () => {
  it('새 프로젝트: h1·"목록으로" 링크·"저장" 버튼이 있고 상세를 부르지 않는다', async () => {
    await openEditor(client, 'new');

    expect(heading('새 프로젝트')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '프로젝트 목록으로' })).toHaveAttribute(
      'href',
      '/admin/projects',
    );
    expect(saveButton()).toBeEnabled();
    expect(http.calls.every((call) => call.path.startsWith(TECH_PATH))).toBe(true);
  });

  it('편집: h1 "프로젝트 편집"이고 저장된 값이 모든 필드에 채워진다', async () => {
    await openEditor(client, 1);

    expect(heading('프로젝트 편집')).toBeInTheDocument();
    expect(await formSnapshot()).toEqual({
      title: 'Alpha',
      summary: 'Alpha 요약',
      contentMd: '## 저장된 본문',
      isPublished: true,
      isFeatured: true,
      slug: 'alpha',
      thumbnailUrl: THUMBNAIL_URL,
      startedOn: '2025-03-01',
      endedOn: '2025-07-31',
      role: 'Backend',
      githubUrl: 'https://git.example.com/alpha',
      demoUrl: 'https://demo.example.com/alpha',
      techs: ['PostgreSQL', 'NestJS', 'TypeScript'],
    });
  });

  it('불러오는 중에는 안내를 보이고 폼은 없다', async () => {
    server.on.get = () => pendingForever();
    await renderEditor(client, 1);

    expect(screen.getByText(TEXT.editorLoading)).toBeInTheDocument();
    expect(screen.queryByLabelText('제목')).toBeNull();
  });

  it('404면 "프로젝트를 찾을 수 없습니다."', async () => {
    await renderEditor(client, 99);

    expect(await screen.findByText(TEXT.missing)).toBeInTheDocument();
    expect(screen.queryByLabelText('제목')).toBeNull();
  });

  it('500이면 role="alert"로 안내한다', async () => {
    server.on.get = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderEditor(client, 1);

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.editorLoadFailed);
  });

  it('401이면 안내하지 않는다(로그인으로 가는 중)', async () => {
    server.on.get = () => errorResponse(401, 'UNAUTHORIZED');
    await renderEditor(client, 1);

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByText(TEXT.editorLoadFailed)).toBeNull();
    expect(screen.queryByText(TEXT.missing)).toBeNull();
  });
});

describe('필드 (규약 10~12·14)', () => {
  it('문서 순서가 규약의 필드 순서다', async () => {
    await openEditor(client, 'new');

    const ordered: HTMLElement[] = [
      field('제목'),
      field('한 줄 요약'),
      await sourceInput(),
      switchOf('공개'),
      switchOf('Featured'),
      field('주소'),
      thumbnailGroup(),
      field('시작일'),
      field('종료일'),
      field('역할'),
      field('GitHub 주소'),
      field('데모 주소'),
      techGroup(),
    ];
    for (const [index, element] of ordered.slice(1).entries()) {
      const follows = ordered[index]!.compareDocumentPosition(element);
      expect(follows & Node.DOCUMENT_POSITION_FOLLOWING, `${index + 1}번째 다음`).toBeTruthy();
    }
    expect(await sourceInput()).toHaveAccessibleName('본문');
  });

  it('도움말: 요약 글자 수·Featured·종료일', async () => {
    await openEditor(client, 'new');

    expect(describedBy(field('한 줄 요약'))).toContain('카드에 보이는 문장입니다. 0/60');
    expect(screen.getByText(TEXT.featuredHelp)).toBeInTheDocument();
    expect(describedBy(field('종료일'))).toContain(TEXT.endedOnHelp);
    expect(field('시작일')).toHaveAttribute('type', 'date');
    expect(field('종료일')).toHaveAttribute('type', 'date');
  });

  it('요약 글자 수는 입력을 따라가고 이모지를 1자로 센다', async () => {
    await openEditor(client, 'new');

    type('한 줄 요약', '가나😀');

    expect(screen.getByText('카드에 보이는 문장입니다. 3/60')).toBeInTheDocument();
  });

  it('새 프로젝트의 본문은 권장 구조 템플릿이고 나머지는 비어 있다', async () => {
    await openEditor(client, 'new');

    const { contentMd, ...rest } = await formSnapshot();
    expect(contentMd.trimEnd()).toBe(TEMPLATE_HEADINGS.join('\n\n'));
    expect(rest).toEqual({
      title: '',
      summary: '',
      isPublished: false,
      isFeatured: false,
      slug: '',
      thumbnailUrl: '',
      startedOn: '',
      endedOn: '',
      role: '',
      githubUrl: '',
      demoUrl: '',
      techs: [],
    });
  });

  it('편집은 저장된 본문이 비어 있어도 템플릿을 넣지 않는다', async () => {
    await openEditor(client, 2);

    expect(await sourceInput()).toHaveValue('');
  });

  it('주소 앞에 "/projects/" 글자를 두지 않고 안내로 바꾼다. "비우면 제목으로 만듭니다."는 새 프로젝트에만 있다 (M4-U7 규약 8)', async () => {
    const view = await openEditor(client, 'new');
    expect(screen.queryByText('/projects/', { exact: true })).toBeNull();
    expect(describedBy(field('주소'))).toContain(TEXT.slugHelpNew);
    expect(field('주소').parentElement!.textContent).not.toContain('/projects/ ');
    view.unmount();

    await openEditor(client, 1);

    expect(screen.queryByText('/projects/', { exact: true })).toBeNull();
    expect(describedBy(field('주소'))).toContain(TEXT.slugHelpEdit);
    expect(screen.queryByText(TEXT.slugHelpNew)).toBeNull();
    expect(screen.queryByText(/비우면 제목으로 만듭니다/)).toBeNull();
  });

  it('본문 도구 모음·미리보기 탭이 글 에디터와 같다', async () => {
    await openEditor(client, 1);

    expect(screen.getByRole('toolbar', { name: 'Markdown 서식' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '미리보기' }));

    expect(await screen.findByText('렌더 결과: ## 저장된 본문')).toBeInTheDocument();
  });
});

describe('썸네일 (규약 13)', () => {
  it('비었으면 안내, 값이 있으면 16:9 object-cover 미리보기, "썸네일 지우기"로 비운다', async () => {
    await openEditor(client, 1);
    const preview = screen.getByRole('img', { name: '썸네일 미리보기' });
    expect(preview).toHaveAttribute('src', THUMBNAIL_URL);
    expect(preview).toHaveClass('object-cover');

    fireEvent.click(within(thumbnailGroup()).getByRole('button', { name: '썸네일 지우기' }));

    expect(field('썸네일 URL')).toHaveValue('');
    expect(screen.queryByRole('img', { name: '썸네일 미리보기' })).toBeNull();
    expect(within(thumbnailGroup()).getByText(TEXT.thumbnailEmpty)).toBeInTheDocument();
  });

  it('"이미지 선택"에서 고르면 주소가 채워지고 본문은 그대로다', async () => {
    const image = mediaItem({ originalName: 'thumb.png' });
    media.items = [image];
    await openEditor(client, 1);

    fireEvent.click(within(thumbnailGroup()).getByRole('button', { name: '이미지 선택' }));
    fireEvent.click(await screen.findByRole('tab', { name: '업로드한 이미지' }));
    fireEvent.click(await screen.findByRole('button', { name: 'thumb.png' }));

    await waitFor(() => expect(field('썸네일 URL')).toHaveValue(image.url));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await sourceInput()).toHaveValue('## 저장된 본문');
  });
});

describe('기술스택 (규약 15)', () => {
  const optionNames = () =>
    within(techGroup())
      .getAllByRole('checkbox')
      .map((box) => (box as HTMLInputElement).labels?.[0]?.textContent?.trim());

  it('scope=PROJECT 목록을 서버 순서의 체크박스로 보이고 도움말이 있다', async () => {
    await openEditor(client, 'new');
    openTechPicker();

    expect(techCalls(http).map((call) => call.path)).toEqual([`${TECH_PATH}?scope=PROJECT`]);
    expect(optionNames()).toEqual(['NestJS', 'TypeScript', 'Docker', 'PostgreSQL']);
    expect(within(techGroup()).getByText(TEXT.techHelp)).toBeInTheDocument();
  });

  it('켜면 고른 순서대로 맨 뒤에 더하고, 끄면 뺀다', async () => {
    await openEditor(client, 'new');

    pickTech('Docker');
    pickTech('NestJS');
    pickTech('TypeScript');
    expect(chosenTechs()).toEqual(['Docker', 'NestJS', 'TypeScript']);
    expect(within(techGroup()).getByRole('list', { name: '고른 기술' }).tagName).toBe('OL');

    pickTech('Docker');

    expect(chosenTechs()).toEqual(['NestJS', 'TypeScript']);
    expect(checkbox('Docker')).not.toBeChecked();
    pickTech('Docker');
    expect(chosenTechs()).toEqual(['NestJS', 'TypeScript', 'Docker']);
  });

  it('고른 기술의 위·아래 버튼은 글자 없는 아이콘 버튼이고 순서 번호는 넣지 않는다 (M4-U5 규약 11)', async () => {
    await openEditor(client, 1);

    for (const name of ['PostgreSQL', 'TypeScript', 'NestJS']) {
      for (const label of ['위로 이동', '아래로 이동']) {
        const control = button(`${name} ${label}`);
        expect(control.textContent?.trim(), `${name} ${label}`).toBe('');
        expect(control.querySelector('svg')).not.toBeNull();
      }
    }
    const list = within(techGroup()).getByRole('list', { name: '고른 기술' });
    expect(within(list).queryByText(/^[123]$/)).toBeNull();
  });

  it('위·아래 버튼으로 순서를 바꾸고 양 끝 버튼은 잠긴다. 요청은 없다', async () => {
    await openEditor(client, 1);
    expect(button('PostgreSQL 위로 이동')).toBeDisabled();
    expect(button('TypeScript 아래로 이동')).toBeDisabled();

    fireEvent.click(button('TypeScript 위로 이동'));
    expect(chosenTechs()).toEqual(['PostgreSQL', 'TypeScript', 'NestJS']);
    fireEvent.click(button('PostgreSQL 아래로 이동'));

    expect(chosenTechs()).toEqual(['TypeScript', 'PostgreSQL', 'NestJS']);
    expect(saveCalls(http)).toEqual([]);
  });

  it('옮겨서 끝에 닿아 버튼이 잠기면 반대 방향 버튼에 포커스를 둔다(다른 순서 화면과 같다)', async () => {
    await openEditor(client, 1);
    button('NestJS 위로 이동').focus();

    fireEvent.click(button('NestJS 위로 이동'));

    await waitFor(() => expect(button('NestJS 아래로 이동')).toHaveFocus());
  });

  it('방금 고른 기술이 목록에서 사라져도 이름이 남아 뺄 수 있다', async () => {
    await openEditor(client, 'new');
    pickTech('Docker');
    server.tech = server.tech.filter((tech) => tech.name !== 'Docker');

    await act(async () => {
      await client.invalidateQueries();
    });

    expect(await screen.findByText(TEXT.techDeleted)).toBeInTheDocument();
    expect(chosenTechs()).toEqual(['Docker']);
    fireEvent.click(button('Docker 빼기'));
    expect(chosenTechs()).toEqual([]);
  });

  it('20개를 고르면 나머지 체크박스를 잠그고 안내하며, 하나를 끄면 풀린다', async () => {
    server.tech = [
      techOption(12, 'NestJS'),
      ...Array.from({ length: 21 }, (_, index) => techOption(100 + index, `기술 ${index + 1}`)),
    ];
    await openEditor(client, 'new');
    for (let index = 1; index <= 19; index += 1) pickTech(`기술 ${index}`);
    expect(checkbox('기술 21')).toBeEnabled();
    expect(screen.queryByText(TEXT.techLimit)).toBeNull();

    pickTech('기술 20');

    expect(chosenTechs()).toHaveLength(20);
    expect(screen.getByText(TEXT.techLimit)).toBeInTheDocument();
    expect(checkbox('기술 21')).toBeDisabled();
    expect(checkbox('NestJS')).toBeDisabled();
    expect(checkbox('기술 1')).toBeEnabled();
    pickTech('기술 1');
    expect(checkbox('기술 21')).toBeEnabled();
  });

  it('등록한 기술이 없으면 안내와 기술스택 화면 링크를 보인다', async () => {
    server.tech = [];
    await renderEditor(client, 'new');

    expect(
      await within(techGroup()).findByText(/등록한 프로젝트 기술스택이 없습니다\./),
    ).toBeInTheDocument();
    expect(within(techGroup()).getByRole('link')).toHaveAttribute(
      'href',
      '/admin/tech-stacks/project',
    );
  });

  it('조회 실패는 role="alert"로 알리고, 이미 고른 기술은 남으며 나머지는 저장된다', async () => {
    server.on.tech = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderEditor(client, 1);
    expect(await screen.findByText(TEXT.techFailed)).toHaveAttribute('role', 'alert');
    expect(chosenTechs()).toEqual(['PostgreSQL', 'NestJS', 'TypeScript']);

    type('제목', 'Alpha 고침');
    fireEvent.click(saveButton());

    await waitForCalls(() => saveCalls(http), 1);
    expect(JSON.parse(saveCalls(http)[0]!.body!)).toEqual({ title: 'Alpha 고침' });
    expect(chosenTechs()).toEqual(['PostgreSQL', 'NestJS', 'TypeScript']);
  });

  it('"<이름> 빼기"로 빼면 체크박스도 꺼지고, 뺀 순서를 저장한다', async () => {
    await openEditor(client, 1);

    fireEvent.click(button('NestJS 빼기'));

    expect(chosenTechs()).toEqual(['PostgreSQL', 'TypeScript']);
    openTechPicker();
    expect(checkbox('NestJS')).not.toBeChecked();
    expect(checkbox('PostgreSQL')).toBeChecked();
    fireEvent.click(saveButton());
    await waitForCalls(() => saveCalls(http), 1);
    expect(JSON.parse(saveCalls(http)[0]!.body!)).toEqual({ techStackIds: [13, 11] });
  });

  it('빼면 포커스는 같은 자리의 "빼기", 없으면 마지막 줄의 "빼기", 고른 것이 없으면 "기술 추가" 버튼으로 간다 (M4-U7 규약 11)', async () => {
    await openEditor(client, 1);
    const removeByFocus = (name: string) => {
      button(`${name} 빼기`).focus();
      fireEvent.click(button(`${name} 빼기`));
    };

    removeByFocus('PostgreSQL');
    await waitFor(() => expect(button('NestJS 빼기')).toHaveFocus());
    removeByFocus('TypeScript');
    await waitFor(() => expect(button('NestJS 빼기')).toHaveFocus());
    removeByFocus('NestJS');

    await waitFor(() => expect(techToggle()).toHaveFocus());
    expect(chosenTechs()).toEqual([]);
  });

  it('펴 둔 채로 빼도 고른 것이 없으면 포커스는 첫 체크박스가 아니라 "기술 추가" 버튼이다', async () => {
    await openEditor(client, 1);
    openTechPicker();
    for (const name of ['PostgreSQL', 'NestJS']) fireEvent.click(button(`${name} 빼기`));
    button('TypeScript 빼기').focus();

    fireEvent.click(button('TypeScript 빼기'));

    await waitFor(() => expect(techToggle()).toHaveFocus());
    expect(isTechPickerOpen()).toBe(true);
  });

  it('고른 것이 없고 체크박스 목록도 없어도 포커스는 "기술 추가" 버튼으로 간다', async () => {
    server.items = server.items.map((item) =>
      item.id === 1 ? { ...item, techStacks: item.techStacks.slice(0, 1) } : item,
    );
    server.tech = [];
    await renderEditor(client, 1);
    await screen.findByText(TEXT.techDeleted);

    fireEvent.click(button('PostgreSQL 빼기'));

    await waitFor(() => expect(techToggle()).toHaveFocus());
  });

  it('불러온 목록에 없는 고른 기술에만 "삭제된 기술"을 보인다', async () => {
    server.tech = server.tech.filter((tech) => tech.name !== 'NestJS');
    await renderEditor(client, 1);

    expect(await screen.findByText(TEXT.techDeleted)).toBeInTheDocument();
    expect(screen.getAllByText(TEXT.techDeleted)).toHaveLength(1);
    expect(chosenRow('NestJS')).toHaveTextContent(TEXT.techDeleted);
    expect(chosenTechs()).toEqual(['PostgreSQL', 'NestJS', 'TypeScript']);
  });

  it('목록을 불러오는 중이거나 조회가 실패하면 "삭제된 기술"을 보이지 않는다', async () => {
    const tech = hold(server, 'tech', () => errorResponse(500, 'INTERNAL_ERROR'));
    await renderEditor(client, 1);
    // 상세가 먼저 와서 폼이 그려진 뒤, 기술스택 목록만 아직인 상태다.
    await screen.findByRole('button', { name: 'NestJS 빼기' });
    expect(screen.queryByText(TEXT.techDeleted)).toBeNull();

    await tech.release();

    expect(await screen.findByText(TEXT.techFailed)).toBeInTheDocument();
    expect(screen.queryByText(TEXT.techDeleted)).toBeNull();
  });

  it('조회가 401이면 안내하지 않는다', async () => {
    server.on.tech = () => errorResponse(401, 'UNAUTHORIZED');
    await renderEditor(client, 'new');

    await waitFor(() => expect(location.visits.length).toBeGreaterThan(0));
    expect(screen.queryByText(TEXT.techFailed)).toBeNull();
  });
});

describe('불러온 값 (규약 27)', () => {
  it('연 뒤의 재조회가 다른 값을 줘도 입력(고친 것·고치지 않은 것)은 그대로다', async () => {
    await openEditor(client, 1);
    type('제목', '입력 중');
    await setSource('입력 중인 본문');
    const before = await formSnapshot();
    server.items = server.items.map((item) =>
      item.id === 1
        ? { ...item, title: '서버 새 제목', role: '서버 새 역할', techStacks: [] }
        : item,
    );

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
      await client.invalidateQueries();
    });
    // 재조회 결과가 화면에 그려질 때까지 기다린 뒤에 본다(바로 보면 결과가 아직 안 그려져 늘 통과한다).
    await sleep(30);

    expect(await formSnapshot()).toEqual(before);
    expect(screen.queryByText(TEXT.editorLoading)).toBeNull();
  });

  it('재조회가 실패하거나 404여도 폼과 입력은 그대로다', async () => {
    await openEditor(client, 1);
    type('제목', '입력 중');
    server.on.get = () => errorResponse(404, 'PROJECT_NOT_FOUND');
    const before = detailCalls(1).length;

    await act(async () => {
      await client.invalidateQueries();
    });
    // 재조회 결과가 화면에 그려질 때까지 기다린 뒤에 본다(바로 보면 결과가 아직 안 그려져 늘 통과한다).
    await sleep(30);

    expect(detailCalls(1).length, '재조회가 실제로 갔다').toBeGreaterThan(before);
    expect(field('제목')).toHaveValue('입력 중');
    expect(screen.queryByText(TEXT.missing)).toBeNull();
  });

  it('같은 캐시로 다시 열면 상세를 새로 불러오고, 오기 전에 옛 값을 채우지 않는다', async () => {
    const first = await openEditor(client, 1);
    first.unmount();
    server.items = server.items.map((item) =>
      item.id === 1 ? { ...item, title: '다른 탭에서 고친 제목' } : item,
    );
    const detail = hold(server, 'get');

    await renderEditor(client, 1);

    await waitForCalls(() => detailCalls(1), 2);
    expect(screen.queryByLabelText('제목')).toBeNull();
    expect(screen.getByText(TEXT.editorLoading)).toBeInTheDocument();
    await detail.release();
    await waitFor(() => expect(field('제목')).toHaveValue('다른 탭에서 고친 제목'));
  });
});
