import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
 * M3-18 ① 선작성: 관리자 카테고리 화면 CategoryManager (지시서 동작 규약 2~14, 필수 검증 성공·거부).
 * - 표(M4-U5부터 순서·이름·글·활성·작업), 순서 위·아래, 활성 스위치, 생성·편집 대화상자, 삭제(확인창 / 글 처리 선택 창).
 * - 요청: GET·POST /api/admin/categories, PATCH /api/admin/categories/{id}·/order, DELETE /api/admin/categories/{id}?postAction=...
 * - 무효화: 생성·편집·활성·순서 → ['admin','categories'], 삭제 204 → 그 키와 ['admin','posts'] 접두.
 * 클릭·입력은 fireEvent로 한다(MediaLibrary 테스트와 같은 방식). 네이티브 <dialog>는 polyfillDialog로 열림 속성만 흉내 낸다.
 * 가짜 서버(FakeCategories)는 테스트마다 새로 만들고, 응답을 바꿔야 할 때 onXxx로 덮어쓴다.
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
  usePathname: () => '/admin/categories',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

const LIST_PATH = '/api/admin/categories';
const ORDER_PATH = '/api/admin/categories/order';
const ORIGIN = 'http://localhost:3000';

const TEXT = {
  loading: '카테고리 목록을 불러오고 있습니다…',
  loadFailed: '카테고리 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '카테고리가 없습니다.',
  orderOutdated: '그사이 카테고리 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  orderFailed: '순서를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  turnedOn: '활성으로 바꿨습니다.',
  turnedOff: '비활성으로 바꿨습니다.',
  created: '카테고리를 만들었습니다.',
  saved: '카테고리를 저장했습니다.',
  deleted: '카테고리를 삭제했습니다.',
  nameInvalid: '이름은 1~50자로 입력해 주세요.',
  slugInvalid: 'slug는 영문 소문자·숫자·하이픈(-)으로 100자까지 입력해 주세요.',
  slugRequired: 'slug를 입력해 주세요.',
  nameTaken: '같은 이름의 카테고리가 있습니다.',
  slugTaken: '이미 쓰는 slug입니다.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  gone: '이미 삭제된 카테고리입니다.',
  deleteBadTarget: '삭제하지 못했습니다. 옮길 카테고리를 다시 골라 주세요.',
  deleteFailed: '카테고리를 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  postsChanged: '그사이 글 수가 바뀌었습니다. 바뀐 수를 확인하고 다시 진행해 주세요.',
  offTitle: '카테고리를 비활성으로 바꿀까요?',
  deleteConfirmTitle: '카테고리를 삭제할까요?',
  pickerTitle: '카테고리 삭제',
  slugHint: '비우면 이름으로 만듭니다',
} as const;

type Category = {
  id: number;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
  postCount: number;
  draftOnlyCount: number;
};

const make = (
  id: number,
  [name, slug]: [string, string],
  extra: Partial<Category> = {},
): Category => ({
  id,
  name,
  slug,
  sortOrder: id - 1,
  isActive: true,
  postCount: 0,
  draftOnlyCount: 0,
  ...extra,
});

/** 백엔드(글 3) · 프론트엔드(글 0) · 일상(비활성, 글 2, 작업본만 1) · 빈 분류(글 0) · DevOps(글 1, 영문 이름). */
const seed = (): Category[] => [
  make(1, ['백엔드', 'backend'], { postCount: 3 }),
  make(2, ['프론트엔드', 'frontend']),
  make(3, ['일상', 'daily'], { isActive: false, postCount: 2, draftOnlyCount: 1 }),
  make(4, ['빈 분류', 'empty-one']),
  make(5, ['DevOps', 'devops'], { postCount: 1 }),
];

// ───────────────────────── 가짜 카테고리 API ─────────────────────────

type Reply = (call: RecordedCall) => Response | Promise<Response>;

const bodyOf = (call: RecordedCall) => JSON.parse(call.body ?? '{}') as Record<string, unknown>;

const conflict = (code: string, extra: Record<string, unknown>): Response =>
  jsonResponse(409, {
    statusCode: 409,
    code,
    message: code,
    path: '/',
    timestamp: new Date(0).toISOString(),
    ...extra,
  });

class FakeCategories {
  items: Category[];
  onList: Reply | undefined;
  onCreate: Reply | undefined;
  onUpdate: Reply | undefined;
  onOrder: Reply | undefined;
  onDelete: Reply | undefined;

  constructor(items: Category[]) {
    this.items = items;
  }

  handle(call: RecordedCall): Response | Promise<Response> {
    const { pathname } = new URL(call.path, ORIGIN);
    if (pathname === LIST_PATH) return this.handleCollection(call);
    if (pathname === ORDER_PATH && call.method === 'PATCH') {
      return this.onOrder ? this.onOrder(call) : this.reorder(call);
    }
    const id = Number(/^\/api\/admin\/categories\/(\d+)$/.exec(pathname)?.[1]);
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
      [String(body.name), String(body.slug ?? `auto-${this.items.length + 1}`)],
      { isActive: body.isActive !== false, sortOrder: this.items.length },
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

// ───────────────────────── 렌더 도구 ─────────────────────────

let fake: FakeCategories;
let client: QueryClient;
let location: LocationMock;

async function loadManager(): Promise<ComponentType> {
  const path = './CategoryManager';
  const loaded = (await import(/* @vite-ignore */ path)) as { CategoryManager: ComponentType };
  return loaded.CategoryManager;
}

async function renderManager() {
  const CategoryManager = await loadManager();
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <CategoryManager />
      </QueryClientProvider>,
    );
  });
}

/** 목록이 그려진 상태로 연다. */
async function openManager() {
  await renderManager();
  await screen.findByText('백엔드');
}

const callsOf = (method: string, matcher: (path: string) => boolean) =>
  http.calls.filter((call) => call.method === method && matcher(call.path));
const listCalls = () => callsOf('GET', (path) => path.split('?')[0] === LIST_PATH);
const createCalls = () => callsOf('POST', (path) => path.split('?')[0] === LIST_PATH);
const orderCalls = () => callsOf('PATCH', (path) => path === ORDER_PATH);
const updateCalls = () =>
  callsOf('PATCH', (path) => /^\/api\/admin\/categories\/\d+$/.test(path.split('?')[0]!));
const deleteCalls = () => http.calls.filter((call) => call.method === 'DELETE');

const table = () => screen.getByRole('table');
const rowOf = (name: string) => within(table()).getByText(name).closest('tr') as HTMLElement;
// 칸 번호·칸 글자에 기대지 않고 줄마다 "<이름> 편집" 버튼의 이름에서 이름을 읽는다(M4-U5: 이름 칸이 이름+slug 두 줄이 된다).
const rowNames = () =>
  within(table())
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      row
        .querySelector('button[aria-label$=" 편집"]')
        ?.getAttribute('aria-label')
        ?.replace(/ 편집$/, ''),
    );
const button = (name: string) => screen.getByRole('button', { name });
const isDisabled = (element: HTMLElement) => (element as HTMLButtonElement).disabled;
const normalized = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '';

const typeInto = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });

async function openFormDialog(openerName: string, title: string) {
  fireEvent.click(button(openerName));
  return screen.findByRole('dialog', { name: title });
}

const nameField = (dialog: HTMLElement) => within(dialog).getByRole('textbox', { name: '이름' });
const slugField = (dialog: HTMLElement) => within(dialog).getByRole('textbox', { name: 'slug' });
const activeBox = (dialog: HTMLElement) => within(dialog).getByRole('checkbox', { name: '활성' });
const save = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole('button', { name: '저장' }));

async function openCreate() {
  return openFormDialog('새 카테고리', '새 카테고리');
}
async function openEdit(name: string) {
  return openFormDialog(`${name} 편집`, '카테고리 편집');
}

async function confirmIn(title: string) {
  const dialog = await screen.findByRole('dialog', { name: title });
  fireEvent.click(within(dialog).getByRole('button', { name: '확인' }));
}

async function openPicker(name: string) {
  fireEvent.click(button(`${name} 삭제`));
  return screen.findByRole('dialog', { name: TEXT.pickerTitle });
}

const radio = (dialog: HTMLElement, name: string) => within(dialog).getByRole('radio', { name });
const pickerDelete = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: '삭제' });
const confirmNameInput = (dialog: HTMLElement) =>
  within(dialog).getByRole('textbox', { name: '확인을 위해 카테고리 이름을 입력하세요' });

const lastDeleteQuery = () => new URL(deleteCalls().at(-1)!.path, ORIGIN).searchParams;

function seedUnrelatedQueries() {
  client.setQueryData(['admin', 'posts', 'list', 1], { items: [] });
  client.setQueryData(['admin', 'media', 'image', 1], { items: [] });
}
const isInvalidated = (key: unknown[]) => client.getQueryState(key)?.isInvalidated === true;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/categories');
  fake = new FakeCategories(seed());
  http.respondWith((call) => fake.handle(call));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  location.restore();
  client.clear();
});

// ───────────────────────── 구조·표 (규약 2·3) ─────────────────────────

