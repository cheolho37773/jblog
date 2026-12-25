import { fromDateOnly, toDateOnly } from './portfolio-mapper';

// 규약 P5: DATE 는 UTC 기준 YYYY-MM-DD 로 바꾼다. 서버 시간대(환경변수)를 바꾸지 않고, Date 의 로컬 시간 메서드가
// 하루 밀린 값을 내는 상황을 흉내 내서 변환이 그 메서드를 쓰지 않는지 본다(쓰면 이 테스트가 실패한다).
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DATES = ['2024-01-01', '2024-12-31', '2025-01-01', '2024-02-29', '2024-03-31'];

describe('날짜 변환은 서버 시간대와 무관하다 (P5)', () => {
  // 로컬 시간대가 UTC-12 쯤인 서버처럼, 로컬 달력이 UTC 보다 하루 늦게 읽히게 한다.
  function shiftLocalGetters(): void {
    const shifted = (date: Date) => new Date(date.getTime() - MS_PER_DAY);
    const original = {
      year: Date.prototype.getFullYear,
      month: Date.prototype.getMonth,
      day: Date.prototype.getDate,
      hours: Date.prototype.getHours,
    };
    jest.spyOn(Date.prototype, 'getFullYear').mockImplementation(function (this: Date) {
      return original.year.call(shifted(this));
    });
    jest.spyOn(Date.prototype, 'getMonth').mockImplementation(function (this: Date) {
      return original.month.call(shifted(this));
    });
    jest.spyOn(Date.prototype, 'getDate').mockImplementation(function (this: Date) {
      return original.day.call(shifted(this));
    });
    jest.spyOn(Date.prototype, 'getHours').mockImplementation(function (this: Date) {
      return original.hours.call(shifted(this));
    });
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(DATES)('UTC 자정 %s 를 로컬 달력이 하루 밀려도 같은 날짜 문자열로 바꾼다', (date) => {
    shiftLocalGetters();

    expect(toDateOnly(new Date(`${date}T00:00:00.000Z`))).toBe(date);
  });

  it.each(DATES)('요청의 %s 는 UTC 자정 Date 로 바꾼다(로컬 달력과 무관)', (date) => {
    shiftLocalGetters();

    expect(fromDateOnly(date).toISOString()).toBe(`${date}T00:00:00.000Z`);
  });

  it('스파이는 테스트가 끝나면 복원된다', () => {
    const now = new Date(2024, 5, 15, 12);

    expect(now.getDate()).toBe(15);
  });
});
