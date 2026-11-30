import MarkdownIt from 'markdown-it';

// 코드 블록 판정(요약·읽는 시간)은 정규식 대신 CommonMark 파서에 맡긴다(Issue #60).
// 들여쓴 펜스, 긴 펜스 안의 짧은 펜스, ~~~, 닫히지 않은 펜스를 규격대로 처리한다.
// html 옵션을 켜지 않으므로 원문의 HTML은 해석되지 않고, 이 파서는 HTML을 만들지도 않는다(토큰만 쓴다).
const markdown = new MarkdownIt('commonmark').enable('strikethrough');

export type MarkdownToken = MarkdownIt.Token;

export function parseMarkdown(contentMd: string): MarkdownToken[] {
  return markdown.parse(contentMd, {});
}

// 코드로 취급하는 블록 토큰: 펜스(``` ~~~)와 4칸 들여쓴 코드
export function isCodeBlock(token: MarkdownToken): boolean {
  return token.type === 'fence' || token.type === 'code_block';
}
