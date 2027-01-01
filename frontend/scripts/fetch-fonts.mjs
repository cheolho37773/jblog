// Google Fonts의 글꼴 파일을 저장소에 내려받는다. 글꼴이나 굵기를 바꿀 때만 손으로 실행한다: node frontend/scripts/fetch-fonts.mjs
// 왜: 같은 요청에도 Google이 가끔 다른 파일을 줘서, 빌드 때 받으면 빌드마다 글자 모양이 달라진다 (Issue #115).
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const OUTPUT_DIR = path.join(import.meta.dirname, '../src/assets/fonts');
/** 브라우저 이름에 따라 응답 형식이 달라진다. woff2를 받는 이름을 쓴다. */
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/104.0.0.0 Safari/537.36';
/** 버전이 붙은 고정 주소. 가끔 오는 다른 주소(`/l/font?kit=…`)는 내용이 달라 받지 않는다. */
const VERSIONED_URL = /^https:\/\/fonts\.gstatic\.com\/s\/[a-z0-9]+\/v\d+\/[\w-]+(\.\d+)?\.woff2$/;
const MAX_ATTEMPTS = 5;

/**
 * - family: next/font/local을 부르는 변수 이름. Next가 이 이름으로 글꼴을 선언하므로 나머지 조각도 같은 이름이어야 한다.
 * - weightRange: 굵기마다 같은 파일을 쓰는 가변 글꼴을 이 범위로 한 번만 선언한다. 조각이 많은 글꼴의 CSS를 줄인다(M5-02).
 * - license: google/fonts 저장소의 OFL 원문 폴더 이름.
 */
const FONTS = [
  {
    dir: 'work-sans',
    family: 'workSans',
    query: 'Work+Sans:wght@400;500;600;700',
    license: 'worksans',
  },
  {
    dir: 'source-serif-4',
    family: 'sourceSerif',
    query: 'Source+Serif+4:ital,wght@0,400;1,400',
    license: 'sourceserif4',
  },
  {
    dir: 'plus-jakarta-sans',
    family: 'plusJakarta',
    query: 'Plus+Jakarta+Sans:wght@400;600;700',
    license: 'plusjakartasans',
  },
  { dir: 'poppins', family: 'poppins', query: 'Poppins:wght@400;500;600;700', license: 'poppins' },
  {
    dir: 'jetbrains-mono',
    family: 'jetbrainsMono',
    query: 'JetBrains+Mono:wght@400',
    license: 'jetbrainsmono',
  },
  {
    dir: 'noto-serif-kr',
    family: 'notoSerifKr',
    query: 'Noto+Serif+KR:wght@400;700',
    weightRange: '400 700',
    license: 'notoserifkr',
  },
];

async function download(url) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

/** 조각 이름. 한글 글꼴의 조각에는 이름 주석이 없고 주소 끝에 번호만 있다. */
function subsetNameOf(comment, url) {
  if (comment) return comment;
  const number = url.match(/\.(\d+)\.woff2$/)?.[1];
  if (!number) throw new Error(`조각 이름을 알 수 없다: ${url}`);
  return `part-${number}`;
}

function parseFaces(css) {
  const blocks = [...css.matchAll(/(?:\/\*\s*([\w-]+)\s*\*\/\s*)?@font-face\s*\{([^}]*)\}/g)];
  return blocks.map(([, comment, body]) => {
    const valueOf = (property) => body.match(new RegExp(`${property}:\\s*([^;]+);`))[1].trim();
    const url = body.match(/url\(([^)]+)\)/)[1];
    return {
      subset: subsetNameOf(comment, url),
      style: valueOf('font-style'),
      weight: valueOf('font-weight'),
      unicodeRange: valueOf('unicode-range'),
      url,
    };
  });
}

async function fetchFaces(query) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const css = await download(`https://fonts.googleapis.com/css2?family=${query}&display=swap`);
    const faces = parseFaces(css.toString());
    if (faces.length > 0 && faces.every((face) => VERSIONED_URL.test(face.url))) return faces;
  }
  throw new Error(`버전이 붙은 글꼴 주소를 받지 못했다: ${query}`);
}

/** 같은 파일을 여러 굵기가 함께 쓰면(가변 글꼴) 이름에 굵기를 넣지 않는다. */
function fileNameOf(face, faces) {
  const isShared = faces.some((other) => other.url === face.url && other.weight !== face.weight);
  return [face.subset, face.style === 'italic' && 'italic', !isShared && face.weight]
    .filter(Boolean)
    .join('-')
    .concat('.woff2');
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

/** 겹치는 글자는 나중에 선언한 조각이 이긴다. 선언 순서에 기대지 않도록 라틴 조각의 글자를 뺀다. */
function withoutLatin(unicodeRange, latinRange) {
  const latin = new Set(codePointsOf(latinRange));
  return toUnicodeRange(codePointsOf(unicodeRange).filter((point) => !latin.has(point)));
}

/** 같은 파일을 쓰는 굵기들을 한 선언으로 합친다. 굵기마다 파일이 다르면 합칠 수 없으므로 멈춘다. */
function mergeWeights(faces, weightRange) {
  const merged = [...new Map(faces.map((face) => [face.url, face])).values()];
  const ranges = new Set(merged.map((face) => `${face.subset} ${face.style}`));
  if (ranges.size !== merged.length) throw new Error('굵기마다 파일이 달라 합칠 수 없다');
  return merged.map((face) => ({ ...face, weight: weightRange }));
}

const toFontFace = ({ face, family, fileName, unicodeRange }) => `@font-face {
  font-family: ${family};
  font-style: ${face.style};
  font-weight: ${face.weight};
  font-display: swap;
  src: url('./${fileName}') format('woff2');
  unicode-range: ${unicodeRange};
}
`;

async function saveFont({ dir, family, query, weightRange, license }) {
  const fetched = await fetchFaces(query);
  const faces = weightRange ? mergeWeights(fetched, weightRange) : fetched;
  const target = path.join(OUTPUT_DIR, dir);
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });

  const fileNames = new Map(faces.map((face) => [face.url, fileNameOf(face, faces)]));
  for (const [url, fileName] of fileNames) {
    await writeFile(path.join(target, fileName), await download(url));
  }

  // 라틴 조각은 next/font/local이 선언한다(미리 받기·대체 글꼴 보정). 여기에는 나머지만 적는다.
  const latin = faces.filter((face) => face.subset === 'latin');
  const rest = faces.filter((face) => face.subset !== 'latin');
  const header =
    '/* 생성물: scripts/fetch-fonts.mjs. 직접 고치지 않는다. 라틴 조각은 fonts.ts에 있다. */\n';
  await writeFile(
    path.join(target, 'subsets.css'),
    header +
      rest
        .map((face) =>
          toFontFace({
            face,
            family,
            fileName: fileNames.get(face.url),
            unicodeRange: withoutLatin(face.unicodeRange, latin[0].unicodeRange),
          }),
        )
        .join('\n'),
  );
  await writeFile(
    path.join(target, 'OFL.txt'),
    await download(`https://raw.githubusercontent.com/google/fonts/main/ofl/${license}/OFL.txt`),
  );

  const version = faces[0].url.match(/\/(v\d+)\//)[1];
  console.log(dir, version, `파일 ${fileNames.size}개`);
  for (const face of latin)
    console.log('  latin', face.style, face.weight, fileNames.get(face.url));
  console.log('  unicode-range', latin[0].unicodeRange);
}

for (const font of FONTS) await saveFont(font);
