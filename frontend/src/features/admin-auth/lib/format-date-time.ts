// 관리자 화면의 시각 표시. 서버 시간대와 상관없이 한국 시각으로 보인다 (지시서 M3-10 규약 11).
// 예: 2026-11-30T16:30:00Z → "2026. 12. 1. 오전 1:30"
const DATE_TIME_FORMAT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function formatDateTime(isoText: string): string {
  return DATE_TIME_FORMAT.format(new Date(isoText));
}
