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
import { mediaItem } from '../../../../../test/admin/post-editor-harness';

/**
 * M3-12c ① 선작성: 미디어 페이지 /admin/media (지시서 "테스트 대상 인터페이스" page.tsx).
 * 기본 내보내기가 <Suspense> 안에서 MediaLibrary를 그린다(글 목록 페이지와 같은 방식). 조건은 useSearchParams로 읽는다.
 */

const http = installHttpMock();

const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() },
  searchParams: new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => '/admin/media',
  useSearchParams: () => nav.searchParams,
  redirect: vi.fn(),
}));

const MEDIA_PATH = '/api/admin/media';

async function loadPage(): Promise<ComponentType> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: ComponentType };
  if (!loaded.default) throw new Error('미디어 페이지(default export)가 없다');
  return loaded.default;
}

let client: QueryClient;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  nav.searchParams = new URLSearchParams();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  http.respondWith(() =>
    jsonResponse(200, {
      items: [mediaItem({ originalName: 'page-file.png' })],
      page: 1,
      size: 20,
      totalItems: 1,
      totalPages: 1,
    }),
  );
});

afterEach(() => client.clear());

describe('미디어 페이지', () => {
  it('h1 "미디어"와 목록을 그린다(Suspense 안의 MediaLibrary)', async () => {
    const Page = await loadPage();

    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <Page />
        </QueryClientProvider>,
      );
    });

    expect(await screen.findByRole('heading', { level: 1, name: '미디어' })).toBeInTheDocument();
    expect(await screen.findByText('page-file.png')).toBeInTheDocument();
  });

  it('URL 쿼리를 조건으로 읽어 GET /api/admin/media에 싣는다', async () => {
    nav.searchParams = new URLSearchParams('kind=document&unused=true');
    const Page = await loadPage();

    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <Page />
        </QueryClientProvider>,
      );
    });

    await waitFor(() => expect(http.callsTo(MEDIA_PATH, 'GET')).toHaveLength(1));
    const query = new URL(http.calls[0]!.path, 'http://localhost').searchParams;
    expect(query.get('kind')).toBe('document');
    expect(query.get('unused')).toBe('true');
  });
});
