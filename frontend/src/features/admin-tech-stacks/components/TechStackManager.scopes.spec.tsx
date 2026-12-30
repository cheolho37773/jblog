import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  waitFor,
  within,
  type BoundFunctions,
  type queries,
} from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import {
  FakeTechStackScopes,
  makeStack,
  seedAbout,
  seedProject,
} from '../../../../test/admin/tech-stack-scopes-fake';

/**
 * M4-09c ① 선작성: 두 기술스택 화면의 독립 (지시서 동작 규약 8).
 * 쿼리 키는 ['admin','tech-stacks',scope]라, 한 화면의 변경·늦은 응답이 다른 화면의 목록을 바꾸지 않는다.
 * 실제로는 한 번에 한 화면만 열리지만, 같은 QueryClient 아래 두 화면을 나란히 그려 "늦은 응답"을 직접 만든다.
 * 이름이 About·Project로 시작하므로 값이 한쪽에서 다른 쪽으로 새면 바로 보인다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/tech-stacks/about',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tech-icons/tech-icon-actions', () => ({
  searchTechIconsAction: () => Promise.resolve({ ok: true, icons: [] }),
  lookupTechIconsAction: () => Promise.resolve({ ok: true, icons: [] }),
}));

type View = BoundFunctions<typeof queries>;
type ManagerComponent = ComponentType<{ scope: 'ABOUT' | 'PROJECT' }>;

let fake: FakeTechStackScopes;
let client: QueryClient;
let location: LocationMock;

async function loadManager(): Promise<ManagerComponent> {
  const path = './TechStackManager';
  const loaded = (await import(/* @vite-ignore */ path)) as { TechStackManager: ManagerComponent };
  return loaded.TechStackManager;
}

/** 한 scope의 화면을 자기 컨테이너에 그린다. 같은 QueryClient를 쓴다. */
async function mountScope(scope: 'ABOUT' | 'PROJECT') {
  const TechStackManager = await loadManager();
  const container = document.createElement('div');
  document.body.appendChild(container);
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <TechStackManager scope={scope} />
      </QueryClientProvider>,
      { container },
    );
  });
  return within(container);
}

function deferred() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { gate, release };
}

const namesIn = (view: View) =>
  view
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      row
        .querySelector('button[aria-label$=" 편집"]')
        ?.getAttribute('aria-label')
        ?.replace(/ 편집$/, ''),
    );

const typeInto = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });

async function createIn(view: View, name: string, iconKey: string) {
  fireEvent.click(view.getByRole('button', { name: '새 기술' }));
  // 두 화면이 함께 그려지므로 창은 누른 화면 안에서 찾는다(화면별로 구분).
  const dialog = await view.findByRole('dialog', { name: '새 기술' });
  typeInto(within(dialog).getByRole('textbox', { name: '이름' }), name);
  typeInto(within(dialog).getByLabelText('아이콘 키'), iconKey);
  fireEvent.click(within(dialog).getByRole('button', { name: '저장' }));
}

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/tech-stacks/about');
  fake = new FakeTechStackScopes(seedAbout(), seedProject());
  http.respondWith((call) => fake.handle(call));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  location.restore();
  client.clear();
  document.body.innerHTML = '';
});

describe('쿼리 키 (규약 8)', () => {
  it('두 화면은 자기 scope로만 조회하고 키 ["admin","tech-stacks",scope]에 따로 담긴다', async () => {
    const about = await mountScope('ABOUT');
    const project = await mountScope('PROJECT');
    await about.findByText('About TypeScript');
    await project.findByText('Project Java');

    expect(
      fake.seenScopes
        .filter((seen) => seen.method === 'GET')
        .map((s) => s.scope)
        .sort(),
    ).toEqual(['ABOUT', 'PROJECT']);
    expect(
      (client.getQueryData(['admin', 'tech-stacks', 'ABOUT']) as { name: string }[]).map(
        (i) => i.name,
      ),
    ).toEqual(seedAbout().map((item) => item.name));
    expect(
      (client.getQueryData(['admin', 'tech-stacks', 'PROJECT']) as { name: string }[]).map(
        (i) => i.name,
      ),
    ).toEqual(seedProject().map((item) => item.name));
    expect(namesIn(about)).toEqual(['About TypeScript', 'About React', 'About Docker']);
    expect(namesIn(project)).toEqual(['Project Java', 'Project Spring', 'Project Redis']);
  });

  it('요청마다 scope가 맞다: 조회는 쿼리, 생성·순서 변경은 본문', async () => {
    const about = await mountScope('ABOUT');
    const project = await mountScope('PROJECT');
    await about.findByText('About TypeScript');
    await project.findByText('Project Java');

    await createIn(project, 'Project Kafka', 'apachekafka');
    await waitFor(() => expect(project.getByText('Project Kafka')).toBeInTheDocument());
    fireEvent.click(about.getByRole('button', { name: 'About React 위로 이동' }));
    await waitFor(() => expect(namesIn(about)[0]).toBe('About React'));

    expect(fake.seenScopes.map((seen) => `${seen.method} ${seen.scope}`)).toEqual(
      expect.arrayContaining(['GET ABOUT', 'GET PROJECT', 'POST PROJECT', 'PATCH ABOUT']),
    );
    expect(
      fake.seenScopes.every((seen) => seen.scope === 'ABOUT' || seen.scope === 'PROJECT'),
    ).toBe(true);
  });
});

