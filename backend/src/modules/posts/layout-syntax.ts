import { isCodeBlock, parseMarkdown } from './markdown-parser';

// 이미지 배치·갤러리 확장 문법(M3-11b 규약 1·6)에서 요약·읽기 시간이 글자로 세지 않을 부분을 가려낸다.

// 배치 표시 `{키=값 …}`: 키는 [a-z]+, 값은 공백·중괄호가 아닌 글자, 쌍은 공백·탭으로 나눈다.
const MARKER_BODY = String.raw`\{[a-z]+=[^\s{}]+(?:[ \t]+[a-z]+=[^\s{}]+)*\}`;
const MARKER_AT_POSITION = new RegExp(MARKER_BODY, 'y');

const IMAGE_START = '![';
const TITLE_CLOSERS: Record<string, string> = { '"': '"', "'": "'", '(': ')' };

// `start` 위치의 글자가 `\`로 이스케이프되었는지(앞의 백슬래시가 홀수 개인지) 본다.
function isEscaped(text: string, start: number): boolean {
  let backslashes = 0;
  while (start - backslashes - 1 >= 0 && text[start - backslashes - 1] === '\\') backslashes += 1;
  return backslashes % 2 === 1;
}

interface Delimiters {
  opener: string | null;
  closer: string;
}

// `from`부터 이스케이프 없는 `closer`를 찾아 그 위치를 돌려준다. `opener`(없으면 null)가 또 나오면 중첩으로 센다. 없으면 -1.
function findClosing(text: string, from: number, { opener, closer }: Delimiters): number {
  let depth = 0;
  for (let index = from; index < text.length; index += 1) {
    if (text[index] === '\\') index += 1;
    else if (text[index] === opener) depth += 1;
    else if (text[index] === closer) {
      if (depth === 0) return index;
      depth -= 1;
    }
  }
  return -1;
}

const isSpace = (char: string | undefined): boolean => char === ' ' || char === '\t';

function skipSpaces(text: string, from: number): number {
  let index = from;
  while (isSpace(text[index])) index += 1;
  return index;
}

// 주소 끝 다음 위치. `<…>` 주소 또는 균형 잡힌 괄호를 가진 공백 없는 주소. 실패하면 -1.
function skipDestination(text: string, from: number): number {
  if (text[from] === '<') {
    const close = findClosing(text, from + 1, { opener: null, closer: '>' });
    return close === -1 ? -1 : close + 1;
  }
  let depth = 0;
  let index = from;
  for (; index < text.length; index += 1) {
    const char = text[index];
    if (char === '\\') index += 1;
    else if (char === '(') depth += 1;
    else if (char === ')') {
      if (depth === 0) break;
      depth -= 1;
    } else if (isSpace(char)) break;
  }
  return depth === 0 ? index : -1;
}

// 캡션(`"…"`·`'…'`·`(…)`) 끝 다음 위치. 캡션이 없으면 `from` 그대로, 닫히지 않으면 -1.
function skipTitle(text: string, from: number): number {
  const closer = TITLE_CLOSERS[text[from] ?? ''];
  if (closer === undefined) return from;
  const close = findClosing(text, from + 1, { opener: text[from] === '(' ? '(' : null, closer });
  return close === -1 ? -1 : close + 1;
}

/** `start`의 `![`로 시작하는 이미지가 끝나는 다음 위치(CommonMark 규칙, 한 줄 안). 이미지가 아니면 -1. */
export function findImageEnd(text: string, start: number): number {
  const altClose = findClosing(text, start + IMAGE_START.length, { opener: '[', closer: ']' });
  if (altClose === -1 || text[altClose + 1] !== '(') return -1;
  const destinationStart = skipSpaces(text, altClose + 2);
  const destinationEnd = skipDestination(text, destinationStart);
  if (destinationEnd === -1) return -1;
  const titleStart = skipSpaces(text, destinationEnd);
  const titleEnd = skipTitle(text, titleStart);
  if (titleEnd === -1) return -1;
  const close = skipSpaces(text, titleEnd);
  return text[close] === ')' ? close + 1 : -1;
}

