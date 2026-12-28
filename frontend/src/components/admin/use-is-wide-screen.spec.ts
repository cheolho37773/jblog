import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * M4-U3 useIsWideScreen (지시서 "테스트 대상 인터페이스"): 768 이상이면 true, 폭이 바뀌면 따라 바뀐다.
 * matchMedia가 없는 환경(jsdom 기본)에서는 true. 모듈이 아직 없는 동안에도 다른 테스트가 깨지지 않게 동적으로 불러온다.
 */

type Hook = () => boolean;

async function loadHook(): Promise<Hook> {
  const path = './use-is-wide-screen';
  const loaded = (await import(/* @vite-ignore */ path)) as { useIsWideScreen?: Hook };
  if (!loaded.useIsWideScreen) throw new Error('useIsWideScreen(named export)가 없다');
  return loaded.useIsWideScreen;
}

/** 창 폭에 따라 min-width·max-width 질의에 답하고, 폭이 바뀌면 구독자에게 change를 알리는 가짜 matchMedia. */
function stubMatchMedia(initialWidth: number) {
  let width = initialWidth;
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const matchesQuery = (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+(?:\.\d+)?)px/.exec(query);
    if (min) return width >= Number(min[1]);
    if (max) return width <= Number(max[1]);
    return false;
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      media: query,
      get matches() {
        return matchesQuery(query);
      },
      addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) =>
        listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void) =>
        listeners.delete(listener),
      addListener: (listener: (event: { matches: boolean }) => void) => listeners.add(listener),
      removeListener: (listener: (event: { matches: boolean }) => void) =>
        listeners.delete(listener),
      dispatchEvent: () => true,
    })),
  );
  return {
    resize(next: number) {
      width = next;
      act(() => {
        for (const listener of [...listeners])
          listener({ matches: matchesQuery('(min-width: 768px)') });
      });
    },
    listenerCount: () => listeners.size,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useIsWideScreen', () => {
  it('matchMedia가 없는 환경(jsdom)에서는 true다', async () => {
    const useIsWideScreen = await loadHook();
    expect(window.matchMedia).toBeUndefined();

    const { result } = renderHook(() => useIsWideScreen());

    expect(result.current).toBe(true);
  });

  it.each([
    [1440, true],
    [1024, true],
    [768, true],
    [767, false],
    [375, false],
  ])('창 폭 %spx에서는 %s다 (경계: 768 이상이 true)', async (width, expected) => {
    stubMatchMedia(width);
    const useIsWideScreen = await loadHook();

    const { result } = renderHook(() => useIsWideScreen());

    expect(result.current).toBe(expected);
  });

  it('창 폭이 바뀌면 따라 바뀐다 (1024 → 767 → 768 → 320)', async () => {
    const media = stubMatchMedia(1024);
    const useIsWideScreen = await loadHook();
    const { result } = renderHook(() => useIsWideScreen());
    expect(result.current).toBe(true);

    media.resize(767);
    expect(result.current).toBe(false);

    media.resize(768);
    expect(result.current).toBe(true);

    media.resize(320);
    expect(result.current).toBe(false);
  });

  it('화면에서 사라지면 구독을 풀어 더 이상 듣지 않는다', async () => {
    const media = stubMatchMedia(1024);
    const useIsWideScreen = await loadHook();
    const { unmount } = renderHook(() => useIsWideScreen());
    expect(media.listenerCount()).toBeGreaterThan(0);

    unmount();

    expect(media.listenerCount()).toBe(0);
  });
});