describe('한 화면의 변경이 다른 화면을 바꾸지 않는다 (규약 8)', () => {
  it('프로젝트 화면에서 만든 기술은 About 화면 표·캐시에 나타나지 않는다', async () => {
    const about = await mountScope('ABOUT');
    const project = await mountScope('PROJECT');
    await about.findByText('About TypeScript');
    await project.findByText('Project Java');

    await createIn(project, 'Project Kafka', 'apachekafka');

    await project.findByText('Project Kafka');
    expect(namesIn(about)).toEqual(['About TypeScript', 'About React', 'About Docker']);
    expect((client.getQueryData(['admin', 'tech-stacks', 'ABOUT']) as unknown[]).length).toBe(3);
  });

  it('About 화면에서 만든 기술은 프로젝트 화면 표·캐시에 나타나지 않는다', async () => {
    const about = await mountScope('ABOUT');
    const project = await mountScope('PROJECT');
    await about.findByText('About TypeScript');
    await project.findByText('Project Java');

    await createIn(about, 'About Kafka', 'apachekafka');

    await about.findByText('About Kafka');
    expect(namesIn(project)).toEqual(['Project Java', 'Project Spring', 'Project Redis']);
  });

  it('프로젝트 화면의 생성 응답이 늦게 와도 그사이 바뀐 About 화면은 그대로다', async () => {
    const about = await mountScope('ABOUT');
    const project = await mountScope('PROJECT');
    await about.findByText('About TypeScript');
    await project.findByText('Project Java');
    const slow = deferred();
    fake.onCreate.PROJECT = async (call) => {
      await slow.gate;
      const created = makeStack(900, ['Project Late', 'project-late', 'java'], { sortOrder: 3 });
      fake.lists.PROJECT = [...fake.lists.PROJECT, created];
      return jsonResponse(201, { ...created, name: String(JSON.parse(call.body!).name) });
    };

    await createIn(project, 'Project Late', 'java');
    await createIn(about, 'About Fast', 'react');
    await about.findByText('About Fast');
    await act(async () => {
      slow.release();
    });

    await project.findByText('Project Late');
    expect(namesIn(about)).toEqual([
      'About TypeScript',
      'About React',
      'About Docker',
      'About Fast',
    ]);
  });

  it('About 화면의 순서 변경 응답이 늦게 와도 프로젝트 화면 순서는 그대로다', async () => {
    const about = await mountScope('ABOUT');
    const project = await mountScope('PROJECT');
    await about.findByText('About TypeScript');
    await project.findByText('Project Java');
    const slow = deferred();
    fake.onOrder.ABOUT = async (call) => {
      await slow.gate;
      const ids = (JSON.parse(call.body!) as { ids: number[] }).ids;
      fake.lists.ABOUT = ids.map((id) => fake.lists.ABOUT.find((item) => item.id === id)!);
      return jsonResponse(200, fake.lists.ABOUT);
    };

    fireEvent.click(about.getByRole('button', { name: 'About React 위로 이동' }));
    fireEvent.click(project.getByRole('button', { name: 'Project Spring 위로 이동' }));
    await waitFor(() => expect(namesIn(project)[0]).toBe('Project Spring'));
    await act(async () => {
      slow.release();
    });

    await waitFor(() => expect(namesIn(about)[0]).toBe('About React'));
    expect(namesIn(project)).toEqual(['Project Spring', 'Project Java', 'Project Redis']);
  });

  it('프로젝트 목록 조회가 늦게 와도 먼저 그려진 About 목록을 바꾸지 않는다', async () => {
    const slow = deferred();
    fake.onList.PROJECT = async () => {
      await slow.gate;
      return jsonResponse(200, fake.lists.PROJECT);
    };
    const about = await mountScope('ABOUT');
    const project = await mountScope('PROJECT');
    await about.findByText('About TypeScript');
    expect(project.queryByText('Project Java')).toBeNull();

    await act(async () => {
      slow.release();
    });

    await project.findByText('Project Java');
    expect(namesIn(about)).toEqual(['About TypeScript', 'About React', 'About Docker']);
    expect(namesIn(project)).toEqual(['Project Java', 'Project Spring', 'Project Redis']);
  });
});
