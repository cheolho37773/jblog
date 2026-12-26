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
 * M4-08a ① 선작성: 기술스택 페이지 /admin/tech-stacks (지시서 "테스트 대상 인터페이스" page.tsx).
 * 기본 내보내기가 TechStackManager를 그린다(카테고리 페이지와 같은 방식). 로고 서버 액션은 모의한다.
 */

const http = installHttpMock();

vi.mock('server-only', () => ({}));
vi.mock('@/features/admin-tech-stacks/actions/tech-icon-actions', () => ({
  searchTechIconsAction: () => Promise.resolve({ ok: true, icons: [] }),
  lookupTechIconsAction: () => Promise.resolve({ ok: true, icons: [] }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/tech-stacks',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

async function loadPage(): Promise<ComponentType> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: ComponentType };
  if (!loaded.default) throw new Error('기술스택 페이지(default export)가 없다');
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
        name: '페이지 기술',
        slug: 'page-tech',
        iconKey: 'react',
        category: null,
        showOnHome: true,
        sortOrder: 0,
        projectCount: 0,
      },
    ]),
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

describe('기술스택 페이지', () => {
  it('h1 "기술스택"과 목록을 그린다(TechStackManager)', async () => {
    await renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: '기술스택' })).toBeInTheDocument();
    expect(await screen.findByText('페이지 기술')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '새 기술' })).toBeInTheDocument();
  });

  it('GET /api/admin/tech-stacks를 한 번 부른다', async () => {
    await renderPage();

    await waitFor(() => expect(http.callsTo('/api/admin/tech-stacks', 'GET')).toHaveLength(1));
  });
});
