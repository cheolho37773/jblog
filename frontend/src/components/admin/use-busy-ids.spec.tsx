import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

/**
 * M4-09 ① 선작성: 공용 진행 중 id 훅 useBusyIds() (지시서 규약 16, 테스트 대상 인터페이스).
 * 기술스택(use-tech-stack-commands.ts)에서 옮긴 것이다. { isBusy(id), busyIds, mark(id, busy) }.
 * isBusy는 ref라 같은 틱의 재클릭을 막고, busyIds(state)는 화면 잠금을 그린다.
 */

interface Busy {
  isBusy(id: number): boolean;
  busyIds: ReadonlySet<number>;
  mark(id: number, busy: boolean): void;
}

async function setup() {
  const path = './use-busy-ids';
  const { useBusyIds } = (await import(/* @vite-ignore */ path)) as { useBusyIds: () => Busy };
  return renderHook(() => useBusyIds());
}

describe('useBusyIds', () => {
  it('처음에는 비어 있다', async () => {
    const { result } = await setup();

    expect(result.current.busyIds.size).toBe(0);
    expect(result.current.isBusy(1)).toBe(false);
  });

  it('mark(id, true)면 isBusy가 같은 틱에 바로 true이고 busyIds에도 들어간다', async () => {
    const { result } = await setup();

    act(() => {
      result.current.mark(7, true);
      expect(result.current.isBusy(7)).toBe(true);
    });

    expect(result.current.busyIds.has(7)).toBe(true);
  });

  it('mark(id, false)면 풀린다', async () => {
    const { result } = await setup();
    act(() => result.current.mark(7, true));

    act(() => result.current.mark(7, false));

    expect(result.current.isBusy(7)).toBe(false);
    expect(result.current.busyIds.has(7)).toBe(false);
  });

  it('여러 id는 서로 따로 센다(다른 행을 눌러도 앞 행의 진행 상태가 사라지지 않는다)', async () => {
    const { result } = await setup();

    act(() => {
      result.current.mark(1, true);
      result.current.mark(2, true);
    });
    act(() => result.current.mark(2, false));

    expect(result.current.isBusy(1)).toBe(true);
    expect(result.current.isBusy(2)).toBe(false);
    expect([...result.current.busyIds]).toEqual([1]);
  });

  it('상태가 바뀔 때마다 busyIds는 새 Set이다(같은 Set을 고쳐 쓰지 않는다)', async () => {
    const { result } = await setup();
    const before = result.current.busyIds;

    act(() => result.current.mark(1, true));

    expect(result.current.busyIds).not.toBe(before);
    expect(before.size).toBe(0);
  });
});
