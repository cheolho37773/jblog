// M4-10b 관리자 프로젝트 화면(ProjectManager·ProjectEditor) 컴포넌트 테스트 도구.
// M4-U7: 목록은 표가 아니라 카드 목록(ol "프로젝트 목록"), 공개·Featured는 스위치, 기술 체크박스는 "기술 추가"로 펼친다.
// - 상태를 가진 가짜 프로젝트 API(FakeProjects: 목록·상세·생성·편집·순서·삭제·고를 수 있는 기술스택)와 미디어 API를 한 fetch 모의에 함께 건다.
// - 화면 요소를 찾는 이름·문구는 지시서 M4-10b 동작 규약이 정한 글자 그대로 한곳에 모았다.
// - 요청을 붙잡을 때는 시간 지연이 아니라 deferred()의 문을 테스트가 연다.
// vi.mock(next/navigation·MarkdownSourceInput 등)은 각 spec 파일에 둔다(호이스팅은 파일 단위).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { expect } from 'vitest';
import type { components } from '../../src/generated/api-types';
import {
  emptyResponse,
  errorResponse,
  jsonResponse,
  type HttpMock,
  type RecordedCall,
} from './browser-mocks';
import { FakeMediaApi, MEDIA_PATH, sourceInput } from './post-editor-harness';

type Schemas = components['schemas'];
export type Project = Schemas['AdminProjectDto'];
export type ProjectListItem = Schemas['AdminProjectListItemDto'];
export type TechOption = Schemas['AdminTechStackDto'];

export const LIST_PATH = '/api/admin/projects';
export const ORDER_PATH = '/api/admin/projects/order';
export const TECH_PATH = '/api/admin/tech-stacks';
export const LIST_KEY = ['admin', 'projects'];
export const projectPath = (id: number) => `${LIST_PATH}/${id}`;
const ORIGIN = 'http://localhost:3000';

export const TEXT = {
  guide: '공개한 프로젝트가 Projects 페이지에 이 순서대로 보입니다.',
  loading: '프로젝트 목록을 불러오고 있습니다…',
  loadFailed: '프로젝트 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '프로젝트가 없습니다.',
  noThumbnail: '썸네일 없음',
  orderOutdated: '그사이 프로젝트 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  orderFailed: '순서를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  deleteTitle: '프로젝트를 삭제할까요?',
  deleted: '프로젝트를 삭제했습니다.',
  gone: '이미 삭제된 프로젝트입니다.',
  deleteFailed: '프로젝트를 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  // 편집 화면
  missing: '프로젝트를 찾을 수 없습니다.',
  editorLoading: '프로젝트를 불러오고 있습니다…',
  editorLoadFailed: '프로젝트를 불러오지 못했습니다. 새로고침해 주세요.',
  saving: '저장 중…',
  unsaved: '저장되지 않은 변경이 있습니다',
  unchanged: '바뀐 내용이 없습니다.',
  created: '프로젝트를 추가했습니다.',
  saved: '프로젝트를 저장했습니다.',
  badRequest: '입력한 내용을 확인해 주세요.',
  goneOnSave: '이미 삭제된 프로젝트입니다. 필요한 내용을 복사해 두세요.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  slugTaken: '다른 프로젝트가 쓰는 주소입니다.',
  uploadPending: '이미지 업로드가 끝나면 저장할 수 있습니다.',
  slugTitle: '주소를 바꿀까요?',
  slugDescription: '이전 주소는 더 이상 열리지 않습니다.',
  leaveTitle: '저장하지 않고 나갈까요?',
  leaveDescription: '저장하지 않은 변경이 사라집니다.',
  slugHelpEdit: '/projects/ 뒤에 붙습니다.',
  slugHelpNew: '/projects/ 뒤에 붙습니다. 비우면 제목으로 만듭니다.',
  thumbnailEmpty: '공개하려면 썸네일이 필요합니다.',
  featuredHelp: 'Home의 대표 프로젝트에 앞에서부터 4개까지 보입니다.',
  endedOnHelp: '비우면 진행 중으로 보입니다. 시작일도 비우면 기간을 보이지 않습니다.',
  techHelp: '카드에는 앞 3개만 보입니다.',
  techLimit: '20개까지 고를 수 있습니다.',
  techEmpty: '등록한 프로젝트 기술스택이 없습니다.',
  techFailed: '기술스택을 불러오지 못했습니다.',
  techDeleted: '삭제된 기술',
  // 입력 검사
  title: '제목은 1~200자로 입력해 주세요.',
  summary: '한 줄 요약은 1~60자로 입력해 주세요.',
  contentMd: '본문은 200,000자 이하로 입력해 주세요.',
  slug: '주소는 영문 소문자, 숫자, -로 100자까지 입력해 주세요.',
  media: 'http(s) 주소나 업로드한 파일 주소를 입력해 주세요.',
  thumbnailRequired: '공개하려면 썸네일을 넣어 주세요.',
  date: '날짜를 확인해 주세요.',
  endedOnBefore: '종료일은 시작일보다 빠를 수 없습니다.',
  role: '역할은 100자 이하로 입력해 주세요.',
  link: 'http:// 또는 https://로 시작하는 주소를 입력해 주세요.',
} as const;

