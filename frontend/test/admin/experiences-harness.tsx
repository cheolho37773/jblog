// M4-09 관리자 경력 화면(ExperienceManager) 컴포넌트 테스트 도구.
// - 상태를 가진 가짜 경력 API(FakeExperiences)와 미디어 API(FakeMediaApi)를 한 fetch 모의에 함께 건다.
// - 화면 요소를 찾는 이름·문구는 지시서 M4-09 동작 규약이 정한 글자 그대로 한곳에 모았다.
// vi.mock(next/navigation)은 각 spec 파일에 둔다(호이스팅은 파일 단위).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { expect } from 'vitest';
import {
  emptyResponse,
  errorResponse,
  jsonResponse,
  type HttpMock,
  type RecordedCall,
} from './browser-mocks';
import { FakeMediaApi } from './post-editor-harness';

export const LIST_PATH = '/api/admin/experiences';
export const ORDER_PATH = '/api/admin/experiences/order';
export const MEDIA_PATH = '/api/admin/media';
const ORIGIN = 'http://localhost:3000';

export const EN_DASH = '\u2013';

export const TEXT = {
  loading: '경력 목록을 불러오고 있습니다…',
  loadFailed: '경력 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '경력이 없습니다.',
  guide: 'About의 경력 섹션에 이 순서대로 보입니다.',
  noLogo: '로고 없음',
  orderOutdated: '그사이 경력 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  orderFailed: '순서를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  created: '경력을 추가했습니다.',
  saved: '경력을 저장했습니다.',
  deleted: '경력을 삭제했습니다.',
  badRequest: '입력한 내용을 확인해 주세요.',
  gone: '이미 삭제된 경력입니다.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  deleteFailed: '경력을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  deleteTitle: '경력을 삭제할까요?',
  company: '회사는 1~100자로 입력해 주세요.',
  role: '직함은 1~100자로 입력해 주세요.',
  description: '설명은 1~5000자로 입력해 주세요.',
  media: 'http(s) 주소나 업로드한 파일 주소를 입력해 주세요.',
  startedOn: '시작일을 입력해 주세요.',
  endedOnRequired: '종료일을 입력하거나 현재 진행 중을 선택해 주세요.',
  endedOnBefore: '종료일은 시작일보다 빠를 수 없습니다.',
  periodHelp: '공개 화면에는 연.월만 보입니다.',
  logoEmpty: '로고를 넣지 않으면 공개 화면에 글자만 보입니다.',
} as const;

export type Experience = {
  id: number;
  company: string;
  role: string;
  startedOn: string;
  endedOn: string | null;
  description: string;
  logoUrl: string | null;
  sortOrder: number;
};

export const make = (
  id: number,
  [company, role]: [company: string, role: string],
  extra: Partial<Experience> = {},
): Experience => ({
  id,
  company,
  role,
  startedOn: '2020-01-01',
  endedOn: '2021-12-31',
  description: `${company} ${role} 설명`,
  logoUrl: null,
  sortOrder: id - 1,
  ...extra,
});

export const LOGO_URL = '/uploads/2026/12/alpha-logo.png';

/**
 * 같은 회사(Beta Works)의 경력이 둘이다(규약 3).
 * 1 Alpha Labs Backend Developer(진행 중, 로고) · 2 Beta Works Developer · 3 Beta Works Intern · 4 Gamma Corp Tester(시작·종료가 같은 달).
 */
export const seed = (): Experience[] => [
  make(1, ['Alpha Labs', 'Backend Developer'], {
    startedOn: '2023-03-01',
    endedOn: null,
    logoUrl: LOGO_URL,
  }),
  make(2, ['Beta Works', 'Developer'], { startedOn: '2021-09-01', endedOn: '2023-02-28' }),
  make(3, ['Beta Works', 'Intern'], { startedOn: '2020-01-01', endedOn: '2021-08-31' }),
  make(4, ['Gamma Corp', 'Tester'], { startedOn: '2019-05-10', endedOn: '2019-05-20' }),
];

