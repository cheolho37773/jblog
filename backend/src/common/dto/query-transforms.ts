// 쿼리스트링의 'true'/'false'만 boolean으로 바꾼다. 그 밖의 값은 그대로 두어 검증에서 거절된다.
export function toBoolean({ value }: { value: unknown }): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}
