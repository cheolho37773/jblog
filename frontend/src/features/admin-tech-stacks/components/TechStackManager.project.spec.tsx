import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  FakeTechStackScopes,
  LIST_PATH,
  ORDER_PATH,
  bodyOf,
  conflict,
  makeStack,
} from '../../../../test/admin/tech-stack-scopes-fake';

/**
 * M4-09c ① 선작성: 프로젝트 기술스택 화면 TechStackManager scope="PROJECT" (지시서 동작 규약 8·10·11).
 * - "Home 노출" 열·스위치·체크박스가 없고, 요청에도 showOnHome을 보내지 않는다. 프로젝트 수 열과 삭제 확인의 프로젝트 문구가 있다.
 * - 안내는 "프로젝트에서 고르는 기술입니다. …"이고 "메뉴 설정" 안내(Home 로고 섹션)는 없다.
 * - 조회는 ?scope=PROJECT, 생성·순서 변경은 본문 scope를 항상 보낸다.
 * - 규약 11(그 밖의 동작)은 About 화면 테스트(TechStackManager.spec.tsx)가 자세히 본다. 여기서는 프로젝트 화면에서도 같은 것만 대표로 본다.
 * 로고 검색은 서버 액션이라 모듈 전체를 모의한다.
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
  usePathname: () => '/admin/tech-stacks/project',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tech-icons/tech-icon-actions', () => ({
  searchTechIconsAction: () =>
    Promise.resolve({
      ok: true,
      icons: [{ key: 'java', title: 'Java', path: 'M1 1h22v22H1z' }],
    }),
  lookupTechIconsAction: () =>
    Promise.resolve({
      ok: true,
      icons: [{ key: 'java', title: 'Java', path: 'M1 1h22v22H1z' }],
    }),
}));

const TEXT = {
  guide: '프로젝트에서 고르는 기술입니다. 카드·상세의 기술 표시와 목록 필터에 쓰입니다.',
  menuNotice: 'Home의 기술 로고 섹션은 메뉴 설정에서 켜야 보입니다.',
  deleteTitle: '기술을 삭제할까요?',
  orderOutdated: '그사이 기술스택 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  nameTaken: '같은 이름의 기술이 있습니다.',
  slugTaken: '이미 쓰는 slug입니다.',
  gone: '이미 삭제된 기술입니다.',
};

type ManagerComponent = ComponentType<{ scope: 'ABOUT' | 'PROJECT' }>;

let fake: FakeTechStackScopes;
let client: QueryClient;
let location: LocationMock;

async function loadManager(): Promise<ManagerComponent> {
  const path = './TechStackManager';
  const loaded = (await import(/* @vite-ignore */ path)) as { TechStackManager: ManagerComponent };
  return loaded.TechStackManager;
}

async function openProject() {
  const TechStackManager = await loadManager();
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <TechStackManager scope="PROJECT" />
      </QueryClientProvider>,
    );
  });
  await screen.findByText('Project Java');
}

const calls = (method: string, matcher: (path: string) => boolean) =>
  http.calls.filter((call) => call.method === method && matcher(call.path));
const listCalls = () => calls('GET', (path) => path.split('?')[0] === LIST_PATH);
const createCalls = () => calls('POST', (path) => path.split('?')[0] === LIST_PATH);
const orderCalls = () => calls('PATCH', (path) => path === ORDER_PATH);
const updateCalls = () =>
  calls('PATCH', (path) => /^\/api\/admin\/tech-stacks\/\d+$/.test(path.split('?')[0]!));
const deleteCalls = () => http.calls.filter((call) => call.method === 'DELETE');

const table = () => screen.getByRole('table');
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
const rowOf = (name: string) => within(table()).getByText(name).closest('tr') as HTMLElement;
const button = (name: string) => screen.getByRole('button', { name });
const typeInto = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });

