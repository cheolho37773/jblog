import { stripLayoutSyntax } from '../posts/layout-syntax';
import { isCodeBlock, parseMarkdownKeepingEscapes } from '../posts/markdown-parser';

// 분당 읽는 글자 수. 공백을 뺀 글자로 센다 (M3-05 규약 8-①).
const CHARS_PER_MINUTE = 500;
const MIN_READING_MINUTES = 1;

const countNonWhitespace = (text: string): number => text.replace(/\s/g, '').length;

// 코드 블록이 차지하는 줄을 빼고 남은 원문에서 공백 아닌 글자를 세고,
// 배치 표시·갤러리 표시 줄(M3-11b 규약 9)의 글자는 같은 토큰 판정으로 찾아 뺀다. 원문은 고치지 않는다.
function countReadableChars(contentMd: string): number {
  const lines = contentMd.split('\n');
  let layoutChars = 0;
  for (const token of parseMarkdownKeepingEscapes(contentMd)) {
    if (isCodeBlock(token) && token.map !== null) {
      const [startLine, endLine] = token.map;
      lines.fill('', startLine, endLine);
    } else if (token.type === 'inline') {
      layoutChars += countNonWhitespace(stripLayoutSyntax(token.children ?? []).removedText);
    }
  }
  return countNonWhitespace(lines.join('\n')) - layoutChars;
}

export function computeReadingMinutes(contentMd: string): number {
  return Math.max(MIN_READING_MINUTES, Math.ceil(countReadableChars(contentMd) / CHARS_PER_MINUTE));
}
