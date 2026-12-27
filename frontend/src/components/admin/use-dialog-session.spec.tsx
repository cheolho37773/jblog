import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

/**
 * M4-09 ① 선작성: 공용 창 상태 훅 useDialogSession<Dialog>() (지시서 동작 규약 7·16, 테스트 대상 인터페이스).
 * 기술스택(admin-tech-stacks/lib/use-dialog-session.ts)에서 옮긴 것이다. { dialog, show, trackOpen }.
 * 창을 열 때마다 새 번호를 붙이고, trackOpen()이 돌려준 함수는 "그 창이 아직 열려 있는가"를 답한다(요청 중 닫은 창의 늦은 응답 방어).
 */

type Dialog = { type: 'create' } | { type: 'edit'; id: number };
interface Session {
  dialog: Dialog | null;
  show(next: Dialog | null): void;
  trackOpen(): () => boolean;
}

async function setup() {
  const path = './use-dialog-session';
  const { useDialogSession } = (await import(/* @vite-ignore */ path)) as {
    useDialogSession: <T>() => {
      dialog: T | null;
      show(next: T | null): void;
      trackOpen(): () => boolean;
    };
  };
  return renderHook(() => useDialogSession<Dialog>() as Session);
}

describe('useDialogSession', () => {
  it('처음에는 열린 창이 없다', async () => {
    const { result } = await setup();

    expect(result.current.dialog).toBeNull();
  });

  it('show(창)으로 열고 show(null)로 닫는다', async () => {
    const { result } = await setup();

    act(() => result.current.show({ type: 'create' }));
    expect(result.current.dialog).toEqual({ type: 'create' });
    act(() => result.current.show(null));
    expect(result.current.dialog).toBeNull();
  });

  it('열려 있는 동안 trackOpen의 답은 true이고 닫으면 false다', async () => {
    const { result } = await setup();
    act(() => result.current.show({ type: 'create' }));
    const isStillOpen = result.current.trackOpen();
    expect(isStillOpen()).toBe(true);

    act(() => result.current.show(null));

    expect(isStillOpen()).toBe(false);
  });

  it('닫고 다른 창을 열어도 앞 창의 trackOpen은 false다(같은 종류의 창이어도)', async () => {
    const { result } = await setup();
    act(() => result.current.show({ type: 'edit', id: 1 }));
    const first = result.current.trackOpen();

    act(() => result.current.show(null));
    act(() => result.current.show({ type: 'edit', id: 1 }));
    const second = result.current.trackOpen();

    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });

  it('열린 창이 없을 때 얻은 trackOpen은 나중에 창이 열려도 false다', async () => {
    const { result } = await setup();
    const none = result.current.trackOpen();

    act(() => result.current.show({ type: 'create' }));

    expect(none()).toBe(false);
  });

  it('show와 trackOpen은 다시 그려도 같은 참조다', async () => {
    const { result } = await setup();
    const { show, trackOpen } = result.current;

    act(() => result.current.show({ type: 'create' }));

    expect(result.current.show).toBe(show);
    expect(result.current.trackOpen).toBe(trackOpen);
  });
});
