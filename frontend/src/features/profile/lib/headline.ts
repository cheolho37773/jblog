export type HeadlinePart = { text: string; isEmphasis: boolean };

// 한 글자 이상을 요구해 빈 강조(`****`)는 강조가 아니라 적은 그대로 남긴다. 별표를 넘지 않아 줄·짝이 섞이지 않는다.
const EMPHASIS_PATTERN = /\*\*([^*]+)\*\*/g;
const LINE_BREAK = /\r?\n/;

function parseLine(line: string): HeadlinePart[] {
  const parts: HeadlinePart[] = [];
  let cursor = 0;
  for (const match of line.matchAll(EMPHASIS_PATTERN)) {
    if (match.index > cursor)
      parts.push({ text: line.slice(cursor, match.index), isEmphasis: false });
    parts.push({ text: match[1]!, isEmphasis: true });
    cursor = match.index + match[0].length;
  }
  if (cursor < line.length) parts.push({ text: line.slice(cursor), isEmphasis: false });
  return parts;
}

/**
 * 프로필 헤드라인 해석. 줄바꿈마다 줄을 나누고 빈 줄은 버린다.
 * `**글자**`만 강조이고, 짝 없는 `**`·빈 `****`·HTML은 적은 그대로 글자다(HTML을 해석하지 않으므로 안전하다).
 */
export function parseHeadline(headline: string): HeadlinePart[][] {
  return headline
    .split(LINE_BREAK)
    .filter((line) => line.length > 0)
    .map(parseLine);
}
