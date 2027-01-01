// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * FIX-115: 글꼴은 저장소의 파일만 쓴다(프론트 §2·§5.1-a).
 * Next는 next/font/local을 받은 변수 이름으로 글꼴을 선언한다. subsets.css의 이름이 그와 다르면
 * 빌드는 성공하지만 나머지 글자 범위(한글 등)에 글꼴이 적용되지 않으므로 여기서 잡는다.
 */

const SRC = path.resolve(import.meta.dirname, '../src');
const FONTS = path.join(SRC, 'assets', 'fonts');
const DECLARATIONS = ['app/fonts.ts', 'lib/markdown/fonts.ts'].map((file) =>
  fs.readFileSync(path.join(SRC, file), 'utf8'),
);
const GOOGLE_FONT = /next\/font\/google|fonts\.(?:googleapis|gstatic)\.com/;

const fontDirs = fs
  .readdirSync(FONTS, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|css)$/.test(entry.name) ? [full] : [];
  });
}

/** 이 글꼴 폴더를 쓰는 localFont 선언 한 덩어리. */
function declarationOf(dir: string) {
  const block = DECLARATIONS.flatMap((source) => [
    ...source.matchAll(/const (\w+) = localFont\(\{([\s\S]*?)\n\}\);/g),
  ]).find(([, , body]) => body?.includes(`/fonts/${dir}/`));
  if (!block) throw new Error(`localFont 선언이 없다: ${dir}`);
  const body = block[2] ?? '';
  return {
    name: block[1],
    files: [...body.matchAll(/path: '[^']*\/([^/']+)'/g)].map((match) => match[1] ?? ''),
    unicodeRange: body.match(/value:\s*'([^']+)'/)?.[1] ?? '',
  };
}

function subsetFacesOf(dir: string) {
  const css = fs.readFileSync(path.join(FONTS, dir, 'subsets.css'), 'utf8');
  return [...css.matchAll(/@font-face \{([^}]*)\}/g)].map(([, body = '']) => ({
    family: body.match(/font-family: ([^;]+);/)?.[1],
    file: body.match(/url\('\.\/([^']+)'\)/)?.[1] ?? '',
    unicodeRange: body.match(/unicode-range:\s*([^;]+);/)?.[1] ?? '',
  }));
}

function codePointsOf(unicodeRange: string): number[] {
  return unicodeRange.split(',').flatMap((part) => {
    const [first = NaN, last = first] = part
      .trim()
      .slice(2)
      .split('-')
      .map((hex) => Number.parseInt(hex, 16));
    return Array.from({ length: last - first + 1 }, (_, index) => first + index);
  });
}

describe('저장소에 넣은 글꼴 파일 (FIX-115)', () => {
  it('소스가 Google에서 글꼴을 받지 않는다', () => {
    const offenders = sourceFiles(SRC).filter((file) =>
      GOOGLE_FONT.test(fs.readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('글꼴 폴더 7개를 검사한다(빈 목록이면 아래 검사가 의미 없다)', () => {
    expect(fontDirs).toHaveLength(7);
  });

  describe.each(fontDirs)('%s', (dir) => {
    const declaration = declarationOf(dir);
    const faces = subsetFacesOf(dir);

    it('나머지 조각의 글꼴 이름이 next/font 변수 이름과 같다', () => {
      expect(faces.length).toBeGreaterThan(0);
      expect(new Set(faces.map((face) => face.family))).toEqual(new Set([declaration.name]));
    });

    it('폴더의 글꼴 파일과 선언한 파일이 빠짐없이 같고 라이선스가 있다', () => {
      const saved = fs.readdirSync(path.join(FONTS, dir));
      const declared = new Set([...declaration.files, ...faces.map((face) => face.file)]);
      expect([...declared].toSorted()).toEqual(
        saved.filter((name) => name.endsWith('.woff2')).toSorted(),
      );
      expect(saved).toContain('OFL.txt');
    });

    it('나머지 조각이 라틴 조각과 겹치지 않는다(선언 순서에 기대지 않는다)', () => {
      const latin = new Set(codePointsOf(declaration.unicodeRange));
      expect(latin.has('A'.charCodeAt(0))).toBe(true);
      const overlap = faces
        .flatMap((face) => codePointsOf(face.unicodeRange))
        .filter((point) => latin.has(point));
      expect(overlap).toEqual([]);
    });
  });

  // M5-02: 이 CSS를 다 받아야 글 상세가 그려진다. 굵기마다 같은 파일을 따로 선언하면 크기가 두 배가 된다.
  it('Noto Serif KR은 조각마다 한 번만, 굵기 400~700으로 선언한다', () => {
    const css = fs.readFileSync(path.join(FONTS, 'noto-serif-kr', 'subsets.css'), 'utf8');
    const files = subsetFacesOf('noto-serif-kr').map((face) => face.file);
    expect(new Set(files).size).toBe(files.length);
    expect(new Set(css.match(/font-weight: [^;]+;/g))).toEqual(new Set(['font-weight: 400 700;']));
  });

  // M5-01: 공식 분할본에는 전체 글꼴의 글자 2,307자가 없다. 보충 조각이 빠지면 그 글자만 다른 글꼴로 보인다.
  describe('Pretendard (M5-01)', () => {
    const covered = [
      ...codePointsOf(declarationOf('pretendard').unicodeRange),
      ...subsetFacesOf('pretendard').flatMap((face) => codePointsOf(face.unicodeRange)),
    ];

    it('공식 조각 92개와 보충 조각 2개를 선언한다(라틴 조각 1개는 fonts.ts)', () => {
      const files = subsetFacesOf('pretendard').map((face) => face.file);
      expect(files).toHaveLength(93);
      expect(files).toEqual(expect.arrayContaining(['extra-letters.woff2', 'extra-symbols.woff2']));
    });

    it('한글 음절 11,172자가 모두 있고, 한 글자를 두 조각이 선언하지 않는다', () => {
      const points = new Set(covered);
      const missing = Array.from({ length: 11_172 }, (_, index) => 0xac00 + index).filter(
        (point) => !points.has(point),
      );
      expect(missing).toEqual([]);
      expect(covered).toHaveLength(points.size);
    });

    it.each(['⌘', '✓', '⚠', '₩', '→', '①', 'Ω', 'Ж', 'ě'])('%s 글자가 있다', (character) => {
      expect(covered).toContain(character.codePointAt(0));
    });
  });
});
