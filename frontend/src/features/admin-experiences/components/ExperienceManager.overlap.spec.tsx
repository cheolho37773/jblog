import type { QueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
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
  FakeExperiences,
  ROW_NAMES,
  TEXT,
  button,
  confirmIn,
  deferred,
  installExperienceApis,
  isDisabled,
  newClient,
  openEdit,
  openManager,
  orderCalls,
  roleField,
  rowNames,
  save,
  seed,
  typeInto,
} from '../../../../test/admin/experiences-harness';
import { FakeMediaApi } from '../../../../test/admin/post-editor-harness';

/**
 * M4-09 ③ 독립 검증: 순서 요청이 진행 중인 동안 편집·삭제가 겹치는 경우.
 * 순서 요청 중에는 순서 버튼만 잠기고 편집·삭제는 열려 있다. 응답이 어떤 순서로 오든 마지막에는 서버 값으로 맞는다.
 * 순서 응답은 요청을 처리한 때의 서버 목록(옛 값일 수 있음)이라, 그 뒤 재조회가 편집·삭제를 되살리지 않아야 한다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/experiences',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

let fake: FakeExperiences;
let client: QueryClient;
let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/experiences');
  fake = new FakeExperiences(seed());
  installExperienceApis(http, fake, new FakeMediaApi());
  client = newClient();
});

afterEach(() => {
  location.restore();
  client.clear();
});

/** 순서 요청을 붙잡는다. 서버는 요청을 받은 순간의 목록으로 순서를 정하고, 응답만 늦게 보낸다. */
function holdOrder() {
  const gate = deferred();
  fake.onOrder = async (call) => {
    const ids = JSON.parse(call.body!).ids as number[];
    const snapshot = ids.map((id, index) => ({
      ...fake.items.find((item) => item.id === id)!,
      sortOrder: index,
    }));
    fake.items = snapshot;
    await gate.gate;
    return jsonResponse(200, snapshot);
  };
  return gate;
}

describe('순서 요청 중 (순서 버튼만 잠긴다)', () => {
  it('편집·삭제·새 경력 버튼은 잠기지 않는다', async () => {
    const gate = holdOrder();
    await openManager(client);

    fireEvent.click(button('Beta Works Intern 위로 이동'));
    await waitFor(() => expect(orderCalls(http)).toHaveLength(1));

    expect(isDisabled(button('Beta Works Intern 편집'))).toBe(false);
    expect(isDisabled(button('Beta Works Intern 삭제'))).toBe(false);
    expect(isDisabled(button('새 경력'))).toBe(false);
    expect(isDisabled(button('Beta Works Intern 위로 이동'))).toBe(true);
    gate.release();
  });

  it('순서 응답이 오기 전에 편집을 저장하면, 나중에 오는 옛 순서 응답 뒤에도 편집한 값이 표에 남는다', async () => {
    const gate = holdOrder();
    await openManager(client);
    fireEvent.click(button('Beta Works Intern 위로 이동'));
    await waitFor(() => expect(orderCalls(http)).toHaveLength(1));
    const dialog = await openEdit('Beta Works Developer');
    typeInto(roleField(dialog), 'Lead');
    save(dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    gate.release();

    await waitFor(() =>
      expect(rowNames()).toEqual([
        'Alpha Labs Backend Developer',
        'Beta Works Intern',
        'Beta Works Lead',
        'Gamma Corp Tester',
      ]),
    );
    await waitFor(() => expect(isDisabled(button('Beta Works Lead 위로 이동'))).toBe(false));
  });

  it('순서 응답이 오기 전에 다른 줄을 삭제하면, 옛 순서 응답 뒤에도 지운 줄이 되살아나지 않는다', async () => {
    const gate = holdOrder();
    await openManager(client);
    fireEvent.click(button('Beta Works Intern 위로 이동'));
    await waitFor(() => expect(orderCalls(http)).toHaveLength(1));
    fireEvent.click(button('Gamma Corp Tester 삭제'));
    await confirmIn(TEXT.deleteTitle);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    gate.release();

    await waitFor(() =>
      expect(rowNames()).toEqual([
        'Alpha Labs Backend Developer',
        'Beta Works Intern',
        'Beta Works Developer',
      ]),
    );
    // 다시 옮기면 지운 줄의 id는 ids에 없다.
    await waitFor(() => expect(isDisabled(button('Beta Works Developer 위로 이동'))).toBe(false));
    fireEvent.click(button('Beta Works Developer 위로 이동'));
    await waitFor(() => expect(orderCalls(http)).toHaveLength(2));
    expect(JSON.parse(orderCalls(http)[1]!.body!).ids).toEqual([1, 2, 3]);
  });

  it('순서 요청이 409이고 그사이 삭제를 시작했어도 삭제 확인창과 안내가 서로 지우지 않고 표는 서버 값이다', async () => {
    const gate = deferred();
    fake.onOrder = async () => {
      await gate.gate;
      return new Response(
        JSON.stringify({
          statusCode: 409,
          code: 'EXPERIENCE_ORDER_OUTDATED',
          message: 'x',
          path: '/',
          timestamp: new Date(0).toISOString(),
          items: fake.items.slice(0, 2),
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      );
    };
    await openManager(client);
    fireEvent.click(button('Beta Works Intern 위로 이동'));
    await waitFor(() => expect(orderCalls(http)).toHaveLength(1));
    fireEvent.click(button('Alpha Labs Backend Developer 삭제'));
    await screen.findByRole('dialog', { name: TEXT.deleteTitle });

    gate.release();

    expect(await screen.findByText(TEXT.orderOutdated)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: TEXT.deleteTitle })).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: '확인' })).toBeEnabled();
    expect(ROW_NAMES.length).toBe(4);
  });
});