describe('제목·표 구조 (규약 2·3)', () => {
  it('h1 "카테고리"와 버튼 "새 카테고리"가 있다', async () => {
    await openManager();

    expect(screen.getByRole('heading', { level: 1, name: '카테고리' })).toBeInTheDocument();
    expect(button('새 카테고리')).toBeInTheDocument();
  });

  it('GET /api/admin/categories를 쿠키와 함께 한 번 부르고 쿼리(페이지)를 붙이지 않는다', async () => {
    await openManager();

    expect(listCalls()).toHaveLength(1);
    expect(listCalls()[0]!.path).toBe(LIST_PATH);
    expect(listCalls()[0]!.credentials).toBe('include');
  });

  it('열 머리는 순서·이름·글·활성·작업이다(slug·글 수 열은 이름 칸·글 칸으로 합쳐졌다) (M4-U5 규약 2)', async () => {
    await openManager();

    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((header) => header.textContent?.trim()),
    ).toEqual(['순서', '이름', '글', '활성', '작업']);
  });

  it('제목 줄에 h1 아래 안내 "공개 사이트에 이 순서대로 보입니다."가 있다 (M4-U5 규약 1)', async () => {
    await openManager();

    const heading = screen.getByRole('heading', { level: 1, name: '카테고리' });
    const guide = screen.getByText('공개 사이트에 이 순서대로 보입니다.', { exact: true });
    expect(guide.className).toMatch(/(?<![\w:-])text-b5\b/);
    expect(guide.className).toMatch(/(?<![\w:-])text-muted\b/);
    expect(heading.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(heading.className).toMatch(/(?<![\w:-])text-admin-title\b/);
  });

  it('서버 순서 그대로 전체를 한 번에 보인다', async () => {
    await openManager();

    expect(rowNames()).toEqual(['백엔드', '프론트엔드', '일상', '빈 분류', 'DevOps']);
  });

  it('이름 칸에 이름과 slug가 두 줄로, 글 칸에 "<postCount>개"가 보인다 (M4-U5 규약 4·7)', async () => {
    await openManager();

    const cells = within(rowOf('백엔드')).getAllByRole('cell');
    expect(within(cells[1]!).getByText('backend', { exact: true })).toBeInTheDocument();
    expect(normalized(cells[2]!)).toBe('3개');
    expect(normalized(within(rowOf('DevOps')).getAllByRole('cell')[2]!)).toBe('1개');
    expect(normalized(within(rowOf('프론트엔드')).getAllByRole('cell')[2]!)).toBe('0개');
  });

  it('draftOnlyCount가 0이면 "작업본만"을 덧붙이지 않는다', async () => {
    await openManager();

    expect(normalized(rowOf('백엔드'))).not.toContain('작업본만');
  });

  it('draftOnlyCount > 0이면 같은 칸에 "2개 · 작업본만 1개"로 덧붙인다 (M4-U5 규약 7)', async () => {
    await openManager();

    expect(normalized(within(rowOf('일상')).getAllByRole('cell')[2]!)).toBe('2개 · 작업본만 1개');
  });

  it('순서 칸에 1부터 번호가 줄마다 보인다 (M4-U5 규약 3)', async () => {
    await openManager();

    ['백엔드', '프론트엔드', '일상', '빈 분류', 'DevOps'].forEach((name, index) => {
      expect(
        within(within(rowOf(name)).getAllByRole('cell')[0]!).getByText(String(index + 1), {
          exact: true,
        }),
      ).toBeInTheDocument();
    });
  });

  it('위·아래·편집·삭제 버튼은 글자 없는 아이콘 버튼이다 (M4-U5 규약 3·9)', async () => {
    await openManager();

    for (const label of ['백엔드 위로 이동', '백엔드 아래로 이동', '백엔드 편집', '백엔드 삭제']) {
      const control = button(label);
      expect(control.textContent?.trim(), label).toBe('');
      expect(control.querySelector('svg'), label).not.toBeNull();
      expect(control, label).toHaveAttribute('title', label);
    }
  });

  it('버튼 이름에 카테고리 이름을 넣는다(위로·아래로·편집·삭제·활성 스위치)', async () => {
    await openManager();

    for (const name of ['백엔드', '일상', 'DevOps']) {
      const row = within(rowOf(name));
      expect(row.getByRole('button', { name: `${name} 위로 이동` })).toBeInTheDocument();
      expect(row.getByRole('button', { name: `${name} 아래로 이동` })).toBeInTheDocument();
      expect(row.getByRole('button', { name: `${name} 편집` })).toBeInTheDocument();
      expect(row.getByRole('button', { name: `${name} 삭제` })).toBeInTheDocument();
      expect(row.getByRole('switch', { name: `${name} 활성` })).toBeInTheDocument();
    }
  });

  it('활성 스위치는 isActive를 aria-checked로 보인다', async () => {
    await openManager();

    expect(screen.getByRole('switch', { name: '백엔드 활성' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('switch', { name: '일상 활성' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('처음에는 대화상자가 열려 있지 않다', async () => {
    await openManager();

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// ───────────────────────── 상태 문구 (규약 4) ─────────────────────────

describe('목록 상태 문구 (규약 4)', () => {
  it('불러오는 동안 aria-live="polite"로 로딩 문구를 보인다', async () => {
    fake.onList = () => pendingForever();
    await renderManager();

    const loading = await screen.findByText(TEXT.loading);
    expect(loading.closest('[aria-live="polite"]')).not.toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('목록 실패는 role="alert"로 알린다', async () => {
    fake.onList = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderManager();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(TEXT.loadFailed);
  });

  it('빈 목록이면 "카테고리가 없습니다."를 보이고 "새 카테고리"는 그대로 있다', async () => {
    fake.items = [];
    await renderManager();

    expect(await screen.findByText(TEXT.empty)).toBeInTheDocument();
    expect(button('새 카테고리')).toBeInTheDocument();
  });

  it('401이면 로그인으로 보내는 중이므로 목록 실패를 안내하지 않는다', async () => {
    fake.onList = () => errorResponse(401, 'UNAUTHORIZED');
    await renderManager();

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByText(TEXT.loadFailed)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// ───────────────────────── 순서 바꾸기 (규약 5) ─────────────────────────

describe('순서 바꾸기 (규약 5)', () => {
  it('맨 위 행의 "위로 이동"과 맨 아래 행의 "아래로 이동"은 disabled다', async () => {
    await openManager();

    expect(isDisabled(button('백엔드 위로 이동'))).toBe(true);
    expect(isDisabled(button('DevOps 아래로 이동'))).toBe(true);
    expect(isDisabled(button('백엔드 아래로 이동'))).toBe(false);
    expect(isDisabled(button('DevOps 위로 이동'))).toBe(false);
    expect(isDisabled(button('일상 위로 이동'))).toBe(false);
    expect(isDisabled(button('일상 아래로 이동'))).toBe(false);
  });

  it('"위로 이동"은 이웃과 자리를 바꾼 ids 전체로 PATCH /order를 보낸다', async () => {
    await openManager();

    fireEvent.click(button('일상 위로 이동'));

    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    const [call] = orderCalls();
    expect(bodyOf(call!)).toEqual({ ids: [1, 3, 2, 4, 5] });
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
  });

  it('"아래로 이동"은 뒤 이웃과 바꾼 ids를 보낸다', async () => {
    await openManager();

    fireEvent.click(button('프론트엔드 아래로 이동'));

    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    expect(bodyOf(orderCalls()[0]!)).toEqual({ ids: [1, 3, 2, 4, 5] });
  });

  it('200이면 응답 목록 순서로 표를 바꾼다', async () => {
    await openManager();

    fireEvent.click(button('일상 위로 이동'));

    await waitFor(() =>
      expect(rowNames()).toEqual(['백엔드', '일상', '프론트엔드', '빈 분류', 'DevOps']),
    );
  });

  it('성공 뒤 포커스는 옮긴 카테고리의 같은 방향(위로) 버튼에 둔다', async () => {
    await openManager();
    button('일상 위로 이동').focus();

    fireEvent.click(button('일상 위로 이동'));

    await waitFor(() => expect(document.activeElement).toBe(button('일상 위로 이동')));
  });

  it('성공 뒤 포커스는 옮긴 카테고리의 같은 방향(아래로) 버튼에 둔다', async () => {
    await openManager();
    button('일상 아래로 이동').focus();

    fireEvent.click(button('일상 아래로 이동'));

    await waitFor(() => expect(document.activeElement).toBe(button('일상 아래로 이동')));
  });

  it('맨 위로 올라가 "위로" 버튼이 disabled가 되면 반대 방향("아래로") 버튼에 포커스를 둔다', async () => {
    await openManager();
    button('프론트엔드 위로 이동').focus();

    fireEvent.click(button('프론트엔드 위로 이동'));

    await waitFor(() => expect(rowNames()[0]).toBe('프론트엔드'));
    await waitFor(() => expect(document.activeElement).toBe(button('프론트엔드 아래로 이동')));
  });

  it('맨 아래로 내려가 "아래로" 버튼이 disabled가 되면 "위로" 버튼에 포커스를 둔다', async () => {
    await openManager();
    button('빈 분류 아래로 이동').focus();

    fireEvent.click(button('빈 분류 아래로 이동'));

    await waitFor(() => expect(rowNames().at(-1)).toBe('빈 분류'));
    await waitFor(() => expect(document.activeElement).toBe(button('빈 분류 위로 이동')));
  });

  it('요청 중에는 모든 순서 버튼이 disabled이고 중복 요청이 나가지 않는다', async () => {
    const gate = deferred();
    fake.onOrder = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };
    await openManager();

    fireEvent.click(button('일상 위로 이동'));

    await waitFor(() => expect(isDisabled(button('백엔드 아래로 이동'))).toBe(true));
    for (const name of ['프론트엔드', '일상', '빈 분류', 'DevOps']) {
      expect(isDisabled(button(`${name} 위로 이동`)), `${name} 위로`).toBe(true);
      expect(isDisabled(button(`${name} 아래로 이동`)), `${name} 아래로`).toBe(true);
    }
    fireEvent.click(button('빈 분류 위로 이동'));
    expect(orderCalls()).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(isDisabled(button('백엔드 아래로 이동'))).toBe(false));
  });

  it('409 CATEGORY_ORDER_OUTDATED: 응답 categories로 표를 바꾸고 안내를 role="alert"로 보인다', async () => {
    const latest = [
      make(9, ['새로 생긴 분류', 'fresh']),
      make(1, ['백엔드', 'backend'], { postCount: 3, sortOrder: 1 }),
    ];
    fake.onOrder = () => conflict('CATEGORY_ORDER_OUTDATED', { categories: latest });
    await openManager();

    fireEvent.click(button('일상 위로 이동'));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(TEXT.orderOutdated);
    await waitFor(() => expect(rowNames()).toEqual(['새로 생긴 분류', '백엔드']));
  });

  it('그 밖의 실패(500)는 안내만 하고 표는 그대로다', async () => {
    fake.onOrder = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager();

    fireEvent.click(button('일상 위로 이동'));

    expect(await screen.findByText(TEXT.orderFailed)).toBeInTheDocument();
    expect(rowNames()).toEqual(['백엔드', '프론트엔드', '일상', '빈 분류', 'DevOps']);
    expect(isDisabled(button('일상 위로 이동'))).toBe(false);
  });

  it('401이면 로그인으로 보내는 중이므로 실패를 안내하지 않는다', async () => {
    fake.onOrder = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager();

    fireEvent.click(button('일상 위로 이동'));

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByText(TEXT.orderFailed)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('성공하면 ["admin","categories"]를 무효화하거나 응답으로 바꾸고 다른 쿼리는 건드리지 않는다', async () => {
    seedUnrelatedQueries();
    await openManager();

    fireEvent.click(button('일상 위로 이동'));

    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    await waitFor(() =>
      expect(rowNames()).toEqual(['백엔드', '일상', '프론트엔드', '빈 분류', 'DevOps']),
    );
    expect(isInvalidated(['admin', 'posts', 'list', 1])).toBe(false);
    expect(isInvalidated(['admin', 'media', 'image', 1])).toBe(false);
  });
});

// ───────────────────────── 활성 스위치 (규약 6) ─────────────────────────

describe('활성 스위치 (규약 6)', () => {
  it('켜기: 확인창 없이 바로 PATCH {isActive: true}를 보낸다', async () => {
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    const [call] = updateCalls();
    expect(call!.path).toBe('/api/admin/categories/3');
    expect(bodyOf(call!)).toEqual({ isActive: true });
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('켜기 성공: 성공 안내 "활성으로 바꿨습니다."를 aria-live="polite"로 보이고 스위치가 켜진다', async () => {
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));

    await waitFor(() => expect(politeText()).toContain(TEXT.turnedOn));
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: '일상 활성' })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    );
  });

  it('끄기, 글이 있으면: 확인창(제목·설명)을 먼저 보이고 요청은 아직 없다', async () => {
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: '백엔드 활성' }));

    const dialog = await screen.findByRole('dialog', { name: TEXT.offTitle });
    expect(dialog).toHaveTextContent('글 3개가 공개 사이트에서 숨겨집니다. 다시 켜면 돌아옵니다.');
    expect(updateCalls()).toHaveLength(0);
  });

  it('끄기 확인: PATCH {isActive: false}를 보내고 "비활성으로 바꿨습니다."를 보인다', async () => {
    await openManager();
    fireEvent.click(screen.getByRole('switch', { name: '백엔드 활성' }));

    await confirmIn(TEXT.offTitle);

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(updateCalls()[0]!.path).toBe('/api/admin/categories/1');
    expect(bodyOf(updateCalls()[0]!)).toEqual({ isActive: false });
    await waitFor(() => expect(politeText()).toContain(TEXT.turnedOff));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('끄기 취소: 요청이 없고 스위치는 켜진 채다', async () => {
    await openManager();
    fireEvent.click(screen.getByRole('switch', { name: '백엔드 활성' }));
    const dialog = await screen.findByRole('dialog', { name: TEXT.offTitle });

    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updateCalls()).toHaveLength(0);
    expect(screen.getByRole('switch', { name: '백엔드 활성' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('끄기, 글이 0개면: 확인창 없이 바로 보낸다', async () => {
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: '프론트엔드 활성' }));

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(bodyOf(updateCalls()[0]!)).toEqual({ isActive: false });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('요청 중에는 그 스위치가 disabled이고 중복 요청이 나가지 않는다', async () => {
    const gate = deferred();
    fake.onUpdate = async () => {
      await gate.gate;
      return jsonResponse(200, { ...fake.items[2]!, isActive: true });
    };
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));

    await waitFor(() => expect(screen.getByRole('switch', { name: '일상 활성' })).toBeDisabled());
    fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));
    expect(updateCalls()).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(screen.getByRole('switch', { name: '일상 활성' })).toBeEnabled());
  });

  // Codex r1 지적 2: 단일 mutation을 행들이 공유해 다른 행을 누르면 앞 행의 요청 중 잠금이 풀렸다.
  describe('행별 요청 중 잠금 (Codex r1)', () => {
    const patchTo = (id: number) =>
      updateCalls().filter((call) => call.path === `/api/admin/categories/${id}`);
    const gates = () =>
      ({ 3: deferred(), 2: deferred() }) as Record<number, ReturnType<typeof deferred>>;

    function delayPerRow(held: Record<number, ReturnType<typeof deferred>>) {
      fake.onUpdate = async (call) => {
        const id = Number(call.path.split('/').at(-1));
        await held[id]!.gate;
        const patch = bodyOf(call);
        fake.items = fake.items.map((item) => (item.id === id ? { ...item, ...patch } : item));
        return jsonResponse(
          200,
          fake.items.find((item) => item.id === id),
        );
      };
    }

    it('A 요청 중에 B를 토글해도 A 스위치는 disabled이고 A를 다시 눌러도 A로 가는 PATCH는 1번이다', async () => {
      const held = gates();
      delayPerRow(held);
      await openManager();

      fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));
      await waitFor(() => expect(screen.getByRole('switch', { name: '일상 활성' })).toBeDisabled());
      fireEvent.click(screen.getByRole('switch', { name: '프론트엔드 활성' }));
      await waitFor(() => expect(patchTo(2)).toHaveLength(1));

      expect(screen.getByRole('switch', { name: '일상 활성' })).toBeDisabled();
      fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));
      expect(patchTo(3)).toHaveLength(1);
      held[3]!.release();
      held[2]!.release();
      await waitFor(() => expect(screen.getByRole('switch', { name: '일상 활성' })).toBeEnabled());
    });

    it('B가 먼저 끝나도 A는 아직 disabled이고, A가 끝나면 활성화된다', async () => {
      const held = gates();
      delayPerRow(held);
      await openManager();
      fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));
      await waitFor(() => expect(screen.getByRole('switch', { name: '일상 활성' })).toBeDisabled());
      fireEvent.click(screen.getByRole('switch', { name: '프론트엔드 활성' }));
      await waitFor(() => expect(patchTo(2)).toHaveLength(1));

      held[2]!.release();
      await waitFor(() =>
        expect(screen.getByRole('switch', { name: '프론트엔드 활성' })).toBeEnabled(),
      );

      expect(screen.getByRole('switch', { name: '일상 활성' })).toBeDisabled();
      fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));
      expect(patchTo(3)).toHaveLength(1);
      held[3]!.release();
      await waitFor(() => expect(screen.getByRole('switch', { name: '일상 활성' })).toBeEnabled());
    });

    it('A가 먼저 끝나면 A만 활성화되고 B는 계속 disabled이다', async () => {
      const held = gates();
      delayPerRow(held);
      await openManager();
      fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));
      await waitFor(() => expect(screen.getByRole('switch', { name: '일상 활성' })).toBeDisabled());
      fireEvent.click(screen.getByRole('switch', { name: '프론트엔드 활성' }));
      await waitFor(() => expect(patchTo(2)).toHaveLength(1));

      held[3]!.release();
      await waitFor(() => expect(screen.getByRole('switch', { name: '일상 활성' })).toBeEnabled());

      expect(screen.getByRole('switch', { name: '프론트엔드 활성' })).toBeDisabled();
      held[2]!.release();
      await waitFor(() =>
        expect(screen.getByRole('switch', { name: '프론트엔드 활성' })).toBeEnabled(),
      );
    });
  });

  it('성공하면 ["admin","categories"]를 무효화(다시 불러오기)하고 글 목록 쿼리는 그대로 둔다', async () => {
    seedUnrelatedQueries();
    await openManager();
    const before = listCalls().length;

    fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));

    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    expect(isInvalidated(['admin', 'posts', 'list', 1])).toBe(false);
  });

  it('404면 "이미 삭제된 카테고리입니다."를 알린다', async () => {
    fake.onUpdate = () => errorResponse(404, 'CATEGORY_NOT_FOUND');
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));

    expect(await screen.findByText(TEXT.gone)).toBeInTheDocument();
  });

  it('401이면 안내하지 않는다', async () => {
    fake.onUpdate = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager();

    fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// ───────────────────────── 생성 (규약 7~9) ─────────────────────────

describe('새 카테고리 대화상자 (규약 7)', () => {
  it('"새 카테고리"를 누르면 모달이 열리고 이름·slug·활성(기본 켬)·취소·저장이 있다', async () => {
    await openManager();

    const dialog = await openCreate();

    expect(nameField(dialog)).toHaveValue('');
    expect(slugField(dialog)).toHaveValue('');
    expect(activeBox(dialog)).toBeChecked();
    expect(within(dialog).getByRole('button', { name: '취소' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '저장' })).toBeInTheDocument();
    expect(dialog).toHaveTextContent(TEXT.slugHint);
  });

  it('"취소"는 요청 없이 닫는다', async () => {
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '버리는 값');

    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(createCalls()).toHaveLength(0);
  });

  it('다시 열면 이전에 입력한 값이 남아 있지 않다', async () => {
    await openManager();
    const first = await openCreate();
    typeInto(nameField(first), '남으면 안 되는 값');
    fireEvent.click(within(first).getByRole('button', { name: '취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const second = await openCreate();

    expect(nameField(second)).toHaveValue('');
  });
});

describe('생성 보내기 (규약 8·9)', () => {
  it('slug를 비우면 이름(앞뒤 공백 제거)·isActive만 보내고 slug는 보내지 않는다', async () => {
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '  새 분류  ');

    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    const [call] = createCalls();
    expect(bodyOf(call!)).toEqual({ name: '새 분류', isActive: true });
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
  });

  it('slug를 직접 입력하면 함께 보낸다', async () => {
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '새 분류');
    typeInto(slugField(dialog), 'my-new');

    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(bodyOf(createCalls()[0]!)).toEqual({ name: '새 분류', slug: 'my-new', isActive: true });
  });

  it('활성을 끄고 만들면 isActive: false를 보낸다', async () => {
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '숨김 분류');
    fireEvent.click(activeBox(dialog));

    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(bodyOf(createCalls()[0]!)).toEqual({ name: '숨김 분류', isActive: false });
  });

  it('201: 대화상자가 닫히고 "카테고리를 만들었습니다."를 보이며 새 행이 나타난다', async () => {
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '새 분류');

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(politeText()).toContain(TEXT.created);
    expect(await screen.findByText('새 분류')).toBeInTheDocument();
  });

  it('201 뒤 ["admin","categories"]를 다시 불러온다(글 목록 쿼리는 그대로)', async () => {
    seedUnrelatedQueries();
    await openManager();
    const before = listCalls().length;
    const dialog = await openCreate();
    typeInto(nameField(dialog), '새 분류');

    save(dialog);

    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    expect(isInvalidated(['admin', 'posts', 'list', 1])).toBe(false);
  });

  it('요청 중에는 "저장"이 disabled이고 중복 요청이 나가지 않는다', async () => {
    const gate = deferred();
    fake.onCreate = async () => {
      await gate.gate;
      return jsonResponse(201, make(9, ['새 분류', 'new']));
    };
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '새 분류');

    save(dialog);

    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: '저장' })).toBeDisabled(),
    );
    save(dialog);
    expect(createCalls()).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('입력 검사: 보내기 전에 막는다 (규약 8)', () => {
  const describedMessage = (field: HTMLElement) =>
    field
      .getAttribute('aria-describedby')
      ?.split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');

  it('이름이 비어 있으면 오류 문구를 보이고 요청하지 않는다', async () => {
    await openManager();
    const dialog = await openCreate();

    save(dialog);

    expect(await within(dialog).findByText(TEXT.nameInvalid)).toBeInTheDocument();
    expect(createCalls()).toHaveLength(0);
    expect(screen.getByRole('dialog', { name: '새 카테고리' })).toBeInTheDocument();
  });

  it('오류가 난 이름 필드는 aria-invalid이고 aria-describedby로 오류 문구와 이어진다', async () => {
    await openManager();
    const dialog = await openCreate();

    save(dialog);

    await within(dialog).findByText(TEXT.nameInvalid);
    expect(nameField(dialog)).toHaveAttribute('aria-invalid', 'true');
    expect(describedMessage(nameField(dialog))).toContain(TEXT.nameInvalid);
  });

  it('공백뿐인 이름·51자 이름은 요청하지 않는다', async () => {
    await openManager();
    const dialog = await openCreate();

    typeInto(nameField(dialog), '   ');
    save(dialog);
    await within(dialog).findByText(TEXT.nameInvalid);
    typeInto(nameField(dialog), '가'.repeat(51));
    save(dialog);

    expect(within(dialog).getByText(TEXT.nameInvalid)).toBeInTheDocument();
    expect(createCalls()).toHaveLength(0);
  });

  it('이름 50자는 통과해 요청한다', async () => {
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '가'.repeat(50));

    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
  });

  it('slug 형식이 틀리면(대문자) 오류 문구를 보이고 요청하지 않는다', async () => {
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '이름');
    typeInto(slugField(dialog), 'Bad Slug');

    save(dialog);

    expect(await within(dialog).findByText(TEXT.slugInvalid)).toBeInTheDocument();
    expect(slugField(dialog)).toHaveAttribute('aria-invalid', 'true');
    expect(describedMessage(slugField(dialog))).toContain(TEXT.slugInvalid);
    expect(createCalls()).toHaveLength(0);
  });

  it('slug 101자는 요청하지 않고 100자는 요청한다', async () => {
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '이름');
    typeInto(slugField(dialog), 'a'.repeat(101));

    save(dialog);
    await within(dialog).findByText(TEXT.slugInvalid);
    expect(createCalls()).toHaveLength(0);

    typeInto(slugField(dialog), 'a'.repeat(100));
    save(dialog);
    await waitFor(() => expect(createCalls()).toHaveLength(1));
  });
});

