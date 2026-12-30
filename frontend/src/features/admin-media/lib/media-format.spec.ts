import { describe, expect, it } from 'vitest';

/**
 * M3-12c ① 선작성: 미디어 화면 표시 변환 (지시서 규약 5·10).
 * - formatBytes: 1024 미만 "<n> B", 1024×1024 미만 "<x.x> KB", 그 이상 "<x.x> MB"(소수 첫째 자리 반올림).
 * - usageLabel(번호로 적던 사용처 표시)은 M4-U8f에서 없어졌다. 사용처 이름·이동은 usage-target.spec.ts가 본다.
 */

interface FormatModule {
  formatBytes(bytes: number): string;
}

async function load(): Promise<FormatModule> {
  const path = './media-format';
  return (await import(/* @vite-ignore */ path)) as FormatModule;
}

const KB = 1024;
const MB = 1024 * 1024;

describe('formatBytes (규약 5)', () => {
  it.each([
    [0, '0 B'],
    [1, '1 B'],
    [1023, '1023 B'],
    [KB, '1.0 KB'],
    [1536, '1.5 KB'],
    [2048, '2.0 KB'],
    [1500, '1.5 KB'],
    [MB - KB, '1023.0 KB'],
    [MB - 1, '1.0 MB'],
    [MB - 52, '1023.9 KB'],
    [MB, '1.0 MB'],
    [1100000, '1.0 MB'],
    [1320000, '1.3 MB'],
    [2.5 * MB, '2.5 MB'],
    [10 * MB, '10.0 MB'],
  ])('%i 바이트는 %j', async (bytes, expected) => {
    const { formatBytes } = await load();

    expect(formatBytes(bytes)).toBe(expected);
  });
});
