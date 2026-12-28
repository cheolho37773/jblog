import type { QueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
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
  FakeProjects,
  LIST_KEY,
  TEXT,
  bodyOf,
  button,
  confirmIn,
  conflict,
  deferred,
  hold,
  installProjectApis,
  listCalls,
  listItemOf,
  makeProject,
  newClient,
  openManager,
  orderCalls,
  rowNames,
  waitForCalls,
  type ProjectListItem,
} from '../../../../test/admin/projects-harness';

/**
 * M4-10b ① 선작성: 순서 요청과 다른 변경이 겹치는 경우 (지시서 동작 규약 7, M4-09 Codex r1).
 * 순서 응답(200·409)은 요청을 받은 때의 서버 목록이라 늦게 오면 낡은 값이다. 요청을 보낸 뒤 목록 캐시가 그대로일 때만 쓰고,
 * 어느 쪽이든 다시 불러온다. 가짜 서버는 409 뒤 재조회에도 같은 최신 목록을 준다(실제 서버와 같다).
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/projects',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

let server: FakeProjects;
let client: QueryClient;
let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/projects');
  server = new FakeProjects();
  installProjectApis(http, server);
  client = newClient();
});

afterEach(() => {
  location.restore();
  client.clear();
});

/** 순서를 요청받은 순간의 목록으로 응답을 정해 놓고, 문을 열 때 보낸다. */
function holdOrderSnapshot(status: 200 | 409) {
  const { gate, release } = deferred();
  server.on.order = async (call) => {
    const ids = bodyOf(call).ids as number[];
    server.items = ids.map((id, index) => ({
      ...server.items.find((item) => item.id === id)!,
      sortOrder: index,
    }));
    const snapshot = server.items.map(listItemOf);
    await gate;
    return status === 200
      ? jsonResponse(200, snapshot)
      : conflict('PROJECT_ORDER_OUTDATED', { items: snapshot });
  };
  return { release };
}

async function startOrder() {
  await openManager(client);
  button('Gamma 위로 이동').focus();
  fireEvent.click(button('Gamma 위로 이동'));
  await waitForCalls(() => orderCalls(http), 1);
}

describe.each([200, 409] as const)('순서 %i 응답이 늦게 온다', (status) => {
  it('그사이 끝난 삭제를 되돌리지 않고 다시 불러온다(그 GET이 늦어도)', async () => {
    const order = holdOrderSnapshot(status);
    await startOrder();
    fireEvent.click(button('Delta 삭제'));
    await confirmIn(TEXT.deleteTitle);
    await waitFor(() => expect(rowNames()).not.toContain('Delta'));
    await waitForCalls(() => listCalls(http), 2);
    const list = hold(server, 'list');

    await order.release();

    await waitForCalls(() => listCalls(http), 3);
    expect(rowNames()).not.toContain('Delta');
    expect(rowNames()).toHaveLength(3);
    if (status === 409) expect(screen.getByText(TEXT.orderOutdated)).toBeInTheDocument();
    expect(document.activeElement).not.toBe(document.body);
    await list.release();
    await waitFor(() => expect(rowNames()).toEqual(['Alpha', 'Gamma', 'Beta']));
  });

  it('그사이 목록 캐시에 반영된 편집(다른 화면의 저장)을 되돌리지 않는다', async () => {
    const order = holdOrderSnapshot(status);
    await startOrder();
    server.items = server.items.map((item) =>
      item.id === 2 ? { ...item, title: 'Beta 고침' } : item,
    );
    client.setQueryData<ProjectListItem[]>(LIST_KEY, (items) =>
      items?.map((item) => (item.id === 2 ? { ...item, title: 'Beta 고침' } : item)),
    );
    await waitFor(() => expect(rowNames()).toContain('Beta 고침'));
    const list = hold(server, 'list');

    await order.release();

    await waitForCalls(() => listCalls(http), 2);
    expect(rowNames()).toContain('Beta 고침');
    await list.release();
    await waitFor(() => expect(rowNames()).toEqual(['Alpha', 'Gamma', 'Beta 고침', 'Delta']));
  });
});

describe('순서 요청 중', () => {
  it('삭제 버튼은 잠기지 않는다', async () => {
    const order = holdOrderSnapshot(200);
    await startOrder();

    expect(button('Delta 삭제')).toBeEnabled();
    expect(button('Delta 위로 이동')).toBeDisabled();
    await order.release();
  });
});

describe('겹치지 않은 순서 409', () => {
  it('응답 items가 재조회 전에 바로 보이고 안내하며 다시 불러오고, 누른 줄이 남아 있으면 포커스도 남는다', async () => {
    const latest = [
      makeProject(9, '새로 생긴 것'),
      makeProject(2, 'Beta'),
      makeProject(1, 'Alpha'),
    ];
    server.on.order = () => {
      server.items = latest;
      return conflict('PROJECT_ORDER_OUTDATED', { items: latest.map(listItemOf) });
    };
    await openManager(client);
    const list = hold(server, 'list');
    button('Beta 위로 이동').focus();

    fireEvent.click(button('Beta 위로 이동'));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.orderOutdated);
    await waitFor(() => expect(rowNames()).toEqual(['새로 생긴 것', 'Beta', 'Alpha']));
    await waitForCalls(() => listCalls(http), 2);
    await waitFor(() => expect(button('Beta 위로 이동')).toHaveFocus());
    await list.release();
    await waitFor(() => expect(rowNames()).toEqual(['새로 생긴 것', 'Beta', 'Alpha']));
  });
});
