import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';

/**
 * M3-10 ① 선작성: 관리자 홈 /admin (지시서 동작 규약 10). OAuth 콜백 도착 지점이며
 * 제목 "관리자"와 보안 설정 링크만 둔다(대시보드는 M5).
 */

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin',
  useSearchParams: () => new URLSearchParams(),
}));

async function loadAdminHome(): Promise<ComponentType> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: ComponentType };
  if (!loaded.default) throw new Error('관리자 홈(default export)이 없다');
  return loaded.default;
}

describe('관리자 홈 /admin', () => {
  it('h1 제목 "관리자"가 있다', async () => {
    const AdminHome = await loadAdminHome();
    render(<AdminHome />);

    expect(screen.getByRole('heading', { level: 1, name: '관리자' })).toBeInTheDocument();
  });

  it('보안 설정 링크(/admin/settings/security)가 있다', async () => {
    const AdminHome = await loadAdminHome();
    render(<AdminHome />);

    expect(screen.getByRole('link', { name: /보안 설정/ })).toHaveAttribute(
      'href',
      '/admin/settings/security',
    );
  });
});
