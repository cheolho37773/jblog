// @vitest-environment node
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { keepDrawableText, readWoffCodePoints } from './font-coverage';

const FONT_DIRECTORY = path.join(import.meta.dirname, '../../../assets/share-image');
const loadCodePoints = async (fileName: string) =>
  readWoffCodePoints(await readFile(path.join(FONT_DIRECTORY, fileName)));

describe('readWoffCodePoints', () => {
  it.each(['Pretendard-Bold.woff', 'Pretendard-Medium.woff'])(
    '%s: 한글 완성형 전부와 영문·숫자·문장 부호가 있고 이모지·한자는 없다',
    async (fileName) => {
      const codePoints = await loadCodePoints(fileName);

      for (let point = 0xac00; point <= 0xd7a3; point += 1)
        expect(codePoints.has(point)).toBe(true);
      for (let point = 0x20; point <= 0x7e; point += 1) expect(codePoints.has(point)).toBe(true);
      expect(codePoints.has('🚀'.codePointAt(0)!)).toBe(false);
      expect(codePoints.has('漢'.codePointAt(0)!)).toBe(false);
    },
  );

  it('WOFF가 아닌 파일은 오류다', () => {
    expect(() => readWoffCodePoints(Buffer.from('not a font'))).toThrow();
  });
});

describe('keepDrawableText', () => {
  const codePoints = new Set([...' 가각abc1'].map((character) => character.codePointAt(0)!));

  it.each([
    ['그릴 수 있는 글자는 그대로', 'abc 가', 'abc 가'],
    ['이모지를 빼고 남은 공백을 하나로', 'abc 🚀 가', 'abc 가'],
    ['이어 붙인 이모지도 남김없이', '👩‍💻가', '가'],
    ['키캡 이모지는 숫자만', '1️⃣ 가', '1 가'],
    ['자모로 나뉜 한글은 합쳐서', '각'.normalize('NFD'), '각'],
    ['줄바꿈은 공백으로', 'abc\n가', 'abc 가'],
    ['하나도 없으면 빈 문자열', '🚀漢', ''],
  ])('%s', (_label, input, expected) => {
    expect(keepDrawableText(input, codePoints)).toBe(expected);
  });
});
