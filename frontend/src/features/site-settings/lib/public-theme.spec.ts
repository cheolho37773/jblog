import { describe, expect, it } from 'vitest';

/**
 * M4-T3 ① 선작성: 공개 화면 테마 값 (지시서 "테스트 대상 인터페이스" public-theme.ts, 동작 규약 5).
 * - DEFAULT_PUBLIC_THEME은 'SYSTEM'(방문자 기기 설정을 따른다).
 * - toPublicTheme(value): LIGHT·DARK·SYSTEM 세 값이면 그대로, 그 밖(소문자·빈 값·다른 타입·null)은 SYSTEM.
 * 구현 전에도 파일이 컴파일되도록 경로를 변수로 둔다(없으면 각 테스트가 모듈 없음으로 실패한다).
 */

const MODULE_PATH = './public-theme';

interface PublicThemeModule {
  DEFAULT_PUBLIC_THEME: string;
  toPublicTheme(value: unknown): string;
}

async function load(): Promise<PublicThemeModule> {
  return (await import(/* @vite-ignore */ MODULE_PATH)) as PublicThemeModule;
}

describe('DEFAULT_PUBLIC_THEME', () => {
  it('"SYSTEM"이다', async () => {
    const { DEFAULT_PUBLIC_THEME } = await load();

    expect(DEFAULT_PUBLIC_THEME).toBe('SYSTEM');
  });
});

describe('toPublicTheme', () => {
  it.each(['LIGHT', 'DARK', 'SYSTEM'])('세 값 중 하나(%s)이면 그대로 돌려준다', async (value) => {
    const { toPublicTheme } = await load();

    expect(toPublicTheme(value)).toBe(value);
  });

  it.each([
    ['소문자 light', 'light'],
    ['소문자 dark', 'dark'],
    ['소문자 system', 'system'],
    ['빈 문자열', ''],
    ['모르는 값', 'SEPIA'],
    ['앞뒤 공백', ' DARK '],
    ['undefined', undefined],
    ['null', null],
    ['숫자', 1],
    ['불리언', true],
    ['배열', ['DARK']],
    ['객체', { publicTheme: 'DARK' }],
  ])('세 값 밖(%s)이면 SYSTEM이다', async (_name, value) => {
    const { toPublicTheme } = await load();

    expect(toPublicTheme(value)).toBe('SYSTEM');
  });
});
