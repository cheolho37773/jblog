import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  emptyResponse,
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  pendingForever,
  polyfillDialog,
  type LocationMock,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import { politeText } from '../../../../test/admin/post-editor-harness';

/**
 * M4-08a ① 선작성: 관리자 기술스택 화면 TechStackManager (지시서 동작 규약 4~17, 필수 검증 성공·거부).
 * M4-09c: 이 파일은 About 화면(scope="ABOUT")의 규약이다(규약 9·11). 프로젝트 화면(규약 10)은 TechStackManager.project.spec.tsx,
 * 두 화면의 독립(규약 8)은 TechStackManager.scopes.spec.tsx에서 본다. About에는 "프로젝트 수" 열과 삭제 확인의 프로젝트 문구가 없다.
 * - 표(순서·로고·이름·slug·Home 노출·작업), 순서 위·아래, Home 노출 스위치, 생성·편집 창(로고 검색), 삭제 확인창.
 * - 요청: GET·POST /api/admin/tech-stacks, PATCH /api/admin/tech-stacks/{id}·/order, DELETE /api/admin/tech-stacks/{id}.
 * - 로고 검색·조회는 서버 액션이라 모듈 전체를 모의한다(searchTechIconsAction·lookupTechIconsAction). 화면은 결과만 그린다.
 * - 순서 409 본문은 categories가 아니라 items다.
 * 클릭·입력은 fireEvent로 하고(카테고리 화면 테스트와 같은 방식), 포커스·Enter는 user-event로 본다.
 * 네이티브 <dialog>는 polyfillDialog로 열림 속성만 흉내 낸다. 가짜 서버(FakeTechStacks)는 테스트마다 새로 만든다.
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
  usePathname: () => '/admin/tech-stacks/about',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

vi.mock('server-only', () => ({}));

type TechIconOption = { key: string; title: string; path: string };
type TechIconResult =
  { ok: true; icons: TechIconOption[] } | { ok: false; reason: 'unauthorized' | 'invalid' };

const actions = vi.hoisted(() => ({
  search: vi.fn<(query: string) => Promise<unknown>>(),
  lookup: vi.fn<(keys: string[]) => Promise<unknown>>(),
}));
vi.mock('@/lib/tech-icons/tech-icon-actions', () => ({
  searchTechIconsAction: (query: string) => actions.search(query),
  lookupTechIconsAction: (keys: string[]) => actions.lookup(keys),
}));

const LIST_PATH = '/api/admin/tech-stacks';
const ORDER_PATH = '/api/admin/tech-stacks/order';
const ORIGIN = 'http://localhost:3000';
const DEBOUNCE_MS = 300;

const TEXT = {
  loading: '기술스택 목록을 불러오고 있습니다…',
  loadFailed: '기술스택 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '기술스택이 없습니다.',
  orderOutdated: '그사이 기술스택 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  orderFailed: '순서를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  shown: 'Home에 보이도록 바꿨습니다.',
  hidden: 'Home에서 숨겼습니다.',
  homeFailed: 'Home 노출을 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  created: '기술을 추가했습니다.',
  saved: '기술을 저장했습니다.',
  deleted: '기술을 삭제했습니다.',
  nameInvalid: '이름은 1~50자로 입력해 주세요.',
  slugInvalid: 'slug는 영문 소문자·숫자·하이픈(-)으로 100자까지 입력해 주세요.',
  slugRequired: 'slug를 입력해 주세요.',
  iconInvalid:
    '아이콘 키는 영문 소문자·숫자로 100자까지 입력해 주세요. 아래에서 로고를 골라도 됩니다.',
  nameTaken: '같은 이름의 기술이 있습니다.',
  slugTaken: '이미 쓰는 slug입니다.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  gone: '이미 삭제된 기술입니다.',
  deleteFailed: '기술을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  deleteTitle: '기술을 삭제할까요?',
  slugHint: '비우면 이름으로 만듭니다',
  menuNotice: 'Home의 기술 로고 섹션은 메뉴 설정에서 켜야 보입니다.',
  noLogo: '로고 없음',
  noMatch: '맞는 로고가 없습니다. 이대로 저장하면 공개 화면에는 이름이 글자로 보입니다.',
  searchUnauthorized: '로그인이 만료되어 로고를 찾지 못했습니다. 새로고침해 다시 로그인해 주세요.',
  searchFailed: '로고를 찾지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const;

type TechStack = {
  id: number;
  name: string;
  slug: string;
  iconKey: string;
  category: string | null;
  showOnHome: boolean;
  sortOrder: number;
  projectCount: number;
};

const make = (
  id: number,
  [name, slug, iconKey]: [string, string, string],
  extra: Partial<TechStack> = {},
): TechStack => ({
  id,
  name,
  slug,
  iconKey,
  category: null,
  showOnHome: true,
  sortOrder: id - 1,
  projectCount: 0,
  ...extra,
});

/** TypeScript(프로젝트 3) · React · Java(로고 없음, Home 숨김, 프로젝트 1) · Node.js · Docker. */
const seed = (): TechStack[] => [
  make(1, ['TypeScript', 'typescript', 'typescript'], { projectCount: 3 }),
  make(2, ['React', 'react', 'react']),
  make(3, ['Java', 'java', 'java'], { showOnHome: false, projectCount: 1 }),
  make(4, ['Node.js', 'nodejs', 'nodedotjs']),
  make(5, ['Docker', 'docker', 'docker']),
];

const CATALOG: TechIconOption[] = [
  { key: 'typescript', title: 'TypeScript', path: 'M1 1h22v22H1z' },
  { key: 'react', title: 'React', path: 'M2 2h20v20H2z' },
  { key: 'nodedotjs', title: 'Node.js', path: 'M3 3h18v18H3z' },
  { key: 'docker', title: 'Docker', path: 'M4 4h16v16H4z' },
  { key: 'reactrouter', title: 'React Router', path: 'M5 5h14v14H5z' },
];
const MANY: TechIconOption[] = Array.from({ length: 12 }, (_, index) => ({
  key: `many${index + 1}`,
  title: `여럿 ${index + 1}`,
  path: `M${index} 0h1v1z`,
}));

const ok = (icons: TechIconOption[]): TechIconResult => ({ ok: true, icons });

function defaultSearch(query: string): Promise<TechIconResult> {
  const lowered = query.trim().toLowerCase();
  if (lowered === 'many') return Promise.resolve(ok(MANY));
  return Promise.resolve(
    ok(
      CATALOG.filter(
        (icon) => icon.key.includes(lowered) || icon.title.toLowerCase().includes(lowered),
      ),
    ),
  );
}

function defaultLookup(keys: string[]): Promise<TechIconResult> {
  return Promise.resolve(
    ok(keys.flatMap((key) => CATALOG.filter((icon) => icon.key === key)).slice(0)),
  );
}

// ───────────────────────── 가짜 기술스택 API ─────────────────────────

type Reply = (call: RecordedCall) => Response | Promise<Response>;

const bodyOf = (call: RecordedCall) => JSON.parse(call.body ?? '{}') as Record<string, unknown>;

const conflict = (code: string, extra: Record<string, unknown> = {}): Response =>
  jsonResponse(409, {
    statusCode: 409,
    code,
    message: code,
    path: '/',
    timestamp: new Date(0).toISOString(),
    ...extra,
  });

class FakeTechStacks {
  items: TechStack[];
  onList: Reply | undefined;
  onCreate: Reply | undefined;
  onUpdate: Reply | undefined;
  onOrder: Reply | undefined;
  onDelete: Reply | undefined;

  constructor(items: TechStack[]) {
    this.items = items;
  }

  handle(call: RecordedCall): Response | Promise<Response> {
    const { pathname } = new URL(call.path, ORIGIN);
    if (pathname === LIST_PATH) return this.handleCollection(call);
    if (pathname === ORDER_PATH && call.method === 'PATCH') {
      return this.onOrder ? this.onOrder(call) : this.reorder(call);
    }
    const id = Number(/^\/api\/admin\/tech-stacks\/(\d+)$/.exec(pathname)?.[1]);
    return id ? this.handleItem(id, call) : errorResponse(500, 'UNPLANNED');
  }

  private handleCollection(call: RecordedCall): Response | Promise<Response> {
    if (call.method === 'GET') {
      return this.onList ? this.onList(call) : jsonResponse(200, this.items);
    }
    if (call.method === 'POST') return this.onCreate ? this.onCreate(call) : this.create(call);
    return errorResponse(500, 'UNPLANNED');
  }

  private handleItem(id: number, call: RecordedCall): Response | Promise<Response> {
    if (call.method === 'PATCH') {
      return this.onUpdate ? this.onUpdate(call) : this.update(id, call);
    }
    if (call.method === 'DELETE') return this.onDelete ? this.onDelete(call) : this.remove(id);
    return errorResponse(500, 'UNPLANNED');
  }

  private create(call: RecordedCall): Response {
    const body = bodyOf(call);
    const created = make(
      Math.max(0, ...this.items.map((item) => item.id)) + 1,
      [
        String(body.name),
        String(body.slug ?? `auto-${this.items.length + 1}`),
        String(body.iconKey),
      ],
      { showOnHome: body.showOnHome !== false, sortOrder: this.items.length },
    );
    this.items = [...this.items, created];
    return jsonResponse(201, created);
  }

  private update(id: number, call: RecordedCall): Response {
    const patch = bodyOf(call);
    this.items = this.items.map((item) => (item.id === id ? { ...item, ...patch } : item));
    return jsonResponse(
      200,
      this.items.find((item) => item.id === id),
    );
  }

  private reorder(call: RecordedCall): Response {
    const ids = bodyOf(call).ids as number[];
    this.items = ids.map((id, index) => ({
      ...this.items.find((item) => item.id === id)!,
      sortOrder: index,
    }));
    return jsonResponse(200, this.items);
  }

  private remove(id: number): Response {
    this.items = this.items.filter((item) => item.id !== id);
    return emptyResponse(204);
  }
}

function deferred() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { gate, release };
}

const sleep = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

// ───────────────────────── 렌더 도구 ─────────────────────────

let fake: FakeTechStacks;
let client: QueryClient;
let location: LocationMock;

async function loadManager(): Promise<ComponentType<{ scope: 'ABOUT' | 'PROJECT' }>> {
  const path = './TechStackManager';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    TechStackManager: ComponentType<{ scope: 'ABOUT' | 'PROJECT' }>;
  };
  return loaded.TechStackManager;
}

async function renderManager() {
  const TechStackManager = await loadManager();
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <TechStackManager scope="ABOUT" />
      </QueryClientProvider>,
    );
  });
}

/** 목록이 그려진 상태로 연다. */
async function openManager() {
  await renderManager();
  await screen.findByText('TypeScript');
}

const callsOf = (method: string, matcher: (path: string) => boolean) =>
  http.calls.filter((call) => call.method === method && matcher(call.path));
const listCalls = () => callsOf('GET', (path) => path.split('?')[0] === LIST_PATH);
const createCalls = () => callsOf('POST', (path) => path.split('?')[0] === LIST_PATH);
const orderCalls = () => callsOf('PATCH', (path) => path === ORDER_PATH);
const updateCalls = () =>
  callsOf('PATCH', (path) => /^\/api\/admin\/tech-stacks\/\d+$/.test(path.split('?')[0]!));
