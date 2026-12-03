import { blankGalleryFenceLines, stripLayoutMarkersOutsideCode } from './layout-syntax';
import { isCodeBlock, type MarkdownToken, parseMarkdown } from './markdown-parser';

// 저장된 excerpt가 없을 때 본문에서 만드는 요약 (백엔드 §3.2: 본문 앞 160자).
export const AUTO_EXCERPT_LENGTH = 160;

// 인용 첫 줄의 콜아웃 표시([!NOTE] 등)는 요약에 쓸모가 없다.
const CALLOUT_MARKER = /^\[![A-Z]+\]\s*/;

// 요약에 글자를 보태는 블록 안 토큰. 이미지·HTML은 글자가 아니라 건너뛴다.
function inlineText(inline: MarkdownToken, insideQuote: boolean): string {
  const parts = (inline.children ?? []).map((child) => {
    if (child.type === 'text' || child.type === 'code_inline') return child.content;
    if (child.type === 'softbreak' || child.type === 'hardbreak') return ' ';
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

// 배치 표시는 파서가 `\{`를 `{`로 풀기 전, 원문 위치로 판정해야 이스케이프를 구분한다(M3-11b 규약 9, 판정 4).
function withoutLayoutSyntax(contentMd: string): string {
  return stripLayoutMarkersOutsideCode(blankGalleryFenceLines(contentMd));
}

export function buildAutoExcerpt(contentMd: string): string {
  const plain = collectPlainText(parseMarkdown(withoutLayoutSyntax(contentMd)));
  return plain.replace(/\s+/g, ' ').trim().slice(0, AUTO_EXCERPT_LENGTH);
}