async function openCreate() {
  fireEvent.click(button('새 기술'));
  return screen.findByRole('dialog', { name: '새 기술' });
}
async function openEdit(name: string) {
  fireEvent.click(button(`${name} 편집`));
  return screen.findByRole('dialog', { name: '기술 편집' });
}
const nameField = (dialog: HTMLElement) => within(dialog).getByRole('textbox', { name: '이름' });
const slugField = (dialog: HTMLElement) => within(dialog).getByRole('textbox', { name: 'slug' });
const iconField = (dialog: HTMLElement) => within(dialog).getByLabelText('아이콘 키');
const save = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole('button', { name: '저장' }));

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/tech-stacks/project');
  fake = new FakeTechStackScopes();
  http.respondWith((call) => fake.handle(call));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  location.restore();
  client.clear();
});

describe('구조 (규약 10)', () => {
  it('h1 "프로젝트 기술스택"과 "새 기술" 버튼이 있다', async () => {
    await openProject();

    expect(
      screen.getByRole('heading', { level: 1, name: '프로젝트 기술스택' }),
    ).toBeInTheDocument();
    expect(button('새 기술')).toBeInTheDocument();
  });

  it('안내는 프로젝트용 문구이고 Home 로고 섹션·메뉴 설정 안내는 없다', async () => {
    await openProject();

    expect(screen.getByText(TEXT.guide)).toBeInTheDocument();
    expect(screen.queryByText(TEXT.menuNotice)).toBeNull();
    expect(screen.queryByRole('link', { name: '메뉴 설정' })).toBeNull();
  });

  it('열 머리는 순서·기술·프로젝트·작업이고 "Home 노출" 열이 없다 (M4-U5 규약 2)', async () => {
    await openProject();

    const heads = within(table())
      .getAllByRole('columnheader')
      .map((head) => head.textContent?.trim());
    expect(heads).toEqual(['순서', '기술', '프로젝트', '작업']);
  });

  it('프로젝트 목록만 서버 순서로 보이고 About 기술은 보이지 않는다', async () => {
    await openProject();

    expect(rowNames()).toEqual(['Project Java', 'Project Spring', 'Project Redis']);
    expect(screen.queryByText('About TypeScript')).toBeNull();
  });

  it('기술 칸에 slug가, 프로젝트 칸에 "<n>개"가 한 줄로 보인다 (M4-U5 규약 4·7)', async () => {
    await openProject();

    const cells = within(rowOf('Project Java')).getAllByRole('cell');
    expect(cells).toHaveLength(4);
    expect(within(cells[1]!).getByText('project-java', { exact: true })).toBeInTheDocument();
    expect(cells[2]!.textContent?.replace(/\s+/g, ' ').trim()).toBe('2개');
    expect(
      within(rowOf('Project Spring'))
        .getAllByRole('cell')[2]!
        .textContent?.replace(/\s+/g, ' ')
        .trim(),
    ).toBe('0개');
  });

  it('Home 노출 스위치가 어느 행에도 없다', async () => {
    await openProject();

    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(screen.queryByText(/Home 노출/)).toBeNull();
  });

  it('GET /api/admin/tech-stacks?scope=PROJECT를 한 번만 부른다(About 목록을 부르지 않는다)', async () => {
    await openProject();

    expect(listCalls()).toHaveLength(1);
    expect(listCalls()[0]!.path).toBe(`${LIST_PATH}?scope=PROJECT`);
    expect(listCalls()[0]!.credentials).toBe('include');
  });
});

