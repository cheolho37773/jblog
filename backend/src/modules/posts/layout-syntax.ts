import { isCodeBlock, parseMarkdown } from './markdown-parser';

// 이미지 배치·갤러리 확장 문법(M3-11b 규약 1·6)에서 요약·읽기 시간이 글자로 세지 않을 부분을 가려낸다.

// 배치 표시 `{키=값 …}`: 키는 [a-z]+, 값은 공백·중괄호가 아닌 글자, 쌍은 공백으로 나눈다.
const MARKER_BODY = String.raw`\{[a-z]+=[^\s{}]+(?: +[a-z]+=[^\s{}]+)*\}`;
const MARKER_AT_START = new RegExp(`^${MARKER_BODY}`);
const MARKER_AFTER_IMAGE = new RegExp(String.raw`(!\[[^\]\n]*\]\([^)\n]*\))${MARKER_BODY}`, 'g');

// 한 줄 전체가 `:::gallery` 또는 `:::`인 줄. 갤러리가 성립하는지는 따지지 않는다.
const GALLERY_FENCE_LINE = /^\s*:::(?:gallery)?\s*$/;

/** 이미지 바로 뒤 글자(text 토큰)가 배치 표시로 시작하면 그 표시를 뗀 글자를 돌려준다. */
export function stripLeadingLayoutMarker(textAfterImage: string): string {
  return textAfterImage.replace(MARKER_AT_START, '');
}

/** 원문에서 `![..](..)` 바로 뒤의 배치 표시를 지운다. */
export function stripLayoutMarkers(text: string): string {
  return text.replace(MARKER_AFTER_IMAGE, '$1');
}

/** 코드 블록 밖의 `:::gallery`·`:::` 줄을 빈 줄로 바꾼다. 코드 블록 안은 코드 규칙을 따르므로 건드리지 않는다. */
export function blankGalleryFenceLines(contentMd: string): string {
  const lines = contentMd.split('\n');
  const codeLines = new Set<number>();
  for (const token of parseMarkdown(contentMd)) {
    if (!isCodeBlock(token) || token.map === null) continue;
    for (let line = token.map[0]; line < token.map[1]; line += 1) codeLines.add(line);
  }
  return lines
    .map((line, index) => (!codeLines.has(index) && GALLERY_FENCE_LINE.test(line) ? '' : line))
    .join('\n');
}
