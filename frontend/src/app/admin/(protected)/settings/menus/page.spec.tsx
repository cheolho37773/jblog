import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
} from '../../../../../../test/admin/browser-mocks';

/**
 * M3-20 ① 선작성: 메뉴 설정 페이지 /admin/settings/menus (지시서 "테스트 대상 인터페이스" page.tsx).
 * 기본 내보내기가 SiteMenuSettings를 그린다(보안 설정 페이지와 같은 방식).
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/settings/menus',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

async function loadPage(): Promise<ComponentType> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: ComponentType };
  if (!loaded.default) throw new Error('메뉴 설정 페이지(default export)가 없다');
  return loaded.default;
}

let client: QueryClient;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  http.respondWith(() =>
    jsonResponse(
      200,
      ['HOME', 'BLOG', 'PROJECTS', 'ABOUT', 'CONTACT'].map((key) => ({ key, isActive: true })),
    ),
  );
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

describe('메뉴 설정 페이지', () => {
  it('h1 "메뉴 설정"과 스위치를 그린다(SiteMenuSettings)', async () => {
    await renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: '메뉴 설정' })).toBeInTheDocument();
    expect(await screen.findByRole('switch', { name: 'Blog 표시' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Home 표시' })).toBeInTheDocument();
  });

  it('GET /api/admin/site-menus를 한 번 부른다', async () => {
    await renderPage();

    await waitFor(() => expect(http.callsTo('/api/admin/site-menus', 'GET')).toHaveLength(1));
  });
});