describe('생성·편집 (규약 8·10)', () => {
  it('새 기술 창에 "Home 노출" 체크박스가 없다', async () => {
    await openProject();

    const dialog = await openCreate();

    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(within(dialog).queryByText(/Home 노출/)).toBeNull();
    expect(nameField(dialog)).toBeInTheDocument();
  });

  it('생성은 본문 scope "PROJECT"를 보내고 showOnHome은 보내지 않는다', async () => {
    await openProject();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '  Kafka  ');
    typeInto(iconField(dialog), 'apachekafka');

    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    const body = JSON.parse(createCalls()[0]!.body!) as Record<string, unknown>;
    expect(body).toEqual({ name: 'Kafka', iconKey: 'apachekafka', scope: 'PROJECT' });
    expect(body).not.toHaveProperty('showOnHome');
    expect(hasCsrfHeader(createCalls()[0]!)).toBe(true);
    expect(await screen.findByText('Kafka')).toBeInTheDocument();
  });

  it('slug를 직접 입력하면 함께 보내되 showOnHome은 여전히 보내지 않는다', async () => {
    await openProject();
    const dialog = await openCreate();
    typeInto(nameField(dialog), 'Kafka');
    typeInto(iconField(dialog), 'apachekafka');
    typeInto(slugField(dialog), 'kafka-x');

    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(JSON.parse(createCalls()[0]!.body!)).toEqual({
      name: 'Kafka',
      iconKey: 'apachekafka',
      slug: 'kafka-x',
      scope: 'PROJECT',
    });
  });

  it('편집 창에도 "Home 노출" 체크박스가 없고, 이름만 바꾸면 이름만 보낸다(showOnHome 없음)', async () => {
    await openProject();
    const dialog = await openEdit('Project Spring');
    expect(within(dialog).queryByRole('checkbox')).toBeNull();

    typeInto(nameField(dialog), 'Project Spring Boot');
    save(dialog);

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    expect(updateCalls()[0]!.path).toBe(`${LIST_PATH}/102`);
    expect(JSON.parse(updateCalls()[0]!.body!)).toEqual({ name: 'Project Spring Boot' });
  });

  it('slug·아이콘 키를 바꿔도 보낸 것만 싣고 showOnHome은 없다', async () => {
    await openProject();
    const dialog = await openEdit('Project Spring');
    typeInto(slugField(dialog), 'spring-x');
    typeInto(iconField(dialog), 'springboot');

    save(dialog);

    await waitFor(() => expect(updateCalls()).toHaveLength(1));
    const body = JSON.parse(updateCalls()[0]!.body!) as Record<string, unknown>;
    expect(body).toEqual({ slug: 'spring-x', iconKey: 'springboot' });
    expect(body).not.toHaveProperty('showOnHome');
  });
});

describe('순서 (규약 8)', () => {
  it('"아래로 이동"은 이 목록의 ids 전체와 scope "PROJECT"를 보낸다', async () => {
    await openProject();

    fireEvent.click(button('Project Java 아래로 이동'));

    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    expect(JSON.parse(orderCalls()[0]!.body!)).toEqual({ ids: [102, 101, 103], scope: 'PROJECT' });
    expect(hasCsrfHeader(orderCalls()[0]!)).toBe(true);
    await waitFor(() =>
      expect(rowNames()).toEqual(['Project Spring', 'Project Java', 'Project Redis']),
    );
  });

  it('순서 409 TECH_STACK_ORDER_OUTDATED는 본문 items로 목록을 바꾸고 안내한다', async () => {
    await openProject();
    fake.onOrder.PROJECT = () =>
      conflict('TECH_STACK_ORDER_OUTDATED', {
        items: [makeStack(103, ['Project Redis', 'project-redis', 'redis'], { sortOrder: 0 })],
      });

    fireEvent.click(button('Project Java 아래로 이동'));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.orderOutdated);
    await waitFor(() => expect(rowNames()).toEqual(['Project Redis']));
  });
});

