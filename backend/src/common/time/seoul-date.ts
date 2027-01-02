// 통계와 조회수의 "하루"는 한국 시간 0시에 바뀐다(백엔드 §5.2, 2027-01-02 개발자 결정).
// 날짜는 시각이 없는 YYYY-MM-DD 문자열로 다룬다. Date로 들고 다니면 서버 시간대에 따라 하루가 밀릴 수 있다.
const SEOUL_TIME_ZONE = 'Asia/Seoul';
const DATE_LENGTH = 'YYYY-MM-DD'.length;

// en-CA는 날짜를 YYYY-MM-DD로 쓴다.
const seoulDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: SEOUL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 주어진 시각의 한국 날짜(YYYY-MM-DD). */
export function seoulDate(at: Date): string {
  return seoulDateFormat.format(at);
}

/** YYYY-MM-DD에서 days일 뒤의 날짜. 음수면 이전 날짜다. */
export function addDays(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, DATE_LENGTH);
}
