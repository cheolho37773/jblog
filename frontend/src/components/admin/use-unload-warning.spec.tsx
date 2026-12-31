import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { beforeUnloadBlocked } from '../../../test/admin/post-editor-harness';

/**
 * M4-10b ① 선작성: 이탈 경고 훅 useUnloadWarning (지시서 동작 규약 26·29).
 * 프로필(admin-profile/lib)에서 옮긴 것이다. active인 동안에만 beforeunload를 막는다.
 */

async function setup(active: boolean) {
  const path = './use-unload-warning';
  const { useUnloadWarning } = (await import(/* @vite-ignore */ path)) as {
    useUnloadWarning: (active: boolean) => void;
  };
  return renderHook(({ on }: { on: boolean }) => useUnloadWarning(on), {
    initialProps: { on: active },
  });
}

describe('useUnloadWarning', () => {
  it('active면 새로고침·탭 닫기에 경고하고, 꺼지면 경고하지 않는다', async () => {
    const { rerender } = await setup(true);
    expect(beforeUnloadBlocked()).toBe(true);

    rerender({ on: false });

    expect(beforeUnloadBlocked()).toBe(false);
  });

  it('처음부터 꺼져 있으면 경고하지 않고, 켜지면 경고한다', async () => {
    const { rerender } = await setup(false);
    expect(beforeUnloadBlocked()).toBe(false);

    rerender({ on: true });

    expect(beforeUnloadBlocked()).toBe(true);
  });

  it('화면을 떠나면(unmount) 경고가 남지 않는다', async () => {
    const { unmount } = await setup(true);

    unmount();

    expect(beforeUnloadBlocked()).toBe(false);
  });
});