describe('생성 실패 (규약 9)', () => {
  it('409 CATEGORY_NAME_TAKEN: 이름 필드에 오류를 보이고 대화상자를 유지한다', async () => {
    fake.onCreate = () => conflict('CATEGORY_NAME_TAKEN', {});
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '백엔드');

    save(dialog);

    expect(await within(dialog).findByText(TEXT.nameTaken)).toBeInTheDocument();
    expect(nameField(dialog)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('dialog', { name: '새 카테고리' })).toBeInTheDocument();
    expect(nameField(dialog)).toHaveValue('백엔드');
  });

  it('409 CATEGORY_SLUG_TAKEN: slug 필드에 오류를 보이고 대화상자를 유지한다', async () => {
    fake.onCreate = () => conflict('CATEGORY_SLUG_TAKEN', {});
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '다른 이름');
    typeInto(slugField(dialog), 'backend');

    save(dialog);

    expect(await within(dialog).findByText(TEXT.slugTaken)).toBeInTheDocument();
    expect(slugField(dialog)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('dialog', { name: '새 카테고리' })).toBeInTheDocument();
  });

  it('409 뒤 고쳐서 다시 저장할 수 있다(저장 버튼이 다시 켜진다)', async () => {
    let calls = 0;
    fake.onCreate = (call) => {
      calls += 1;
      return calls === 1
        ? conflict('CATEGORY_NAME_TAKEN', {})
        : jsonResponse(201, make(9, [String(bodyOf(call).name), 'x']));
    };
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '백엔드');
    save(dialog);
    await within(dialog).findByText(TEXT.nameTaken);

    typeInto(nameField(dialog), '백엔드 2');
    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(createCalls()).toHaveLength(2);
  });

  it.each([
    [400, 'VALIDATION_FAILED'],
    [500, 'INTERNAL_ERROR'],
  ])(
    '%i는 대화상자 안 role="alert"에 "저장하지 못했습니다."를 보이고 유지한다',
    async (status, code) => {
      fake.onCreate = () => errorResponse(status, code);
      await openManager();
      const dialog = await openCreate();
      typeInto(nameField(dialog), '새 분류');

      save(dialog);

      const alert = await within(dialog).findByRole('alert');
      expect(alert).toHaveTextContent(TEXT.saveFailed);
      expect(screen.getByRole('dialog', { name: '새 카테고리' })).toBeInTheDocument();
    },
  );

  it('401이면 안내하지 않는다', async () => {
    fake.onCreate = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '새 분류');

    save(dialog);

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByText(TEXT.saveFailed)).toBeNull();
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });
});

