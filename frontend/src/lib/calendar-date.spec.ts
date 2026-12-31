import { describe, expect, it } from 'vitest';

/**
 * M4-10b ① 선작성: 달력에 있는 날짜인지 lib/calendar-date.ts (지시서 동작 규약 16·29, 테스트 대상 인터페이스).
 * experience-form.ts에서 뽑은 것이다. 서버 portfolio-field-decorators.ts의 isCalendarDate와 같은 값을 받고 거른다
 * (같은 목록을 풀스택 admin-experiences.spec.ts ④가 서버에 직접 보내 본다).
 */

async function load(): Promise<{ isCalendarDate(value: string): boolean }> {
  const path = './calendar-date';
  return (await import(/* @vite-ignore */ path)) as { isCalendarDate(value: string): boolean };
}

describe('isCalendarDate', () => {
  it.each(['2025-01-01', '2025-12-31', '2024-02-29', '2000-02-29', '0100-01-01', '9999-12-31'])(
    '%s 는 달력에 있다',
    async (value) => {
      expect((await load()).isCalendarDate(value)).toBe(true);
    },
  );

  it.each([
    ['빈 값', ''],
    ['윤년 아닌 해의 2월 29일', '2025-02-29'],
    ['100으로 나뉘고 400으로 안 나뉘는 해의 2월 29일', '1900-02-29'],
    ['2월 30일', '2025-02-30'],
    ['4월 31일', '2025-04-31'],
    ['13월', '2025-13-01'],
    ['0월', '2025-00-10'],
    ['0일', '2025-01-00'],
    ['32일', '2025-01-32'],
    ['100년 미만', '0099-12-31'],
    ['0년', '0000-01-01'],
    ['다섯 자리 연도', '20255-01-01'],
    ['한 자리 월·일', '2025-1-1'],
    ['다른 구분자', '2025/01/01'],
    ['시각이 붙은 값', '2025-01-01T00:00:00Z'],
    ['앞뒤 공백', ' 2025-01-01 '],
  ])('%s(%j)는 아니다', async (_name, value) => {
    expect((await load()).isCalendarDate(value)).toBe(false);
  });
});
