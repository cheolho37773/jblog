import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';

/**
 * M4-08a ① 선작성: 공용 순서 버튼 OrderButtons·orderButtonKey (지시서 동작 규약 4·7·18).
 * 카테고리 표에서 옮긴 것이라 DOM은 그대로다: 이름 "<이름> 위로 이동"·"<이름> 아래로 이동",
 * 맨 위의 위로·맨 아래의 아래로는 disabled, 요청 중(locked)에는 둘 다 disabled.
 */

type Direction = 'up' | 'down';
type Props = {
  id: number;
  name: string;
  index: number;
  lastIndex: number;
  locked: boolean;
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

  it('글자(↑·↓)는 aria-hidden이라 버튼 이름은 aria-label만이다', async () => {
    const { OrderButtons } = await load();

    render(<OrderButtons {...props()} />);

    expect(up().querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(down().querySelector('[aria-hidden="true"]')).not.toBeNull();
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