// ───────────────────────── 편집 (규약 7·9) ─────────────────────────

describe('편집 대화상자 (규약 7·9)', () => {
  it('지금 값(이름·slug·활성)으로 채워 열린다', async () => {
    await openManager();

    const dialog = await openEdit('일상');

    expect(nameField(dialog)).toHaveValue('일상');
    expect(slugField(dialog)).toHaveValue('daily');
    expect(activeBox(dialog)).not.toBeChecked();
  });

  it('이름만 바꾸면 이름만 보낸다(slug는 그대로)', async () => {
    await openManager();
    const dialog = await openEdit('백엔드');
    typeInto(nameField(dialog), '서버');

    save(dialog);

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    const [call] = updateCalls();
    expect(call!.path).toBe('/api/admin/categories/1');
    expect(bodyOf(call!)).toEqual({ name: '서버' });
    expect(hasCsrfHeader(call!)).toBe(true);
  });

  it('slug만 바꾸면 slug만 보낸다', async () => {
    await openManager();
    const dialog = await openEdit('프론트엔드');
    typeInto(slugField(dialog), 'fe');

    save(dialog);

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(bodyOf(updateCalls()[0]!)).toEqual({ slug: 'fe' });
  });

  it('활성만 켜면 isActive: true만 보낸다(확인창 없음)', async () => {
    await openManager();
    const dialog = await openEdit('일상');
    fireEvent.click(activeBox(dialog));

    save(dialog);

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(bodyOf(updateCalls()[0]!)).toEqual({ isActive: true });
    expect(screen.queryByRole('dialog', { name: TEXT.offTitle })).toBeNull();
  });

  it('바뀐 것이 없으면 요청 없이 닫는다', async () => {
    await openManager();
    const dialog = await openEdit('백엔드');

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updateCalls()).toHaveLength(0);
  });

  it('이름의 앞뒤 공백만 바꾼 것은 바뀐 것으로 치지 않는다', async () => {
    await openManager();
    const dialog = await openEdit('백엔드');
    typeInto(nameField(dialog), '  백엔드  ');

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updateCalls()).toHaveLength(0);
  });

  it('slug를 비우면 보내지 않고 "slug를 입력해 주세요."를 보인다', async () => {
    await openManager();
    const dialog = await openEdit('백엔드');
    typeInto(slugField(dialog), '');

    save(dialog);

    expect(await within(dialog).findByText(TEXT.slugRequired)).toBeInTheDocument();
    expect(slugField(dialog)).toHaveAttribute('aria-invalid', 'true');
    expect(updateCalls()).toHaveLength(0);
    expect(screen.getByRole('dialog', { name: '카테고리 편집' })).toBeInTheDocument();
  });

  it('이름을 지우면 이름 오류를 보이고 요청하지 않는다', async () => {
    await openManager();
    const dialog = await openEdit('백엔드');
    typeInto(nameField(dialog), '');

    save(dialog);

    expect(await within(dialog).findByText(TEXT.nameInvalid)).toBeInTheDocument();
    expect(updateCalls()).toHaveLength(0);
  });

  it('200: 닫히고 "카테고리를 저장했습니다."를 보이며 표가 바뀐다', async () => {
    await openManager();
    const dialog = await openEdit('백엔드');
    typeInto(nameField(dialog), '서버');

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(politeText()).toContain(TEXT.saved);
    expect(await screen.findByText('서버')).toBeInTheDocument();
  });

  it('409 이름·slug 중복은 각 필드 오류로 보이고 대화상자를 유지한다', async () => {
    fake.onUpdate = () => conflict('CATEGORY_NAME_TAKEN', {});
    await openManager();
    const dialog = await openEdit('백엔드');
    typeInto(nameField(dialog), '프론트엔드');
    save(dialog);
    expect(await within(dialog).findByText(TEXT.nameTaken)).toBeInTheDocument();

    fake.onUpdate = () => conflict('CATEGORY_SLUG_TAKEN', {});
    typeInto(slugField(dialog), 'frontend');
    save(dialog);

    expect(await within(dialog).findByText(TEXT.slugTaken)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '카테고리 편집' })).toBeInTheDocument();
  });

  it('404: 대화상자를 닫고 role="alert"로 "이미 삭제된 카테고리입니다."를 보인다', async () => {
    fake.onUpdate = () => errorResponse(404, 'CATEGORY_NOT_FOUND');
    await openManager();
    const dialog = await openEdit('백엔드');
    typeInto(nameField(dialog), '서버');

    save(dialog);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(TEXT.gone);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it.each([
    [400, 'VALIDATION_FAILED'],
    [500, 'INTERNAL_ERROR'],
  ])('%i는 대화상자 안 role="alert"에 "저장하지 못했습니다."를 보인다', async (status, code) => {
    fake.onUpdate = () => errorResponse(status, code);
    await openManager();
    const dialog = await openEdit('백엔드');
    typeInto(nameField(dialog), '서버');

    save(dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(TEXT.saveFailed);
  });

  it('401이면 안내하지 않는다', async () => {
    fake.onUpdate = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager();
    const dialog = await openEdit('백엔드');
    typeInto(nameField(dialog), '서버');

    save(dialog);

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByText(TEXT.saveFailed)).toBeNull();
  });
});

