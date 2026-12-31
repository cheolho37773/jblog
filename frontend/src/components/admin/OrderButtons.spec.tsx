import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';

/**
 * M4-08a ① 선작성: 공용 순서 버튼 OrderButtons·orderButtonKey (지시서 동작 규약 4·7·18).
 * 이름 "<이름> 위로 이동"·"<이름> 아래로 이동", 맨 위의 위로·맨 아래의 아래로는 disabled, 요청 중(locked)에는 둘 다 disabled.
 * M4-U5 ① 선작성: 글자(↑·↓) 대신 아이콘 버튼(ChevronUp·ChevronDown)이고, showPosition(기본 false)이 true면 버튼 앞에 순서 번호(index + 1)를 보인다.
 */

type Direction = 'up' | 'down';
type Props = {
  id: number;
  name: string;
  index: number;
  lastIndex: number;
  locked: boolean;
  showPosition?: boolean;
  onMove: (direction: Direction) => void;
};
interface OrderButtonsModule {
  OrderButtons: ComponentType<Props>;
  orderButtonKey: (id: number, direction: Direction) => string;
}

async function load(): Promise<OrderButtonsModule> {
  const path = './OrderButtons';
  return (await import(/* @vite-ignore */ path)) as OrderButtonsModule;
}

const props = (extra: Partial<Props> = {}): Props => ({
  id: 7,
  name: 'TypeScript',
  index: 1,
  lastIndex: 3,
  locked: false,
  onMove: vi.fn(),
  ...extra,
});

const up = (name = 'TypeScript') => screen.getByRole('button', { name: `${name} 위로 이동` });
const down = (name = 'TypeScript') => screen.getByRole('button', { name: `${name} 아래로 이동` });

describe('orderButtonKey', () => {
  it('id와 방향이 다르면 다른 값이고 같으면 같은 값이다', async () => {
    const { orderButtonKey } = await load();

    expect(orderButtonKey(1, 'up')).toBe(orderButtonKey(1, 'up'));
    expect(orderButtonKey(1, 'up')).not.toBe(orderButtonKey(1, 'down'));
    expect(orderButtonKey(1, 'up')).not.toBe(orderButtonKey(2, 'up'));
    expect(orderButtonKey(1, 'down')).not.toBe(orderButtonKey(11, 'down'));
  });
});

