import { stripLayoutSyntax } from './layout-syntax';
import { isCodeBlock, type MarkdownToken, parseMarkdownKeepingEscapes } from './markdown-parser';

// 저장된 excerpt가 없을 때 본문에서 만드는 요약 (백엔드 §3.2: 본문 앞 160자).
export const AUTO_EXCERPT_LENGTH = 160;

// 인용 첫 줄의 콜아웃 표시([!NOTE] 등)는 요약에 쓸모가 없다.
const CALLOUT_MARKER = /^\[![A-Z]+\]\s*/;

// 요약에 글자를 보태는 블록 안 토큰. 이미지·HTML은 글자가 아니라 건너뛴다.
// 이미지 뒤 배치 표시와 갤러리 표시 줄은 글자로 세지 않는다(M3-11b 규약 9).
function inlineText(inline: MarkdownToken, insideQuote: boolean): string {
  const parts = stripLayoutSyntax(inline.children ?? []).kept.map(({ token, content }) => {
    if (token.type === 'text' || token.type === 'text_special' || token.type === 'code_inline')
      return content;
    if (token.type === 'softbreak' || token.type === 'hardbreak') return ' ';
    return '';
  });
  const text = parts.join('');
  return insideQuote ? text.replace(CALLOUT_MARKER, '') : text;
}

// 코드 블록은 인라인 토큰이 아니라 별도 블록 토큰이라 inline만 모으면 자연히 빠진다.
function collectPlainText(tokens: MarkdownToken[]): string {
  const pieces: string[] = [];
  let quoteDepth = 0;
  for (const token of tokens) {
    if (token.type === 'blockquote_open') quoteDepth += 1;
    else if (token.type === 'blockquote_close') quoteDepth -= 1;
    else if (token.type === 'inline') pieces.push(inlineText(token, quoteDepth > 0));
    else if (isCodeBlock(token)) pieces.push(' ');
  }
  return pieces.join(' ');
}

export function buildAutoExcerpt(contentMd: string): string {
  const plain = collectPlainText(parseMarkdownKeepingEscapes(contentMd));
  return plain.replace(/\s+/g, ' ').trim().slice(0, AUTO_EXCERPT_LENGTH);
}