describe('편집에서 활성을 끌 때 (규약 7)', () => {
  it('글이 있으면 저장 전에 비활성 확인창을 거치고, 확인하면 바뀐 필드를 보낸다', async () => {
    await openManager();
    const dialog = await openEdit('백엔드');
    typeInto(nameField(dialog), '서버');
    fireEvent.click(activeBox(dialog));

    save(dialog);

    const confirm = await screen.findByRole('dialog', { name: TEXT.offTitle });
    expect(confirm).toHaveTextContent('글 3개가 공개 사이트에서 숨겨집니다.');
    expect(updateCalls()).toHaveLength(0);
    fireEvent.click(within(confirm).getByRole('button', { name: '확인' }));
    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(bodyOf(updateCalls()[0]!)).toEqual({ name: '서버', isActive: false });
  });

  it('확인창에서 취소하면 요청이 나가지 않는다', async () => {
    await openManager();
    const dialog = await openEdit('백엔드');
    fireEvent.click(activeBox(dialog));
    save(dialog);
    const confirm = await screen.findByRole('dialog', { name: TEXT.offTitle });

    fireEvent.click(within(confirm).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: TEXT.offTitle })).toBeNull());
    expect(updateCalls()).toHaveLength(0);
  });

  it('확인창에서 취소하면 편집 창으로 돌아오고 입력한 값은 그대로이며 요청은 없다 (오케스트레이터 확정)', async () => {
    await openManager();
    const dialog = await openEdit('백엔드');
    typeInto(nameField(dialog), '서버');
    fireEvent.click(activeBox(dialog));
    save(dialog);
    const confirm = await screen.findByRole('dialog', { name: TEXT.offTitle });

    fireEvent.click(within(confirm).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: TEXT.offTitle })).toBeNull());
    const edit = screen.getByRole('dialog', { name: '카테고리 편집' });
    expect(nameField(edit)).toHaveValue('서버');
    expect(activeBox(edit)).not.toBeChecked();
    expect(updateCalls()).toHaveLength(0);
  });

  it('글이 0개면 확인창 없이 바로 저장한다', async () => {
    await openManager();
    const dialog = await openEdit('프론트엔드');
    fireEvent.click(activeBox(dialog));

    save(dialog);

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(bodyOf(updateCalls()[0]!)).toEqual({ isActive: false });
    expect(screen.queryByRole('dialog', { name: TEXT.offTitle })).toBeNull();
  });
});

// ───────────────────────── 삭제 — 참조 없음 (규약 10) ─────────────────────────

