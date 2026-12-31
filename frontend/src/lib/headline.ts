export type HeadlinePart = { text: string; isEmphasis: boolean };

// 왼쪽부터 읽으며 강조(`**글자**`)를 먼저 찾고, 안 맞는 자리의 빈 `****`는 통째로 건너뛴다(글자로 남는다).
// 빈 `****`를 따로 소비하지 않으면 뒤쪽 `**` 두 개가 다음 강조의 여는 표시와 엮여 강조 범위가 어긋난다.
// 강조 글자는 별표를 넘지 않아 줄·짝이 섞이지 않는다.
const EMPHASIS_PATTERN = /\*\*([^*]+)\*\*|\*\*\*\*/g;
const LINE_BREAK = /\r?\n/;

function parseLine(line: string): HeadlinePart[] {
  const parts: HeadlinePart[] = [];
  let cursor = 0;
  for (const match of line.matchAll(EMPHASIS_PATTERN)) {
    const emphasis = match[1];
    // 빈 `****`는 강조가 아니다: 커서를 두면 앞뒤 일반 글자와 한 조각으로 이어진다
    if (emphasis === undefined) continue;
    if (match.index > cursor)
      parts.push({ text: line.slice(cursor, match.index), isEmphasis: false });
    parts.push({ text: emphasis, isEmphasis: true });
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