const deleteCalls = () => http.calls.filter((call) => call.method === 'DELETE');

const table = () => screen.getByRole('table');
const rowOf = (name: string) => within(table()).getByText(name).closest('tr') as HTMLElement;
const cellsOf = (name: string) => within(rowOf(name)).getAllByRole('cell');
const rowNames = () =>
  within(table())
    .getAllByRole('row')
    .slice(1)
    // 칸 번호·칸 글자에 기대지 않고 "<이름> 편집" 버튼의 이름에서 읽는다(M4-U5: 기술 칸이 로고 상자+이름+slug가 된다).
    .map((row) =>
      row
        .querySelector('button[aria-label$=" 편집"]')
        ?.getAttribute('aria-label')
        ?.replace(/ 편집$/, ''),
    );
const button = (name: string) => screen.getByRole('button', { name });
const isDisabled = (element: HTMLElement) => (element as HTMLButtonElement).disabled;
const normalized = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const redirectedToLogin = () => location.visits.some((visit) => visit.startsWith('/admin/login'));

const typeInto = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });

async function openFormDialog(openerName: string, title: string) {
  fireEvent.click(button(openerName));
  return screen.findByRole('dialog', { name: title });
}

const nameField = (dialog: HTMLElement) => within(dialog).getByRole('textbox', { name: '이름' });
const slugField = (dialog: HTMLElement) => within(dialog).getByRole('textbox', { name: 'slug' });
const iconField = (dialog: HTMLElement) => within(dialog).getByLabelText('아이콘 키');
const homeBox = (dialog: HTMLElement) =>
  within(dialog).getByRole('checkbox', { name: 'Home 노출' });
const save = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole('button', { name: '저장' }));
const resultsGroup = (dialog: HTMLElement) =>
  within(dialog).queryByRole('group', { name: '로고 검색 결과' });

async function openCreate() {
  return openFormDialog('새 기술', '새 기술');
}
async function openEdit(name: string) {
  return openFormDialog(`${name} 편집`, '기술 편집');
}

async function confirmIn(title: string) {
  const dialog = await screen.findByRole('dialog', { name: title });
  fireEvent.click(within(dialog).getByRole('button', { name: '확인' }));
}

/** 새 기술 창에 필수 값(이름·아이콘 키)을 채운다. */
async function fillCreate(dialog: HTMLElement, values: { name?: string; iconKey?: string } = {}) {
  typeInto(nameField(dialog), values.name ?? '새 기술 이름');
  typeInto(iconField(dialog), values.iconKey ?? 'newicon');
}

function seedUnrelatedQueries() {
  client.setQueryData(['admin', 'posts', 'list', 1], { items: [] });
  client.setQueryData(['admin', 'categories'], []);
}
const isInvalidated = (key: unknown[]) => client.getQueryState(key)?.isInvalidated === true;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/tech-stacks/about');
  fake = new FakeTechStacks(seed());
  http.respondWith((call) => fake.handle(call));
  actions.search.mockReset().mockImplementation(defaultSearch);
  actions.lookup.mockReset().mockImplementation(defaultLookup);
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  location.restore();
  client.clear();
});

// ───────────────────────── 구조·표 (규약 4·5) ─────────────────────────