describe('삭제: 참조가 없을 때 (규약 10)', () => {
  it('확인창(제목·설명)을 보이고 요청은 아직 없다', async () => {
    await openManager();

    fireEvent.click(button('빈 분류 삭제'));

    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteConfirmTitle });
    expect(dialog).toHaveTextContent('"빈 분류" 카테고리를 삭제합니다. 되돌릴 수 없습니다.');
    expect(deleteCalls()).toHaveLength(0);
  });

  it('확인하면 쿼리 없이 DELETE /api/admin/categories/{id}를 보낸다', async () => {
    await openManager();
    fireEvent.click(button('빈 분류 삭제'));

    await confirmIn(TEXT.deleteConfirmTitle);

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    const [call] = deleteCalls();
    expect(call!.path).toBe('/api/admin/categories/4');
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
  });

  // Codex r1 지적 1: 참조 없는 삭제 확인에는 진행 상태·재진입 검사가 없어 응답 전에 확인을 반복하면 DELETE가 여러 번 갔다.
  it('응답을 기다리는 동안 확인을 여러 번 눌러도 DELETE는 한 번만 간다', async () => {
    const gate = deferred();
    fake.onDelete = async () => {
      await gate.gate;
      return emptyResponse(204);
    };
    await openManager();
    fireEvent.click(button('빈 분류 삭제'));
    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteConfirmTitle });
    const confirm = within(dialog).getByRole('button', { name: '확인' });

    fireEvent.click(confirm);
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(deleteCalls().length).toBeGreaterThan(0));
    fireEvent.click(confirm);

    expect(deleteCalls()).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
    expect(deleteCalls()).toHaveLength(1);
  });

  it('취소하면 요청이 없다', async () => {
    await openManager();
    fireEvent.click(button('빈 분류 삭제'));
    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteConfirmTitle });

    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deleteCalls()).toHaveLength(0);
    expect(screen.getByText('빈 분류')).toBeInTheDocument();
  });

  it('204: 닫히고 "카테고리를 삭제했습니다."를 보이며 행이 사라진다', async () => {
    await openManager();
    fireEvent.click(button('빈 분류 삭제'));

    await confirmIn(TEXT.deleteConfirmTitle);

    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
    await waitFor(() => expect(within(table()).queryByText('빈 분류')).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('204 뒤 ["admin","categories"]와 글 목록 ["admin","posts"] 접두 쿼리를 무효화한다(미디어는 그대로)', async () => {
    seedUnrelatedQueries();
    await openManager();
    fireEvent.click(button('빈 분류 삭제'));

    await confirmIn(TEXT.deleteConfirmTitle);

    await waitFor(() => expect(isInvalidated(['admin', 'posts', 'list', 1])).toBe(true));
    expect(isInvalidated(['admin', 'media', 'image', 1])).toBe(false);
  });

  it('409 CATEGORY_HAS_POSTS: 응답의 수로 글 처리 선택 창을 연다', async () => {
    fake.onDelete = () => conflict('CATEGORY_HAS_POSTS', { postCount: 4, draftOnlyCount: 2 });
    await openManager();
    fireEvent.click(button('빈 분류 삭제'));

    await confirmIn(TEXT.deleteConfirmTitle);

    const picker = await screen.findByRole('dialog', { name: TEXT.pickerTitle });
    expect(picker).toHaveTextContent('"빈 분류"에 글 4개가 있습니다.');
    expect(picker).toHaveTextContent(
      '작업본에서만 이 카테고리를 고른 글 2개는 작업본의 카테고리가 비워집니다.',
    );
    expect(deleteCalls()).toHaveLength(1);
  });

  it('404: 닫고 "이미 삭제된 카테고리입니다."를 알리며 목록을 다시 불러온다', async () => {
    fake.onDelete = () => {
      fake.items = fake.items.filter((item) => item.id !== 4);
      return errorResponse(404, 'CATEGORY_NOT_FOUND');
    };
    await openManager();
    const before = listCalls().length;
    fireEvent.click(button('빈 분류 삭제'));

    await confirmIn(TEXT.deleteConfirmTitle);

    expect(await screen.findByText(TEXT.gone)).toBeInTheDocument();
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    await waitFor(() => expect(within(table()).queryByText('빈 분류')).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('500: 안내를 보이고 행은 남는다', async () => {
    fake.onDelete = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager();
    fireEvent.click(button('빈 분류 삭제'));

    await confirmIn(TEXT.deleteConfirmTitle);

    expect(await screen.findByText(TEXT.deleteFailed)).toBeInTheDocument();
    expect(within(table()).getByText('빈 분류')).toBeInTheDocument();
  });

  it('401이면 안내하지 않는다', async () => {
    fake.onDelete = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager();
    fireEvent.click(button('빈 분류 삭제'));

    await confirmIn(TEXT.deleteConfirmTitle);

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByText(TEXT.deleteFailed)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// ───────────────────────── 삭제 — 글 처리 선택 창 (규약 11) ─────────────────────────

describe('삭제: 글 처리 선택 창 (규약 11)', () => {
  it('글이 있으면 확인창 없이 바로 "카테고리 삭제" 창을 열고 설명에 글 수를 보인다', async () => {
    await openManager();

    const dialog = await openPicker('백엔드');

    expect(dialog).toHaveTextContent('"백엔드"에 글 3개가 있습니다.');
    expect(dialog).not.toHaveTextContent('작업본에서만');
    expect(screen.queryByRole('dialog', { name: TEXT.deleteConfirmTitle })).toBeNull();
    expect(deleteCalls()).toHaveLength(0);
  });

  it('draftOnlyCount > 0이면 작업본 안내 문장을 덧붙인다', async () => {
    await openManager();

    const dialog = await openPicker('일상');

    expect(dialog).toHaveTextContent('"일상"에 글 2개가 있습니다.');
    expect(dialog).toHaveTextContent(
      '작업본에서만 이 카테고리를 고른 글 1개는 작업본의 카테고리가 비워집니다.',
    );
  });

  it('공개본 글이 0개여도 작업본만 이 카테고리를 고른 글이 있으면 선택 창을 연다', async () => {
    fake.items = [
      make(1, ['작업본 전용', 'draft-only'], { postCount: 0, draftOnlyCount: 2 }),
      make(2, ['다른 분류', 'other']),
    ];
    await renderManager();
    await screen.findByText('작업본 전용');

    fireEvent.click(button('작업본 전용 삭제'));

    expect(await screen.findByRole('dialog', { name: TEXT.pickerTitle })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: TEXT.deleteConfirmTitle })).toBeNull();
  });

  it('"글 처리" 그룹에 라디오 세 개가 있고 기본 선택이 없으며 "삭제"는 disabled다', async () => {
    await openManager();

    const dialog = await openPicker('백엔드');

    const group = within(dialog).getByRole('group', { name: '글 처리' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((item) => item.closest('label')?.textContent?.trim())).toEqual([
      '카테고리 없음으로',
      '다른 카테고리로 이동',
      '글까지 삭제',
    ]);
    radios.forEach((item) => expect(item).not.toBeChecked());
    expect(pickerDelete(dialog)).toBeDisabled();
    expect(within(dialog).queryByRole('combobox')).toBeNull();
    expect(within(dialog).queryByRole('textbox')).toBeNull();
  });

  it('"취소"는 요청 없이 닫는다', async () => {
    await openManager();
    const dialog = await openPicker('백엔드');

    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deleteCalls()).toHaveLength(0);
  });

  it('UNSET: "카테고리 없음으로"를 고르면 삭제할 수 있고 postAction=UNSET만 보낸다', async () => {
    await openManager();
    const dialog = await openPicker('백엔드');

    fireEvent.click(radio(dialog, '카테고리 없음으로'));
    expect(pickerDelete(dialog)).toBeEnabled();
    fireEvent.click(pickerDelete(dialog));

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    expect(deleteCalls()[0]!.path.split('?')[0]).toBe('/api/admin/categories/1');
    expect([...lastDeleteQuery().entries()]).toEqual([['postAction', 'UNSET']]);
    expect(hasCsrfHeader(deleteCalls()[0]!)).toBe(true);
  });

  it('MOVE: 고르기 전에는 "삭제"가 disabled이고 select의 기본값은 빈 값 "선택하세요"다', async () => {
    await openManager();
    const dialog = await openPicker('백엔드');

    fireEvent.click(radio(dialog, '다른 카테고리로 이동'));

    const select = within(dialog).getByRole('combobox', { name: '옮길 카테고리' });
    expect(select).toHaveValue('');
    expect(within(select).getByRole('option', { name: '선택하세요' })).toBeInTheDocument();
    expect(pickerDelete(dialog)).toBeDisabled();
  });

  it('MOVE: select에서 자기 자신을 뺀 카테고리를 보이고 비활성은 "(비활성)"을 붙인다', async () => {
    await openManager();
    const dialog = await openPicker('백엔드');

    fireEvent.click(radio(dialog, '다른 카테고리로 이동'));

    const select = within(dialog).getByRole('combobox', { name: '옮길 카테고리' });
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent?.trim()),
    ).toEqual(['선택하세요', '프론트엔드', '일상 (비활성)', '빈 분류', 'DevOps']);
  });

  it('MOVE: 대상을 고르면 postAction=MOVE&targetCategoryId만 보낸다', async () => {
    await openManager();
    const dialog = await openPicker('백엔드');
    fireEvent.click(radio(dialog, '다른 카테고리로 이동'));

    fireEvent.change(within(dialog).getByRole('combobox', { name: '옮길 카테고리' }), {
      target: { value: '2' },
    });
    expect(pickerDelete(dialog)).toBeEnabled();
    fireEvent.click(pickerDelete(dialog));

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    expect([...lastDeleteQuery().entries()]).toEqual([
      ['postAction', 'MOVE'],
      ['targetCategoryId', '2'],
    ]);
  });

  it('MOVE: 대상을 고른 뒤 다시 "선택하세요"로 돌리면 "삭제"가 다시 disabled다', async () => {
    await openManager();
    const dialog = await openPicker('백엔드');
    fireEvent.click(radio(dialog, '다른 카테고리로 이동'));
    const select = within(dialog).getByRole('combobox', { name: '옮길 카테고리' });
    fireEvent.change(select, { target: { value: '2' } });

    fireEvent.change(select, { target: { value: '' } });

    expect(pickerDelete(dialog)).toBeDisabled();
  });

  it('DELETE_POSTS: 경고 문구(role="alert" 아님)와 이름 입력이 나타나고 "삭제"는 disabled다', async () => {
    await openManager();
    const dialog = await openPicker('백엔드');

    fireEvent.click(radio(dialog, '글까지 삭제'));

    const warning = within(dialog).getByText('글 3개가 함께 삭제됩니다. 되돌릴 수 없습니다.');
    expect(warning.closest('[role="alert"]')).toBeNull();
    expect(confirmNameInput(dialog)).toHaveValue('');
    expect(pickerDelete(dialog)).toBeDisabled();
  });

  it.each([
    ['대소문자가 다름', 'devops'],
    ['뒤에 공백이 있음', 'DevOps '],
    ['앞에 공백이 있음', ' DevOps'],
    ['일부만 입력', 'DevO'],
    ['빈 값', ''],
  ])(
    'DELETE_POSTS: 이름이 다르면(%s) "삭제"가 disabled이고 눌러도 요청이 없다',
    async (_label, typed) => {
      await openManager();
      const dialog = await openPicker('DevOps');
      fireEvent.click(radio(dialog, '글까지 삭제'));

      typeInto(confirmNameInput(dialog), typed);

      expect(pickerDelete(dialog)).toBeDisabled();
      fireEvent.click(pickerDelete(dialog));
      expect(deleteCalls()).toHaveLength(0);
    },
  );

  it('DELETE_POSTS: 이름이 정확히 같으면 "삭제"가 켜지고 expectedPostCount(창에 보인 글 수)를 보낸다', async () => {
    await openManager();
    const dialog = await openPicker('백엔드');
    fireEvent.click(radio(dialog, '글까지 삭제'));

    typeInto(confirmNameInput(dialog), '백엔드');
    expect(pickerDelete(dialog)).toBeEnabled();
    fireEvent.click(pickerDelete(dialog));

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    expect([...lastDeleteQuery().entries()]).toEqual([
      ['postAction', 'DELETE_POSTS'],
      ['expectedPostCount', '3'],
    ]);
  });

  it('요청 중에는 "삭제"가 disabled이고 중복 요청이 나가지 않는다', async () => {
    const gate = deferred();
    fake.onDelete = async () => {
      await gate.gate;
      return emptyResponse(204);
    };
    await openManager();
    const dialog = await openPicker('백엔드');
    fireEvent.click(radio(dialog, '카테고리 없음으로'));

    fireEvent.click(pickerDelete(dialog));

    await waitFor(() => expect(pickerDelete(dialog)).toBeDisabled());
    fireEvent.click(pickerDelete(dialog));
    expect(deleteCalls()).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('삭제 결과: 글 처리 선택 창 (규약 12)', () => {
  const chooseUnsetAndDelete = async (name: string) => {
    const dialog = await openPicker(name);
    fireEvent.click(radio(dialog, '카테고리 없음으로'));
    fireEvent.click(pickerDelete(dialog));
    return dialog;
  };

  it('204: 창이 닫히고 "카테고리를 삭제했습니다."를 보이며 행이 사라진다', async () => {
    await openManager();

    await chooseUnsetAndDelete('백엔드');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(politeText()).toContain(TEXT.deleted);
    await waitFor(() => expect(within(table()).queryByText('백엔드')).toBeNull());
  });

  it('204 뒤 ["admin","categories"]와 ["admin","posts"] 접두 쿼리를 무효화한다(미디어는 그대로)', async () => {
    seedUnrelatedQueries();
    await openManager();
    const before = listCalls().length;

    await chooseUnsetAndDelete('백엔드');

    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    expect(isInvalidated(['admin', 'posts', 'list', 1])).toBe(true);
    expect(isInvalidated(['admin', 'media', 'image', 1])).toBe(false);
  });

  it('409 CATEGORY_POSTS_CHANGED: 창을 유지하고 새 수를 보이며 이름 입력을 비우고 안내한다(선택은 유지)', async () => {
    fake.onDelete = () => conflict('CATEGORY_POSTS_CHANGED', { postCount: 5, draftOnlyCount: 1 });
    await openManager();
    const dialog = await openPicker('백엔드');
    fireEvent.click(radio(dialog, '글까지 삭제'));
    typeInto(confirmNameInput(dialog), '백엔드');
    fireEvent.click(pickerDelete(dialog));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(TEXT.postsChanged);
    expect(screen.getByRole('dialog', { name: TEXT.pickerTitle })).toBeInTheDocument();
    expect(dialog).toHaveTextContent('"백엔드"에 글 5개가 있습니다.');
    expect(dialog).toHaveTextContent(
      '작업본에서만 이 카테고리를 고른 글 1개는 작업본의 카테고리가 비워집니다.',
    );
    expect(
      within(dialog).getByText('글 5개가 함께 삭제됩니다. 되돌릴 수 없습니다.'),
    ).toBeInTheDocument();
    expect(radio(dialog, '글까지 삭제')).toBeChecked();
    expect(confirmNameInput(dialog)).toHaveValue('');
    expect(pickerDelete(dialog)).toBeDisabled();
  });

  it('409 CATEGORY_POSTS_CHANGED 뒤 이름을 다시 입력하면 새 expectedPostCount로 보낸다', async () => {
    let calls = 0;
    fake.onDelete = () => {
      calls += 1;
      return calls === 1
        ? conflict('CATEGORY_POSTS_CHANGED', { postCount: 5, draftOnlyCount: 0 })
        : emptyResponse(204);
    };
    await openManager();
    const dialog = await openPicker('백엔드');
    fireEvent.click(radio(dialog, '글까지 삭제'));
    typeInto(confirmNameInput(dialog), '백엔드');
    fireEvent.click(pickerDelete(dialog));
    await within(dialog).findByRole('alert');

    typeInto(confirmNameInput(dialog), '백엔드');
    fireEvent.click(pickerDelete(dialog));

    await waitFor(() => expect(deleteCalls()).toHaveLength(2));
    expect(lastDeleteQuery().get('expectedPostCount')).toBe('5');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('404: 창을 닫고 role="alert"로 "이미 삭제된 카테고리입니다."를 보이며 목록을 다시 불러온다', async () => {
    fake.onDelete = () => {
      fake.items = fake.items.filter((item) => item.id !== 1);
      return errorResponse(404, 'CATEGORY_NOT_FOUND');
    };
    await openManager();
    const before = listCalls().length;

    await chooseUnsetAndDelete('백엔드');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(TEXT.gone);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    await waitFor(() => expect(within(table()).queryByText('백엔드')).toBeNull());
  });

  it('400(옮길 카테고리가 그사이 삭제됨): 창을 유지하고 안내하며 목록을 다시 불러온다', async () => {
    fake.onDelete = () => errorResponse(400, 'VALIDATION_FAILED');
    await openManager();
    const before = listCalls().length;
    const dialog = await openPicker('백엔드');
    fireEvent.click(radio(dialog, '다른 카테고리로 이동'));
    fireEvent.change(within(dialog).getByRole('combobox', { name: '옮길 카테고리' }), {
      target: { value: '2' },
    });
    fireEvent.click(pickerDelete(dialog));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(TEXT.deleteBadTarget);
    expect(screen.getByRole('dialog', { name: TEXT.pickerTitle })).toBeInTheDocument();
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
  });

  it('그 밖의 실패(500): 창 안에 "카테고리를 삭제하지 못했습니다."를 보인다', async () => {
    fake.onDelete = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager();

    const dialog = await chooseUnsetAndDelete('백엔드');

    expect(await within(dialog).findByText(TEXT.deleteFailed)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: TEXT.pickerTitle })).toBeInTheDocument();
    expect(within(table()).getByText('백엔드')).toBeInTheDocument();
  });

  it('401이면 안내하지 않는다', async () => {
    fake.onDelete = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager();

    const dialog = await chooseUnsetAndDelete('백엔드');

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(screen.queryByText(TEXT.deleteFailed)).toBeNull();
  });
});

// ───────────────────────── 닫힌 창의 요청 응답 (Codex r2) ─────────────────────────

// 요청 중에도 취소·Esc는 쓸 수 있다. 앞 요청의 응답은 목록·무효화·표 위 안내에는 반영하되,
// 그 요청을 시작한 창이 이미 닫혔으면 지금 열린 창을 닫지도 바꾸지도 그 안에 오류를 넣지도 않는다.
describe('요청을 시작한 창을 닫은 뒤 응답이 오면 지금 열린 창은 그대로다 (Codex r2)', () => {
  async function cancelDialog(title: string) {
    const dialog = screen.queryByRole('dialog', { name: title });
    if (!dialog) return; // 요청을 시작하자마자 창이 닫히는 구현이면 이미 닫혀 있다.
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: title })).toBeNull());
  }

  async function openCreateAndType(value: string) {
    const dialog = await openCreate();
    typeInto(nameField(dialog), value);
    return dialog;
  }

  const stillOpenWith = (title: string, value: string) => {
    const dialog = screen.getByRole('dialog', { name: title });
    expect(nameField(dialog)).toHaveValue(value);
    expect(within(dialog).queryByRole('alert')).toBeNull();
    return dialog;
  };

  it('참조 없는 삭제 204: 새 "새 카테고리" 창을 닫지 않고, 목록·안내는 반영한다', async () => {
    const gate = deferred();
    fake.onDelete = async () => {
      await gate.gate;
      fake.items = fake.items.filter((item) => item.id !== 4);
      return emptyResponse(204);
    };
    await openManager();
    fireEvent.click(button('빈 분류 삭제'));
    await confirmIn(TEXT.deleteConfirmTitle);
    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    await cancelDialog(TEXT.deleteConfirmTitle);
    await openCreateAndType('입력 중인 이름');

    gate.release();

    await waitFor(() => expect(within(table()).queryByText('빈 분류')).toBeNull());
    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
    stillOpenWith('새 카테고리', '입력 중인 이름');
  });

  it('참조 없는 삭제 409 HAS_POSTS: 새 창이 글 처리 선택 창으로 바뀌지 않는다', async () => {
    const gate = deferred();
    fake.onDelete = async () => {
      await gate.gate;
      return conflict('CATEGORY_HAS_POSTS', { postCount: 4, draftOnlyCount: 0 });
    };
    await openManager();
    fireEvent.click(button('빈 분류 삭제'));
    await confirmIn(TEXT.deleteConfirmTitle);
    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    await cancelDialog(TEXT.deleteConfirmTitle);
    await openCreateAndType('입력 중인 이름');

    gate.release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(screen.queryByRole('dialog', { name: TEXT.pickerTitle })).toBeNull();
    stillOpenWith('새 카테고리', '입력 중인 이름');
  });

  it('글 처리 선택 창 삭제 204: 새 창을 닫지 않는다', async () => {
    const gate = deferred();
    fake.onDelete = async () => {
      await gate.gate;
      fake.items = fake.items.filter((item) => item.id !== 1);
      return emptyResponse(204);
    };
    await openManager();
    const picker = await openPicker('백엔드');
    fireEvent.click(radio(picker, '카테고리 없음으로'));
    fireEvent.click(pickerDelete(picker));
    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    await cancelDialog(TEXT.pickerTitle);
    await openCreateAndType('입력 중인 이름');

    gate.release();

    await waitFor(() => expect(within(table()).queryByText('백엔드')).toBeNull());
    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
    stillOpenWith('새 카테고리', '입력 중인 이름');
  });

  it('생성 201: 다른 창(편집)을 닫지 않고, 안내·목록은 반영한다', async () => {
    const gate = deferred();
    fake.onCreate = async () => {
      await gate.gate;
      const created = make(9, ['먼저 만든 분류', 'first-made']);
      fake.items = [...fake.items, created];
      return jsonResponse(201, created);
    };
    await openManager();
    const form = await openCreateAndType('먼저 만든 분류');
    save(form);
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await cancelDialog('새 카테고리');
    const edit = await openEdit('프론트엔드');
    typeInto(nameField(edit), '편집 중인 이름');

    gate.release();

    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    expect(await screen.findByText('먼저 만든 분류')).toBeInTheDocument();
    stillOpenWith('카테고리 편집', '편집 중인 이름');
  });

  it('편집 200: 새 "새 카테고리" 창을 닫지 않는다', async () => {
    const gate = deferred();
    fake.onUpdate = async (call) => {
      await gate.gate;
      fake.items = fake.items.map((item) => (item.id === 1 ? { ...item, ...bodyOf(call) } : item));
      return jsonResponse(
        200,
        fake.items.find((item) => item.id === 1),
      );
    };
    await openManager();
    const edit = await openEdit('백엔드');
    typeInto(nameField(edit), '서버');
    save(edit);
    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    await cancelDialog('카테고리 편집');
    await openCreateAndType('입력 중인 이름');

    gate.release();

    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    expect(await within(table()).findByText('서버')).toBeInTheDocument();
    stillOpenWith('새 카테고리', '입력 중인 이름');
  });

  it('생성 409 이름 중복: 새 창에 필드 오류가 들어가지 않는다', async () => {
    const gate = deferred();
    fake.onCreate = async () => {
      await gate.gate;
      return conflict('CATEGORY_NAME_TAKEN', {});
    };
    await openManager();
    const form = await openCreateAndType('백엔드');
    save(form);
    await waitFor(() => expect(createCalls()).toHaveLength(1));
    await cancelDialog('새 카테고리');
    const next = await openCreateAndType('다른 이름');

    gate.release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(within(next).queryByText(TEXT.nameTaken)).toBeNull();
    expect(nameField(next)).not.toHaveAttribute('aria-invalid', 'true');
    stillOpenWith('새 카테고리', '다른 이름');
  });
});

// ───────────────────────── 안내 지우기 (규약 13) ─────────────────────────

describe('표 위 안내 지우기 (규약 13)', () => {
  const failReorder = async () => {
    fake.onOrder = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager();
    fireEvent.click(button('일상 위로 이동'));
    await screen.findByText(TEXT.orderFailed);
  };

  it('순서 실패 안내는 다음 순서 동작을 시작하면 지운다', async () => {
    await failReorder();
    const gate = deferred();
    fake.onOrder = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };

    fireEvent.click(button('일상 위로 이동'));

    await waitFor(() => expect(screen.queryByText(TEXT.orderFailed)).toBeNull());
    gate.release();
  });

  it('순서 실패 안내는 활성 스위치를 누르면 지운다', async () => {
    await failReorder();

    fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));

    await waitFor(() => expect(screen.queryByText(TEXT.orderFailed)).toBeNull());
  });

  it('순서 실패 안내는 새 카테고리 저장을 시작하면 지운다', async () => {
    await failReorder();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '새 분류');

    save(dialog);

    await waitFor(() => expect(screen.queryByText(TEXT.orderFailed)).toBeNull());
  });

  it('활성 성공 안내는 다음 삭제를 시작하면 지운다', async () => {
    await openManager();
    fireEvent.click(screen.getByRole('switch', { name: '일상 활성' }));
    await waitFor(() => expect(politeText()).toContain(TEXT.turnedOn));

    fireEvent.click(button('빈 분류 삭제'));
    await confirmIn(TEXT.deleteConfirmTitle);

    await waitFor(() => expect(politeText()).not.toContain(TEXT.turnedOn));
  });
});