// ───────────────────────── 데이터 ─────────────────────────

export const THUMBNAIL_URL = '/uploads/2026/12/alpha.png';

export const techOption = (id: number, name: string): TechOption => ({
  id,
  name,
  slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  iconKey: 'docker',
  category: null,
  scope: 'PROJECT',
  showOnHome: false,
  sortOrder: id,
  projectCount: 0,
});

/** 서버 순서는 id 순서와 다르다(id 순으로 다시 정렬하는 구현을 잡는다). */
export const techSeed = (): TechOption[] => [
  techOption(12, 'NestJS'),
  techOption(11, 'TypeScript'),
  techOption(14, 'Docker'),
  techOption(13, 'PostgreSQL'),
];

const linkOf = ({ id, name, slug, iconKey }: TechOption) => ({ id, name, slug, iconKey });

export const makeProject = (id: number, title: string, extra: Partial<Project> = {}): Project => ({
  id,
  slug: `project-${id}`,
  title,
  summary: `${title} 요약`,
  thumbnailUrl: null,
  isPublished: false,
  isFeatured: false,
  sortOrder: id - 1,
  updatedAt: '2026-11-30T16:30:00.000Z',
  contentMd: null,
  role: null,
  startedOn: null,
  endedOn: null,
  githubUrl: null,
  demoUrl: null,
  techStacks: [],
  ...extra,
});

/** 1 Alpha(공개·Featured·썸네일, 모든 필드) · 2 Beta(비공개, 빈 필드) · 3 Gamma(공개·썸네일) · 4 Delta(비공개·Featured). */
export const seed = (): Project[] => {
  const tech = techSeed();
  return [
    makeProject(1, 'Alpha', {
      slug: 'alpha',
      thumbnailUrl: THUMBNAIL_URL,
      isPublished: true,
      isFeatured: true,
      contentMd: '## 저장된 본문',
      role: 'Backend',
      startedOn: '2025-03-01',
      endedOn: '2025-07-31',
      githubUrl: 'https://git.example.com/alpha',
      demoUrl: 'https://demo.example.com/alpha',
      // 고른 순서: PostgreSQL(13) → NestJS(12) → TypeScript(11)
      techStacks: [linkOf(tech[3]!), linkOf(tech[0]!), linkOf(tech[1]!)],
    }),
    makeProject(2, 'Beta'),
    makeProject(3, 'Gamma', { isPublished: true, thumbnailUrl: '/uploads/2026/12/gamma.png' }),
    makeProject(4, 'Delta', { isFeatured: true }),
  ];
};
export const ROW_NAMES = ['Alpha', 'Beta', 'Gamma', 'Delta'];

