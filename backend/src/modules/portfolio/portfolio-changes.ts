// PATCH로 보낸 필드 중 지금 값과 다른 것만 담는다. 비어 있으면 바뀌는 것이 없다(이벤트도 남기지 않는다).
// undefined는 "보내지 않음"이고 null은 "비움"이라 구분한다.
export function pickChanged<Current extends object, Key extends keyof Current>(
  current: Current,
  requested: Partial<Pick<Current, Key>>,
  keys: readonly Key[],
): Partial<Pick<Current, Key>> {
  const changes: Partial<Pick<Current, Key>> = {};
  for (const key of keys) {
    const value = requested[key];
    if (value !== undefined && value !== current[key]) changes[key] = value;
  }
  return changes;
}