describe('제목·표 구조 (규약 4)', () => {
  it('h1 "About 기술스택"과 버튼 "새 기술"이 있다', async () => {
    await openManager();

    expect(screen.getByRole('heading', { level: 1, name: 'About 기술스택' })).toBeInTheDocument();
    expect(button('새 기술')).toBeInTheDocument();
  });

  it('GET /api/admin/tech-stacks?scope=ABOUT을 쿠키와 함께 한 번 부르고 scope 말고는 쿼리를 붙이지 않는다 (M4-09c 규약 8)', async () => {
    await openManager();

    expect(listCalls()).toHaveLength(1);
    expect(listCalls()[0]!.path).toBe(`${LIST_PATH}?scope=ABOUT`);
    expect(listCalls()[0]!.credentials).toBe('include');
  });

  it('열 머리는 순서·기술·Home 노출·작업이다(로고·slug 열과 "프로젝트 수" 열이 없다) (M4-U5 규약 2)', async () => {
    await openManager();

    const heads = within(table())
      .getAllByRole('columnheader')
      .map((head) => head.textContent?.trim());
    expect(heads).toEqual(['순서', '기술', 'Home 노출', '작업']);
  });

  it('서버 순서 그대로 전체를 한 번에 보인다', async () => {
    await openManager();

    expect(rowNames()).toEqual(['TypeScript', 'React', 'Java', 'Node.js', 'Docker']);
  });

  it('기술 칸에 이름과 slug가 두 줄로 보이고 프로젝트 수는 보이지 않는다 (M4-U5 규약 4, M4-09c 규약 9)', async () => {
    await openManager();

    const typescript = cellsOf('TypeScript');
    expect(typescript).toHaveLength(4);
    expect(within(typescript[1]!).getByText('typescript', { exact: true })).toBeInTheDocument();
    expect(within(table()).queryByRole('columnheader', { name: '프로젝트' })).toBeNull();
    expect(within(table()).queryByRole('columnheader', { name: '프로젝트 수' })).toBeNull();
  });

  it('순서 칸에 1부터 번호가 줄마다 보이고 버튼은 글자 없는 아이콘 버튼이다 (M4-U5 규약 3)', async () => {
    await openManager();

    ['TypeScript', 'React', 'Java', 'Node.js', 'Docker'].forEach((name, index) => {
      expect(
        within(cellsOf(name)[0]!).getByText(String(index + 1), { exact: true }),
      ).toBeInTheDocument();
    });
    for (const label of ['React 위로 이동', 'React 아래로 이동', 'React 편집', 'React 삭제']) {
      expect(button(label).textContent?.trim(), label).toBe('');
      expect(button(label).querySelector('svg'), label).not.toBeNull();
    }
  });

  it('제목 줄의 안내(메뉴 설정 링크 포함)와 h1 모양이 새 제목 줄 규약을 따른다 (M4-U5 규약 1)', async () => {
    await openManager();

    const heading = screen.getByRole('heading', { level: 1, name: 'About 기술스택' });
    const guide = screen.getByRole('link', { name: '메뉴 설정' }).parentElement!;
    expect(heading.className).toMatch(/(?<![\w:-])text-admin-title\b/);
    expect(guide.className).toMatch(/(?<![\w:-])text-b5\b/);
    expect(guide.className).toMatch(/(?<![\w:-])text-muted\b/);
    expect(heading.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('버튼 이름에 기술 이름을 넣는다(위로·아래로·편집·삭제·Home 노출 스위치)', async () => {
    await openManager();

    for (const label of ['위로 이동', '아래로 이동', '편집', '삭제']) {
      expect(button(`React ${label}`), label).toBeInTheDocument();
    }
    expect(screen.getByRole('switch', { name: 'React Home 노출' })).toBeInTheDocument();
  });

  it('Home 노출 스위치는 showOnHome을 aria-checked로 보인다', async () => {
    await openManager();

    expect(screen.getByRole('switch', { name: 'TypeScript Home 노출' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('switch', { name: 'Java Home 노출' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('표 위에 고정 안내가 있고 "메뉴 설정"은 /admin/settings/menus 링크다 (규약 8)', async () => {
    await openManager();

    const link = screen.getByRole('link', { name: '메뉴 설정' });
    expect(link).toHaveAttribute('href', '/admin/settings/menus');
    expect(normalized(link.parentElement as HTMLElement)).toBe(TEXT.menuNotice);
  });

  it('처음에는 대화상자가 열려 있지 않다', async () => {
    await openManager();

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('로고 칸 (규약 5)', () => {
  it('맞는 로고가 있으면 로고 상자 안에 로고(path)를 aria-hidden으로 그린다 (M4-U5 규약 5)', async () => {
    await openManager();

    await waitFor(() => expect(cellsOf('React')[1]!.querySelector('svg')).not.toBeNull());
    const logo = cellsOf('React')[1]!.querySelector('svg')!;
    expect(logo).toHaveAttribute('aria-hidden', 'true');
    expect(logo.querySelector('path')).toHaveAttribute('d', 'M2 2h20v20H2z');
    expect(cellsOf('React')[1]).not.toHaveTextContent(TEXT.noLogo);
  });

  it('맞는 로고가 없는 행은 Box 아이콘(장식)과 slug 뒤 " · 로고 없음"을 보인다 (M4-U5 규약 4·5)', async () => {
    await openManager();

    await waitFor(() => expect(cellsOf('Java')[1]).toHaveTextContent(`java · ${TEXT.noLogo}`));
    const icons = cellsOf('Java')[1]!.querySelectorAll('svg');
    expect(icons).toHaveLength(1);
    expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
    expect(icons[0]!.getAttribute('class') ?? '').toContain('lucide-box');
    expect(cellsOf('React')[1]).not.toHaveTextContent(TEXT.noLogo);
  });

  it('목록의 아이콘 키들로 조회 액션을 부른다', async () => {
    await openManager();

    await waitFor(() => expect(actions.lookup).toHaveBeenCalled());
    const keys = actions.lookup.mock.calls.flatMap(([requested]) => requested);
    expect(keys).toEqual(expect.arrayContaining(['typescript', 'react', 'java', 'nodedotjs']));
  });

  it('로고 조회 중에는 로고 칸이 비어 있고(로고 없음을 보이지 않고) 표는 쓸 수 있다', async () => {
    actions.lookup.mockImplementation(() => pendingForever() as Promise<never>);
    await openManager();

    expect(cellsOf('React')[1]!.querySelector('svg'), '로고도 Box 아이콘도 없다').toBeNull();
    expect(cellsOf('Java')[1]!.querySelector('svg')).toBeNull();
    expect(screen.queryByText(new RegExp(TEXT.noLogo))).toBeNull();
    expect(isDisabled(button('React 편집'))).toBe(false);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['ok:false invalid', () => Promise.resolve({ ok: false, reason: 'invalid' })],
    ['ok:false unauthorized', () => Promise.resolve({ ok: false, reason: 'unauthorized' })],
    ['예외', () => Promise.reject(new Error('lookup failed'))],
  ])('로고 조회가 실패해도(%s) 표가 그대로이고 로고 칸은 빈칸이다', async (_name, reply) => {
    actions.lookup.mockImplementation(reply);
    await openManager();
    await sleep(20);

    expect(rowNames()).toEqual(['TypeScript', 'React', 'Java', 'Node.js', 'Docker']);
    expect(screen.queryByText(new RegExp(TEXT.noLogo))).toBeNull();
    expect(cellsOf('React')[1]!.querySelector('svg')).toBeNull();
    expect(
      cellsOf('Java')[1]!.querySelector('svg'),
      '조회 실패는 Box 아이콘도 그리지 않는다',
    ).toBeNull();
    expect(isDisabled(button('React 편집'))).toBe(false);
  });

  it('로고 조회가 실패해도 편집·저장은 된다', async () => {
    actions.lookup.mockImplementation(() => Promise.reject(new Error('lookup failed')));
    await openManager();

    const dialog = await openEdit('React');
    typeInto(nameField(dialog), 'React 18');
    save(dialog);

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(await screen.findByText('React 18')).toBeInTheDocument();
  });
});

// ───────────────────────── 상태 문구 (규약 6) ─────────────────────────

describe('목록 상태 문구 (규약 6)', () => {
  it('불러오는 동안 role="status"로 로딩 문구를 보인다', async () => {
    fake.onList = () => pendingForever();
    await renderManager();

    const loading = await screen.findByText(TEXT.loading);
    expect(loading.closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('목록 실패는 role="alert"로 알린다', async () => {
    fake.onList = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderManager();

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
  });

  it('빈 목록이면 "기술스택이 없습니다."를 보이고 "새 기술"은 그대로 있다', async () => {
    fake.items = [];
    await renderManager();

    expect(await screen.findByText(TEXT.empty)).toBeInTheDocument();
    expect(button('새 기술')).toBeInTheDocument();
  });

  it('401이면 로그인으로 보내는 중이므로 목록 실패를 안내하지 않는다', async () => {
    fake.onList = () => errorResponse(401, 'UNAUTHORIZED');
    await renderManager();

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByText(TEXT.loadFailed)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// ───────────────────────── 순서 (규약 7) ─────────────────────────

describe('순서 바꾸기 (규약 7)', () => {
  it('맨 위 행의 "위로 이동"과 맨 아래 행의 "아래로 이동"은 disabled다', async () => {
    await openManager();

    expect(isDisabled(button('TypeScript 위로 이동'))).toBe(true);
    expect(isDisabled(button('TypeScript 아래로 이동'))).toBe(false);
    expect(isDisabled(button('Docker 아래로 이동'))).toBe(true);
    expect(isDisabled(button('Docker 위로 이동'))).toBe(false);
  });

  it('"위로 이동"은 이웃과 자리를 바꾼 ids 전체로 PATCH /order를 보낸다', async () => {
    await openManager();

    fireEvent.click(button('Java 위로 이동'));

    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    expect(JSON.parse(orderCalls()[0]!.body!)).toEqual({ ids: [1, 3, 2, 4, 5], scope: 'ABOUT' });
    expect(hasCsrfHeader(orderCalls()[0]!)).toBe(true);
  });

  it('"아래로 이동"은 뒤 이웃과 바꾼 ids를 보낸다', async () => {
    await openManager();

    fireEvent.click(button('React 아래로 이동'));

    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    expect(JSON.parse(orderCalls()[0]!.body!)).toEqual({ ids: [1, 3, 2, 4, 5], scope: 'ABOUT' });
  });

  it('200이면 응답 목록 순서로 표를 바꾼다', async () => {
    await openManager();

    fireEvent.click(button('Java 위로 이동'));

    await waitFor(() =>
      expect(rowNames()).toEqual(['TypeScript', 'Java', 'React', 'Node.js', 'Docker']),
    );
  });

  it('성공 뒤 포커스는 옮긴 기술의 같은 방향(위로) 버튼에 둔다', async () => {
    await openManager();
    const up = button('Node.js 위로 이동');
    up.focus();

    fireEvent.click(up);

    await waitFor(() => expect(button('Node.js 위로 이동')).toHaveFocus());
  });

  it('성공 뒤 포커스는 옮긴 기술의 같은 방향(아래로) 버튼에 둔다', async () => {
    await openManager();
    const down = button('React 아래로 이동');
    down.focus();

    fireEvent.click(down);

    await waitFor(() => expect(button('React 아래로 이동')).toHaveFocus());
  });

  it('맨 위로 올라가 "위로" 버튼이 disabled가 되면 반대 방향("아래로") 버튼에 포커스를 둔다', async () => {
    await openManager();
    const up = button('React 위로 이동');
    up.focus();

    fireEvent.click(up);

    await waitFor(() => expect(rowNames()[0]).toBe('React'));
    await waitFor(() => expect(button('React 아래로 이동')).toHaveFocus());
  });

  it('맨 아래로 내려가 "아래로" 버튼이 disabled가 되면 "위로" 버튼에 포커스를 둔다', async () => {
    await openManager();
    const down = button('Node.js 아래로 이동');
    down.focus();

    fireEvent.click(down);

    await waitFor(() => expect(rowNames()[4]).toBe('Node.js'));
    await waitFor(() => expect(button('Node.js 위로 이동')).toHaveFocus());
  });

  it('요청 중에는 모든 순서 버튼이 disabled이고 중복 요청이 나가지 않는다', async () => {
    const gate = deferred();
    fake.onOrder = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };
    await openManager();

    fireEvent.click(button('Java 위로 이동'));

    await waitFor(() => expect(isDisabled(button('TypeScript 아래로 이동'))).toBe(true));
    for (const name of ['React', 'Java', 'Node.js', 'Docker']) {
      expect(isDisabled(button(`${name} 위로 이동`)), `${name} 위로`).toBe(true);
      expect(isDisabled(button(`${name} 아래로 이동`)), `${name} 아래로`).toBe(true);
    }
    fireEvent.click(button('Node.js 위로 이동'));
    expect(orderCalls()).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(isDisabled(button('TypeScript 아래로 이동'))).toBe(false));
  });

  it('409 TECH_STACK_ORDER_OUTDATED: 응답 items로 표를 바꾸고 안내를 role="alert"로 보인다', async () => {
    const latest = [
      make(9, ['새로 생긴 기술', 'fresh', 'react']),
      make(1, ['TypeScript', 'typescript', 'typescript'], { sortOrder: 1 }),
    ];
    fake.onOrder = () => conflict('TECH_STACK_ORDER_OUTDATED', { items: latest });
    await openManager();

    fireEvent.click(button('Java 위로 이동'));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.orderOutdated);
    await waitFor(() => expect(rowNames()).toEqual(['새로 생긴 기술', 'TypeScript']));
  });

  it('그 밖의 실패(500)는 안내만 하고 표는 그대로다', async () => {
    fake.onOrder = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager();

    fireEvent.click(button('Java 위로 이동'));

    expect(await screen.findByText(TEXT.orderFailed)).toBeInTheDocument();
    expect(rowNames()).toEqual(['TypeScript', 'React', 'Java', 'Node.js', 'Docker']);
    expect(isDisabled(button('Java 위로 이동'))).toBe(false);
  });

  it('401이면 로그인으로 보내는 중이므로 실패를 안내하지 않는다', async () => {
    fake.onOrder = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager();

    fireEvent.click(button('Java 위로 이동'));

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByText(TEXT.orderFailed)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('성공해도 다른 쿼리(글·카테고리)는 무효화하지 않는다', async () => {
    seedUnrelatedQueries();
    await openManager();

    fireEvent.click(button('Java 위로 이동'));

    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    await waitFor(() =>
      expect(rowNames()).toEqual(['TypeScript', 'Java', 'React', 'Node.js', 'Docker']),
    );
    expect(isInvalidated(['admin', 'posts', 'list', 1])).toBe(false);
    expect(isInvalidated(['admin', 'categories'])).toBe(false);
  });
});

describe('순서 변경 성공 뒤 목록 무효화 (규약 17, Codex r1-1)', () => {
  const ORIGINAL = ['TypeScript', 'React', 'Java', 'Node.js', 'Docker'];

  it('200이면 응답 순서가 바로 보이고, 이어서 목록을 한 번 더 불러와 그사이 바뀐 다른 필드가 표에 반영된다', async () => {
    await openManager();
    expect(listCalls()).toHaveLength(1);
    // 서버에서 그사이 Node.js의 이름이 바뀌었다(다른 변경). 순서 응답은 이전 이름을 담고, 다시 불러온 목록은 새 이름을 담는다.
    fake.onOrder = (call) => {
      const ids = bodyOf(call).ids as number[];
      const reordered = ids.map((id, index) => ({
        ...fake.items.find((item) => item.id === id)!,
        sortOrder: index,
      }));
      const response = jsonResponse(200, reordered);
      fake.items = reordered.map((item) =>
        item.id === 4 ? { ...item, name: 'Node.js 22' } : item,
      );
      return response;
    };

    fireEvent.click(button('Java 위로 이동'));

    await waitFor(() => expect(rowNames()).toContain('Node.js 22'));
    expect(rowNames()).toEqual(['TypeScript', 'Java', 'React', 'Node.js 22', 'Docker']);
    expect(listCalls()).toHaveLength(2);
  });

  it('다시 불러온 뒤에도 포커스는 옮긴 기술의 같은 방향 버튼에 남는다', async () => {
    await openManager();
    const up = button('Java 위로 이동');
    up.focus();

    fireEvent.click(up);

    await waitFor(() => expect(listCalls()).toHaveLength(2));
    await sleep(50);
    expect(rowNames()).toEqual(['TypeScript', 'Java', 'React', 'Node.js', 'Docker']);
    expect(button('Java 위로 이동')).toHaveFocus();
  });

  it('다시 불러오는 중에도 순서 버튼은 잠기지 않는다', async () => {
    const gate = deferred();
    await openManager();
    fake.onList = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };

    fireEvent.click(button('Java 위로 이동'));

    await waitFor(() => expect(listCalls()).toHaveLength(2));
    expect(isDisabled(button('React 위로 이동'))).toBe(false);
    expect(isDisabled(button('Docker 위로 이동'))).toBe(false);
    gate.release();
  });

  it('실패(500)에서는 목록을 다시 불러오지 않는다', async () => {
    fake.onOrder = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager();

    fireEvent.click(button('Java 위로 이동'));
    await screen.findByText(TEXT.orderFailed);
    await sleep(100);

    expect(listCalls()).toHaveLength(1);
    expect(rowNames()).toEqual(ORIGINAL);
  });

  it('409에서는 응답 items로만 바꾸고 목록을 다시 불러오지 않는다', async () => {
    const latest = [make(9, ['새로 생긴 기술', 'fresh', 'react'])];
    fake.onOrder = () => conflict('TECH_STACK_ORDER_OUTDATED', { items: latest });
    await openManager();

    fireEvent.click(button('Java 위로 이동'));
    await screen.findByText(TEXT.orderOutdated);
    await sleep(100);

    expect(listCalls()).toHaveLength(1);
    expect(rowNames()).toEqual(['새로 생긴 기술']);
  });
});

// 로고 조회 나누기(200·201개 경계, 일부·전부 실패)는 src/lib/tech-icons/use-tech-icon-lookup.spec.tsx에서 훅으로 본다.

// ───────────────────────── Home 노출 스위치 (규약 8) ─────────────────────────

describe('Home 노출 스위치 (규약 8)', () => {
  it('끄기: 확인창 없이 바로 PATCH {showOnHome: false}를 보낸다', async () => {
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: 'TypeScript Home 노출' }));

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(updateCalls()[0]!.path).toBe(`${LIST_PATH}/1`);
    expect(JSON.parse(updateCalls()[0]!.body!)).toEqual({ showOnHome: false });
    expect(hasCsrfHeader(updateCalls()[0]!)).toBe(true);
  });

  it('끄기 성공: "Home에서 숨겼습니다."를 aria-live="polite"로 보이고 스위치가 꺼진다', async () => {
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: 'TypeScript Home 노출' }));

    await waitFor(() => expect(politeText()).toContain(TEXT.hidden));
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'TypeScript Home 노출' })).toHaveAttribute(
        'aria-checked',
        'false',
      ),
    );
  });

  it('켜기: PATCH {showOnHome: true}와 "Home에 보이도록 바꿨습니다."', async () => {
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: 'Java Home 노출' }));

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(JSON.parse(updateCalls()[0]!.body!)).toEqual({ showOnHome: true });
    await waitFor(() => expect(politeText()).toContain(TEXT.shown));
  });

  it('요청 중에는 그 행의 스위치만 disabled이고 중복 요청이 나가지 않는다', async () => {
    const gate = deferred();
    fake.onUpdate = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items[0]);
    };
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: 'TypeScript Home 노출' }));

    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'TypeScript Home 노출' })).toBeDisabled(),
    );
    expect(screen.getByRole('switch', { name: 'React Home 노출' })).not.toBeDisabled();
    fireEvent.click(screen.getByRole('switch', { name: 'TypeScript Home 노출' }));
    expect(updateCalls()).toHaveLength(1);
    gate.release();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'TypeScript Home 노출' })).not.toBeDisabled(),
    );
  });

  it('A 요청 중에 B를 눌러도 B는 따로 요청하고 A는 계속 잠겨 있다', async () => {
    const gate = deferred();
    fake.onUpdate = async (call) => {
      if (call.path.endsWith('/1')) await gate.gate;
      return jsonResponse(200, fake.items[call.path.endsWith('/1') ? 0 : 1]);
    };
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: 'TypeScript Home 노출' }));
    fireEvent.click(screen.getByRole('switch', { name: 'React Home 노출' }));

    await waitFor(() => expect(updateCalls()).toHaveLength(2));
    expect(screen.getByRole('switch', { name: 'TypeScript Home 노출' })).toBeDisabled();
    gate.release();
  });

  it('성공하면 ["admin","tech-stacks"]를 다시 불러오고 다른 쿼리는 그대로 둔다', async () => {
    seedUnrelatedQueries();
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: 'TypeScript Home 노출' }));

    await waitFor(() => expect(listCalls().length).toBeGreaterThanOrEqual(2));
    expect(isInvalidated(['admin', 'posts', 'list', 1])).toBe(false);
    expect(isInvalidated(['admin', 'categories'])).toBe(false);
  });

  it('실패(500)는 role="alert"로 알리고 스위치는 그대로다', async () => {
    fake.onUpdate = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: 'TypeScript Home 노출' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.homeFailed);
    expect(screen.getByRole('switch', { name: 'TypeScript Home 노출' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('404면 "이미 삭제된 기술입니다."를 알리고 목록을 다시 불러온다', async () => {
    fake.onUpdate = () => errorResponse(404, 'TECH_STACK_NOT_FOUND');
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: 'TypeScript Home 노출' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.gone);
    await waitFor(() => expect(listCalls().length).toBeGreaterThanOrEqual(2));
  });

  it('401이면 안내하지 않는다', async () => {
    fake.onUpdate = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: 'TypeScript Home 노출' }));

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByText(TEXT.homeFailed)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('변경 성공 응답을 바로 반영한다: 후속 목록 GET이 늦어도 (규약 8·9·17, Codex r2)', () => {
  /** 변경 요청이 성공한 뒤 목록 GET을 붙잡아 둔다. 놓으면 그때의 서버 값으로 응답한다. */
  async function openWithSlowList() {
    await openManager();
    const gate = deferred();
    fake.onList = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };
    return gate;
  }
  const homeSwitch = (name: string) => screen.getByRole('switch', { name: `${name} Home 노출` });

  it('끄기 성공 뒤 목록 GET이 늦어도 스위치는 곧바로 꺼진 채 활성이고, 다시 누르면 {showOnHome:true}를 보낸다', async () => {
    const gate = await openWithSlowList();

    fireEvent.click(homeSwitch('TypeScript'));
    await waitFor(() => expect(listCalls()).toHaveLength(2));

    await waitFor(() => expect(homeSwitch('TypeScript')).toHaveAttribute('aria-checked', 'false'));
    expect(homeSwitch('TypeScript')).not.toBeDisabled();
    fireEvent.click(homeSwitch('TypeScript'));
    await waitFor(() => expect(updateCalls()).toHaveLength(2));
    expect(JSON.parse(updateCalls()[1]!.body!)).toEqual({ showOnHome: true });
    gate.release();
  });

  it('켜기 성공 뒤에도 같다: 켜진 채 활성이고, 다시 누르면 {showOnHome:false}를 보낸다', async () => {
    const gate = await openWithSlowList();

    fireEvent.click(homeSwitch('Java'));
    await waitFor(() => expect(listCalls()).toHaveLength(2));

    await waitFor(() => expect(homeSwitch('Java')).toHaveAttribute('aria-checked', 'true'));
    expect(homeSwitch('Java')).not.toBeDisabled();
    fireEvent.click(homeSwitch('Java'));
    await waitFor(() => expect(updateCalls()).toHaveLength(2));
    expect(JSON.parse(updateCalls()[1]!.body!)).toEqual({ showOnHome: false });
    gate.release();
  });

  it('다른 행은 바뀌지 않고, 늦게 온 목록은 서버 값으로 표를 맞춘다', async () => {
    const gate = await openWithSlowList();

    fireEvent.click(homeSwitch('TypeScript'));
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    await waitFor(() => expect(homeSwitch('TypeScript')).toHaveAttribute('aria-checked', 'false'));

    expect(rowNames()).toEqual(['TypeScript', 'React', 'Java', 'Node.js', 'Docker']);
    expect(homeSwitch('React')).toHaveAttribute('aria-checked', 'true');
    expect(homeSwitch('Java')).toHaveAttribute('aria-checked', 'false');
    fake.items = fake.items.map((item) => (item.id === 4 ? { ...item, name: 'Node.js 22' } : item));
    gate.release();

    expect(await screen.findByText('Node.js 22')).toBeInTheDocument();
    expect(homeSwitch('TypeScript')).toHaveAttribute('aria-checked', 'false');
  });

  it('편집 저장 성공 뒤 목록 GET이 늦어도 표의 이름이 새 값이고, 편집 창을 다시 열면 새 값으로 채워진다', async () => {
    const gate = await openWithSlowList();
    const dialog = await openEdit('React');
    typeInto(nameField(dialog), 'React 19');
    typeInto(slugField(dialog), 'react-19');

    save(dialog);
    await waitFor(() => expect(listCalls()).toHaveLength(2));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(table()).getByText('React 19')).toBeInTheDocument();
    expect(within(table()).queryByText('React')).toBeNull();
    expect(rowNames()).toEqual(['TypeScript', 'React 19', 'Java', 'Node.js', 'Docker']);
    const reopened = await openEdit('React 19');
    expect(nameField(reopened)).toHaveValue('React 19');
    expect(slugField(reopened)).toHaveValue('react-19');
    gate.release();
  });

  it('편집 저장 성공 뒤 다른 행은 바뀌지 않고, 늦게 온 목록은 서버 값으로 맞춘다', async () => {
    const gate = await openWithSlowList();
    const dialog = await openEdit('React');
    typeInto(nameField(dialog), 'React 19');

    save(dialog);
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(homeSwitch('TypeScript')).toHaveAttribute('aria-checked', 'true');
    expect(homeSwitch('Java')).toHaveAttribute('aria-checked', 'false');
    fake.items = fake.items.map((item) => (item.id === 5 ? { ...item, name: 'Docker 27' } : item));
    gate.release();

    expect(await screen.findByText('Docker 27')).toBeInTheDocument();
    expect(within(table()).getByText('React 19')).toBeInTheDocument();
  });
});