export function listItemOf(project: Project): ProjectListItem {
  const { id, slug, title, summary, thumbnailUrl, isPublished, isFeatured, sortOrder, updatedAt } =
    project;
  return {
    id,
    slug,
    title,
    summary,
    thumbnailUrl,
    isPublished,
    isFeatured,
    sortOrder,
    updatedAt,
  };
}

// ───────────────────────── 가짜 프로젝트 API ─────────────────────────

type Reply = (call: RecordedCall) => Response | Promise<Response>;
type Operation = 'list' | 'get' | 'create' | 'update' | 'order' | 'remove' | 'tech';

export const bodyOf = (call: RecordedCall) =>
  JSON.parse(call.body ?? '{}') as Record<string, unknown>;

export const conflict = (code: string, extra: Record<string, unknown> = {}): Response =>
  jsonResponse(409, {
    statusCode: 409,
    code,
    message: code,
    path: '/',
    timestamp: new Date(0).toISOString(),
    ...extra,
  });

/** 서버가 저장할 때마다 바꾸는 수정일. */
const SAVED_AT = '2026-12-05T03:00:00.000Z';

export class FakeProjects {
  items: Project[];
  tech: TechOption[] = techSeed();
  /** 동작별로 응답을 바꾼다. 없으면 상태를 바꾸고 정상 응답을 준다. */
  on: Partial<Record<Operation, Reply>> = {};

  constructor(items: Project[] = seed()) {
    this.items = items;
  }

  handle(call: RecordedCall): Response | Promise<Response> {
    const { pathname } = new URL(call.path, ORIGIN);
    const operation = this.operationOf(call.method, pathname);
    if (!operation) return errorResponse(500, 'UNPLANNED');
    return (this.on[operation] ?? this.normalReply(operation))(call);
  }

  /** on에 준 응답 안에서 원래 동작을 이어 할 때 쓴다(예: 붙잡았다가 정상 응답). */
  normalReply(operation: Operation): Reply {
    const replies: Record<Operation, Reply> = {
      list: () => jsonResponse(200, this.items.map(listItemOf)),
      get: (call) => this.withProject(call, (project) => jsonResponse(200, project)),
      create: (call) => this.create(bodyOf(call)),
      update: (call) => this.withProject(call, (project) => this.update(project, bodyOf(call))),
      order: (call) => this.reorder(bodyOf(call).ids as number[]),
      remove: (call) => this.withProject(call, (project) => this.remove(project)),
      tech: () => jsonResponse(200, this.tech),
    };
    return replies[operation];
  }

  private operationOf(method: string, pathname: string): Operation | undefined {
    if (pathname === TECH_PATH) return method === 'GET' ? 'tech' : undefined;
    if (pathname === LIST_PATH) return ({ GET: 'list', POST: 'create' } as const)[method];
    if (pathname === ORDER_PATH) return method === 'PATCH' ? 'order' : undefined;
    if (!/^\/api\/admin\/projects\/\d+$/.test(pathname)) return undefined;
    return ({ GET: 'get', PATCH: 'update', DELETE: 'remove' } as const)[method];
  }

  private withProject(call: RecordedCall, work: (project: Project) => Response): Response {
    const id = Number(call.path.split('/').at(-1));
    const project = this.items.find((item) => item.id === id);
    return project ? work(project) : errorResponse(404, 'PROJECT_NOT_FOUND');
  }

  private applied(project: Project, body: Record<string, unknown>): Project {
    const { techStackIds, ...fields } = body as { techStackIds?: number[] };
    return {
      ...project,
      ...fields,
      ...(techStackIds && {
        techStacks: techStackIds.map((id) => linkOf(this.tech.find((item) => item.id === id)!)),
      }),
      updatedAt: SAVED_AT,
    };
  }

  private create(body: Record<string, unknown>): Response {
    const id = Math.max(0, ...this.items.map((item) => item.id)) + 1;
    const base = makeProject(id, '', { slug: `made-by-server-${id}`, summary: '' });
    const created = { ...this.applied(base, body), sortOrder: this.items.length };
    this.items = [...this.items, created];
    return jsonResponse(201, created);
  }

