// Pretendard(한글 글꼴)를 글자 범위별 조각으로 저장소에 넣는다. 버전을 바꿀 때만 손으로 실행한다.
// 준비: 파이썬 fonttools·brotli (보충 조각을 자르는 pyftsubset). PATH에 없으면 경로를 인자로 준다.
// 실행: node frontend/scripts/fetch-pretendard.mjs [pyftsubset 경로], 그다음 subsets.css에 prettier --write
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

const VERSION = '1.3.9';
const PACKAGE_URL = `https://registry.npmjs.org/pretendard/-/pretendard-${VERSION}.tgz`;
const PACKAGE_SHA256 = '0ffc240cee83be02520fb4ac1b2a0a51052b9d13506ade0ba90c591dbbb3bd53';
const PYFTSUBSET = process.argv[2] ?? 'pyftsubset';

const OUTPUT_DIR = path.join(import.meta.dirname, '../src/assets/fonts/pretendard');
const LICENSE_FILE = path.join(import.meta.dirname, '../public/fonts/Pretendard-OFL-LICENSE.txt');
/** next/font/local을 부르는 변수 이름. Next가 이 이름으로 글꼴을 선언하므로 나머지 조각도 같아야 한다. */
const FAMILY = 'pretendard';
const LATIN_SAMPLE = 'A'.codePointAt(0);

async function downloadPackage(directory) {
  const response = await fetch(PACKAGE_URL);
  if (!response.ok) throw new Error(`${response.status} ${PACKAGE_URL}`);
  const archive = Buffer.from(await response.arrayBuffer());
  const hash = createHash('sha256').update(archive).digest('hex');
  if (hash !== PACKAGE_SHA256) throw new Error(`패키지 해시가 다르다: ${hash}`);

  const archivePath = path.join(directory, 'pretendard.tgz');
  await writeFile(archivePath, archive);
  await run('tar', ['xzf', archivePath, '-C', directory]);
  return path.join(directory, 'package/dist/web/variable');
}

/** `U+0-FF, U+131` → 코드 포인트 목록. */
function codePointsOf(unicodeRange) {
  return unicodeRange.split(',').flatMap((part) => {
    const [first, last = first] = part
      .trim()
      .slice('U+'.length)
      .split('-')
      .map((hex) => Number.parseInt(hex, 16));
    return Array.from({ length: last - first + 1 }, (_, index) => first + index);
  });
}

function toUnicodeRange(codePoints) {
  const ranges = [];
  for (const point of codePoints.toSorted((a, b) => a - b)) {
    const current = ranges.at(-1);
    if (current?.last === point - 1) current.last = point;
    else ranges.push({ first: point, last: point });
  }
  const hex = (point) => point.toString(16).toUpperCase().padStart(4, '0');
  return ranges
    .map(({ first, last }) => (first === last ? `U+${hex(first)}` : `U+${hex(first)}-${hex(last)}`))
    .join(', ');
}

function parseFaces(css) {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, body]) => {
    const source = body.match(/url\(\.\/([^)]+)\)/)[1];
    return {
      source,
      fileName: `part-${source.match(/\.(\d+)\.woff2$/)[1]}.woff2`,
      codePoints: codePointsOf(body.match(/unicode-range:\s*([^;]+);/)[1]),
    };
  });
}

/** 글꼴에 든 글자 목록. fonttools는 pyftsubset과 함께 설치되므로 같은 폴더의 파이썬을 쓴다. */
async function readCodePoints(fontPath) {
  const python = PYFTSUBSET.includes(path.sep)
    ? path.join(path.dirname(PYFTSUBSET), 'python3')
    : 'python3';
  const code =
    'import sys;from fontTools.ttLib import TTFont;print(*TTFont(sys.argv[1]).getBestCmap())';
  const { stdout } = await run(python, ['-c', code, fontPath], { maxBuffer: 10_000_000 });
  return stdout.trim().split(' ').map(Number);
}

/** 공식 조각에 없는 글자. 기호 하나 때문에 문자까지 받지 않도록 문자와 기호를 나눈다. */
function toExtraFaces(fontCodePoints, faces) {
  const covered = new Set(faces.flatMap((face) => face.codePoints));
  const rest = fontCodePoints.filter((point) => !covered.has(point));
  const isLetter = (point) => /^[\p{L}\p{M}]$/u.test(String.fromCodePoint(point));
  return [
    { fileName: 'extra-letters.woff2', codePoints: rest.filter(isLetter) },
    { fileName: 'extra-symbols.woff2', codePoints: rest.filter((point) => !isLetter(point)) },
  ];
}

const toFontFace = ({ fileName, codePoints }) => `@font-face {
  font-family: ${FAMILY};
  font-style: normal;
  font-weight: 45 920;
  font-display: swap;
  src: url('./${fileName}') format('woff2');
  unicode-range: ${toUnicodeRange(codePoints)};
}
`;

async function savePretendard(workDirectory) {
  const source = await downloadPackage(workDirectory);
  const fullFont = path.join(source, 'woff2/PretendardVariable.woff2');
  const css = await readFile(path.join(source, 'pretendardvariable-dynamic-subset.css'), 'utf8');
  const faces = parseFaces(css);
  const extraFaces = toExtraFaces(await readCodePoints(fullFont), faces);

  await rm(OUTPUT_DIR, { recursive: true, force: true });
  await mkdir(OUTPUT_DIR, { recursive: true });
  for (const face of faces)
    await copyFile(path.join(source, face.source), path.join(OUTPUT_DIR, face.fileName));
  for (const face of extraFaces)
    await run(PYFTSUBSET, [
      fullFont,
      `--unicodes=${toUnicodeRange(face.codePoints).replaceAll(' ', '')}`,
      '--layout-features=*',
      '--flavor=woff2',
      `--output-file=${path.join(OUTPUT_DIR, face.fileName)}`,
    ]);
  await copyFile(LICENSE_FILE, path.join(OUTPUT_DIR, 'OFL.txt'));

  // 라틴이 든 조각은 next/font/local이 선언한다(CSS 변수·대체 글꼴 보정). 여기에는 나머지만 적는다.
  const latin = faces.find((face) => face.codePoints.includes(LATIN_SAMPLE));
  const header =
    '/* 생성물: scripts/fetch-pretendard.mjs. 직접 고치지 않는다. 라틴 조각은 fonts.ts에 있다. */\n';
  const rest = [...faces.filter((face) => face !== latin), ...extraFaces];
  await writeFile(path.join(OUTPUT_DIR, 'subsets.css'), header + rest.map(toFontFace).join('\n'));

  console.log(
    `Pretendard ${VERSION}: 공식 조각 ${faces.length}개, 보충 조각 ${extraFaces.length}개`,
  );
  console.log('라틴 조각', latin.fileName, toUnicodeRange(latin.codePoints));
}

const workDirectory = await mkdtemp(path.join(os.tmpdir(), 'pretendard-'));
try {
  await savePretendard(workDirectory);
} finally {
  await rm(workDirectory, { recursive: true, force: true });
}