/** 이미지 바로 뒤 원문 글자가 `{`로 시작하는 배치 표시이면 그 길이를, 아니면 0을 돌려준다. `\{`는 표시가 아니다. */
function markerLengthAt(text: string, position: number): number {
  MARKER_AT_POSITION.lastIndex = position;
  return MARKER_AT_POSITION.exec(text)?.[0].length ?? 0;
}

// 한 줄 전체가 `:::gallery` 또는 `:::`인 줄. 갤러리가 성립하는지는 따지지 않는다.
const GALLERY_FENCE_LINE = /^\s*:::(?:gallery)?\s*$/;

// `start`에서 시작하는 백틱 묶음의 길이.
function backtickRunLength(text: string, start: number): number {
  let end = start;
  while (text[end] === '`') end += 1;
  return end - start;
}

// `start`의 백틱 묶음이 여는 인라인 코드가 끝나는 다음 위치. 같은 길이의 묶음으로 닫혀야 하며, 닫히지 않으면 `start` 뒤 묶음 끝을 돌려준다(그냥 글자).
function skipInlineCode(text: string, start: number): number {
  const length = backtickRunLength(text, start);
  let index = start + length;
  while (index < text.length) {
    if (text[index] !== '`') {
      index += 1;
      continue;
    }
    const closeLength = backtickRunLength(text, index);
    if (closeLength === length) return index + length;
    index += closeLength;
  }
  return start + length;
}

/** 원문에서 이미지 바로 뒤의 배치 표시를 지운다. 이미지 끝은 CommonMark 규칙으로 찾고, 인라인 코드 안은 건드리지 않는다. */
export function stripLayoutMarkers(text: string): string {
  let result = '';
  let cursor = 0;
  let index = 0;
  while (index < text.length) {
    if (text[index] === '`' && !isEscaped(text, index)) {
      index = skipInlineCode(text, index);
      continue;
    }
    const imageEnd =
      text.startsWith(IMAGE_START, index) && !isEscaped(text, index)
        ? findImageEnd(text, index)
        : -1;
    if (imageEnd === -1) {
      index += 1;
      continue;
    }
    result += text.slice(cursor, imageEnd);
    cursor = imageEnd + markerLengthAt(text, imageEnd);
    index = cursor;
  }
  return result + text.slice(cursor);
}

function findCodeLines(contentMd: string): Set<number> {
  const codeLines = new Set<number>();
  for (const token of parseMarkdown(contentMd)) {
    if (!isCodeBlock(token) || token.map === null) continue;
    for (let line = token.map[0]; line < token.map[1]; line += 1) codeLines.add(line);
  }
  return codeLines;
}

/** 코드 블록 밖의 `:::gallery`·`:::` 줄을 빈 줄로 바꾼다. 코드 블록 안은 코드 규칙을 따르므로 건드리지 않는다. */
export function blankGalleryFenceLines(contentMd: string): string {
  const codeLines = findCodeLines(contentMd);
  return contentMd
    .split('\n')
    .map((line, index) => (!codeLines.has(index) && GALLERY_FENCE_LINE.test(line) ? '' : line))
    .join('\n');
}

/** 코드 블록 밖 구간에서만 이미지 뒤 배치 표시를 지운다(줄 수는 그대로). 구간 안에서는 여러 줄 이미지도 한꺼번에 본다. */
export function stripLayoutMarkersOutsideCode(contentMd: string): string {
  const codeLines = findCodeLines(contentMd);
  const lines = contentMd.split('\n');
  const output: string[] = [];
  let segment: string[] = [];
  const flushSegment = (): void => {
    if (segment.length > 0) output.push(stripLayoutMarkers(segment.join('\n')));
    segment = [];
  };
  lines.forEach((line, index) => {
    if (!codeLines.has(index)) {
      segment.push(line);
      return;
    }
    flushSegment();
    output.push(line);
  });
  flushSegment();
  return output.join('\n');
}
