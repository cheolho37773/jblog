import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M4-U3 useSidebarCollapsed (지시서 규약 6): localStorage `jblog-admin-sidebar` = collapsed | expanded.
 * - 처음은 열림. 저장값이 없거나 모르는 값이거나 읽기가 예외를 던지면 열림. 쓰기가 실패해도 그 화면에서는 여닫기가 된다.
 * - 첫 렌더에서 바로 읽는다(effect로 나중에 바꾸지 않는다: 새로고침 깜빡임 없음). 서버 렌더 예외 없음은 use-sidebar-collapsed.server.spec.ts.
 * 모듈이 아직 없는 동안에도 다른 테스트가 깨지지 않게 동적으로 불러온다.
 */

const STORAGE_KEY = 'jblog-admin-sidebar';

type Hook = () => { collapsed: boolean; toggle: () => void };

async function loadHook(): Promise<Hook> {
  const path = './use-sidebar-collapsed';
  const loaded = (await import(/* @vite-ignore */ path)) as { useSidebarCollapsed?: Hook };
  if (!loaded.useSidebarCollapsed) throw new Error('useSidebarCollapsed(named export)가 없다');
  return loaded.useSidebarCollapsed;
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useSidebarCollapsed: 복원', () => {
  it('저장값이 없으면 열림(collapsed=false)이다', async () => {
    const useSidebarCollapsed = await loadHook();

    const { result } = renderHook(() => useSidebarCollapsed());

    expect(result.current.collapsed).toBe(false);
  });

  it('저장값 collapsed면 닫힘이다', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'collapsed');
    const useSidebarCollapsed = await loadHook();

    const { result } = renderHook(() => useSidebarCollapsed());

    expect(result.current.collapsed).toBe(true);
  });

  it('저장값 expanded면 열림이다', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'expanded');
    const useSidebarCollapsed = await loadHook();

    const { result } = renderHook(() => useSidebarCollapsed());

    expect(result.current.collapsed).toBe(false);
  });

  it.each(['', 'true', 'COLLAPSED', 'closed', '1'])(
    '모르는 저장값 "%s"는 열림이다',
    async (value) => {
      window.localStorage.setItem(STORAGE_KEY, value);
      const useSidebarCollapsed = await loadHook();

      const { result } = renderHook(() => useSidebarCollapsed());

      expect(result.current.collapsed).toBe(false);
    },
  );

  it('저장값을 읽다 예외가 나면 열림이다(화면이 깨지지 않는다)', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    const useSidebarCollapsed = await loadHook();

    const { result } = renderHook(() => useSidebarCollapsed());

    expect(result.current.collapsed).toBe(false);
  });

  it('첫 렌더에서 바로 저장값을 반영한다(effect로 나중에 바꾸지 않는다: 열렸다 닫히는 깜빡임 없음)', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'collapsed');
    const useSidebarCollapsed = await loadHook();
    const rendered: boolean[] = [];

    renderHook(() => {
      const state = useSidebarCollapsed();
      rendered.push(state.collapsed);
      return state;
    });

    expect(rendered.length).toBeGreaterThan(0);
    expect(rendered.every((collapsed) => collapsed)).toBe(true);
  });
});

describe('useSidebarCollapsed: 여닫기와 저장', () => {
  it('toggle로 닫고 다시 열며 고른 값을 저장한다', async () => {
    const useSidebarCollapsed = await loadHook();
    const { result } = renderHook(() => useSidebarCollapsed());

    act(() => result.current.toggle());
    expect(result.current.collapsed).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('collapsed');

    act(() => result.current.toggle());
    expect(result.current.collapsed).toBe(false);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('expanded');
  });

  it('저장한 값은 새로 그린 화면(새로고침·화면 이동)에서 복원된다', async () => {
    const useSidebarCollapsed = await loadHook();
    const first = renderHook(() => useSidebarCollapsed());
    act(() => first.result.current.toggle());
    first.unmount();

    const second = renderHook(() => useSidebarCollapsed());

    expect(second.result.current.collapsed).toBe(true);
  });

  it('모르는 저장값에서 시작해 toggle하면 닫히고 collapsed로 저장한다', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'weird');
    const useSidebarCollapsed = await loadHook();
    const { result } = renderHook(() => useSidebarCollapsed());

    act(() => result.current.toggle());

    expect(result.current.collapsed).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('collapsed');
  });

  it('저장(쓰기)이 실패해도 그 화면에서는 여닫기가 된다', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    const useSidebarCollapsed = await loadHook();
    const { result } = renderHook(() => useSidebarCollapsed());

    act(() => result.current.toggle());
    expect(result.current.collapsed).toBe(true);

    act(() => result.current.toggle());
    expect(result.current.collapsed).toBe(false);
  });

  it('읽기·쓰기가 모두 막혀도 열림으로 시작해 여닫기가 된다', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    const useSidebarCollapsed = await loadHook();
    const { result } = renderHook(() => useSidebarCollapsed());
    expect(result.current.collapsed).toBe(false);

    act(() => result.current.toggle());

    expect(result.current.collapsed).toBe(true);
  });

  it('다른 탭의 변경(storage 이벤트)을 실시간으로 따라가지 않는다', async () => {
    const useSidebarCollapsed = await loadHook();
    const { result } = renderHook(() => useSidebarCollapsed());

    act(() => {
      window.localStorage.setItem(STORAGE_KEY, 'collapsed');
      window.dispatchEvent(
        new StorageEvent('storage', { key: STORAGE_KEY, newValue: 'collapsed' }),
      );
    });

    expect(result.current.collapsed).toBe(false);
  });
});
