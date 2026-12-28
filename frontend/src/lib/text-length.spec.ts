import { describe, expect, it } from 'vitest';

/**
 * M4-10b ① 선작성: 글자 수 세기 lib/text-length.ts (지시서 동작 규약 16·29, 테스트 대상 인터페이스).
 * 서로게이트 쌍(이모지)을 1자로 센다(서버 class-validator Length와 같다). 공백은 빼지 않는다(빼는 일은 부르는 쪽 몫).
 */

async function load(): Promise<{ lengthOf(value: string): number }> {
  const path = './text-length';
  return (await import(/* @vite-ignore */ path)) as { lengthOf(value: string): number };
}

describe('lengthOf', () => {
  it.each([
    ['', 0],
    ['abc', 3],
    ['가나다', 3],
    ['😀', 1],
    ['가😀b', 3],
    [' a ', 3],
    ['첫 줄\n둘째', 6],
  ])('%j 는 %i자다', async (value, expected) => {
    const { lengthOf } = await load();

    expect(lengthOf(value)).toBe(expected);
  });

  it('200,000자 본문도 센다', async () => {
    const { lengthOf } = await load();

    expect(lengthOf('😀'.repeat(200_000))).toBe(200_000);
  });
});