// ───────────────────────── 생성·편집 창 (규약 9) ─────────────────────────

describe('생성·삭제 성공을 바로 반영한다: 후속 목록 GET이 늦어도 (규약 9·16·17)', () => {
  async function openWithSlowList() {
    await openManager();
    const gate = deferred();
    fake.onList = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };
    return gate;
  }
  const idsOfLastOrder = () => {
    const calls = orderCalls();
    return bodyOf(calls[calls.length - 1]!).ids as number[];
  };
  async function createRust() {
    const dialog = await openCreate();
    await fillCreate(dialog, { name: 'Rust', iconKey: 'rust' });
    save(dialog);
  }

  it('생성 성공 뒤 GET이 늦어도 새 기술이 표 맨 아래에 보이고, 순서를 옮기면 ids에 새 id가 들어 있다', async () => {
    const gate = await openWithSlowList();

    await createRust();
    await waitFor(() => expect(listCalls()).toHaveLength(2));

    await waitFor(() =>
      expect(rowNames()).toEqual(['TypeScript', 'React', 'Java', 'Node.js', 'Docker', 'Rust']),
    );
    fireEvent.click(button('Rust 위로 이동'));
    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    expect(idsOfLastOrder()).toEqual([1, 2, 3, 4, 6, 5]);
    gate.release();
  });

  it('생성 뒤 GET이 오면 중복 행 없이 서버 목록과 같다', async () => {
    const gate = await openWithSlowList();
    await createRust();
    await waitFor(() => expect(rowNames()).toContain('Rust'));
    fake.items = fake.items.map((item) => (item.id === 4 ? { ...item, name: 'Node.js 22' } : item));

    gate.release();

    await waitFor(() => expect(rowNames()).toContain('Node.js 22'));
    expect(rowNames()).toEqual(['TypeScript', 'React', 'Java', 'Node.js 22', 'Docker', 'Rust']);
  });

  it('생성 응답보다 목록 재조회가 먼저 와서 이미 있으면 같은 행을 또 더하지 않는다', async () => {
    await openManager();
    const gate = deferred();
    // 생성 응답 앞의 재조회(2번째 GET)는 바로 답하고, 응답 뒤의 재조회(3번째 이후)는 붙잡아 캐시 값만 본다.
    fake.onList = async () => {
      if (listCalls().length > 2) await gate.gate;
      return jsonResponse(200, fake.items);
    };
    fake.onCreate = async () => {
      const created = make(6, ['Rust', 'rust', 'rust'], { sortOrder: 5 });
      fake.items = [...fake.items, created];
      await client.invalidateQueries({ queryKey: ['admin', 'tech-stacks'] });
      return jsonResponse(201, created);
    };

    await createRust();

    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    await waitFor(() => expect(listCalls()).toHaveLength(3));
    expect(rowNames()).toEqual(['TypeScript', 'React', 'Java', 'Node.js', 'Docker', 'Rust']);
    gate.release();
  });

  it('삭제 성공 뒤 GET이 늦어도 행이 바로 사라지고, 순서를 옮기면 ids에 지운 id가 없다', async () => {
    const gate = await openWithSlowList();
    fireEvent.click(button('React 삭제'));
    await confirmIn(TEXT.deleteTitle);
    await waitFor(() => expect(listCalls()).toHaveLength(2));

    await waitFor(() => expect(rowNames()).toEqual(['TypeScript', 'Java', 'Node.js', 'Docker']));
    fireEvent.click(button('Node.js 위로 이동'));
    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    expect(idsOfLastOrder()).toEqual([1, 4, 3, 5]);
    gate.release();
  });

  it('마지막 한 개를 지우면 GET이 늦어도 "기술스택이 없습니다."가 보인다', async () => {
    fake.items = [make(1, ['TypeScript', 'typescript', 'typescript'])];
    const gate = await openWithSlowList();

    fireEvent.click(button('TypeScript 삭제'));
    await confirmIn(TEXT.deleteTitle);
    await waitFor(() => expect(listCalls()).toHaveLength(2));

    expect(await screen.findByText(TEXT.empty)).toBeInTheDocument();
    gate.release();
  });

  it.each([
    ['409 이름 중복', () => errorResponse(409, 'TECH_STACK_NAME_TAKEN')],
    ['500', () => errorResponse(500, 'INTERNAL_ERROR')],
  ])('생성 %s이면 목록이 그대로다', async (_label, reply) => {
    await openManager();
    fake.onCreate = reply;

    await createRust();

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await sleep(50);
    expect(rowNames()).toEqual(['TypeScript', 'React', 'Java', 'Node.js', 'Docker']);
  });

  it('삭제 500이면 목록이 그대로다', async () => {
    await openManager();
    fake.onDelete = () => errorResponse(500, 'INTERNAL_ERROR');

    fireEvent.click(button('React 삭제'));
    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    await sleep(50);
    expect(rowNames()).toEqual(['TypeScript', 'React', 'Java', 'Node.js', 'Docker']);
  });
});

