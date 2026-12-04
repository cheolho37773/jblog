import MarkdownIt from 'markdown-it';

type InlineRule = Parameters<InstanceType<typeof MarkdownIt>['inline']['ruler']['push']>[1];

// 코드 블록 판정(요약·읽는 시간)은 정규식 대신 CommonMark 파서에 맡긴다(Issue #60).
// 들여쓴 펜스, 긴 펜스 안의 짧은 펜스, ~~~, 닫히지 않은 펜스를 규격대로 처리한다.
// html 옵션을 켜지 않으므로 원문의 HTML은 해석되지 않고, 이 파서는 HTML을 만들지도 않는다(토큰만 쓴다).
const markdown = new MarkdownIt('commonmark').enable('strikethrough');

export type MarkdownToken = MarkdownIt.Token;

export function parseMarkdown(contentMd: string): MarkdownToken[] {
  return markdown.parse(contentMd, {});
}

// 이스케이프(`\{`, `\:`)를 text_special 토큰으로 남겨야 "이스케이프 없는 글자"를 구분할 수 있다(M3-11b).
// 기본 파서는 text_join 코어 규칙이 이를 일반 text로 합쳐 버리므로, 이 용도의 인스턴스에서만 그 규칙을 끈다.
const markdownKeepingEscapes = new MarkdownIt('commonmark').enable('strikethrough');
markdownKeepingEscapes.core.ruler.disable('text_join');

// 백슬래시 바로 뒤 줄바꿈(`\` + 줄바꿈)이 만드는 강제 줄바꿈에 markup `\`를 달아, 공백 두 칸 줄바꿈과 구분한다.
// markdown-it의 escape 규칙이 이 경우를 처리하는 방식(hardbreak 추가, 다음 줄 앞 공백·탭 건너뜀)을 그대로 옮기고 표시만 더했다.
export const BACKSLASH_BREAK_MARKUP = '\\';
const backslashBreak: InlineRule = (state, silent) => {
  const backslashPos = state.pos;
  if (state.src[backslashPos] !== '\\' || state.src[backslashPos + 1] !== '\n') return false;
  if (backslashPos + 1 >= state.posMax) return false;
  if (!silent) state.push('hardbreak', 'br', 0).markup = BACKSLASH_BREAK_MARKUP;
  let next = backslashPos + 2;
  while (next < state.posMax && (state.src[next] === ' ' || state.src[next] === '\t')) next += 1;
  state.pos = next;
  return true;
};
markdownKeepingEscapes.inline.ruler.before('escape', 'backslash_break', backslashBreak);

export function parseMarkdownKeepingEscapes(contentMd: string): MarkdownToken[] {
  return markdownKeepingEscapes.parse(contentMd, {});
}

// 코드로 취급하는 블록 토큰: 펜스(``` ~~~)와 4칸 들여쓴 코드
export function isCodeBlock(token: MarkdownToken): boolean {
  return token.type === 'fence' || token.type === 'code_block';
}

// 본문에서 파서가 해석한 이미지(src)·링크(href) 목적지와 참조 정의([x]: url)의 목적지.
// 문자 참조(&#46; 등)와 꺾쇠 표기는 파서가 풀어 준 값이다. 정의만 있고 쓰이지 않는 항목도 포함한다.
export function extractDestinations(contentMd: string): string[] {
  const env: MarkdownIt.Env = {};
  const destinations = new Set<string>();
  const collect = (tokens: MarkdownToken[]): void => {
    for (const token of tokens) {
      const url = token.type === 'image' ? token.attrGet('src') : token.attrGet('href');
      if (typeof url === 'string') destinations.add(url);
      if (token.children !== null) collect(token.children);
    }
  };
  collect(markdown.parse(contentMd, env));
  for (const reference of Object.values(env.references ?? {}) as Array<{ href: string }>)
    destinations.add(reference.href);
  return [...destinations];
}