describe('OrderButtons', () => {
  it('중간 행은 위로·아래로 버튼이 모두 켜져 있고 이름에 대상 이름이 들어간다', async () => {
    const { OrderButtons } = await load();

    render(<OrderButtons {...props()} />);

    expect(up()).toBeEnabled();
    expect(down()).toBeEnabled();
  });

  it('버튼은 글자 없이 아이콘(위로 ChevronUp·아래로 ChevronDown) 하나이고 아이콘은 aria-hidden 장식이다 (M4-U5 규약 3·11)', async () => {
    const { OrderButtons } = await load();

    render(<OrderButtons {...props()} />);

    for (const [button, iconClass] of [
      [up(), 'lucide-chevron-up'],
      [down(), 'lucide-chevron-down'],
    ] as const) {
      const icons = button.querySelectorAll('svg');
      expect(icons).toHaveLength(1);
      expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
      expect(icons[0]!.getAttribute('class') ?? '').toContain(iconClass);
      expect(button.textContent?.trim(), '버튼에 글자가 없다').toBe('');
    }
    expect(screen.queryByText('↑')).toBeNull();
    expect(screen.queryByText('↓')).toBeNull();
  });

  it('버튼 이름과 마우스 안내(title)는 "<이름> 위로 이동"·"<이름> 아래로 이동"이다', async () => {
    const { OrderButtons } = await load();

    render(<OrderButtons {...props()} />);

    expect(up()).toHaveAttribute('title', 'TypeScript 위로 이동');
    expect(down()).toHaveAttribute('title', 'TypeScript 아래로 이동');
  });

  it('버튼마다 포커스 복원용 표시 data-order-button=orderButtonKey(id, 방향)이 있다', async () => {
    const { OrderButtons, orderButtonKey } = await load();

    render(<OrderButtons {...props({ id: 7 })} />);

    expect(up()).toHaveAttribute('data-order-button', orderButtonKey(7, 'up'));
    expect(down()).toHaveAttribute('data-order-button', orderButtonKey(7, 'down'));
  });

  it('맨 위(index 0)는 위로 이동이 disabled이고 아래로는 켜져 있다', async () => {
    const { OrderButtons } = await load();

    render(<OrderButtons {...props({ index: 0 })} />);

    expect(up()).toBeDisabled();
    expect(down()).toBeEnabled();
  });

  it('맨 아래(index === lastIndex)는 아래로 이동이 disabled이고 위로는 켜져 있다', async () => {
    const { OrderButtons } = await load();

    render(<OrderButtons {...props({ index: 3, lastIndex: 3 })} />);

    expect(down()).toBeDisabled();
    expect(up()).toBeEnabled();
  });

  it('행이 하나뿐이면 둘 다 disabled다', async () => {
    const { OrderButtons } = await load();

    render(<OrderButtons {...props({ index: 0, lastIndex: 0 })} />);

    expect(up()).toBeDisabled();
    expect(down()).toBeDisabled();
  });

  it('locked면 중간 행이어도 둘 다 disabled이고 눌러도 onMove가 불리지 않는다', async () => {
    const { OrderButtons } = await load();
    const onMove = vi.fn();

    render(<OrderButtons {...props({ locked: true, onMove })} />);
    fireEvent.click(up());
    fireEvent.click(down());

    expect(up()).toBeDisabled();
    expect(down()).toBeDisabled();
    expect(onMove).not.toHaveBeenCalled();
  });

  it('누르면 onMove를 방향과 함께 한 번 부른다', async () => {
    const { OrderButtons } = await load();
    const onMove = vi.fn();

    render(<OrderButtons {...props({ onMove })} />);
    fireEvent.click(up());
    fireEvent.click(down());

    expect(onMove.mock.calls).toEqual([['up'], ['down']]);
  });
});

describe('OrderButtons 순서 번호 showPosition (M4-U5 규약 3·11)', () => {
  it('기본값은 false라 번호를 보이지 않는다(프로젝트 목록·고른 기술이 번호 없이 쓴다)', async () => {
    const { OrderButtons } = await load();

    render(<OrderButtons {...props({ index: 1 })} />);

    expect(screen.queryByText('2')).toBeNull();
    expect(document.body.textContent?.trim(), '번호 글자가 없다').toBe('');
  });

  it('showPosition={false}도 번호를 보이지 않는다', async () => {
    const { OrderButtons } = await load();

    render(<OrderButtons {...props({ index: 1, showPosition: false })} />);

    expect(screen.queryByText('2')).toBeNull();
  });

  it.each([
    [0, '1'],
    [1, '2'],
    [3, '4'],
  ])('showPosition이면 index %i 행은 번호 "%s"를 보인다(index + 1)', async (index, text) => {
    const { OrderButtons } = await load();

    render(<OrderButtons {...props({ index, showPosition: true })} />);

    expect(screen.getByText(text, { exact: true })).toBeInTheDocument();
  });

  it('번호는 두 버튼보다 앞에 있고 text-b5 text-muted다', async () => {
    const { OrderButtons } = await load();

    render(<OrderButtons {...props({ index: 1, showPosition: true })} />);

    const position = screen.getByText('2', { exact: true });
    expect(position.compareDocumentPosition(up()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      position.compareDocumentPosition(down()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(position.className).toMatch(/(?<![\w:-])text-b5\b/);
    expect(position.className).toMatch(/(?<![\w:-])text-muted\b/);
  });

  it('번호가 있어도 버튼 이름·data-order-button·끄는 조건은 그대로다', async () => {
    const { OrderButtons, orderButtonKey } = await load();
    const onMove = vi.fn();

    render(<OrderButtons {...props({ id: 7, index: 0, showPosition: true, onMove })} />);

    expect(up()).toBeDisabled();
    expect(down()).toBeEnabled();
    expect(down()).toHaveAttribute('data-order-button', orderButtonKey(7, 'down'));
    fireEvent.click(down());
    expect(onMove).toHaveBeenCalledWith('down');
  });
});
