import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  polyfillDialog,
} from '../../../../../test/admin/browser-mocks';

/**
 * M3-18 ① 선작성: 카테고리 페이지 /admin/categories (지시서 "테스트 대상 인터페이스" page.tsx).
 * 기본 내보내기가 CategoryManager를 그린다(미디어 페이지와 같은 방식).
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/categories',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

async function loadPage(): Promise<ComponentType> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: ComponentType };
  if (!loaded.default) throw new Error('카테고리 페이지(default export)가 없다');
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
  http.respondWith(() =>
    jsonResponse(200, [
      {
        id: 1,
        name: '페이지 분류',
        slug: 'page-category',
        sortOrder: 0,
        isActive: true,
        postCount: 0,
        draftOnlyCount: 0,
      },
    ]),
  );
});

afterEach(() => client.clear());

describe('카테고리 페이지', () => {
  it('h1 "카테고리"와 목록을 그린다(CategoryManager)', async () => {
    const Page = await loadPage();

    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <Page />
        </QueryClientProvider>,
      );
    });

    expect(await screen.findByRole('heading', { level: 1, name: '카테고리' })).toBeInTheDocument();
    expect(await screen.findByText('페이지 분류')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '새 카테고리' })).toBeInTheDocument();
  });

  it('GET /api/admin/categories를 한 번 부른다', async () => {
    const Page = await loadPage();

    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <Page />
        </QueryClientProvider>,
      );
    });

    await waitFor(() => expect(http.callsTo('/api/admin/categories', 'GET')).toHaveLength(1));
  });
});
