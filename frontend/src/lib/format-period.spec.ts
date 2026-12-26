import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * M4-06b ① 선작성: formatPeriod (지시서 규약 8). 구현 전이라 동적 import 한다.
 * 구분자는 앞뒤 공백이 있는 en dash(U+2013)다. 날짜 문자열에서 잘라 쓰고 Date로 바꾸지 않는다.
 */

type FormatPeriod = (startedOn: string | null, endedOn: string | null) => string | null;

async function load(): Promise<FormatPeriod> {
  const path = './format-period';
  const mod = (await import(/* @vite-ignore */ path)) as { formatPeriod: FormatPeriod };
  return mod.formatPeriod;
}

const EN_DASH = '\u2013';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('formatPeriod: 5가지 경우', () => {
  it('시작과 종료가 모두 있으면 "2025.02 – 2025.07"이다', async () => {
    const format = await load();
    expect(format('2025-02-01', '2025-07-31')).toBe('2025.02 – 2025.07');
  });

  it('종료가 없으면 "2025.09 – 진행 중"이다', async () => {
    const format = await load();
    expect(format('2025-09-01', null)).toBe('2025.09 – 진행 중');
  });

  it('시작과 종료의 연.월이 같으면 "2025.09" 하나만 보인다(일이 달라도)', async () => {
    const format = await load();
    expect(format('2025-09-01', '2025-09-30')).toBe('2025.09');
    expect(format('2025-09-15', '2025-09-15')).toBe('2025.09');
  });

  it('시작 없이 종료만 있으면 "– 2024.12"이다', async () => {
    const format = await load();
    expect(format(null, '2024-12-31')).toBe('– 2024.12');
  });

  it('둘 다 없으면 null이다(줄 생략)', async () => {
    const format = await load();
    expect(format(null, null)).toBeNull();
  });
});

describe('formatPeriod: 모양', () => {
  it('구분자는 앞뒤 공백이 있는 en dash이고 하이픈·em dash가 아니다', async () => {
    const format = await load();
    const text = format('2024-01-10', '2025-03-10') ?? '';

    expect(text).toBe(`2024.01 ${EN_DASH} 2025.03`);
    expect(text).not.toContain('-');
    expect(text).not.toContain('\u2014');
  });

  it('월은 항상 두 자리다(1월·9월도 01·09)', async () => {
    const format = await load();
    expect(format('2023-01-05', '2023-09-30')).toBe('2023.01 – 2023.09');
  });

  it('연이 달라도 달이 같으면 둘 다 보인다(연.월이 같을 때만 합친다)', async () => {
    const format = await load();
    expect(format('2024-09-01', '2025-09-01')).toBe('2024.09 – 2025.09');
  });

  it('진행 중인 시작일이 연·월 경계(1일·말일)여도 날짜 문자열 그대로의 달이다', async () => {
    const format = await load();
    expect(format('2025-01-01', null)).toBe('2025.01 – 진행 중');
    expect(format('2025-12-31', null)).toBe('2025.12 – 진행 중');
    expect(format(null, '2026-01-01')).toBe('– 2026.01');
  });
});

describe('formatPeriod: 시간대로 달이 밀리지 않는다', () => {
  it('Date를 쓰지 않는다(Date로 만들면 예외가 나도록 막아도 같은 값이다)', async () => {
    const RealDate = Date;
    const Blocked = new Proxy(RealDate, {
      construct() {
        throw new Error('Date를 쓰면 시간대로 달이 밀린다');
      },
      apply() {
        throw new Error('Date를 쓰면 시간대로 달이 밀린다');
      },
      get(target, property, receiver) {
        if (property === 'parse' || property === 'UTC') {
          return () => {
            throw new Error('Date를 쓰면 시간대로 달이 밀린다');
          };
        }
        return Reflect.get(target, property, receiver) as unknown;
      },
    });
    const format = await load();
    vi.stubGlobal('Date', Blocked);

    expect(format('2025-01-01', '2025-12-31')).toBe('2025.01 – 2025.12');
    expect(format('2025-09-01', null)).toBe('2025.09 – 진행 중');
    expect(format('2025-09-01', '2025-09-30')).toBe('2025.09');
    expect(format(null, '2024-12-31')).toBe('– 2024.12');
  });
});
