import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  polyfillDialog,
} from '../../../../../../test/admin/browser-mocks';

/**
 * M4-09c ① 선작성: 프로젝트 기술스택 페이지 /admin/tech-stacks/project (지시서 동작 규약 7·8, "테스트 대상 인터페이스" page.tsx).
 * 기본 내보내기가 TechStackManager(scope="PROJECT")를 그린다. h1은 "프로젝트 기술스택", 목록은 ?scope=PROJECT로 부른다.
 * 로고 서버 액션은 모의한다.
 */

const http = installHttpMock();

vi.mock('server-only', () => ({}));
vi.mock('@/features/admin-tech-stacks/actions/tech-icon-actions', () => ({
  searchTechIconsAction: () => Promise.resolve({ ok: true, icons: [] }),
  lookupTechIconsAction: () => Promise.resolve({ ok: true, icons: [] }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/tech-stacks/project',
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

describe('프로젝트 기술스택 페이지', () => {
  it('h1 "프로젝트 기술스택"과 목록을 그린다(TechStackManager)', async () => {
    await renderPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: '프로젝트 기술스택' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('페이지 기술')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '새 기술' })).toBeInTheDocument();
  });

  it('GET /api/admin/tech-stacks?scope=PROJECT를 한 번 부르고 다른 scope는 부르지 않는다', async () => {
    await renderPage();

    await waitFor(() => expect(http.callsTo('/api/admin/tech-stacks', 'GET')).toHaveLength(1));
    // callsTo는 쿼리를 뺀 경로만 비교하므로 scope 값은 전체 경로로 따로 본다.
    expect(http.calls.filter((call) => call.method === 'GET').map((call) => call.path)).toEqual([
      '/api/admin/tech-stacks?scope=PROJECT',
    ]);
  });
});
