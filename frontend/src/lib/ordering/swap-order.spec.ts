import { describe, expect, it } from 'vitest';

/**
 * M4-08a ① 선작성: 순서 바꾸기 도구 swapOrder (지시서 동작 규약 7·18, "테스트 대상 인터페이스" lib/ordering/swap-order.ts).
 * 이웃과 자리를 바꾼 새 배열을 돌려준다. 맨 위의 위로·맨 아래의 아래로는 그대로(같은 값의 복사본). 원본은 바꾸지 않는다.
 * 카테고리의 category-form.ts는 같은 함수를 다시 내보낸다.
 */

type Swap = (ids: number[], index: number, direction: 'up' | 'down') => number[];

async function loadSwap(): Promise<Swap> {
  const path = './swap-order';
  return ((await import(/* @vite-ignore */ path)) as { swapOrder: Swap }).swapOrder;
}

describe('swapOrder', () => {
  it('위로는 앞 이웃과 바꾼다', async () => {
    const swapOrder = await loadSwap();

    expect(swapOrder([1, 2, 3, 4], 2, 'up')).toEqual([1, 3, 2, 4]);
  });

  it('아래로는 뒤 이웃과 바꾼다', async () => {
    const swapOrder = await loadSwap();

    expect(swapOrder([1, 2, 3, 4], 1, 'down')).toEqual([1, 3, 2, 4]);
  });

  it('맨 위의 위로·맨 아래의 아래로는 그대로다', async () => {
    const swapOrder = await loadSwap();

    expect(swapOrder([1, 2, 3], 0, 'up')).toEqual([1, 2, 3]);
    expect(swapOrder([1, 2, 3], 2, 'down')).toEqual([1, 2, 3]);
  });

  it('범위 밖 index도 그대로다', async () => {
    const swapOrder = await loadSwap();

    expect(swapOrder([1, 2, 3], 5, 'down')).toEqual([1, 2, 3]);
    expect(swapOrder([], 0, 'up')).toEqual([]);
  });

  it('원본 배열을 바꾸지 않고 새 배열을 돌려준다', async () => {
    const swapOrder = await loadSwap();
    const original = [1, 2, 3];

    const swapped = swapOrder(original, 1, 'up');
    const unchanged = swapOrder(original, 0, 'up');

    expect(original).toEqual([1, 2, 3]);
    expect(swapped).not.toBe(original);
    expect(unchanged).not.toBe(original);
  });

  it('카테고리의 category-form.ts가 같은 함수를 다시 내보낸다', async () => {
    const swapOrder = await loadSwap();
    const formPath = '../../features/admin-categories/lib/category-form';

    const form = (await import(/* @vite-ignore */ formPath)) as { swapOrder: Swap };

    expect(form.swapOrder).toBe(swapOrder);
  });
});