export const ROW_NAMES = [
  'Alpha Labs Backend Developer',
  'Beta Works Developer',
  'Beta Works Intern',
  'Gamma Corp Tester',
];

// ───────────────────────── 가짜 경력 API ─────────────────────────

type Reply = (call: RecordedCall) => Response | Promise<Response>;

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

export class FakeExperiences {
  items: Experience[];
  onList: Reply | undefined;
  onCreate: Reply | undefined;
  onUpdate: Reply | undefined;
  onOrder: Reply | undefined;
  onDelete: Reply | undefined;

  constructor(items: Experience[]) {
    this.items = items;
  }

  handle(call: RecordedCall): Response | Promise<Response> {
    const { pathname } = new URL(call.path, ORIGIN);
    if (pathname === LIST_PATH) return this.handleCollection(call);
    if (pathname === ORDER_PATH && call.method === 'PATCH') {
      return this.onOrder ? this.onOrder(call) : this.reorder(call);
    }
    const id = Number(/^\/api\/admin\/experiences\/(\d+)$/.exec(pathname)?.[1]);
    return id ? this.handleItem(id, call) : errorResponse(500, 'UNPLANNED');
  }

  private handleCollection(call: RecordedCall): Response | Promise<Response> {
    if (call.method === 'GET')
      return this.onList ? this.onList(call) : jsonResponse(200, this.items);
    if (call.method === 'POST') return this.onCreate ? this.onCreate(call) : this.create(call);
    return errorResponse(500, 'UNPLANNED');
  }

  private handleItem(id: number, call: RecordedCall): Response | Promise<Response> {
    if (call.method === 'PATCH') return this.onUpdate ? this.onUpdate(call) : this.update(id, call);
    if (call.method === 'DELETE') return this.onDelete ? this.onDelete(call) : this.remove(id);
    return errorResponse(500, 'UNPLANNED');
  }

  private create(call: RecordedCall): Response {
    const body = bodyOf(call);
    const created: Experience = {
      id: Math.max(0, ...this.items.map((item) => item.id)) + 1,
      company: String(body.company),
      role: String(body.role),
      startedOn: String(body.startedOn),
      endedOn: (body.endedOn as string | null | undefined) ?? null,
      description: String(body.description),
      logoUrl: (body.logoUrl as string | null | undefined) ?? null,
      sortOrder: this.items.length,
    };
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

export function installExperienceApis(
  http: HttpMock,
  server: FakeExperiences,
  media: FakeMediaApi,
): void {
  http.respondWith((call) => {
    const path = call.path.split('?')[0]!;
    if (path === MEDIA_PATH) return media.handle(call);
    return server.handle(call);
  });
}

export function deferred() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { gate, release };
}

export const sleep = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

export function newClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

// ───────────────────────── 렌더 ─────────────────────────

export async function renderManager(client: QueryClient) {
  const path = '../../src/features/admin-experiences/components/ExperienceManager';
  const loaded = (await import(/* @vite-ignore */ path)) as { ExperienceManager: ComponentType };
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <loaded.ExperienceManager />
      </QueryClientProvider>,
    );
  });
}

/** 목록이 그려진 상태로 연다. */
export async function openManager(client: QueryClient) {
  await renderManager(client);
  await screen.findByText('Alpha Labs');
}

// ───────────────────────── 요소 찾기 ─────────────────────────

export const table = () => screen.getByRole('table');
const dataRows = () => within(table()).getAllByRole('row').slice(1);
/** 표의 줄마다 "<회사> <직함>". 칸 번호·칸 글자에 기대지 않고 "<이름> 편집" 버튼의 이름에서 읽는다(M4-U5: 회사·직함이 한 칸 두 줄이 된다). */
export const rowNames = () =>
  dataRows().map(
    (row) =>
      row
        .querySelector('button[aria-label$=" 편집"]')
        ?.getAttribute('aria-label')
        ?.replace(/ 편집$/, '') ?? '',
  );
