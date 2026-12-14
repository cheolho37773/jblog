import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../test/admin/browser-mocks';
import {
  FakeMediaApi,
  installDesktopMatchMedia,
  installNodeFormData,
  mediaItems,
  politeText,
} from '../../../test/admin/post-editor-harness';

/**
 * M3-12a Codex r5 재현 테스트 (ImagePickerDialog.spec.tsx와 같은 렌더·모의 방식).
 * ① [업로드한 이미지] 목록 조회가 로그인 이동 중 401(isSignedOut)로 실패하면 실패 안내·role="alert"를 보이지 않는다(규약 3). 500은 기존 안내.
 * ② 이전·다음 페이지를 불러오는 동안(이전 페이지 데이터를 임시로 보여 주는 동안 포함) aria-live="polite" 로딩 안내가 있고, 응답이 오면 사라진다(규약 6).
 */

const http = installHttpMock();

const LIST_FAILED_MESSAGE = '업로드한 이미지를 불러오지 못했습니다.';
const LOADING_TEXT = '이미지를 불러오는 중…';
const TAB_UPLOADED = '업로드한 이미지';

type PickerProps = {
  onSelect(media: { url: string; originalName: string }): void;
  onClose(): void;
};

let media: FakeMediaApi;
let client: QueryClient;
let location: LocationMock;
let restoreFormData: () => void;

async function openPicker() {
  const path = './ImagePickerDialog';
  const { ImagePickerDialog } = (await import(/* @vite-ignore */ path)) as {
    ImagePickerDialog: ComponentType<PickerProps>;
  };
  return render(
    <QueryClientProvider client={client}>
      <ImagePickerDialog onSelect={vi.fn()} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

const dialog = () => screen.getByRole('dialog', { name: '이미지 선택' });
const polite = () => politeText(dialog());

async function openUploadedTab() {
  await userEvent.setup().click(screen.getByRole('tab', { name: TAB_UPLOADED }));
}

beforeEach(async () => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  installDesktopMatchMedia();
  location = mockLocation('/admin/posts/new');
  restoreFormData = await installNodeFormData();
  media = new FakeMediaApi();
  http.respondWith((call) => media.handle(call));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  restoreFormData();
  location.restore();
  client.clear();
});

describe('Codex r5 지적 1: 목록 조회 실패 안내', () => {
  it('로그인 이동 중 401이면 실패 안내도 role="alert"도 보이지 않는다', async () => {
    // 목록도 refresh도 401이라 세션을 되살리지 못하고 로그인으로 이동한다.
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    await openPicker();

    await openUploadedTab();

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    await waitFor(() => expect(polite()).not.toContain(LOADING_TEXT));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(LIST_FAILED_MESSAGE)).not.toBeInTheDocument();
  });

  it('500이면 기존대로 role="alert"로 목록 실패 안내를 보인다(회귀)', async () => {
    media.once('GET', () => errorResponse(500, 'INTERNAL_ERROR'));
    await openPicker();

    await openUploadedTab();

    expect(await screen.findByRole('alert')).toHaveTextContent(LIST_FAILED_MESSAGE);
  });
});

describe('Codex r5 지적 2: 목록 로딩 안내', () => {
  it('최초 조회를 기다리는 동안 로딩 안내가 있고 응답 뒤 사라진다(회귀)', async () => {
    media.items = mediaItems(3);
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => (release = done));
    media.once('GET', async (call) => {
      await gate;
      return media.handle(call);
    });
    await openPicker();

    await openUploadedTab();

    await waitFor(() => expect(polite()).toContain(LOADING_TEXT));
    release();
    await screen.findByRole('button', { name: 'photo-01.png' });
    await waitFor(() => expect(polite()).not.toContain(LOADING_TEXT));
  });

  it('다음 페이지 응답을 기다리는 동안(이전 페이지가 보이는 중에도) 로딩 안내가 있고 응답 뒤 사라진다', async () => {
    media.items = mediaItems(30);
    const user = userEvent.setup();
    await openPicker();
    await openUploadedTab();
    await screen.findByRole('button', { name: 'photo-01.png' });
    expect(polite()).not.toContain(LOADING_TEXT);
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => (release = done));
    media.once('GET', async (call) => {
      await gate;
      return media.handle(call);
    });

    await user.click(screen.getByRole('button', { name: '다음' }));

    await waitFor(() => expect(polite()).toContain(LOADING_TEXT));
    // 이전 페이지 데이터는 그대로 보이는 중이다.
    expect(within(dialog()).getByRole('button', { name: 'photo-01.png' })).toBeInTheDocument();

    release();

    await screen.findByRole('button', { name: 'photo-25.png' });
    await waitFor(() => expect(polite()).not.toContain(LOADING_TEXT));
  });

  it('이전 페이지로 돌아가는 조회를 기다리는 동안에도 로딩 안내가 있다', async () => {
    media.items = mediaItems(30);
    const user = userEvent.setup();
    await openPicker();
    await openUploadedTab();
    await screen.findByRole('button', { name: 'photo-01.png' });
    await user.click(screen.getByRole('button', { name: '다음' }));
    await screen.findByRole('button', { name: 'photo-25.png' });
    // 1쪽 캐시를 지워 돌아갈 때 다시 불러오게 한다.
    client.removeQueries({ queryKey: ['admin', 'media', 'image', 1] });
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => (release = done));
    media.once('GET', async (call) => {
      await gate;
      return media.handle(call);
    });

    await user.click(screen.getByRole('button', { name: '이전' }));

    await waitFor(() => expect(polite()).toContain(LOADING_TEXT));
    release();
    await screen.findByRole('button', { name: 'photo-01.png' });
    await waitFor(() => expect(polite()).not.toContain(LOADING_TEXT));
  });
});
