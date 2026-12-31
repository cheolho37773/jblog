import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useFocusMemory } from './use-focus-memory';
import { useRefocusAfterPending } from './use-refocus-after-pending';
import { useRowRemovedFocus } from './use-row-removed-focus';

/**
 * M4-U9b ③ 독립 검증: 누른 버튼의 기억(useFocusMemory)과 줄 삭제 뒤 포커스(useRowRemovedFocus).
 * 기획(지시서 공통 원칙·규약 11): 사용자가 다른 곳에 포커스를 두면 잊고, 확인창·메뉴로 옮겨 간 것은 잊지 않는다.
 */

function MemoryHarness({ onRecall }: { onRecall: (value: string | null) => void }) {
  const memory = useFocusMemory<string>();
  return (
    <div>
      <button onClick={(e) => memory.remember(e.currentTarget, 'pressed')}>눌림</button>
      <button>다른 곳</button>
      <dialog open>
        <button>창 안</button>
      </dialog>
      <div role="menu">
        <button>메뉴 항목</button>
      </div>
      <button onClick={() => onRecall(memory.recall())}>읽기</button>
    </div>
  );
}

function pressedThenFocus(target: string) {
  const pressed = screen.getByRole('button', { name: '눌림' });
  pressed.focus();
  fireEvent.click(pressed);
  const next = screen.getByRole('button', { name: target });
  act(() => next.focus());
}

describe('M4-U9b useFocusMemory', () => {
  it('누른 뒤 포커스가 그대로면 기억을 유지한다', () => {
    const onRecall = vi.fn();
    render(<MemoryHarness onRecall={onRecall} />);
    const pressed = screen.getByRole('button', { name: '눌림' });
    pressed.focus();
    fireEvent.click(pressed);
    fireEvent.click(screen.getByRole('button', { name: '읽기' }));
    expect(onRecall).toHaveBeenLastCalledWith('pressed');
  });

  it('사용자가 화면의 다른 곳에 포커스를 두면 잊는다', () => {
    const onRecall = vi.fn();
    render(<MemoryHarness onRecall={onRecall} />);
    pressedThenFocus('다른 곳');
    fireEvent.click(screen.getByRole('button', { name: '읽기' }));
    expect(onRecall).toHaveBeenLastCalledWith(null);
  });

  it('확인창(dialog)으로 옮겨 간 포커스는 떠난 것으로 보지 않는다', () => {
    const onRecall = vi.fn();
    render(<MemoryHarness onRecall={onRecall} />);
    pressedThenFocus('창 안');
    fireEvent.click(screen.getByRole('button', { name: '읽기' }));
    expect(onRecall).toHaveBeenLastCalledWith('pressed');
  });

  it('⋯ 메뉴(role=menu)로 옮겨 간 포커스는 떠난 것으로 보지 않는다', () => {
    const onRecall = vi.fn();
    render(<MemoryHarness onRecall={onRecall} />);
    pressedThenFocus('메뉴 항목');
    fireEvent.click(screen.getByRole('button', { name: '읽기' }));
    expect(onRecall).toHaveBeenLastCalledWith('pressed');
  });

  it('언마운트하면 focusin 리스너를 제거한다', () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const { unmount } = render(<MemoryHarness onRecall={vi.fn()} />);
    const pressed = screen.getByRole('button', { name: '눌림' });
    pressed.focus();
    fireEvent.click(pressed);
    const added = add.mock.calls.filter(([type]) => type === 'focusin');
    expect(added).toHaveLength(1);
    unmount();
    const removed = remove.mock.calls.filter(([type]) => type === 'focusin');
    expect(removed.map(([, listener]) => listener)).toContain(added[0]?.[1]);
    add.mockRestore();
    remove.mockRestore();
  });
});

type Row = { id: number };

function RowsHarness({ initial }: { initial: Row[] }) {
  const [rows, setRows] = useState<Row[]>(initial);
  const focus = useRowRemovedFocus(rows);
  return (
    <main>
      <h1 tabIndex={-1}>목록</h1>
      {rows.map((row) => (
        <div key={row.id}>
          <button
            data-row-focus={`delete:${row.id}`}
            onFocus={() => undefined}
            onClick={(e) => {
              e.currentTarget.focus();
              focus.remember('delete', row.id);
            }}
          >
            삭제 {row.id}
          </button>
        </div>
      ))}
      <button onClick={() => setRows((current) => current.filter((r) => r.id !== 2))}>
        필터로 2 제거
      </button>
      <dialog open>
        <button>창 안</button>
      </dialog>
      <button onClick={() => setRows((current) => current.filter((r) => r.id !== 1))}>
        1 제거
      </button>
    </main>
  );
}

describe('M4-U9b useRowRemovedFocus', () => {
  it('삭제 버튼을 누른 줄이 사라지고 포커스가 body면 같은 자리 줄의 같은 버튼으로 간다', () => {
    render(<RowsHarness initial={[{ id: 1 }, { id: 2 }, { id: 3 }]} />);
    const del2 = screen.getByRole('button', { name: '삭제 2' });
    del2.focus();
    fireEvent.click(del2);
    // 줄이 사라지면 jsdom도 포커스를 body로 보낸다.
    fireEvent.click(screen.getByRole('button', { name: '필터로 2 제거' }));
    expect(screen.getByRole('button', { name: '삭제 3' })).toHaveFocus();
  });

  it('줄이 사라질 때 포커스가 열린 창 안에 있으면 빼앗지 않는다', () => {
    render(<RowsHarness initial={[{ id: 1 }, { id: 2 }, { id: 3 }]} />);
    fireEvent.click(screen.getByRole('button', { name: '삭제 2' }));
    const inDialog = screen.getByRole('button', { name: '창 안' });
    act(() => inDialog.focus());
    fireEvent.click(screen.getByRole('button', { name: '필터로 2 제거' }));
    expect(screen.queryByRole('button', { name: '삭제 2' })).toBeNull();
    expect(inDialog).toHaveFocus();
  });

  it('삭제를 취소한 뒤 다른 이유로 그 줄이 사라져도 포커스를 옮기지 않는다', () => {
    render(<RowsHarness initial={[{ id: 1 }, { id: 2 }, { id: 3 }]} />);
    const del2 = screen.getByRole('button', { name: '삭제 2' });
    del2.focus();
    fireEvent.click(del2);
    // 확인창을 취소하고 사용자가 화면의 다른 곳에서 작업한다: 기억은 잊혀야 한다.
    const other = screen.getByRole('button', { name: '1 제거' });
    act(() => other.focus());
    act(() => other.blur());
    expect(document.body).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: '필터로 2 제거' }));
    expect(document.body).toHaveFocus();
  });
});

function PendingHarness({ disabled }: { disabled: boolean }) {
  const { remember } = useRefocusAfterPending(disabled);
  return (
    <>
      <button disabled={disabled} onClick={remember}>
        저장
      </button>
      <dialog open>
        <button>창 안</button>
      </dialog>
    </>
  );
}

describe('M4-U9b useRefocusAfterPending', () => {
  it('요청이 끝날 때 포커스가 열린 창 안에 있으면 빼앗지 않는다', () => {
    const { rerender } = render(<PendingHarness disabled={false} />);
    const save = screen.getByRole('button', { name: '저장' });
    save.focus();
    fireEvent.click(save);
    rerender(<PendingHarness disabled />);
    const inDialog = screen.getByRole('button', { name: '창 안' });
    act(() => inDialog.focus());

    rerender(<PendingHarness disabled={false} />);

    expect(save).toBeEnabled();
    expect(inDialog).toHaveFocus();
  });
});
