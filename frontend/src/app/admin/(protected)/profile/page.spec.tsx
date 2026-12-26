import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  polyfillDialog,
} from '../../../../../test/admin/browser-mocks';

/**
 * M4-08b ① 선작성: 프로필 페이지 /admin/profile (지시서 "테스트 대상 인터페이스" page.tsx).
 * 기본 내보내기가 ProfileManager를 그린다(기술스택 페이지와 같은 방식). 준비 중 화면("준비 중입니다.")은 더 이상 없다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/profile',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

async function loadPage(): Promise<ComponentType> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: ComponentType };
  if (!loaded.default) throw new Error('프로필 페이지(default export)가 없다');
  return loaded.default;
}

let client: QueryClient;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => client.clear());

async function renderPage() {
  const Page = await loadPage();
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    );
  });
}

describe('프로필 페이지', () => {
  it('h1 "프로필"과 불러온 프로필 폼을 그린다(ProfileManager)', async () => {
    http.respondWith(() =>
      jsonResponse(200, {
        name: '페이지 이름',
        title: '직함',
        headline: '헤드라인',
        intro: '소개문',
        bio: 'Bio',
        email: 'page@example.com',
        avatarUrl: null,
        resumeUrl: null,
        socialLinks: [],
        updatedAt: '2026-12-26T00:00:00.000Z',
      }),
    );

    await renderPage();

    expect(screen.getByRole('heading', { level: 1, name: '프로필' })).toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: '이름' })).toHaveValue('페이지 이름');
    expect(screen.getByRole('button', { name: '저장' })).toBeInTheDocument();
  });

  it('더 이상 준비 중 화면이 아니다', async () => {
    http.respondWith(() => errorResponse(404, 'PROFILE_NOT_FOUND'));

    await renderPage();

    await screen.findByRole('textbox', { name: '이름' });
    expect(screen.queryByText('준비 중입니다.')).toBeNull();
  });

  it('GET /api/admin/profile을 한 번 부른다', async () => {
    http.respondWith(() => errorResponse(404, 'PROFILE_NOT_FOUND'));

    await renderPage();

    await waitFor(() => expect(http.callsTo('/api/admin/profile', 'GET')).toHaveLength(1));
  });
});
