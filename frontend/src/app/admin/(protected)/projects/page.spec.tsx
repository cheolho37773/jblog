import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installFakeBroadcastChannel,
  installHttpMock,
  polyfillDialog,
} from '../../../../../test/admin/browser-mocks';
import {
  FakeProjects,
  installProjectApis,
  listCalls,
  newClient,
} from '../../../../../test/admin/projects-harness';

/**
 * M4-10b ① 선작성: 프로젝트 목록 페이지 /admin/projects (지시서 동작 규약 1, 테스트 대상 인터페이스 page.tsx).
 * 기본 내보내기가 ProjectManager를 그린다. 준비 중 화면은 더 이상 없다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/projects',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

async function loadPage(): Promise<ComponentType> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: ComponentType };
  if (!loaded.default) throw new Error('프로젝트 페이지(default export)가 없다');
  return loaded.default;
}

let client: QueryClient;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  client = newClient();
  installProjectApis(http, new FakeProjects());
});

afterEach(() => client.clear());

describe('프로젝트 페이지', () => {
  it('h1 "프로젝트"와 목록을 그리고(ProjectManager) 목록을 한 번 부른다', async () => {
    const Page = await loadPage();
    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <Page />
        </QueryClientProvider>,
      );
    });

    expect(await screen.findByRole('link', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: '프로젝트' })).toBeInTheDocument();
    expect(screen.queryByText('준비 중입니다.')).toBeNull();
    expect(listCalls(http)).toHaveLength(1);
  });
});