describe('삭제 확인 (규약 10)', () => {
  it('프로젝트가 있으면 설명 앞에 "프로젝트 <n>개에서 이 기술 표시가 빠집니다."와 공백 하나를 붙인다', async () => {
    await openProject();

    fireEvent.click(button('Project Java 삭제'));

    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteTitle });
    expect(dialog).toHaveAccessibleDescription(
      '프로젝트 2개에서 이 기술 표시가 빠집니다. "Project Java" 기술을 삭제합니다. 되돌릴 수 없습니다.',
    );
    expect(deleteCalls()).toHaveLength(0);
  });

  it('프로젝트가 0개이면 프로젝트 문구 없이 기본 설명만 보인다', async () => {
    await openProject();

    fireEvent.click(button('Project Spring 삭제'));

    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteTitle });
    expect(dialog).toHaveAccessibleDescription(
      '"Project Spring" 기술을 삭제합니다. 되돌릴 수 없습니다.',
    );
  });

  it('확인하면 DELETE /api/admin/tech-stacks/{id}를 보내고 행이 사라진다', async () => {
    await openProject();
    fireEvent.click(button('Project Spring 삭제'));

    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteTitle });
    fireEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    expect(deleteCalls()[0]!.path).toBe(`${LIST_PATH}/102`);
    await waitFor(() => expect(screen.queryByText('Project Spring')).toBeNull());
  });

  it('이미 삭제된 기술(404)이면 안내하고 목록을 다시 불러온다', async () => {
    await openProject();
    fake.onDelete = () => errorResponse(404, 'TECH_STACK_NOT_FOUND');
    fireEvent.click(button('Project Spring 삭제'));

    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteTitle });
    fireEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    expect(await screen.findByText(TEXT.gone)).toBeInTheDocument();
  });
});

describe('입력 거부 (규약 11)', () => {
  it('409 이름 중복은 이름 필드 오류로 보이고 창을 유지한다', async () => {
    await openProject();
    fake.onCreate.PROJECT = () => errorResponse(409, 'TECH_STACK_NAME_TAKEN');
    const dialog = await openCreate();
    typeInto(nameField(dialog), 'Project Java');
    typeInto(iconField(dialog), 'java');

    save(dialog);

    expect(await within(dialog).findByText(TEXT.nameTaken)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '새 기술' })).toBeInTheDocument();
  });

  it('409 slug 중복은 slug 필드 오류로 보인다', async () => {
    await openProject();
    fake.onCreate.PROJECT = () => errorResponse(409, 'TECH_STACK_SLUG_TAKEN');
    const dialog = await openCreate();
    typeInto(nameField(dialog), 'Dup');
    typeInto(iconField(dialog), 'java');
    typeInto(slugField(dialog), 'project-java');

    save(dialog);

    expect(await within(dialog).findByText(TEXT.slugTaken)).toBeInTheDocument();
  });

  it('빈 이름은 요청 없이 막는다', async () => {
    await openProject();
    const dialog = await openCreate();
    typeInto(iconField(dialog), 'java');

    save(dialog);

    await waitFor(() => expect(within(dialog).getAllByText(/1~50자/).length).toBeGreaterThan(0));
    expect(createCalls()).toHaveLength(0);
  });

  it('요청 본문의 이름은 앞뒤 공백을 지운 값이다', async () => {
    await openProject();
    const dialog = await openCreate();
    typeInto(nameField(dialog), '  Trim  ');
    typeInto(iconField(dialog), 'java');
    save(dialog);

    await waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(bodyOf(createCalls()[0]!).name).toBe('Trim');
  });
});

describe('목록 상태 (규약 11)', () => {
  it('빈 목록이면 "기술스택이 없습니다."를 보이고 "새 기술"은 그대로 있다', async () => {
    fake.lists.PROJECT = [];
    const TechStackManager = await loadManager();
    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <TechStackManager scope="PROJECT" />
        </QueryClientProvider>,
      );
    });

    expect(await screen.findByText('기술스택이 없습니다.')).toBeInTheDocument();
    expect(button('새 기술')).toBeInTheDocument();
  });

  it('목록 실패는 role="alert"로 알린다', async () => {
    fake.onList.PROJECT = () => errorResponse(500, 'INTERNAL_ERROR');
    const TechStackManager = await loadManager();
    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <TechStackManager scope="PROJECT" />
        </QueryClientProvider>,
      );
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '기술스택 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
  });
});
