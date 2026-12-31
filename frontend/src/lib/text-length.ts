/** 서로게이트 쌍(이모지)을 1자로 센다(서버 class-validator Length와 같다). */
export function lengthOf(value: string): number {
  return [...value].length;
}
