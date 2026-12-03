import { blankGalleryFenceLines, stripLayoutMarkers } from '../posts/layout-syntax';
import { isCodeBlock, parseMarkdown } from '../posts/markdown-parser';

// 분당 읽는 글자 수. 공백을 뺀 글자로 센다 (M3-05 규약 8-①).
const CHARS_PER_MINUTE = 500;
const MIN_READING_MINUTES = 1;

// 코드 블록이 차지하는 줄을 빼고 남은 원문에서 공백 아닌 글자를 센다.
function countReadableChars(contentMd: string): number {
  const lines = contentMd.split('\n');
  for (const token of parseMarkdown(contentMd)) {
    if (!isCodeBlock(token) || token.map === null) continue;
    const [startLine, endLine] = token.map;
    lines.fill('', startLine, endLine);
  }
  // 배치 표시·갤러리 표시 줄은 글자가 아니다(M3-11b 규약 9). 코드 줄은 이미 비워서 코드 안 표시는 따로 다루지 않는다.
  const withoutCode = blankGalleryFenceLines(lines.join('\n'));
  return stripLayoutMarkers(withoutCode).replace(/\s/g, '').length;
}

export function computeReadingMinutes(contentMd: string): number {
  return Math.max(MIN_READING_MINUTES, Math.ceil(countReadableChars(contentMd) / CHARS_PER_MINUTE));
}
