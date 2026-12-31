import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../test/admin/browser-mocks';
import {
  FakeExperiences,
  button,
  installExperienceApis,
  openCreate,
  openManager,
  seed,
} from '../../../test/admin/experiences-harness';
import { FakeMediaApi } from '../../../test/admin/post-editor-harness';
import {
  FakeProfileServer,
  installProfileApis,
  makeProfile,
  openManager as openProfile,
} from '../../../test/admin/profile-harness';

/**
 * M4-09 ③ 독립 검증: ImagePickerDialog가 `close`·`cancel` 전파를 멈춘 변경(바깥 창 보호)과 포커스 복귀.
 * - 다른 <dialog> 안에서 열린 선택 창이 닫히거나 취소돼도 바깥 창의 onClose·onCancel은 불리지 않는다.
 * - 선택 창을 닫으면 연 버튼으로, 경력 창·프로필 선택 창을 닫으면 각각 연 버튼으로 포커스가 돌아온다.
 * 지금까지의 단독 사용(에디터 커버·본문, 프로필)의 동작은 기존 ImagePickerDialog 테스트·E2E가 그대로 본다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/experiences',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

let client: QueryClient;
let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/experiences');
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  location.restore();
  client.clear();
});

type PickerProps = {
  onSelect: (media: { url: string; originalName: string }) => void;
  onClose: () => void;
};

describe('바깥 <dialog> 안에서 연 선택 창', () => {
  async function renderNested() {
    http.respondWith(
      () =>
        new FakeMediaApi().handle({ path: '/api/admin/media', method: 'GET' } as never) as Response,
    );
    const path = './ImagePickerDialog';
    const { ImagePickerDialog } = (await import(/* @vite-ignore */ path)) as {
      ImagePickerDialog: ComponentType<PickerProps>;
    };
    const hostClose = vi.fn();
    const hostCancel = vi.fn();
    const pickerClose = vi.fn();
    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <dialog open aria-label="바깥 창" onClose={hostClose} onCancel={hostCancel}>
            <ImagePickerDialog onSelect={vi.fn()} onClose={pickerClose} />
          </dialog>
        </QueryClientProvider>,
      );
    });
    return {
      hostClose,
      hostCancel,
      pickerClose,
      inner: screen.getByRole('dialog', { name: '이미지 선택' }),
    };
  }

  it('선택 창의 close 이벤트는 선택 창의 onClose만 한 번 부르고 바깥 창의 onClose는 부르지 않는다', async () => {
    const { hostClose, pickerClose, inner } = await renderNested();

    fireEvent(inner, new Event('close', { bubbles: true }));

    expect(pickerClose).toHaveBeenCalledTimes(1);
    expect(hostClose).not.toHaveBeenCalled();
  });

  it('선택 창의 cancel 이벤트는 바깥 창의 onCancel까지 올라가지 않는다', async () => {
    const { hostCancel, inner } = await renderNested();

    fireEvent(inner, new Event('cancel', { bubbles: true, cancelable: true }));

    expect(hostCancel).not.toHaveBeenCalled();
  });

  it('"닫기" 버튼은 선택 창만 닫는다(onClose 한 번, 바깥 창은 그대로)', async () => {
    const { hostClose, pickerClose, inner } = await renderNested();

    fireEvent.click(within(inner).getByRole('button', { name: '닫기' }));

    expect(pickerClose).toHaveBeenCalledTimes(1);
    expect(hostClose).not.toHaveBeenCalled();
  });
});

describe('경력 창 안의 선택 창 포커스 복귀', () => {
  it('선택 창을 닫으면 "이미지 선택" 버튼으로, 경력 창을 취소하면 "새 경력" 버튼으로 포커스가 돌아온다', async () => {
    installExperienceApis(http, new FakeExperiences(seed()), new FakeMediaApi());
    await openManager(client);
    const opener = button('새 경력');
    opener.focus();
    const dialog = await openCreate();
    const pick = within(dialog).getByRole('button', { name: '이미지 선택' });
    pick.focus();
    fireEvent.click(pick);
    const picker = await screen.findByRole('dialog', { name: '이미지 선택' });

    fireEvent.click(within(picker).getByRole('button', { name: '닫기' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '이미지 선택' })).toBeNull());
    expect(screen.getByRole('dialog', { name: '새 경력' })).toBeInTheDocument();
    expect(pick).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();
  });
});

describe('프로필 아바타 선택 창 포커스 복귀', () => {
  it('선택 창을 닫으면 "이미지 선택" 버튼으로 돌아오고 프로필 화면은 그대로다', async () => {
    const server = new FakeProfileServer(makeProfile());
    installProfileApis(http, server, new FakeMediaApi());
    await openProfile(client);
    const pick = screen.getByRole('button', { name: '이미지 선택' });
    pick.focus();
    fireEvent.click(pick);
    const picker = await screen.findByRole('dialog', { name: '이미지 선택' });

    fireEvent.click(within(picker).getByRole('button', { name: '닫기' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(pick).toHaveFocus();
  });
});
