import { addDays, seoulDate } from './seoul-date';

describe('seoulDate (한국 시간 날짜)', () => {
  it.each([
    ['2027-01-02T14:59:59.999Z', '2027-01-02'],
    ['2027-01-02T15:00:00.000Z', '2027-01-03'],
    ['2027-12-31T15:00:00.000Z', '2028-01-01'],
  ])('%s 는 %s 다', (instant, expected) => {
    expect(seoulDate(new Date(instant))).toBe(expected);
  });
});

describe('addDays', () => {
  it.each([
    ['2027-01-01', -1, '2026-12-31'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2027-03-10', 0, '2027-03-10'],
  ])('%s 에서 %s 일 뒤는 %s 다', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });
});
