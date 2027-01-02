import { inflateSync } from 'node:zlib';

// next/og는 글꼴에 없는 글자를 만나면 Google Fonts·jsDelivr에서 받아 온다. 그리기 전에 그런 글자를 빼려고
// 글꼴 파일의 글자표(cmap)를 직접 읽는다. 형식: W3C WOFF 1.0 §4, OpenType cmap 형식 4·12.
const WOFF_SIGNATURE = 0x774f4646;
const WOFF_HEADER_SIZE = 44;
const WOFF_TABLE_ENTRY_SIZE = 20;
const CMAP_HEADER_SIZE = 4;
const CMAP_RECORD_SIZE = 8;
const SEGMENT_FORMAT = 4;
const GROUP_FORMAT = 12;
const SEGMENT_HEADER_SIZE = 14;
const GROUP_HEADER_SIZE = 16;
const GROUP_SIZE = 12;
/** 형식 4의 마지막 구간을 알리는 값. 글자가 아니다. */
const LAST_SEGMENT_CODE = 0xffff;

function readCmapTable(font: Buffer): Buffer {
  if (font.readUInt32BE(0) !== WOFF_SIGNATURE) throw new Error('WOFF 글꼴이 아니다');

  const tableCount = font.readUInt16BE(12);
  for (let index = 0; index < tableCount; index += 1) {
    const entry = WOFF_HEADER_SIZE + index * WOFF_TABLE_ENTRY_SIZE;
    if (font.toString('latin1', entry, entry + 4) !== 'cmap') continue;
    const offset = font.readUInt32BE(entry + 4);
    const storedLength = font.readUInt32BE(entry + 8);
    const originalLength = font.readUInt32BE(entry + 12);
    const stored = font.subarray(offset, offset + storedLength);
    return storedLength < originalLength ? inflateSync(stored) : stored;
  }
  throw new Error('글꼴에 cmap 표가 없다');
}

/** 형식 4: 끝·시작 코드 배열이 따로 있다. 구간 안에서 글리프가 0인 글자는 없는 글자다. */
function addSegments(table: Buffer, codePoints: Set<number>) {
  const arraySize = table.readUInt16BE(6);
  const startCodes = SEGMENT_HEADER_SIZE + arraySize + 2;
  const deltas = startCodes + arraySize;
  const rangeOffsets = deltas + arraySize;

  for (let position = 0; position < arraySize; position += 2) {
    const last = table.readUInt16BE(SEGMENT_HEADER_SIZE + position);
    const first = table.readUInt16BE(startCodes + position);
    const delta = table.readUInt16BE(deltas + position);
    const rangeOffset = table.readUInt16BE(rangeOffsets + position);
    for (let code = first; code <= last && code !== LAST_SEGMENT_CODE; code += 1) {
      const glyph =
        rangeOffset === 0
          ? (code + delta) & 0xffff
          : table.readUInt16BE(rangeOffsets + position + rangeOffset + (code - first) * 2);
      if (glyph !== 0) codePoints.add(code);
    }
  }
}

/** 형식 12: (시작, 끝, 첫 글리프) 묶음. */
function addGroups(table: Buffer, codePoints: Set<number>) {
  const groupCount = table.readUInt32BE(12);
  for (let index = 0; index < groupCount; index += 1) {
    const group = GROUP_HEADER_SIZE + index * GROUP_SIZE;
    const last = table.readUInt32BE(group + 4);
    for (let code = table.readUInt32BE(group); code <= last; code += 1) codePoints.add(code);
  }
}

/** WOFF 글꼴이 그릴 수 있는 글자(코드 포인트) 전부. */
export function readWoffCodePoints(font: Buffer): Set<number> {
  const cmap = readCmapTable(font);
  const codePoints = new Set<number>();
  const recordCount = cmap.readUInt16BE(2);
  for (let index = 0; index < recordCount; index += 1) {
    const offset = cmap.readUInt32BE(CMAP_HEADER_SIZE + index * CMAP_RECORD_SIZE + 4);
    const table = cmap.subarray(offset);
    const format = table.readUInt16BE(0);
    if (format === SEGMENT_FORMAT) addSegments(table, codePoints);
    if (format === GROUP_FORMAT) addGroups(table, codePoints);
  }
  return codePoints;
}

/** 그릴 수 없는 글자를 빼고 공백을 정리한다. 자모로 나뉜 한글(macOS 파일 이름 등)은 먼저 합친다. */
export function keepDrawableText(text: string, codePoints: ReadonlySet<number>): string {
  const characters = [...text.normalize('NFC').replace(/\s+/g, ' ')];
  return characters
    .filter((character) => codePoints.has(character.codePointAt(0)!))
    .join('')
    .replace(/ +/g, ' ')
    .trim();
}
