import { datesReversed } from './portfolio-errors';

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

// 저장될 최종 값으로 본다: 같은 날은 허용, 어느 한쪽이 없으면 항상 유효. 'YYYY-MM-DD'는 문자열 비교가 날짜 비교다.
export function assertDatesInOrder(startedOn: string | null, endedOn: string | null): void {
  if (startedOn !== null && endedOn !== null && endedOn < startedOn) throw datesReversed();
}