  private update(project: Project, body: Record<string, unknown>): Response {
    const updated = this.applied(project, body);
    this.items = this.items.map((item) => (item.id === project.id ? updated : item));
    return jsonResponse(200, updated);
  }

  private reorder(ids: number[]): Response {
    this.items = ids.map((id, index) => ({
      ...this.items.find((item) => item.id === id)!,
      sortOrder: index,
    }));
    return jsonResponse(200, this.items.map(listItemOf));
  }

  private remove(project: Project): Response {
    this.items = this.items.filter((item) => item.id !== project.id);
    return emptyResponse(204);
  }
}

export function installProjectApis(
  http: HttpMock,
  server: FakeProjects,
  media: FakeMediaApi = new FakeMediaApi(),
): void {
  http.respondWith((call) =>
    call.path.split('?')[0] === MEDIA_PATH ? media.handle(call) : server.handle(call),
  );
}

/** 테스트가 여는 문. release()를 부르기 전까지 gate를 기다리는 응답은 오지 않는다. */
export function deferred() {
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => (open = resolve));
  return { gate, release: () => act(async () => open()) };
}

/** 그 동작의 응답을 붙잡는다. 서버는 풀렸을 때 정상 처리한다(reply를 주면 그 응답). */
export function hold(server: FakeProjects, operation: Operation, reply?: Reply) {
  const { gate, release } = deferred();
  server.on[operation] = async (call) => {
    await gate;
    return (reply ?? server.normalReply(operation))(call);
  };
  return {
    release: async () => {
      delete server.on[operation];
      await release();
    },
  };
}

export const sleep = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

export const newClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

// ───────────────────────── 렌더 ─────────────────────────

async function renderWith(client: QueryClient, element: React.ReactElement) {
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  });
  return view;
}

export async function renderManager(client: QueryClient) {
  const path = '../../src/features/admin-projects/components/ProjectManager';
  const loaded = (await import(/* @vite-ignore */ path)) as { ProjectManager: ComponentType };
  return renderWith(client, <loaded.ProjectManager />);
}

/** 목록이 그려진 상태로 연다(처음 상태에 Alpha가 있어야 한다). */
export async function openManager(client: QueryClient) {
  const view = await renderManager(client);
  await screen.findByRole('link', { name: 'Alpha' });
  return view;
}

export async function renderEditor(client: QueryClient, projectId: number | 'new') {
  const path = '../../src/features/admin-projects/components/ProjectEditor';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    ProjectEditor: ComponentType<{ projectId: number | 'new' }>;
  };
  return renderWith(client, <loaded.ProjectEditor projectId={projectId} />);
}

/**
 * 편집 화면을 열고 폼과 기술스택 목록이 그려질 때까지 기다린다. 끝났을 때 "기술 추가"는 접힌 처음 상태다.
 * 목록이 무엇이든 체크박스가 하나 이상 나타나면 그려진 것이다. 접힌 동안 체크박스가 없으므로 한 번 펴서 확인하고 다시 접는다.
 */
export async function openEditor(client: QueryClient, projectId: number | 'new') {
  const view = await renderEditor(client, projectId);
  await sourceInput();
  fireEvent.click(techToggle());
  await screen.findAllByRole('checkbox');
  fireEvent.click(techToggle());
  return view;
}

// ───────────────────────── 목록 요소 (M4-U7: 카드 목록) ─────────────────────────

export const projectList = () => screen.getByRole('list', { name: '프로젝트 목록' });
export const queryProjectList = () => screen.queryByRole('list', { name: '프로젝트 목록' });
const cardItems = () => within(projectList()).getAllByRole('listitem');
/** 카드마다 제목(h2 안의 링크 글자). 서버 순서 그대로다. */
export const rowNames = () =>
  cardItems().map((item) => within(item).getByRole('heading', { level: 2 }).textContent?.trim());
