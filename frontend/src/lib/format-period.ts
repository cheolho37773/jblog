const EN_DASH_SEPARATOR = ' \u2013 ';
export const ONGOING_LABEL = '진행 중';
// "YYYY-MM-DD"에서 앞의 "YYYY-MM"까지의 길이
const YEAR_MONTH_LENGTH = 7;

/** "2025-09-01" -> "2025.09". Date로 바꾸면 시간대에 따라 달이 밀릴 수 있어 문자열에서 잘라 쓴다. */
function toYearMonth(date: string): string {
  return date.slice(0, YEAR_MONTH_LENGTH).replace('-', '.');
}

/** 진행 중인 기간의 앞부분("2023.03 \u2013"). 뒤에 "진행 중" 표시를 따로 붙일 때 쓴다. */
export function formatOngoingStart(startedOn: string): string {
  return `${toYearMonth(startedOn)} \u2013`;
}

/**
 * 프로젝트·경력 기간 표시. 둘 다 없으면 null이다(호출하는 쪽이 줄을 생략한다).
 * 시작과 종료의 연.월이 같으면 하나만 보여 주고, 종료가 없으면 진행 중이다.
 */
export function formatPeriod(startedOn: string | null, endedOn: string | null): string | null {
  if (!startedOn) return endedOn ? `\u2013 ${toYearMonth(endedOn)}` : null;
  const start = toYearMonth(startedOn);
  if (!endedOn) return `${start}${EN_DASH_SEPARATOR}${ONGOING_LABEL}`;
  const end = toYearMonth(endedOn);
  return start === end ? start : `${start}${EN_DASH_SEPARATOR}${end}`;
}
