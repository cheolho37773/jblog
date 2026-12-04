import type { MarkdownToken } from './markdown-parser';

// 이미지 배치·갤러리 확장 문법(M3-11b 규약 1·6·9)에서 요약·읽기 시간이 글자로 세지 않을 부분을 가려낸다.
// 원문은 고치지 않고 파서가 만든 인라인 토큰만 보므로 문단·코드 구조는 파서가 처리한 그대로다.
// 이스케이프한 글자는 text_special 토큰이라 일반 text 토큰만 "이스케이프 없는 글자"로 취급된다
// (이 토큰을 얻으려면 `parseMarkdownKeepingEscapes`로 파싱해야 한다).

// 배치 표시 `{키=값 …}`: 키는 [a-z]+, 값은 [A-Za-z0-9%.-]+, 쌍은 공백·탭으로 나눈다.
// 값에 다른 글자(이스케이프·서식 기호·문자 참조 등)가 하나라도 있으면 표시가 아니라 글자다(M3-11b r3 판정 1).
// 값의 허용 여부(width·align 목록)와 중복 키는 백엔드가 보지 않는다.
const MARKER_AT_START = /^\{[a-z]+=[A-Za-z0-9%.-]+(?:[ \t]+[a-z]+=[A-Za-z0-9%.-]+)*\}/;

// 한 줄 전체가 `:::gallery` 또는 `:::`인 줄. 갤러리가 성립하는지는 따지지 않는다.
const GALLERY_FENCE_LINE = /^\s*:::(?:gallery)?\s*$/;

/** 표시를 뺀 뒤에도 남는 토큰과 그 글자. 글자는 원래 `token.content`에서 표시를 뺀 값이다. */
export interface KeptToken {
  token: MarkdownToken;
  content: string;
}

export interface StrippedInline {
  kept: KeptToken[];
  /** 뺀 표시 글자(배치 표시, 갤러리 표시 줄). 읽기 시간이 원문 글자 수에서 뺀다. */
  removedText: string;
}

const isBreak = (token: MarkdownToken): boolean =>
  token.type === 'softbreak' || token.type === 'hardbreak';

interface InlineLine {
  tokens: MarkdownToken[];
  breakAfter: MarkdownToken | null;
}

// 인라인 토큰을 softbreak·hardbreak 기준 줄로 나눈다.
function splitLines(children: MarkdownToken[]): InlineLine[] {
  const lines: InlineLine[] = [{ tokens: [], breakAfter: null }];
  for (const child of children) {
    const current = lines[lines.length - 1] as InlineLine;
    if (!isBreak(child)) current.tokens.push(child);
    else {
      current.breakAfter = child;
      lines.push({ tokens: [], breakAfter: null });
    }
  }
  return lines;
}

// 이스케이프·코드·이미지 같은 토큰이 없고 일반 글자만으로 `:::gallery`·`:::`인 줄.
function isGalleryFenceLine(line: InlineLine): boolean {
  if (line.tokens.length === 0 || !line.tokens.every((token) => token.type === 'text'))
    return false;
  return GALLERY_FENCE_LINE.test(line.tokens.map((token) => token.content).join(''));
}

// `start`에서 시작하는 백틱 묶음의 길이.
function backtickRunLength(text: string, start: number): number {
  let end = start;
  while (text[end] === '`') end += 1;
  return end - start;
}

// `start`의 백틱 묶음이 여는 인라인 코드가 끝나는 다음 위치. 같은 길이의 묶음으로 닫혀야 하며,
// 닫히지 않으면 그 묶음은 그냥 글자이므로 묶음 끝을 돌려준다.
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

// 인라인 원문을 줄로 나눈다. 인라인 코드 안의 줄바꿈은 파서도 줄바꿈 토큰으로 내지 않으므로 경계로 치지 않는다.
// 그래서 결과의 i번째 줄은 토큰의 i번째 줄(splitLines)과 1:1로 대응한다.
function splitSourceLines(inlineSource: string): string[] {
  const lines: string[] = [];
  let lineStart = 0;
  let index = 0;
  while (index < inlineSource.length) {
    const char = inlineSource[index];
    if (char === '\\' && inlineSource[index + 1] !== '\n') index += 2;
    else if (char === '`') index = skipInlineCode(inlineSource, index);
    else if (char === '\n') {
      lines.push(inlineSource.slice(lineStart, index));
      lineStart = index + 1;
      index += 1;
    } else index += 1;
  }
  lines.push(inlineSource.slice(lineStart));
  return lines;
}

// 줄 끝의 백슬래시가 홀수 개이면 마지막 하나가 줄바꿈을 만든다(짝수 개면 서로 이스케이프한 글자).
function endsWithBackslashBreak(sourceLine: string): boolean {
  const trailing = sourceLine.length - sourceLine.replace(/\\+$/, '').length;
  return trailing % 2 === 1;
}

// 토큰만으로는 백슬래시 줄바꿈과 공백 두 칸 줄바꿈이 둘 다 hardbreak라 구분되지 않아 인라인 원문의 같은 줄을 본다.
// 줄 뒤 줄바꿈이 백슬래시로 만든 강제 줄바꿈이면 그 줄은 표시 줄이 아니라 일반 글자다(M3-11b r5 판정 1).
function findGalleryFenceLines(lines: InlineLine[], inlineSource: string): Set<InlineLine> {
  const sourceLines = splitSourceLines(inlineSource);
  const fenceLines = new Set<InlineLine>();
  lines.forEach((line, index) => {
    if (!isGalleryFenceLine(line)) return;
    const isBackslashBreak =
      line.breakAfter?.type === 'hardbreak' && endsWithBackslashBreak(sourceLines[index] ?? '');
    if (!isBackslashBreak) fenceLines.add(line);
  });
  return fenceLines;
}

// 이미지 토큰 바로 다음 일반 글자 토큰 하나 안에서 배치 표시가 완결되면 그 표시를 뗀다.
// 이스케이프(text_special)나 다른 토큰이 끼면 한 토큰 안에서 완결되지 않으므로 표시가 아니다.
function stripMarkersAfterImages(tokens: MarkdownToken[]): StrippedInline {
  const kept: KeptToken[] = [];
  let removedText = '';
  tokens.forEach((token, index) => {
    const marker =
      token.type === 'text' && tokens[index - 1]?.type === 'image'
        ? MARKER_AT_START.exec(token.content)?.[0]
        : undefined;
    if (marker === undefined) {
      kept.push({ token, content: token.content });
      return;
    }
    removedText += marker;
    kept.push({ token, content: token.content.slice(marker.length) });
  });
  return { kept, removedText };
}

/** 한 인라인 토큰의 자식에서 갤러리 표시 줄과 이미지 뒤 배치 표시를 뺀다. */
export function stripLayoutSyntax(inline: MarkdownToken): StrippedInline {
  const lines = splitLines(inline.children ?? []);
  const fenceLines = findGalleryFenceLines(lines, inline.content);
  const keptLines = lines.filter((line) => !fenceLines.has(line));
  let removedText = lines
    .filter((line) => fenceLines.has(line))
    .map((line) => line.tokens.map((token) => token.content).join(''))
    .join('');
  const kept: KeptToken[] = [];
  keptLines.forEach((line, index) => {
    const stripped = stripMarkersAfterImages(line.tokens);
    kept.push(...stripped.kept);
    removedText += stripped.removedText;
    const hasNext = index < keptLines.length - 1;
    if (hasNext && line.breakAfter !== null) kept.push({ token: line.breakAfter, content: '' });
  });
  return { kept, removedText };
}
