import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installHttpMock } from '../../../../../test/admin/browser-mocks';

/**
 * M4-08a ① 선작성: 준비 중 페이지 /admin/experiences (지시서 동작 규약 3).
 * 기본 내보내기가 h1 "경력"와 "준비 중입니다."를 그린다. 이 화면만의 API 요청은 없다(fetch 호출 0).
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

beforeEach(() => {
  vi.resetModules();
  http.reset();
});

describe('경력 준비 중 페이지', () => {
  it('h1 "경력"와 "준비 중입니다."를 그린다', async () => {
    const Page = await loadPage();

    render(<Page />);

    expect(screen.getByRole('heading', { level: 1, name: '경력' })).toBeInTheDocument();
    expect(screen.getByText('준비 중입니다.')).toBeInTheDocument();
  });

  it('API 요청을 하지 않는다', async () => {
    const Page = await loadPage();

    render(<Page />);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(http.calls).toEqual([]);
  });
});