describe('새 기술 창 (규약 9)', () => {
  it('"새 기술"을 누르면 모달이 열리고 이름·slug·아이콘 키·Home 노출(기본 켬)·취소·저장이 있다', async () => {
    await openManager();

    const dialog = await openCreate();

    expect(nameField(dialog)).toHaveValue('');
    expect(slugField(dialog)).toHaveValue('');
    expect(iconField(dialog)).toHaveValue('');
    expect(homeBox(dialog)).toBeChecked();
    expect(within(dialog).getByRole('button', { name: '취소' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '저장' })).toBeInTheDocument();
  });

  it('slug 도움말 "비우면 이름으로 만듭니다"는 새 기술에만 있다', async () => {
    await openManager();

    const create = await openCreate();
    expect(within(create).getByText(TEXT.slugHint)).toBeInTheDocument();
    fireEvent.click(within(create).getByRole('button', { name: '취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const edit = await openEdit('React');

    expect(within(edit).queryByText(TEXT.slugHint)).toBeNull();
  });

  it('"취소"는 요청 없이 닫는다', async () => {
    await openManager();
    const dialog = await openCreate();
    await fillCreate(dialog);

    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(createCalls()).toHaveLength(0);
  });

  it('다시 열면 이전에 입력한 값이 남아 있지 않다', async () => {
    await openManager();
    const first = await openCreate();
    await fillCreate(first, { name: '지울 이름', iconKey: 'gone' });
    fireEvent.click(within(first).getByRole('button', { name: '취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const second = await openCreate();

    expect(nameField(second)).toHaveValue('');
    expect(iconField(second)).toHaveValue('');
  });
});

describe('생성 보내기 (규약 9·15)', () => {
  it('slug를 비우면 이름(앞뒤 공백 제거)·아이콘 키·showOnHome만 보내고 slug는 보내지 않는다', async () => {
    await openManager();
    const dialog = await openCreate();
    await fillCreate(dialog, { name: '  Rust  ', iconKey: 'rust' });

    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(JSON.parse(createCalls()[0]!.body!)).toEqual({
      name: 'Rust',
      iconKey: 'rust',
      showOnHome: true,
      scope: 'ABOUT',
    });
    expect(hasCsrfHeader(createCalls()[0]!)).toBe(true);
  });

  it('slug를 직접 입력하면 함께 보낸다', async () => {
    await openManager();
    const dialog = await openCreate();
    await fillCreate(dialog, { name: 'Rust', iconKey: 'rust' });
    typeInto(slugField(dialog), 'rust-lang');

    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(JSON.parse(createCalls()[0]!.body!)).toEqual({
      name: 'Rust',
      iconKey: 'rust',
      slug: 'rust-lang',
      showOnHome: true,
      scope: 'ABOUT',
    });
  });

  it('Home 노출을 끄고 만들면 showOnHome: false를 보낸다', async () => {
    await openManager();
    const dialog = await openCreate();
    await fillCreate(dialog, { name: 'Rust', iconKey: 'rust' });
    fireEvent.click(homeBox(dialog));

    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(JSON.parse(createCalls()[0]!.body!)).toMatchObject({ showOnHome: false });
  });

  it('로고가 없는 키(java 같은)로도 저장할 수 있다 (규약 12)', async () => {
    await openManager();
    const dialog = await openCreate();
    await fillCreate(dialog, { name: 'C#', iconKey: 'csharp' });

    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(JSON.parse(createCalls()[0]!.body!)).toMatchObject({ iconKey: 'csharp' });
  });

  it('201: 창이 닫히고 "기술을 추가했습니다."를 보이며 새 행이 나타난다', async () => {
    await openManager();
    const dialog = await openCreate();
    await fillCreate(dialog, { name: 'Rust', iconKey: 'rust' });

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    expect(await screen.findByText('Rust')).toBeInTheDocument();
  });

  it('201 뒤 ["admin","tech-stacks"]를 다시 불러온다(다른 쿼리는 그대로)', async () => {
    seedUnrelatedQueries();
    await openManager();
    const dialog = await openCreate();
    await fillCreate(dialog, { name: 'Rust', iconKey: 'rust' });

    save(dialog);

    await waitFor(() => expect(listCalls().length).toBeGreaterThanOrEqual(2));
    expect(isInvalidated(['admin', 'posts', 'list', 1])).toBe(false);
    expect(isInvalidated(['admin', 'categories'])).toBe(false);
  });

  it('요청 중에는 "저장"이 disabled이고 중복 요청이 나가지 않는다', async () => {
    const gate = deferred();
    fake.onCreate = async () => {
      await gate.gate;
      return jsonResponse(201, make(9, ['Rust', 'rust', 'rust']));
    };
    await openManager();
    const dialog = await openCreate();
    await fillCreate(dialog, { name: 'Rust', iconKey: 'rust' });

    save(dialog);

    await waitFor(() =>
      expect(isDisabled(within(dialog).getByRole('button', { name: '저장' }))).toBe(true),
    );
    save(dialog);
    expect(createCalls()).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('입력 검사: 보내기 전에 막는다 (규약 10)', () => {
  async function openFilledCreate() {
    await openManager();
    const dialog = await openCreate();
    await fillCreate(dialog, { name: '정상 이름', iconKey: 'rust' });
    return dialog;
  }

  it('이름이 비어 있으면 오류 문구를 보이고 요청하지 않는다', async () => {
    const dialog = await openFilledCreate();
    typeInto(nameField(dialog), '');

    save(dialog);

    expect(await within(dialog).findByText(TEXT.nameInvalid)).toBeInTheDocument();
    expect(createCalls()).toHaveLength(0);
  });

  it('오류가 난 필드는 aria-invalid이고 aria-describedby로 오류 문구와 이어진다', async () => {
    const dialog = await openFilledCreate();
    typeInto(nameField(dialog), ' ');
    typeInto(iconField(dialog), 'node.js');
    typeInto(slugField(dialog), 'BAD');

    save(dialog);

    for (const [field, message] of [
      [nameField(dialog), TEXT.nameInvalid],
      [slugField(dialog), TEXT.slugInvalid],
      [iconField(dialog), TEXT.iconInvalid],
    ] as const) {
      await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
      expect(field).toHaveAccessibleDescription(expect.stringContaining(message));
    }
  });

  it('공백뿐인 이름·51자 이름은 요청하지 않고 50자는 요청한다', async () => {
    const dialog = await openFilledCreate();

    typeInto(nameField(dialog), '   ');
    save(dialog);
    typeInto(nameField(dialog), '가'.repeat(51));
    save(dialog);
    expect(createCalls()).toHaveLength(0);

    typeInto(nameField(dialog), '가'.repeat(50));
    save(dialog);
    await waitFor(() => expect(createCalls()).toHaveLength(1));
  });

  it('slug 형식이 틀리면(대문자) 오류 문구를 보이고 요청하지 않는다', async () => {
    const dialog = await openFilledCreate();
    typeInto(slugField(dialog), 'Not-Valid');

    save(dialog);

    expect(await within(dialog).findByText(TEXT.slugInvalid)).toBeInTheDocument();
    expect(createCalls()).toHaveLength(0);
  });

  it.each(['node.js', 'Node', 'a_b', ''])(
    '아이콘 키 "%s"는 형식 오류 문구를 보이고 요청하지 않는다',
    async (iconKey) => {
      const dialog = await openFilledCreate();
      typeInto(iconField(dialog), iconKey);

      save(dialog);

      expect(await within(dialog).findByText(TEXT.iconInvalid)).toBeInTheDocument();
      expect(createCalls()).toHaveLength(0);
    },
  );

  it('형식에 안 맞는 값(node.js)도 검색은 되고 결과를 고르면 저장할 수 있다 (규약 12)', async () => {
    const dialog = await openFilledCreate();
    typeInto(iconField(dialog), 'node.js');

    await waitFor(() => expect(actions.search).toHaveBeenCalledWith('node.js'), {
      timeout: 2000,
    });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Node.js 로고 선택' }));
    expect(iconField(dialog)).toHaveValue('nodedotjs');
    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(JSON.parse(createCalls()[0]!.body!)).toMatchObject({ iconKey: 'nodedotjs' });
  });
});

describe('생성 실패 (규약 15)', () => {
  async function submitCreate() {
    await openManager();
    const dialog = await openCreate();
    await fillCreate(dialog, { name: '새 기술', iconKey: 'rust' });
    save(dialog);
    return dialog;
  }

  it('409 TECH_STACK_NAME_TAKEN: 이름 필드에 오류를 보이고 창을 유지한다', async () => {
    fake.onCreate = () => errorResponse(409, 'TECH_STACK_NAME_TAKEN');
    const dialog = await submitCreate();

    expect(await within(dialog).findByText(TEXT.nameTaken)).toBeInTheDocument();
    expect(nameField(dialog)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('dialog', { name: '새 기술' })).toBeInTheDocument();
  });

  it('409 TECH_STACK_SLUG_TAKEN: slug 필드에 오류를 보이고 창을 유지한다', async () => {
    fake.onCreate = () => errorResponse(409, 'TECH_STACK_SLUG_TAKEN');
    const dialog = await submitCreate();

    expect(await within(dialog).findByText(TEXT.slugTaken)).toBeInTheDocument();
    expect(slugField(dialog)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('dialog', { name: '새 기술' })).toBeInTheDocument();
  });

  it('409 뒤 고쳐서 다시 저장할 수 있다(저장 버튼이 다시 켜진다)', async () => {
    fake.onCreate = () => errorResponse(409, 'TECH_STACK_NAME_TAKEN');
    const dialog = await submitCreate();
    await within(dialog).findByText(TEXT.nameTaken);
    expect(isDisabled(within(dialog).getByRole('button', { name: '저장' }))).toBe(false);

    fake.onCreate = undefined;
    typeInto(nameField(dialog), '다른 이름');
    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(createCalls()).toHaveLength(2);
  });

  it.each([500, 400])(
    '%s: 창 안에 role="alert"로 저장 실패를 알리고 창을 유지한다',
    async (status) => {
      fake.onCreate = () => errorResponse(status, 'INTERNAL_ERROR');
      const dialog = await submitCreate();

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(TEXT.saveFailed);
      expect(screen.getByRole('dialog', { name: '새 기술' })).toBeInTheDocument();
    },
  );

  it('401이면 안내하지 않는다', async () => {
    fake.onCreate = () => errorResponse(401, 'UNAUTHORIZED');
    const dialog = await submitCreate();

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByText(TEXT.saveFailed)).toBeNull();
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });
});

describe('편집 창 (규약 9·15)', () => {
  it('"기술 편집" 창이 지금 값(이름·slug·아이콘 키·Home 노출)으로 채워 열린다', async () => {
    await openManager();

    const dialog = await openEdit('Java');

    expect(nameField(dialog)).toHaveValue('Java');
    expect(slugField(dialog)).toHaveValue('java');
    expect(iconField(dialog)).toHaveValue('java');
    expect(homeBox(dialog)).not.toBeChecked();
  });

  it('이름만 바꾸면 이름만 보낸다', async () => {
    await openManager();
    const dialog = await openEdit('React');
    typeInto(nameField(dialog), 'React 19');

    save(dialog);

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(updateCalls()[0]!.path).toBe(`${LIST_PATH}/2`);
    expect(JSON.parse(updateCalls()[0]!.body!)).toEqual({ name: 'React 19' });
    expect(hasCsrfHeader(updateCalls()[0]!)).toBe(true);
  });

  it('slug만·아이콘 키만·Home 노출만 바꾸면 그것만 보낸다', async () => {
    await openManager();

    const slugDialog = await openEdit('React');
    typeInto(slugField(slugDialog), 'react-js');
    save(slugDialog);
    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const iconDialog = await openEdit('Docker');
    typeInto(iconField(iconDialog), 'dockercompose');
    save(iconDialog);
    await waitFor(() => expect(updateCalls()).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const homeDialog = await openEdit('Node.js');
    fireEvent.click(homeBox(homeDialog));
    save(homeDialog);
    await waitFor(() => expect(updateCalls()).toHaveLength(3));

    expect(updateCalls().map((call) => JSON.parse(call.body!))).toEqual([
      { slug: 'react-js' },
      { iconKey: 'dockercompose' },
      { showOnHome: false },
    ]);
  });

  it('바뀐 것이 없으면 요청 없이 닫는다', async () => {
    await openManager();
    const dialog = await openEdit('React');

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updateCalls()).toHaveLength(0);
  });

  it('이름의 앞뒤 공백만 바꾼 것은 바뀐 것으로 치지 않는다', async () => {
    await openManager();
    const dialog = await openEdit('React');
    typeInto(nameField(dialog), '  React  ');

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updateCalls()).toHaveLength(0);
  });

  it('slug를 비우면 보내지 않고 "slug를 입력해 주세요."를 보인다', async () => {
    await openManager();
    const dialog = await openEdit('React');
    typeInto(slugField(dialog), '');

    save(dialog);

    expect(await within(dialog).findByText(TEXT.slugRequired)).toBeInTheDocument();
    expect(updateCalls()).toHaveLength(0);
  });

  it('이름을 지우거나 아이콘 키 형식이 틀리면 요청하지 않고 오류를 보인다', async () => {
    await openManager();
    const dialog = await openEdit('React');
    typeInto(nameField(dialog), '');
    typeInto(iconField(dialog), 'a.b');

    save(dialog);

    expect(await within(dialog).findByText(TEXT.nameInvalid)).toBeInTheDocument();
    expect(within(dialog).getByText(TEXT.iconInvalid)).toBeInTheDocument();
    expect(updateCalls()).toHaveLength(0);
  });

  it('200: 닫히고 "기술을 저장했습니다."를 보이며 표가 바뀐다', async () => {
    await openManager();
    const dialog = await openEdit('React');
    typeInto(nameField(dialog), 'React 19');

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    expect(await screen.findByText('React 19')).toBeInTheDocument();
    expect(within(table()).queryByText('React')).toBeNull();
  });

  it('409 이름·slug 중복은 각 필드 오류로 보이고 창을 유지한다', async () => {
    await openManager();
    const dialog = await openEdit('React');
    typeInto(nameField(dialog), 'TypeScript');
    fake.onUpdate = () => errorResponse(409, 'TECH_STACK_NAME_TAKEN');
    save(dialog);
    expect(await within(dialog).findByText(TEXT.nameTaken)).toBeInTheDocument();

    typeInto(slugField(dialog), 'typescript');
    fake.onUpdate = () => errorResponse(409, 'TECH_STACK_SLUG_TAKEN');
    save(dialog);

    expect(await within(dialog).findByText(TEXT.slugTaken)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '기술 편집' })).toBeInTheDocument();
  });

  it('404: 창을 닫고 role="alert"로 "이미 삭제된 기술입니다."를 보인다', async () => {
    fake.onUpdate = () => errorResponse(404, 'TECH_STACK_NOT_FOUND');
    await openManager();
    const dialog = await openEdit('React');
    typeInto(nameField(dialog), 'React 19');

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.gone);
  });

  it('500: 창 안에 role="alert"로 저장 실패를 알리고 창을 유지한다', async () => {
    fake.onUpdate = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager();
    const dialog = await openEdit('React');
    typeInto(nameField(dialog), 'React 19');

    save(dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(TEXT.saveFailed);
    expect(screen.getByRole('dialog', { name: '기술 편집' })).toBeInTheDocument();
  });

  it('401이면 안내하지 않는다', async () => {
    fake.onUpdate = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager();
    const dialog = await openEdit('React');
    typeInto(nameField(dialog), 'React 19');

    save(dialog);

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByText(TEXT.saveFailed)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// ───────────────────────── 로고 검색 (규약 11·12·14) ─────────────────────────

describe('로고 검색 (규약 11)', () => {
  async function openCreateForSearch() {
    await openManager();
    return openCreate();
  }

  it('입력이 멈춘 뒤 300ms에 검색한다(그 전에는 부르지 않는다)', async () => {
    const dialog = await openCreateForSearch();
    typeInto(iconField(dialog), 'react');

    await sleep(DEBOUNCE_MS / 3);
    expect(actions.search).not.toHaveBeenCalled();
    await waitFor(() => expect(actions.search).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(actions.search).toHaveBeenCalledWith('react');
  });

  it('계속 입력하는 동안에는 미루고 마지막 값으로 한 번만 검색한다', async () => {
    const dialog = await openCreateForSearch();

    typeInto(iconField(dialog), 'r');
    await sleep(DEBOUNCE_MS / 3);
    typeInto(iconField(dialog), 're');
    await sleep(DEBOUNCE_MS / 3);
    typeInto(iconField(dialog), 'rea');

    await waitFor(() => expect(actions.search).toHaveBeenCalled(), { timeout: 2000 });
    await sleep(DEBOUNCE_MS * 1.5);
    expect(actions.search.mock.calls).toEqual([['rea']]);
  });

  it('앞뒤 공백을 뺀 값이 비면 검색하지 않는다', async () => {
    const dialog = await openCreateForSearch();

    typeInto(iconField(dialog), '   ');
    await sleep(DEBOUNCE_MS * 2);

    expect(actions.search).not.toHaveBeenCalled();
    expect(resultsGroup(dialog)).toBeNull();
  });

  it('결과는 입력 아래 group "로고 검색 결과"에 버튼(이름 "<제목> 로고 선택")으로 보인다', async () => {
    const dialog = await openCreateForSearch();

    typeInto(iconField(dialog), 'react');

    const group = await within(dialog).findByRole('group', { name: '로고 검색 결과' });
    expect(within(group).getByRole('button', { name: 'React 로고 선택' })).toBeInTheDocument();
    expect(
      within(group).getByRole('button', { name: 'React Router 로고 선택' }),
    ).toBeInTheDocument();
    const logo = within(group)
      .getByRole('button', { name: 'React 로고 선택' })
      .querySelector('svg');
    expect(logo).toHaveAttribute('aria-hidden', 'true');
  });

  it('최대 12개까지 보인다', async () => {
    const dialog = await openCreateForSearch();

    typeInto(iconField(dialog), 'many');

    const group = await within(dialog).findByRole('group', { name: '로고 검색 결과' });
    expect(within(group).getAllByRole('button')).toHaveLength(12);
  });

  it('결과를 누르면 입력값이 그 키가 되고 aria-pressed="true"이며 결과 목록은 그대로다', async () => {
    const dialog = await openCreateForSearch();
    typeInto(iconField(dialog), 'react');
    const group = await within(dialog).findByRole('group', { name: '로고 검색 결과' });
    const before = within(group).getAllByRole('button').length;

    await userEvent.click(within(group).getByRole('button', { name: 'React Router 로고 선택' }));

    expect(iconField(dialog)).toHaveValue('reactrouter');
    const group2 = within(dialog).getByRole('group', { name: '로고 검색 결과' });
    expect(within(group2).getAllByRole('button')).toHaveLength(before);
    expect(within(group2).getByRole('button', { name: 'React Router 로고 선택' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(group2).getByRole('button', { name: 'React 로고 선택' })).not.toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('결과를 누른 뒤 포커스는 그 버튼에 남는다(결과 목록이 다시 만들어지지 않는다)', async () => {
    const dialog = await openCreateForSearch();
    typeInto(iconField(dialog), 'react');
    const group = await within(dialog).findByRole('group', { name: '로고 검색 결과' });
    const pick = within(group).getByRole('button', { name: 'React Router 로고 선택' });

    await userEvent.click(pick);
    await sleep(DEBOUNCE_MS + 100);

    expect(within(dialog).getByRole('button', { name: 'React Router 로고 선택' })).toHaveFocus();
  });

  it('결과를 고른 뒤 새로 검색하지 않아도 되고(목록 유지) 이후 입력을 바꾸면 다시 검색한다', async () => {
    const dialog = await openCreateForSearch();
    typeInto(iconField(dialog), 'react');
    const group = await within(dialog).findByRole('group', { name: '로고 검색 결과' });
    await userEvent.click(within(group).getByRole('button', { name: 'React 로고 선택' }));
    actions.search.mockClear();

    typeInto(iconField(dialog), 'docker');

    await waitFor(() => expect(actions.search).toHaveBeenCalledWith('docker'), { timeout: 2000 });
    expect(
      await within(dialog).findByRole('button', { name: 'Docker 로고 선택' }),
    ).toBeInTheDocument();
  });

  it('입력에서 Enter는 폼 제출이고 결과를 고르지 않는다', async () => {
    const dialog = await openCreateForSearch();
    typeInto(nameField(dialog), '엔터 확인');
    typeInto(iconField(dialog), 'react');
    await within(dialog).findByRole('group', { name: '로고 검색 결과' });

    await userEvent.type(iconField(dialog), '{Enter}');

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(JSON.parse(createCalls()[0]!.body!)).toMatchObject({ iconKey: 'react' });
  });

  it('늦게 온 이전 검색 결과는 버리고 마지막 요청의 결과만 쓴다', async () => {
    const slow = deferred();
    actions.search.mockImplementation(async (query: string) => {
      if (query === 'doc') {
        await slow.gate;
        return ok([CATALOG[3]!]);
      }
      return defaultSearch(query);
    });
    const dialog = await openCreateForSearch();
    typeInto(iconField(dialog), 'doc');
    await waitFor(() => expect(actions.search).toHaveBeenCalledWith('doc'), { timeout: 2000 });
    typeInto(iconField(dialog), 'node');
    expect(
      await within(dialog).findByRole('button', { name: 'Node.js 로고 선택' }),
    ).toBeInTheDocument();

    slow.release();
    await sleep(50);

    expect(within(dialog).getByRole('button', { name: 'Node.js 로고 선택' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Docker 로고 선택' })).toBeNull();
  });

  it('입력을 비우면 이전 결과가 늦게 와도 보이지 않는다', async () => {
    const slow = deferred();
    actions.search.mockImplementation(async () => {
      await slow.gate;
      return ok([CATALOG[1]!]);
    });
    const dialog = await openCreateForSearch();
    typeInto(iconField(dialog), 'react');
    await waitFor(() => expect(actions.search).toHaveBeenCalled(), { timeout: 2000 });
    typeInto(iconField(dialog), '');

    slow.release();
    await sleep(50);

    expect(resultsGroup(dialog)).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'React 로고 선택' })).toBeNull();
  });

  it('창을 닫은 뒤 온 검색 결과가 다시 연 창에 나타나지 않는다', async () => {
    const slow = deferred();
    actions.search.mockImplementation(async () => {
      await slow.gate;
      return ok([CATALOG[1]!]);
    });
    const first = await openCreateForSearch();
    typeInto(iconField(first), 'react');
    await waitFor(() => expect(actions.search).toHaveBeenCalled(), { timeout: 2000 });
    fireEvent.click(within(first).getByRole('button', { name: '취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const second = await openCreate();

    slow.release();
    await sleep(50);

    expect(resultsGroup(second)).toBeNull();
    expect(within(second).queryByRole('button', { name: 'React 로고 선택' })).toBeNull();
    expect(screen.getByRole('dialog', { name: '새 기술' })).toBeInTheDocument();
  });

  it('검색이 실패해도(예외) 안내를 보이고 저장은 할 수 있다 (규약 14)', async () => {
    actions.search.mockImplementation(() => Promise.reject(new Error('search failed')));
    const dialog = await openCreateForSearch();
    await fillCreate(dialog, { name: 'Rust', iconKey: 'rust' });

    expect(
      await within(dialog).findByText(TEXT.searchFailed, {}, { timeout: 2000 }),
    ).toBeInTheDocument();
    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
  });

  it('invalid 응답도 "로고를 찾지 못했습니다…"를 보인다', async () => {
    actions.search.mockImplementation(() => Promise.resolve({ ok: false, reason: 'invalid' }));
    const dialog = await openCreateForSearch();

    typeInto(iconField(dialog), 'react');

    expect(
      await within(dialog).findByText(TEXT.searchFailed, {}, { timeout: 2000 }),
    ).toBeInTheDocument();
  });

  it('unauthorized 응답은 로그인 만료 안내를 보이고 저장은 할 수 있다', async () => {
    actions.search.mockImplementation(() => Promise.resolve({ ok: false, reason: 'unauthorized' }));
    const dialog = await openCreateForSearch();
    await fillCreate(dialog, { name: 'Rust', iconKey: 'rust' });

    expect(
      await within(dialog).findByText(TEXT.searchUnauthorized, {}, { timeout: 2000 }),
    ).toBeInTheDocument();
    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
  });
});

describe('이전 결과를 고른 직후 새 검색 결과가 늦게 와도 고른 것이 유지된다 (규약 11·12)', () => {
  async function openWithReactResults() {
    await openManager();
    const dialog = await openCreate();
    typeInto(iconField(dialog), 'react');
    await within(dialog).findByRole('button', { name: 'React 로고 선택' }, { timeout: 2000 });
    return dialog;
  }

  function expectPickKept(dialog: HTMLElement) {
    expect(iconField(dialog)).toHaveValue('react');
    expect(within(dialog).queryByText(TEXT.noMatch)).toBeNull();
    const group = resultsGroup(dialog)!;
    expect(within(group).getByRole('button', { name: 'React 로고 선택' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      within(group).getByRole('button', { name: 'React Router 로고 선택' }),
    ).toBeInTheDocument();
    expect(within(group).queryByRole('button', { name: 'Docker 로고 선택' })).toBeNull();
    const previews = within(dialog)
      .getAllByText('React')
      .filter((element) => !group.contains(element));
    expect(previews.length).toBeGreaterThan(0);
  }

  it('디바운스 대기 중에 이전 결과를 고르면 그 뒤의 새 검색을 하지 않고 목록·미리보기가 그대로다', async () => {
    const dialog = await openWithReactResults();
    typeInto(iconField(dialog), 'docker');

    await userEvent.click(within(dialog).getByRole('button', { name: 'React 로고 선택' }));
    await sleep(DEBOUNCE_MS + 300);

    expectPickKept(dialog);
  });

  it('검색 요청 중에 이전 결과를 고르면 늦게 온 새 결과를 버리고 목록·미리보기가 그대로다', async () => {
    const slow = deferred();
    actions.search.mockImplementation(async (query: string) => {
      if (query === 'docker') {
        await slow.gate;
        return ok([CATALOG[3]!]);
      }
      return defaultSearch(query);
    });
    const dialog = await openWithReactResults();
    typeInto(iconField(dialog), 'docker');
    await waitFor(() => expect(actions.search).toHaveBeenCalledWith('docker'), { timeout: 2000 });

    await userEvent.click(within(dialog).getByRole('button', { name: 'React 로고 선택' }));
    slow.release();
    await sleep(100);

    expectPickKept(dialog);
  });
});

describe('미리보기·로고 없음 (규약 12)', () => {
  async function openCreateWithKey(iconKey: string) {
    await openManager();
    const dialog = await openCreate();
    typeInto(iconField(dialog), iconKey);
    return dialog;
  }

  it('입력한 키와 정확히 맞는 로고가 있으면 입력 아래에 로고(aria-hidden)와 제목을 보인다', async () => {
    const dialog = await openCreateWithKey('docker');

    await within(dialog).findByRole('group', { name: '로고 검색 결과' }, { timeout: 2000 });
    const group = resultsGroup(dialog)!;
    const previews = within(dialog)
      .getAllByText('Docker')
      .filter((element) => !group.contains(element));
    expect(previews.length).toBeGreaterThan(0);
    const preview = previews[0]!.parentElement!;
    expect(preview.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(within(dialog).queryByText(TEXT.noMatch)).toBeNull();
  });

  it('검색이 끝났고 맞는 로고가 없으면 안내를 aria-live="polite"로 보인다', async () => {
    const dialog = await openCreateWithKey('java');

    const message = await within(dialog).findByText(TEXT.noMatch, {}, { timeout: 2000 });
    expect(message.closest('[aria-live="polite"]')).not.toBeNull();
  });

  it('결과가 있어도 키와 정확히 같은 것이 없으면(rea) 안내를 보인다', async () => {
    const dialog = await openCreateWithKey('rea');

    expect(
      await within(dialog).findByText(TEXT.noMatch, {}, { timeout: 2000 }),
    ).toBeInTheDocument();
  });

  it('검색이 끝나기 전에는 "맞는 로고가 없습니다"를 보이지 않는다', async () => {
    actions.search.mockImplementation(() => pendingForever() as Promise<never>);
    const dialog = await openCreateWithKey('java');
    await waitFor(() => expect(actions.search).toHaveBeenCalled(), { timeout: 2000 });

    expect(within(dialog).queryByText(TEXT.noMatch)).toBeNull();
  });

  it('로고가 없다는 안내가 떠도 그대로 저장할 수 있다', async () => {
    const dialog = await openCreateWithKey('java');
    typeInto(nameField(dialog), 'Java');
    await within(dialog).findByText(TEXT.noMatch, {}, { timeout: 2000 });

    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(JSON.parse(createCalls()[0]!.body!)).toMatchObject({ name: 'Java', iconKey: 'java' });
  });

  it('입력을 비우면 안내가 사라진다', async () => {
    const dialog = await openCreateWithKey('java');
    await within(dialog).findByText(TEXT.noMatch, {}, { timeout: 2000 });

    typeInto(iconField(dialog), '');

    await waitFor(() => expect(within(dialog).queryByText(TEXT.noMatch)).toBeNull());
  });
});

// ───────────────────────── 삭제 (규약 16) ─────────────────────────

describe('삭제 (규약 16)', () => {
  it('확인창(제목·설명)을 보이고 요청은 아직 없다 — 프로젝트 0개', async () => {
    await openManager();

    fireEvent.click(button('React 삭제'));

    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteTitle });
    expect(dialog).toHaveAccessibleDescription('"React" 기술을 삭제합니다. 되돌릴 수 없습니다.');
    expect(deleteCalls()).toHaveLength(0);
  });

  it('About 화면은 프로젝트 수가 있어도 "프로젝트 <n>개에서…" 문구를 붙이지 않는다 (M4-09c 규약 9·10)', async () => {
    await openManager();

    fireEvent.click(button('TypeScript 삭제'));

    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteTitle });
    expect(dialog).toHaveAccessibleDescription(
      '"TypeScript" 기술을 삭제합니다. 되돌릴 수 없습니다.',
    );
  });

  it('확인하면 쿼리 없이 DELETE /api/admin/tech-stacks/{id}를 CSRF와 함께 보낸다', async () => {
    await openManager();
    fireEvent.click(button('React 삭제'));

    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    expect(deleteCalls()[0]!.path).toBe(`${LIST_PATH}/2`);
    expect(hasCsrfHeader(deleteCalls()[0]!)).toBe(true);
  });

  it('응답을 기다리는 동안 확인을 여러 번 눌러도 DELETE는 한 번만 간다', async () => {
    const gate = deferred();
    fake.onDelete = async () => {
      await gate.gate;
      return emptyResponse(204);
    };
    await openManager();
    fireEvent.click(button('React 삭제'));
    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteTitle });
    const confirm = within(dialog).getByRole('button', { name: '확인' });

    fireEvent.click(confirm);
    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    expect(isDisabled(confirm)).toBe(true);
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    expect(deleteCalls()).toHaveLength(1);
    gate.release();
  });

  it('취소하면 요청이 없다', async () => {
    await openManager();
    fireEvent.click(button('React 삭제'));
    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteTitle });

    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deleteCalls()).toHaveLength(0);
  });

  it('204: 닫히고 "기술을 삭제했습니다."를 보이며 행이 사라진다', async () => {
    await openManager();
    fireEvent.click(button('React 삭제'));

    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(within(table()).queryByText('React')).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
  });

  it('204 뒤 ["admin","tech-stacks"]를 다시 불러오고 다른 쿼리는 그대로 둔다', async () => {
    seedUnrelatedQueries();
    await openManager();
    fireEvent.click(button('React 삭제'));

    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(listCalls().length).toBeGreaterThanOrEqual(2));
    expect(isInvalidated(['admin', 'posts', 'list', 1])).toBe(false);
    expect(isInvalidated(['admin', 'categories'])).toBe(false);
  });

  it('404: 닫고 "이미 삭제된 기술입니다."를 알리며 목록을 다시 불러온다', async () => {
    fake.onDelete = () => errorResponse(404, 'TECH_STACK_NOT_FOUND');
    await openManager();
    fireEvent.click(button('React 삭제'));

    await confirmIn(TEXT.deleteTitle);

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.gone);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(listCalls().length).toBeGreaterThanOrEqual(2));
  });

  it('500: 안내를 role="alert"로 보이고 행은 남는다', async () => {
    fake.onDelete = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager();
    fireEvent.click(button('React 삭제'));

    await confirmIn(TEXT.deleteTitle);

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.deleteFailed);
    expect(within(table()).getByText('React')).toBeInTheDocument();
  });

  it('401이면 안내하지 않는다', async () => {
    fake.onDelete = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager();
    fireEvent.click(button('React 삭제'));

    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByText(TEXT.deleteFailed)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// ───────────────────────── 닫힌 창의 요청 응답 (규약 9) ─────────────────────────

// 요청 중에도 취소·Esc는 쓸 수 있다. 앞 요청의 응답은 목록·무효화·표 위 안내에는 반영하되,
// 그 요청을 시작한 창이 이미 닫혔으면 지금 열린 창을 닫지도 바꾸지도 그 안에 오류를 넣지도 않는다.
describe('요청을 시작한 창을 닫은 뒤 응답이 오면 지금 열린 창은 그대로다 (규약 9)', () => {
  async function cancelDialog(title: string) {
    const dialog = screen.queryByRole('dialog', { name: title });
    if (!dialog) return; // 요청을 시작하자마자 창이 닫히는 구현이면 이미 닫혀 있다.
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: title })).toBeNull());
  }

  const stillOpenWith = (title: string, value: string) => {
    const dialog = screen.getByRole('dialog', { name: title });
    expect(nameField(dialog)).toHaveValue(value);
    expect(within(dialog).queryByRole('alert')).toBeNull();
    return dialog;
  };

  it('생성 201: 다른 창(편집)을 닫지 않고, 안내·목록은 반영한다', async () => {
    const gate = deferred();
    fake.onCreate = async () => {
      await gate.gate;
      const created = make(9, ['먼저 만든 기술', 'first-made', 'rust']);
      fake.items = [...fake.items, created];
      return jsonResponse(201, created);
    };
    await openManager();
    const form = await openCreate();
    await fillCreate(form, { name: '먼저 만든 기술', iconKey: 'rust' });
    save(form);
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await cancelDialog('새 기술');
    const edit = await openEdit('React');
    typeInto(nameField(edit), '편집 중인 이름');

    gate.release();

    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    expect(await screen.findByText('먼저 만든 기술')).toBeInTheDocument();
    stillOpenWith('기술 편집', '편집 중인 이름');
  });

  it('편집 200: 새 "새 기술" 창을 닫지 않는다', async () => {
    const gate = deferred();
    fake.onUpdate = async () => {
      await gate.gate;
      fake.items = fake.items.map((item) =>
        item.id === 2 ? { ...item, name: '먼저 바꾼 이름' } : item,
      );
      return jsonResponse(200, fake.items[1]);
    };
    await openManager();
    const edit = await openEdit('React');
    typeInto(nameField(edit), '먼저 바꾼 이름');
    save(edit);
    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    await cancelDialog('기술 편집');
    const form = await openCreate();
    typeInto(nameField(form), '입력 중인 이름');

    gate.release();

    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    stillOpenWith('새 기술', '입력 중인 이름');
  });

  it('생성 409 이름 중복: 새 창에 필드 오류가 들어가지 않는다', async () => {
    const gate = deferred();
    fake.onCreate = async () => {
      await gate.gate;
      return errorResponse(409, 'TECH_STACK_NAME_TAKEN');
    };
    await openManager();
    const form = await openCreate();
    await fillCreate(form, { name: '겹치는 이름', iconKey: 'rust' });
    save(form);
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await cancelDialog('새 기술');
    const second = await openCreate();
    typeInto(nameField(second), '입력 중인 이름');

    gate.release();
    await sleep(50);

    const dialog = stillOpenWith('새 기술', '입력 중인 이름');
    expect(within(dialog).queryByText(TEXT.nameTaken)).toBeNull();
    expect(nameField(dialog)).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('생성 500: 새 창 안에 저장 실패 안내가 들어가지 않는다', async () => {
    const gate = deferred();
    fake.onCreate = async () => {
      await gate.gate;
      return errorResponse(500, 'INTERNAL_ERROR');
    };
    await openManager();
    const form = await openCreate();
    await fillCreate(form, { name: '실패할 이름', iconKey: 'rust' });
    save(form);
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await cancelDialog('새 기술');
    const second = await openCreate();
    typeInto(nameField(second), '입력 중인 이름');

    gate.release();
    await sleep(50);

    const dialog = stillOpenWith('새 기술', '입력 중인 이름');
    expect(within(dialog).queryByText(TEXT.saveFailed)).toBeNull();
  });

  it('삭제 204: 확인창을 취소한 뒤 연 새 창을 닫지 않고, 목록·안내는 반영한다', async () => {
    const gate = deferred();
    fake.onDelete = async () => {
      await gate.gate;
      fake.items = fake.items.filter((item) => item.id !== 5);
      return emptyResponse(204);
    };
    await openManager();
    fireEvent.click(button('Docker 삭제'));
    await confirmIn(TEXT.deleteTitle);
    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    await cancelDialog(TEXT.deleteTitle);
    const form = await openCreate();
    typeInto(nameField(form), '입력 중인 이름');

    gate.release();

    await waitFor(() => expect(within(table()).queryByText('Docker')).toBeNull());
    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
    stillOpenWith('새 기술', '입력 중인 이름');
  });
});

// ───────────────────────── 표 위 안내 지우기 (규약 17) ─────────────────────────

describe('표 위 안내 지우기 (규약 17)', () => {
  it('순서 실패 안내는 다음 순서 동작을 시작하면 지운다', async () => {
    fake.onOrder = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager();
    fireEvent.click(button('Java 위로 이동'));
    await screen.findByText(TEXT.orderFailed);

    fake.onOrder = undefined;
    fireEvent.click(button('Java 위로 이동'));

    await waitFor(() => expect(screen.queryByText(TEXT.orderFailed)).toBeNull());
  });

  it('순서 실패 안내는 Home 노출 스위치를 누르면 지운다', async () => {
    fake.onOrder = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager();
    fireEvent.click(button('Java 위로 이동'));
    await screen.findByText(TEXT.orderFailed);

    fireEvent.click(screen.getByRole('switch', { name: 'React Home 노출' }));

    await waitFor(() => expect(screen.queryByText(TEXT.orderFailed)).toBeNull());
  });

  it('순서 실패 안내는 새 기술 저장을 시작하면 지운다', async () => {
    fake.onOrder = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager();
    fireEvent.click(button('Java 위로 이동'));
    await screen.findByText(TEXT.orderFailed);
    const dialog = await openCreate();
    await fillCreate(dialog, { name: 'Rust', iconKey: 'rust' });

    save(dialog);

    await waitFor(() => expect(screen.queryByText(TEXT.orderFailed)).toBeNull());
  });

  it('Home 노출 성공 안내는 다음 삭제를 시작하면 지운다', async () => {
    await openManager();
    fireEvent.click(screen.getByRole('switch', { name: 'React Home 노출' }));
    await waitFor(() => expect(politeText()).toContain(TEXT.hidden));

    fireEvent.click(button('Docker 삭제'));
    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(politeText()).not.toContain(TEXT.hidden));
  });
});

// ───────────────────────── 늦은 순서 응답 (M5-06b, #261) ─────────────────────────

describe('늦게 온 순서 응답이 그사이 끝난 변경을 되돌리지 않는다 (M5-06b, #261)', () => {
  const homeSwitch = (name: string) => screen.getByRole('switch', { name: `${name} Home 노출` });

  /** 요청을 받은 때의 서버 목록을 응답으로 고정하고 풀 때까지 붙잡는다. */
  function holdOrderSnapshot(status: 200 | 409) {
    const gate = deferred();
    fake.onOrder = async (call) => {
      const ids = bodyOf(call).ids as number[];
      const snapshot = ids.map((id) => fake.items.find((item) => item.id === id)!);
      fake.items = snapshot;
      await gate.gate;
      return status === 200
        ? jsonResponse(200, snapshot)
        : conflict('TECH_STACK_ORDER_OUTDATED', { items: snapshot });
    };
    return gate;
  }

  const flows = [
    {
      name: 'Home 노출 변경',
      run: async () => {
        fireEvent.click(homeSwitch('Java'));
      },
      expectKept: () => expect(homeSwitch('Java')).toHaveAttribute('aria-checked', 'true'),
    },
    {
      name: '편집',
      run: async () => {
        const dialog = await openEdit('Java');
        typeInto(nameField(dialog), 'Java 25');
        save(dialog);
      },
      expectKept: () => expect(rowNames()).toContain('Java 25'),
    },
    {
      name: '삭제',
      run: async () => {
        fireEvent.click(button('Java 삭제'));
        await confirmIn(TEXT.deleteTitle);
      },
      expectKept: () => expect(rowNames()).not.toContain('Java'),
    },
    {
      name: '생성',
      run: async () => {
        const dialog = await openCreate();
        await fillCreate(dialog, { name: 'Rust', iconKey: 'rust' });
        save(dialog);
      },
      expectKept: () => expect(rowNames()).toContain('Rust'),
    },
  ];

  describe.each([200, 409] as const)('순서 %s', (status) => {
    it.each(flows)('$name 뒤에 와도 표를 되돌리지 않고 다시 불러온다', async (flow) => {
      const gate = holdOrderSnapshot(status);
      await openManager();
      fireEvent.click(button('React 위로 이동'));
      await waitFor(() => expect(orderCalls()).toHaveLength(1));
      await flow.run();
      await waitFor(() => expect(listCalls()).toHaveLength(2));
      await waitFor(flow.expectKept);
      const listGate = deferred();
      fake.onList = async () => {
        await listGate.gate;
        return jsonResponse(200, fake.items);
      };

      gate.release();

      await waitFor(() => expect(listCalls()).toHaveLength(3));
      flow.expectKept();
      if (status === 409) expect(screen.getByText(TEXT.orderOutdated)).toBeInTheDocument();
      listGate.release();
      await waitFor(() => expect(rowNames()?.slice(0, 2)).toEqual(['React', 'TypeScript']));
      flow.expectKept();
    });
  });
});
