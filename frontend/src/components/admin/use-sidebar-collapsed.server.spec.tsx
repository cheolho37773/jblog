// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

/**
 * M4-U3 useSidebarCollapsed 서버 렌더 (지시서 규약 6): 서버(window·localStorage 없음)에서 불려도 예외 없이 열림이다.
 * node 환경에서 실제로 문자열 렌더를 해 본다.
 */

type Hook = () => { collapsed: boolean; toggle: () => void };

async function loadHook(): Promise<Hook> {
  const path = './use-sidebar-collapsed';
  const loaded = (await import(/* @vite-ignore */ path)) as { useSidebarCollapsed?: Hook };
  if (!loaded.useSidebarCollapsed) throw new Error('useSidebarCollapsed(named export)가 없다');
  return loaded.useSidebarCollapsed;
}

describe('useSidebarCollapsed: 서버 렌더', () => {
  it('window·localStorage가 없는 서버에서도 예외 없이 열림으로 그린다', async () => {
    const useSidebarCollapsed = await loadHook();
    expect(typeof window).toBe('undefined');
    function Probe() {
      const { collapsed } = useSidebarCollapsed();
      return <p>{collapsed ? 'collapsed' : 'expanded'}</p>;
    }

    const html = renderToString(<Probe />);

    expect(html).toContain('expanded');
  });
});