// ───────────────────────── 늦은 응답 (M5-06b, #261) ─────────────────────────

/** 이 뒤의 목록 GET을 붙잡아 둔다. 놓으면 그때의 서버 값으로 응답한다. */
function holdNextLists() {
  const gate = deferred();
  fake.onList = async () => {
    await gate.gate;
    return jsonResponse(200, fake.items);
  };
  return gate;
}

const activeSwitch = (name: string) =>
  screen.getByRole('switch', { name: new RegExp(`^${name} `) });
const lastOrderIds = () => bodyOf(orderCalls().at(-1)!).ids;

describe('변경 성공 응답을 바로 반영한다: 후속 목록 GET이 늦어도 (M5-06b, #261)', () => {
  it('켜기 성공 뒤 스위치는 곧바로 켜진 채 활성이고, 다시 누르면 같은 값이 아니라 끄기를 시작한다', async () => {
    await openManager();
    const gate = holdNextLists();

    fireEvent.click(activeSwitch('일상'));
    await waitFor(() => expect(listCalls()).toHaveLength(2));

    await waitFor(() => expect(activeSwitch('일상')).toHaveAttribute('aria-checked', 'true'));
    expect(activeSwitch('일상')).not.toBeDisabled();
    fireEvent.click(activeSwitch('일상'));
    // 글이 있는 카테고리를 끄는 것이므로 확인창을 거친다.
    await confirmIn(TEXT.offTitle);
    await waitFor(() => expect(updateCalls()).toHaveLength(2));
    expect(updateCalls().map((call) => bodyOf(call))).toEqual([
      { isActive: true },
      { isActive: false },
    ]);
    gate.release();
  });

  it('끄기 성공 뒤에도 같고, 다른 행은 그대로이며, 늦게 온 목록은 서버 값으로 표를 맞춘다', async () => {
    await openManager();
    const gate = holdNextLists();

    fireEvent.click(activeSwitch('프론트엔드'));
    await waitFor(() => expect(listCalls()).toHaveLength(2));

    await waitFor(() =>
      expect(activeSwitch('프론트엔드')).toHaveAttribute('aria-checked', 'false'),
    );
    expect(activeSwitch('백엔드')).toHaveAttribute('aria-checked', 'true');
    expect(activeSwitch('일상')).toHaveAttribute('aria-checked', 'false');
    fake.items = fake.items.map((item) => (item.id === 4 ? { ...item, name: '새 이름' } : item));
    gate.release();
    await waitFor(() => expect(rowNames()).toContain('새 이름'));
    expect(activeSwitch('프론트엔드')).toHaveAttribute('aria-checked', 'false');
  });

  it('편집 저장 뒤 표가 새 값이고, 편집 창을 다시 열면 새 값으로 채워진다', async () => {
    await openManager();
    const gate = holdNextLists();
    const dialog = await openEdit('프론트엔드');
    typeInto(nameField(dialog), '웹');
    typeInto(slugField(dialog), 'web');

    save(dialog);
    await waitFor(() => expect(listCalls()).toHaveLength(2));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(rowNames()).toEqual(['백엔드', '웹', '일상', '빈 분류', 'DevOps']);
    const reopened = await openEdit('웹');
    expect(slugField(reopened)).toHaveValue('web');
    gate.release();
  });

  it('생성 뒤 새 행이 맨 아래에 보이고, 순서를 옮기면 ids에 새 id가 들어 있다', async () => {
    await openManager();
    const gate = holdNextLists();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '새 분류');

    save(dialog);

    await waitFor(() => expect(listCalls()).toHaveLength(2));
    await waitFor(() => expect(rowNames()?.at(-1)).toBe('새 분류'));
    fireEvent.click(button('새 분류 위로 이동'));
    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    expect(lastOrderIds()).toEqual([1, 2, 3, 4, 6, 5]);
    gate.release();
  });

  it('생성 응답보다 목록이 먼저 와서 이미 있으면 같은 행을 또 더하지 않는다', async () => {
    await openManager();
    const gate = deferred();
    fake.onList = async () => {
      if (listCalls().length > 2) await gate.gate;
      return jsonResponse(200, fake.items);
    };
    fake.onCreate = async () => {
      const created = make(6, ['새 분류', 'fresh']);
      fake.items = [...fake.items, created];
      await client.invalidateQueries({ queryKey: ['admin', 'categories'] });
      return jsonResponse(201, created);
    };
    const dialog = await openCreate();
    typeInto(nameField(dialog), '새 분류');

    save(dialog);

    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    await waitFor(() => expect(listCalls()).toHaveLength(3));
    expect(rowNames()).toEqual(['백엔드', '프론트엔드', '일상', '빈 분류', 'DevOps', '새 분류']);
    gate.release();
  });

  it('삭제 뒤 행이 바로 사라지고, 순서를 옮기면 ids에 지운 id가 없다', async () => {
    await openManager();
    const gate = holdNextLists();
    fireEvent.click(button('프론트엔드 삭제'));
    await confirmIn(TEXT.deleteConfirmTitle);

    await waitFor(() => expect(listCalls()).toHaveLength(2));
    await waitFor(() => expect(rowNames()).toEqual(['백엔드', '일상', '빈 분류', 'DevOps']));
    fireEvent.click(button('일상 위로 이동'));
    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    expect(lastOrderIds()).toEqual([3, 1, 4, 5]);
    gate.release();
  });

  it('글 처리 선택 창으로 지워도 행이 바로 사라진다', async () => {
    await openManager();
    const gate = holdNextLists();
    const dialog = await openPicker('DevOps');
    fireEvent.click(radio(dialog, '카테고리 없음으로'));
    fireEvent.click(pickerDelete(dialog));

    await waitFor(() => expect(listCalls()).toHaveLength(2));
    await waitFor(() => expect(rowNames()).toEqual(['백엔드', '프론트엔드', '일상', '빈 분류']));
    gate.release();
  });
});