/** 그 제목의 카드(li). */
export const cardOf = (name: string) => {
  const index = rowNames().indexOf(name);
  if (index < 0) throw new Error(`카드 목록에 "${name}"이 없다: ${rowNames().join(' | ')}`);
  return cardItems()[index]!;
};

// ───────────────────────── 편집 화면 요소 ─────────────────────────

export type TextFieldName =
  | '제목'
  | '한 줄 요약'
  | '주소'
  | '썸네일 URL'
  | '시작일'
  | '종료일'
  | '역할'
  | 'GitHub 주소'
  | '데모 주소';

/** 라벨 글자가 정확히 같은 입력("주소"는 "GitHub 주소"와 구분된다). */
export const field = (name: TextFieldName) => screen.getByLabelText(name) as HTMLInputElement;
/** 기술스택 체크박스(펼친 "기술 추가" 자리에만 있다). */
export const checkbox = (name: string) =>
  screen.getByRole('checkbox', { name }) as HTMLInputElement;
/** "공개"·"Featured" 스위치. */
export const switchOf = (name: '공개' | 'Featured') =>
  screen.getByRole('switch', { name }) as HTMLButtonElement;
export const isOn = (element: HTMLElement) => element.getAttribute('aria-checked') === 'true';
export const toggle = (name: '공개' | 'Featured') => fireEvent.click(switchOf(name));
export const saveButton = () => button('저장');
export const save = () => fireEvent.click(saveButton());
export const type = (name: TextFieldName, value: string) => typeInto(field(name), value);

/** 새 프로젝트를 저장할 수 있는 최소 값을 채운다. */
export function fillRequired(values: { title?: string; summary?: string } = {}) {
  type('제목', values.title ?? '새 프로젝트 제목');
  type('한 줄 요약', values.summary ?? '새 요약');
}

export const techGroup = () => screen.getByRole('group', { name: '기술스택' });
/** "기술 추가" 버튼(펼침 상태는 aria-expanded). */
export const techToggle = () =>
  within(techGroup()).getByRole('button', { name: '기술 추가' }) as HTMLButtonElement;
export const isTechPickerOpen = () => techToggle().getAttribute('aria-expanded') === 'true';
/** 접혀 있으면 "기술 추가"를 눌러 체크박스 목록을 편다(이미 펴져 있으면 그대로). */
export function openTechPicker() {
  if (!isTechPickerOpen()) fireEvent.click(techToggle());
  expect(isTechPickerOpen()).toBe(true);
}
/** 체크박스를 눌러 기술을 고르거나 뺀다(접혀 있으면 먼저 편다). */
export function pickTech(name: string) {
  openTechPicker();
  fireEvent.click(checkbox(name));
}

