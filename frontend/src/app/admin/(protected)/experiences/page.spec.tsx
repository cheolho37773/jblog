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
 * M4-09 ① 선작성: 경력 페이지 /admin/experiences (지시서 동작 규약 1, 테스트 대상 인터페이스 page.tsx).
 * 기본 내보내기가 ExperienceManager를 그린다(기술스택 페이지와 같은 방식). 준비 중 화면("준비 중입니다.")은 더 이상 없다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/experiences',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

async function loadPage(): Promise<ComponentType> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: ComponentType };
  if (!loaded.default) throw new Error('경력 페이지(default export)가 없다');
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
        company: '페이지 회사',
        role: '페이지 직함',
        startedOn: '2020-01-01',
        endedOn: null,
        description: '설명',
        logoUrl: null,
        sortOrder: 0,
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

describe('경력 페이지', () => {
  it('h1 "경력"과 목록을 그린다(ExperienceManager)', async () => {
    await renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: '경력' })).toBeInTheDocument();
    expect(await screen.findByText('페이지 회사')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '새 경력' })).toBeInTheDocument();
  });

  it('GET /api/admin/experiences를 한 번 부른다', async () => {
    await renderPage();

    await waitFor(() => expect(http.callsTo('/api/admin/experiences', 'GET')).toHaveLength(1));
  });

  it('더 이상 준비 중 화면이 아니다', async () => {
    await renderPage();
    await screen.findByText('페이지 회사');

    expect(screen.queryByText('준비 중입니다.')).toBeNull();
  });
});
