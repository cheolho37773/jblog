import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDateTime } from '@/lib/format-date-time';
import {
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  pendingForever,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import {
  FakeProjects,
  LIST_KEY,
  LIST_PATH,
  ROW_NAMES,
  TEXT,
  THUMBNAIL_URL,
  bodyOf,
  button,
  callsTo,
  cardOf,
  confirmIn,
  deleteCalls,
  hold,
  installProjectApis,
  listCalls,
  listItemOf,
  makeProject,
  newClient,
  normalized,
  openManager,
  orderCalls,
  politeText,
  projectList,
  projectPath,
  queryProjectList,
  renderManager,
  rowNames,
  sleep,
  waitForCalls,
} from '../../../../test/admin/projects-harness';

/**
 * M4-10b ① 선작성: 관리자 프로젝트 목록 ProjectManager (지시서 동작 규약 1~8). M4-U7: 표가 카드 목록(ol)이 된다(규약 1~4).
 * 순서 응답과 다른 변경이 겹치는 경우는 ProjectManager.overlap.spec.tsx가 본다.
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

const redirectedToLogin = () => location.visits.some((visit) => visit.startsWith('/admin/login'));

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

describe('제목 줄·카드 목록 구조 (M4-U7 규약 1~3)', () => {
  it('h1 "프로젝트"(text-admin-title), 안내 한 줄, 주 버튼 링크 "새 프로젝트"(/admin/projects/new)가 있다', async () => {
    await openManager(client);

    const heading = screen.getByRole('heading', { level: 1, name: '프로젝트' });
    expect(heading).toHaveClass('text-admin-title');
    const link = screen.getByRole('link', { name: '새 프로젝트' });
    expect(link).toHaveAttribute('href', '/admin/projects/new');
    expect(link.querySelector('svg')).not.toBeNull();
    expect(screen.getByText(TEXT.guide)).toBeInTheDocument();
  });

  it('목록 GET을 쿠키와 함께 한 번만 부르고, 기술스택·상세는 부르지 않는다', async () => {
    await openManager(client);

    expect(http.calls.map((call) => `${call.method} ${call.path}`)).toEqual([`GET ${LIST_PATH}`]);
    expect(http.calls[0]!.credentials).toBe('include');
  });

  it('표가 아니라 ol "프로젝트 목록"이고 프로젝트마다 li 하나, 서버 순서 그대로 전체를 보인다', async () => {
    server.items = [...server.items].reverse();
    await openManager(client);

    expect(screen.queryByRole('table')).toBeNull();
    expect(projectList().tagName).toBe('OL');
    expect(within(projectList()).getAllByRole('listitem')).toHaveLength(ROW_NAMES.length);
    expect(rowNames()).toEqual([...ROW_NAMES].reverse());
  });

  it('제목은 h2 안의 링크(이름 = 제목, 편집 화면 주소)이고 그 아래 한 줄 요약이 있다', async () => {
    await openManager(client);

    const card = cardOf('Beta');
    const heading = within(card).getByRole('heading', { level: 2 });
    expect(within(heading).getByRole('link', { name: 'Beta' })).toHaveAttribute(
      'href',
      '/admin/projects/2',
    );
    expect(within(card).getByText('Beta 요약')).toBeInTheDocument();
    expect(
      heading.compareDocumentPosition(within(card).getByText('Beta 요약')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('카드마다 "<제목> 위로 이동·아래로 이동·삭제" 버튼과 "<제목> 편집" 링크가 있다', async () => {
    await openManager(client);

    for (const [index, name] of ROW_NAMES.entries()) {
      for (const label of ['위로 이동', '아래로 이동', '삭제']) {
        expect(within(cardOf(name)).getByRole('button', { name: `${name} ${label}` })).toBe(
          button(`${name} ${label}`),
        );
      }
      expect(within(cardOf(name)).getByRole('link', { name: `${name} 편집` })).toHaveAttribute(
        'href',
        `/admin/projects/${index + 1}`,
      );
    }
  });

  it('작업 줄: 왼쪽에 순서 번호와 글자 없는 위·아래 아이콘 버튼, 오른쪽에 편집(Pencil)·삭제(Trash2) 아이콘이 있다', async () => {
    await openManager(client);

    for (const [index, name] of ROW_NAMES.entries()) {
      const card = cardOf(name);
      expect(within(card).getByText(String(index + 1), { exact: true }), '순서 번호').toBeVisible();
      for (const label of ['위로 이동', '아래로 이동']) {
        const control = button(`${name} ${label}`);
        expect(control.textContent?.trim(), `${name} ${label}`).toBe('');
        expect(control.querySelector('svg')).not.toBeNull();
      }
      const edit = within(card).getByRole('link', { name: `${name} 편집` });
      expect(edit.querySelector('svg')!.getAttribute('class')).toContain('lucide-pencil');
      expect(button(`${name} 삭제`).querySelector('svg')!.getAttribute('class')).toContain(
        'lucide-trash-2',
      );
      expect(edit.textContent?.trim()).toBe('');
      const order = button(`${name} 위로 이동`);
      expect(
        order.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING,
        '순서 버튼이 편집 링크보다 앞',
      ).toBeTruthy();
    }
  });

  it('수정일은 보이지 않는다(고른 시안에 없다)', async () => {
    await openManager(client);

    expect(projectList().querySelector('time')).toBeNull();
    for (const item of server.items) {
      expect(projectList()).not.toHaveTextContent(formatDateTime(item.updatedAt));
    }
    expect(projectList()).not.toHaveTextContent(/수정일|\d{4}[.\-/]\s?\d{1,2}[.\-/]\s?\d{1,2}/);
  });

  it('목록에서 공개·Featured를 바꾸는 스위치·체크박스는 없고 처음에는 확인창도 없다', async () => {
    await openManager(client);

    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('썸네일·상태 (M4-U7 규약 3)', () => {
  it('썸네일이 있으면 alt=""인 object-cover 이미지가 카드 위에 있고, 없으면 "썸네일 없음"을 스크린리더가 읽는 점선 상자다', async () => {
    await openManager(client);

    const image = cardOf('Alpha').querySelector('img')!;
    expect(image).toHaveAttribute('src', THUMBNAIL_URL);
    expect(image).toHaveAttribute('alt', '');
    expect(image).toHaveClass('object-cover');
    expect(cardOf('Alpha')).not.toHaveTextContent(TEXT.noThumbnail);

    const empty = cardOf('Beta');
    expect(empty.querySelector('img')).toBeNull();
    const label = within(empty).getByText(TEXT.noThumbnail);
    expect(label).toHaveClass('sr-only');
    const box = label.closest('[class*="border-dashed"]')!;
    expect(box, '점선 상자').not.toBeNull();
    expect(box.querySelector('svg')!.getAttribute('class')).toContain('lucide-image-off');
    expect(box.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('썸네일은 카드 안에서 상태·제목보다 앞(위)에 있다', async () => {
    await openManager(client);

    const card = cardOf('Alpha');
    const heading = within(card).getByRole('heading', { level: 2 });
    expect(
      card.querySelector('img')!.compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([
    ['Alpha', ['공개', 'Featured']],
    ['Beta', ['비공개']],
    ['Gamma', ['공개']],
    ['Delta', ['비공개', 'Featured']],
  ])('%s의 상태 표시는 %j다', async (name, badges) => {
    await openManager(client);

    const card = cardOf(name);
    for (const badge of badges) {
      expect(within(card).getByText(badge, { exact: true })).toBeInTheDocument();
    }
    for (const other of ['공개', '비공개', 'Featured'].filter((text) => !badges.includes(text))) {
      expect(within(card).queryByText(other, { exact: true }), other).toBeNull();
    }
  });

  it('상태 → 제목 → 요약 순서이고, "공개"는 success·"비공개"는 neutral·"Featured"는 warning(점 없음)이다', async () => {
    await openManager(client);

    const card = cardOf('Alpha');
    const published = within(card).getByText('공개', { exact: true });
    const featured = within(card).getByText('Featured', { exact: true });
    const heading = within(card).getByRole('heading', { level: 2 });
    expect(published.className).toContain('bg-status-success-bg');
    expect(featured.className).toContain('bg-status-warning-bg');
    expect(featured.querySelector('[aria-hidden="true"]'), 'Featured는 점 없음').toBeNull();
    expect(published.querySelector('[aria-hidden="true"]'), '공개는 점 있음').not.toBeNull();
    expect(within(cardOf('Beta')).getByText('비공개', { exact: true }).className).toContain(
      'bg-status-neutral-bg',
    );
    for (const [before, after] of [
      [published, heading],
      [heading, within(card).getByText('Alpha 요약')],
    ] as const) {
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});

describe('상태 문구 (규약 6)', () => {
  it('불러오는 중에는 role="status"로 안내한다', async () => {
    server.on.list = () => pendingForever();
    await renderManager(client);

    expect(screen.getByRole('status')).toHaveTextContent(TEXT.loading);
  });

  it('실패(500)는 role="alert"로 안내하고 목록은 없다', async () => {
    server.on.list = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderManager(client);

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
    expect(queryProjectList()).toBeNull();
  });

  it('0개면 "프로젝트가 없습니다."와 "새 프로젝트" 링크를 보인다', async () => {
    server.items = [];
    await renderManager(client);

    expect(await screen.findByText(TEXT.empty)).toBeInTheDocument();
    expect(queryProjectList()).toBeNull();
    expect(screen.getByRole('link', { name: '새 프로젝트' })).toBeInTheDocument();
  });

  it('401이면 안내하지 않는다(로그인으로 가는 중)', async () => {
    server.on.list = () => errorResponse(401, 'UNAUTHORIZED');
    await renderManager(client);

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('순서 바꾸기 (규약 7)', () => {
  it('첫 줄 "위로"와 끝 줄 "아래로"는 비활성이다', async () => {
    await openManager(client);

    expect(button('Alpha 위로 이동')).toBeDisabled();
    expect(button('Delta 아래로 이동')).toBeDisabled();
    expect(button('Beta 위로 이동')).toBeEnabled();
  });

  it('이웃과 바꾼 ids 전체를 CSRF와 함께 보내고 응답 순서로 표를 바꾸며 포커스를 유지한다', async () => {
    await openManager(client);
    button('Gamma 위로 이동').focus();

    fireEvent.click(button('Gamma 위로 이동'));

    await waitFor(() => expect(rowNames()).toEqual(['Alpha', 'Gamma', 'Beta', 'Delta']));
    expect(orderCalls(http)).toHaveLength(1);
    expect(bodyOf(orderCalls(http)[0]!)).toEqual({ ids: [1, 3, 2, 4] });
    expect(hasCsrfHeader(orderCalls(http)[0]!)).toBe(true);
    await waitFor(() => expect(button('Gamma 위로 이동')).toHaveFocus());
  });

  it.each([
    ['Beta 위로 이동', 'Beta 아래로 이동'],
    ['Gamma 아래로 이동', 'Gamma 위로 이동'],
  ])('"%s"로 끝에 닿아 버튼이 잠기면 반대 방향 버튼에 포커스를 둔다', async (pressed, focused) => {
    await openManager(client);
    button(pressed).focus();

    fireEvent.click(button(pressed));

    await waitFor(() => expect(button(focused)).toHaveFocus());
    expect(button(pressed)).toBeDisabled();
  });

  it('요청 중에는 모든 순서 버튼이 잠기고 요청은 하나다', async () => {
    const order = hold(server, 'order');
    await openManager(client);

    fireEvent.click(button('Beta 위로 이동'));
    await waitForCalls(() => orderCalls(http), 1);

    for (const name of ROW_NAMES) {
      expect(button(`${name} 위로 이동`), name).toBeDisabled();
      expect(button(`${name} 아래로 이동`), name).toBeDisabled();
    }
    fireEvent.click(button('Gamma 위로 이동'));
    expect(orderCalls(http)).toHaveLength(1);
    await order.release();
    await waitFor(() => expect(button('Alpha 아래로 이동')).toBeEnabled());
  });

  it('그 밖의 실패(500)는 안내만 하고 표는 그대로이며 버튼은 다시 켜진다', async () => {
    server.on.order = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);

    fireEvent.click(button('Beta 위로 이동'));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.orderFailed);
    expect(rowNames()).toEqual(ROW_NAMES);
    expect(button('Beta 위로 이동')).toBeEnabled();
  });

  it('401이면 안내하지 않는다', async () => {
    server.on.order = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager(client);

    fireEvent.click(button('Beta 위로 이동'));

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('성공 뒤 목록 GET이 늦어도 응답 순서가 보이고, 이어서 옮기면 그 순서로 보낸다', async () => {
    await openManager(client);
    const list = hold(server, 'list');

    fireEvent.click(button('Gamma 위로 이동'));
    await waitForCalls(() => listCalls(http), 2);

    await waitFor(() => expect(rowNames()[1]).toBe('Gamma'));
    fireEvent.click(button('Delta 위로 이동'));
    await waitForCalls(() => orderCalls(http), 2);
    expect(bodyOf(orderCalls(http)[1]!)).toEqual({ ids: [1, 3, 4, 2] });
    await list.release();
  });
});

describe('삭제 (규약 8)', () => {
  async function openDelete(name: string) {
    fireEvent.click(button(`${name} 삭제`));
    return screen.findByRole('dialog', { name: TEXT.deleteTitle });
  }

  it('비공개 프로젝트의 설명에는 공개 화면 문장이 없다. 취소하면 요청이 없다', async () => {
    await openManager(client);

    const dialog = await openDelete('Beta');

    expect(normalized(dialog)).toContain('"Beta" 프로젝트를 삭제합니다. 되돌릴 수 없습니다.');
    expect(normalized(dialog)).not.toContain('공개 화면에서도');
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deleteCalls(http)).toHaveLength(0);
  });

  it('공개 중이면 설명 앞에 "공개 화면에서도 사라집니다. "를 붙인다', async () => {
    await openManager(client);

    expect(normalized(await openDelete('Gamma'))).toContain(
      '공개 화면에서도 사라집니다. "Gamma" 프로젝트를 삭제합니다. 되돌릴 수 없습니다.',
    );
  });

  it('확인하면 그 id로 DELETE를 CSRF와 함께 보내고, 성공을 polite로 알리며 그 줄만 사라지고 다시 불러온다', async () => {
    await openManager(client);

    await openDelete('Gamma');
    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
    expect(callsTo(http, 'DELETE', projectPath(3))).toHaveLength(1);
    expect(hasCsrfHeader(deleteCalls(http)[0]!)).toBe(true);
    expect(rowNames()).toEqual(['Alpha', 'Beta', 'Delta']);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    await waitForCalls(() => listCalls(http), 2);
  });

  it('같은 틱에 확인을 두 번 눌러도 DELETE는 한 번이고, 요청 중 확인은 잠긴다', async () => {
    const remove = hold(server, 'remove');
    await openManager(client);
    const dialog = await openDelete('Beta');
    const confirm = within(dialog).getByRole('button', { name: '확인' });

    act(() => {
      confirm.click();
      confirm.click();
    });
    await waitFor(() => expect(confirm).toBeDisabled());
    await sleep(30);

    expect(deleteCalls(http)).toHaveLength(1);
    await remove.release();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('404: "이미 삭제된 프로젝트입니다."를 role="alert"로 알리고 다시 불러온다', async () => {
    await openManager(client);
    // 다른 탭이 먼저 지웠다: DELETE는 404이고 다시 불러온 목록에도 없다.
    server.items = server.items.filter((item) => item.id !== 2);

    await openDelete('Beta');
    await confirmIn(TEXT.deleteTitle);

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.gone);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(rowNames()).toEqual(['Alpha', 'Gamma', 'Delta']));
  });

  it('500: 안내를 role="alert"로 보이고 줄은 남는다', async () => {
    server.on.remove = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);

    await openDelete('Beta');
    await confirmIn(TEXT.deleteTitle);

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.deleteFailed);
    expect(rowNames()).toEqual(ROW_NAMES);
  });

  it('401이면 안내하지 않는다', async () => {
    server.on.remove = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager(client);

    await openDelete('Beta');
    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByText(TEXT.deleteFailed)).toBeNull();
  });

  it('성공 뒤 목록 GET이 늦어도 줄이 바로 사라지고, 순서를 옮기면 지운 id가 없다', async () => {
    await openManager(client);
    const list = hold(server, 'list');

    await openDelete('Gamma');
    await confirmIn(TEXT.deleteTitle);
    await waitForCalls(() => listCalls(http), 2);

    await waitFor(() => expect(rowNames()).toEqual(['Alpha', 'Beta', 'Delta']));
    fireEvent.click(button('Delta 위로 이동'));
    await waitForCalls(() => orderCalls(http), 1);
    expect(bodyOf(orderCalls(http)[0]!)).toEqual({ ids: [1, 4, 2] });
    await list.release();
  });

  it('마지막 한 개를 지우면 "프로젝트가 없습니다."가 보인다', async () => {
    server.items = [makeProject(1, 'Alpha')];
    await openManager(client);

    await openDelete('Alpha');
    await confirmIn(TEXT.deleteTitle);

    expect(await screen.findByText(TEXT.empty)).toBeInTheDocument();
  });
});

describe('안내 지우기·쿼리 키 (규약 7, M4-09 규약 15)', () => {
  it('순서 실패 안내는 삭제 확인창을 열면, 삭제 성공 안내는 순서를 옮기면 지운다', async () => {
    server.on.order = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);
    fireEvent.click(button('Beta 위로 이동'));
    expect(await screen.findByText(TEXT.orderFailed)).toBeInTheDocument();

    fireEvent.click(button('Gamma 삭제'));
    await waitFor(() => expect(screen.queryByText(TEXT.orderFailed)).toBeNull());
    await confirmIn(TEXT.deleteTitle);
    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
    fireEvent.click(button('Beta 위로 이동'));

    await waitFor(() => expect(politeText()).not.toContain(TEXT.deleted));
  });

  it('목록은 ["admin","projects"]에 담긴다', async () => {
    await openManager(client);

    expect(client.getQueryData(LIST_KEY)).toEqual(server.items.map(listItemOf));
  });
});
