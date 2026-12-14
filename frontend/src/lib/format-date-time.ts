// 관리자 화면의 시각 표시. 서버 시간대와 상관없이 한국 시각으로 보인다 (지시서 M3-10 규약 11, M3-11 규약 2·8).
const SEOUL = 'Asia/Seoul';

// 예: 2026-11-30T16:30:00Z → "2026. 12. 1. 오전 1:30"
const DATE_TIME_FORMAT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: SEOUL,
  dateStyle: 'medium',
  timeStyle: 'short',
});

// 저장 상태 문구의 hh:mm. 24시간 두 자리로 쓴다. 예: 2026-12-02T23:40:00Z → "08:40"
const CLOCK_FORMAT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: SEOUL,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function formatDateTime(isoText: string): string {
  return DATE_TIME_FORMAT.format(new Date(isoText));
}

export function formatClockTime(time: string | Date): string {
  return CLOCK_FORMAT.format(typeof time === 'string' ? new Date(time) : time);
}
