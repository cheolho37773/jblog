// 서버 portfolio-field-decorators.ts의 isCalendarDate와 같다.
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_INDEX_OFFSET = 1;

/** 달력에 있는 날짜(YYYY-MM-DD)인가. UTC로 만들었다가 되돌려 보아 2월 30일·100년 미만 연도 같은 값을 거른다. */
export function isCalendarDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - MONTH_INDEX_OFFSET, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - MONTH_INDEX_OFFSET &&
    date.getUTCDate() === day
  );
}
