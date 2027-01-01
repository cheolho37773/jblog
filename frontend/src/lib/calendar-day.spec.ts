import { describe, expect, it } from 'vitest';
import { seoulDaysUntil } from './calendar-day';

// M5-04 규약 6: 예약 글의 남은 날짜는 24시간 단위가 아니라 한국 달력의 날짜 차이다.
describe('seoulDaysUntil', () => {
  // 2027-01-01 23:30 (한국)
  const now = new Date('2027-01-01T14:30:00.000Z');

  it.each([
    ['같은 날 늦은 시각', '2027-01-01T14:59:00.000Z', 0],
    ['한국 날짜로 다음 날(한 시간 뒤)', '2027-01-01T15:30:00.000Z', 1],
    ['사흘 뒤', '2027-01-04T00:00:00.000Z', 3],
    ['이미 지난 날', '2026-12-31T00:00:00.000Z', -1],
  ])('%s', (_case, target, expected) => {
    expect(seoulDaysUntil(target, now)).toBe(expected);
  });
});
