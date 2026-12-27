import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

/**
 * M4-09 ① 선작성: 공용 안내 훅 useNotice (지시서 동작 규약 15·16, 테스트 대상 인터페이스).
 * 프로필(admin-profile/lib/use-notice.ts)에서 옮긴 것이다. { notice, notify: { status, alert, clear } }를 돌려준다.
 * notify는 렌더마다 같은 객체여야 한다(효과·콜백 의존성에 넣어도 다시 돌지 않도록).
 */

type Notice = { kind: 'status' | 'alert'; text: string };
interface NoticeHook {
  notice: Notice | null;
  notify: { status(text: string): void; alert(text: string): void; clear(): void };
}

async function setup() {
  const path = './use-notice';
  const { useNotice } = (await import(/* @vite-ignore */ path)) as { useNotice: () => NoticeHook };
  return renderHook(() => useNotice());
}

describe('useNotice', () => {
  it('처음에는 안내가 없다', async () => {
    const { result } = await setup();

    expect(result.current.notice).toBeNull();
  });

  it('status는 kind "status"로, alert는 kind "alert"로 담는다', async () => {
    const { result } = await setup();

    act(() => result.current.notify.status('저장했습니다.'));
    expect(result.current.notice).toEqual({ kind: 'status', text: '저장했습니다.' });
    act(() => result.current.notify.alert('실패했습니다.'));
    expect(result.current.notice).toEqual({ kind: 'alert', text: '실패했습니다.' });
  });

  it('clear는 안내를 지운다', async () => {
    const { result } = await setup();
    act(() => result.current.notify.status('저장했습니다.'));

    act(() => result.current.notify.clear());

    expect(result.current.notice).toBeNull();
  });

  it('notify 객체는 다시 그려도 같은 참조다', async () => {
    const { result } = await setup();
    const first = result.current.notify;

    act(() => result.current.notify.alert('a'));

    expect(result.current.notify).toBe(first);
  });
});