export const cellsOfRow = (name: string) => {
  const index = rowNames().indexOf(name);
  if (index < 0) throw new Error(`표에 "${name}" 줄이 없다: ${rowNames().join(' | ')}`);
  return within(dataRows()[index]!).getAllByRole('cell');
};
export const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
export const isDisabled = (element: HTMLElement) => (element as HTMLButtonElement).disabled;
export const typeInto = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
export const normalized = (element: HTMLElement) =>
  element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
export const politeText = () =>
  [...document.querySelectorAll('[aria-live="polite"]')]
    .map((e) => e.textContent ?? '')
    .join(' | ');

export async function openFormDialog(openerName: string, title: string) {
  fireEvent.click(button(openerName));
  return screen.findByRole('dialog', { name: title });
}
export const openCreate = () => openFormDialog('새 경력', '새 경력');
export const openEdit = (rowName: string) => openFormDialog(`${rowName} 편집`, '경력 편집');

export const companyField = (d: HTMLElement) => within(d).getByRole('textbox', { name: '회사' });
export const roleField = (d: HTMLElement) => within(d).getByRole('textbox', { name: '직함' });
export const logoField = (d: HTMLElement) => within(d).getByRole('textbox', { name: '로고 URL' });
export const startedField = (d: HTMLElement) =>
  within(d).getByLabelText('시작일') as HTMLInputElement;
export const endedField = (d: HTMLElement) =>
  within(d).getByLabelText('종료일') as HTMLInputElement;
export const currentBox = (d: HTMLElement) =>
  within(d).getByRole('checkbox', { name: '현재 진행 중' }) as HTMLInputElement;
export const descriptionField = (d: HTMLElement) =>
  within(d).getByRole('textbox', { name: '설명' }) as HTMLTextAreaElement;
export const save = (d: HTMLElement) =>
  fireEvent.click(within(d).getByRole('button', { name: '저장' }));

/** 새 경력 창에 필수 값을 채운다(종료일은 끝난 경력). */
export function fillCreate(
  dialog: HTMLElement,
  values: Partial<{
    company: string;
    role: string;
    startedOn: string;
    endedOn: string;
    description: string;
  }> = {},
) {
  typeInto(companyField(dialog), values.company ?? '새 회사');
  typeInto(roleField(dialog), values.role ?? '새 직함');
  typeInto(startedField(dialog), values.startedOn ?? '2024-01-01');
  typeInto(endedField(dialog), values.endedOn ?? '2024-06-30');
  typeInto(descriptionField(dialog), values.description ?? '새 설명');
}

export async function confirmIn(title: string) {
  const dialog = await screen.findByRole('dialog', { name: title });
  fireEvent.click(within(dialog).getByRole('button', { name: '확인' }));
}

/** 입력의 aria-describedby가 가리키는 요소들의 글자. */
export function describedBy(element: HTMLElement): string[] {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? '');
}
export const errorTextsOf = (element: HTMLElement): string[] =>
  element.getAttribute('aria-invalid') === 'true' ? describedBy(element) : [];

export const callsOf = (http: HttpMock, method: string, matcher: (path: string) => boolean) =>
  http.calls.filter((call) => call.method === method && matcher(call.path));
export const listCalls = (http: HttpMock) =>
  callsOf(http, 'GET', (path) => path.split('?')[0] === LIST_PATH);
export const createCalls = (http: HttpMock) =>
  callsOf(http, 'POST', (path) => path.split('?')[0] === LIST_PATH);
export const orderCalls = (http: HttpMock) => callsOf(http, 'PATCH', (path) => path === ORDER_PATH);
export const updateCalls = (http: HttpMock) =>
  callsOf(http, 'PATCH', (path) => /^\/api\/admin\/experiences\/\d+$/.test(path.split('?')[0]!));
export const deleteCalls = (http: HttpMock) =>
  http.calls.filter((call) => call.method === 'DELETE');

export const waitForCalls = (get: () => unknown[], count: number) =>
  waitFor(() => expect(get()).toHaveLength(count));
