import { describe, expect, it, vi } from 'vitest';

/**
 * M3-10 ① 선작성: 관리자 루트 레이아웃 metadata (지시서 동작 규약 2-a, 접근 통제 04 §1.4).
 * /admin/** 전체(로그인 페이지 포함)가 검색 엔진에 색인되지 않게 robots noindex·nofollow를 둔다.
 */

vi.mock('server-only', () => ({}));

type LayoutModule = { metadata?: { robots?: unknown } };

async function loadAdminRootLayout(): Promise<LayoutModule> {
  const path = './layout';
  return (await import(/* @vite-ignore */ path)) as LayoutModule;
}

describe('관리자 루트 레이아웃 metadata', () => {
  it('robots: { index: false, follow: false } 이다', async () => {
    const { metadata } = await loadAdminRootLayout();

    expect(metadata?.robots).toMatchObject({ index: false, follow: false });
  });
});
