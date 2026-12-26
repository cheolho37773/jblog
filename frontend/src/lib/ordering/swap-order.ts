/** 이웃과 자리를 바꾼 새 배열. 맨 위의 위로·맨 아래의 아래로는 그대로다. */
export function swapOrder(ids: number[], index: number, direction: 'up' | 'down'): number[] {
  const neighbor = direction === 'up' ? index - 1 : index + 1;
  const next = [...ids];
  if (neighbor < 0 || neighbor >= ids.length) return next;
  [next[index], next[neighbor]] = [next[neighbor]!, next[index]!];
  return next;
}
