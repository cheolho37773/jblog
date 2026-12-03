import type { MarkdownToken } from './markdown-parser';

// 이미지 배치·갤러리 확장 문법(M3-11b 규약 1·6·9)에서 요약·읽기 시간이 글자로 세지 않을 부분을 가려낸다.
// 원문은 고치지 않고 파서가 만든 인라인 토큰만 보므로 문단·코드 구조는 파서가 처리한 그대로다.
// 이스케이프한 글자는 text_special 토큰이라 일반 text 토큰만 "이스케이프 없는 글자"로 취급된다
// (이 토큰을 얻으려면 `parseMarkdownKeepingEscapes`로 파싱해야 한다).

// 배치 표시 `{키=값 …}`: 키는 [a-z]+, 값은 공백·중괄호가 아닌 글자, 쌍은 공백·탭으로 나눈다.
const MARKER_AT_START = /^\{[a-z]+=[^\s{}]+(?:[ \t]+[a-z]+=[^\s{}]+)*\}/;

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

// 이미지 토큰 바로 뒤 일반 글자 토큰들이 배치 표시로 시작하면 그 표시를 뗀다.
function stripMarkersAfterImages(tokens: MarkdownToken[]): StrippedInline {
  const kept: KeptToken[] = [];
  let removedText = '';
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] as MarkdownToken;
    kept.push({ token, content: token.content });
    if (token.type !== 'image') continue;
    let runEnd = index + 1;
    while (tokens[runEnd]?.type === 'text') runEnd += 1;
    const run = tokens.slice(index + 1, runEnd);
    const marker = MARKER_AT_START.exec(run.map((textToken) => textToken.content).join(''))?.[0];
    if (marker === undefined) continue;
    removedText += marker;
    // 글자 토큰 묶음을 하나로 합쳐 표시 뒤 글자만 남긴다.
    const rest = run
      .map((textToken) => textToken.content)
      .join('')
      .slice(marker.length);
    run.forEach((textToken, offset) =>
      kept.push({ token: textToken, content: offset === 0 ? rest : '' }),
    );
    index = runEnd - 1;
  }
  return { kept, removedText };
}

/** 한 인라인 토큰의 자식에서 갤러리 표시 줄과 이미지 뒤 배치 표시를 뺀다. */
export function stripLayoutSyntax(children: MarkdownToken[]): StrippedInline {
  const lines = splitLines(children);
  const keptLines = lines.filter((line) => !isGalleryFenceLine(line));
  let removedText = lines
    .filter(isGalleryFenceLine)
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