/** 편집 화면 맨 위 작업 줄(링크·h1·상태·저장 안내·저장 버튼). */
export const workRow = () => screen.getByRole('group', { name: '프로젝트 작업' });
/** 오른쪽 열(공개 설정·썸네일·기간과 링크·기술스택 카드). */
export const sidePanel = () => screen.getByRole('complementary', { name: '프로젝트 설정' });
/** 카드 제목(h2)으로 그 카드 전체(AdminCard의 테두리 클래스)를 찾는다. */
export function panelCard(title: string): HTMLElement {
  const found = screen
    .getByRole('heading', { level: 2, name: title })
    .closest<HTMLElement>('.border-admin-line');
  if (!found) throw new Error(`"${title}" 카드를 찾지 못했다`);
  return found;
}
const STATE_TEXTS = ['공개', '비공개'];
/** 작업 줄의 상태 표시 글자. 같은 글자의 버튼·링크·저장 안내는 뺀다. */
export function workRowStates(): string[] {
  const ownText = (element: Element) =>
    [...element.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .trim();
  return [...workRow().querySelectorAll('*')]
    .filter((element) => !element.closest('button, a, [aria-live], h1'))
    .map(ownText)
    .filter((text) => STATE_TEXTS.includes(text));
}
/** "고른 기술" 목록의 이름을 순서대로. 목록이 없으면 빈 배열이다. */
export function chosenTechs(): string[] {
  const list = within(techGroup()).queryByRole('list', { name: '고른 기술' });
  if (!list) return [];
  return within(list)
    .queryAllByRole('button', { name: / 위로 이동$/ })
    .map((element) => element.getAttribute('aria-label')!.replace(/ 위로 이동$/, ''));
}

/** "고른 기술"에서 그 이름의 줄("<이름> 빼기" 버튼이 든 li). */
export const chosenRow = (name: string) => button(`${name} 빼기`).closest('li')!;

/** 지금 화면의 입력 값을 모두 읽는다(실패 뒤 입력 유지 비교용). */
export async function formSnapshot() {
  return {
    title: field('제목').value,
    summary: field('한 줄 요약').value,
    contentMd: (await sourceInput()).value,
    isPublished: isOn(switchOf('공개')),
    isFeatured: isOn(switchOf('Featured')),
    slug: field('주소').value,
    thumbnailUrl: field('썸네일 URL').value,
    startedOn: field('시작일').value,
    endedOn: field('종료일').value,
    role: field('역할').value,
    githubUrl: field('GitHub 주소').value,
    demoUrl: field('데모 주소').value,
    techs: chosenTechs(),
  };
}

/** Cmd/Ctrl+키. 돌려주는 값이 true면 브라우저 기본 동작이 막혔다. */
export const pressShortcut = (key: string, target: Element = document.body) =>
  !fireEvent.keyDown(target, { key, ctrlKey: true });

// ───────────────────────── 공용 요소 ─────────────────────────

export const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
export const typeInto = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
export const normalized = (element: HTMLElement) =>
  element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
export const politeText = () =>
  [...document.querySelectorAll('[aria-live="polite"]')]
    .map((element) => element.textContent ?? '')
    .join(' | ');
export const alertTexts = () =>
  screen.queryAllByRole('alert').map((element) => normalized(element));

export const dialogOf = (title: string) => screen.queryByRole('dialog', { name: title });
export async function answerIn(title: string, answer: '확인' | '취소') {
  const dialog = await screen.findByRole('dialog', { name: title });
  fireEvent.click(within(dialog).getByRole('button', { name: answer }));
}
export const confirmIn = (title: string) => answerIn(title, '확인');

/** 입력의 aria-describedby가 가리키는 요소들의 글자. */
export const describedBy = (element: HTMLElement): string[] =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? '');

/** 필드에 오류가 이어져 있는지: aria-invalid + aria-describedby가 가리키는 글자. */
export function expectFieldError(name: TextFieldName, message: string) {
  expect(field(name), name).toHaveAttribute('aria-invalid', 'true');
  expect(describedBy(field(name)), name).toContain(message);
}
export function expectNoFieldError(name: TextFieldName) {
  expect(field(name), name).not.toHaveAttribute('aria-invalid', 'true');
}

// ───────────────────────── 요청 ─────────────────────────

export const callsTo = (http: HttpMock, method: string, path: string) => http.callsTo(path, method);
export const listCalls = (http: HttpMock) => http.callsTo(LIST_PATH, 'GET');
export const createCalls = (http: HttpMock) => http.callsTo(LIST_PATH, 'POST');
export const orderCalls = (http: HttpMock) => http.callsTo(ORDER_PATH, 'PATCH');
export const techCalls = (http: HttpMock) => http.callsTo(TECH_PATH, 'GET');
export const updateCalls = (http: HttpMock) =>
  http.calls.filter((call) => call.method === 'PATCH' && call.path !== ORDER_PATH);
export const deleteCalls = (http: HttpMock) =>
  http.calls.filter((call) => call.method === 'DELETE');
/** 저장 요청(생성·편집)만. */
export const saveCalls = (http: HttpMock) => [...createCalls(http), ...updateCalls(http)];

export const waitForCalls = (get: () => unknown[], count: number) =>
  waitFor(() => expect(get()).toHaveLength(count));
