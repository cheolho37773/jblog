const MS_PER_DAY = 24 * 60 * 60 * 1000;
// 한국은 일광 절약 시간이 없어 항상 UTC+9다.
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;

const seoulDayNumber = (time: Date) => Math.floor((time.getTime() + SEOUL_OFFSET_MS) / MS_PER_DAY);

/** 한국 달력으로 며칠 뒤인지. 같은 날이면 0, 지난 날이면 음수다. */
export function seoulDaysUntil(isoText: string, now: Date): number {
  return seoulDayNumber(new Date(isoText)) - seoulDayNumber(now);
}
