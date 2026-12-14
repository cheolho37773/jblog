// datetime-local 입력과 서버 시각(ISO) 사이의 변환. 발행 확인창(예약 발행)과 예약 시각 변경 확인창이 함께 쓴다
// (지시서 M3-11 규약 9, M3-12b2 규약 6). datetime-local 값은 브라우저 지역 시각이다.

const pad = (value: number) => String(value).padStart(2, '0');

/** datetime-local 값(브라우저 지역 시각, 분 단위). 시각이 아니면 빈 값. */
export function toLocalInputValue(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 입력값이 미래 시각이면 ISO 문자열, 아니면(지금·과거·빈 값) undefined. */
export function futureIsoOf(localValue: string): string | undefined {
  const time = new Date(localValue);
  if (Number.isNaN(time.getTime()) || time.getTime() <= Date.now()) return undefined;
  return time.toISOString();
}