describe('늦게 온 순서 응답이 그사이 끝난 변경을 되돌리지 않는다 (M5-06b, #261)', () => {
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
        : conflict('CATEGORY_ORDER_OUTDATED', { categories: snapshot });
    };
    return gate;
  }

  const flows = [
    {
      name: '활성 변경',
      run: async () => {
        fireEvent.click(activeSwitch('일상'));
      },
      expectKept: () => expect(activeSwitch('일상')).toHaveAttribute('aria-checked', 'true'),
    },
    {
      name: '편집',
      run: async () => {
        const dialog = await openEdit('빈 분류');
        typeInto(nameField(dialog), '바뀐 분류');
        save(dialog);
      },
      expectKept: () => expect(rowNames()).toContain('바뀐 분류'),
    },
    {
      name: '삭제',
      run: async () => {
        fireEvent.click(button('빈 분류 삭제'));
        await confirmIn(TEXT.deleteConfirmTitle);
      },
      expectKept: () => expect(rowNames()).not.toContain('빈 분류'),
    },
    {
      name: '생성',
      run: async () => {
        const dialog = await openCreate();
        typeInto(nameField(dialog), '새 분류');
        save(dialog);
      },
      expectKept: () => expect(rowNames()).toContain('새 분류'),
    },
  ];

  describe.each([200, 409] as const)('순서 %s', (status) => {
    it.each(flows)('$name 뒤에 와도 표를 되돌리지 않고 다시 불러온다', async (flow) => {
      const gate = holdOrderSnapshot(status);
      await openManager();
      fireEvent.click(button('프론트엔드 위로 이동'));
      await waitFor(() => expect(orderCalls()).toHaveLength(1));
      await flow.run();
      await waitFor(() => expect(listCalls()).toHaveLength(2));
      await waitFor(flow.expectKept);
      const listGate = holdNextLists();

      gate.release();

      await waitFor(() => expect(listCalls()).toHaveLength(3));
      flow.expectKept();
      if (status === 409) expect(screen.getByText(TEXT.orderOutdated)).toBeInTheDocument();
      listGate.release();
      await waitFor(() => expect(rowNames()?.slice(0, 2)).toEqual(['프론트엔드', '백엔드']));
      flow.expectKept();
    });
  });

  it('겹치지 않은 순서 응답은 목록 GET이 늦어도 바로 표에 반영된다', async () => {
    await openManager();
    const gate = holdNextLists();
    fireEvent.click(button('프론트엔드 위로 이동'));
    await waitFor(() => expect(rowNames()?.[0]).toBe('프론트엔드'));
    gate.release();
  });
});
