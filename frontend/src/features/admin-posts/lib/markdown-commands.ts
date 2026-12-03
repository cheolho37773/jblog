// 툴바·단축키의 Markdown 텍스트 변환 (지시서 M3-11 규약 11). 순수 함수다: 문서 전체와 선택 범위를 받아
// 바뀐 문서 전체와 새 선택 범위를 돌려준다. 에디터(CodeMirror)는 결과를 한 트랜잭션으로 넣는다(판정 2).

export type MarkdownCommand =
  'h2' | 'h3' | 'bold' | 'italic' | 'link' | 'code' | 'quote' | 'image' | 'table';

export interface EditState {
  text: string;
  from: number;
  to: number;
}

// 빈 선택일 때 틀 안에 넣는 자리표시 글자. 선택된 채로 두어 바로 덮어쓸 수 있게 한다.
const PLACEHOLDER = {
  bold: '굵은 글자',
  italic: '기울인 글자',
  code: '코드',
  linkText: '링크 글자',
  linkUrl: '주소',
  imageAlt: '설명',
  imageUrl: '주소',
  tableHeader: '제목',
  tableCell: '내용',
} as const;

const TABLE_TEMPLATE = [
  `| ${PLACEHOLDER.tableHeader} | ${PLACEHOLDER.tableHeader} |`,
  '| --- | --- |',
  `| ${PLACEHOLDER.tableCell} | ${PLACEHOLDER.tableCell} |`,
].join('\n');

const HEADING_PREFIX = /^#{1,6} /;
const CODE_FENCE = '```';

/** 선택을 [from, to)로 정렬해 문서 안에 둔다(거꾸로 된 선택·범위 밖 값 방지). */
function normalized({ text, from, to }: EditState): EditState {
  const clamp = (value: number) => Math.min(Math.max(value, 0), text.length);
  const start = clamp(Math.min(from, to));
  const end = clamp(Math.max(from, to));
  return { text, from: start, to: end };
}

interface Wrapper {
  before: string;
  after: string;
  placeholder: string;
}

/** 선택 영역을 before·after로 감싼다. 빈 선택이면 자리표시 글자를 넣고 그것을 선택한다. */
function wrapSelection(state: EditState, { before, after, placeholder }: Wrapper): EditState {
  const { text, from, to } = state;
  const inner = from === to ? placeholder : text.slice(from, to);
  const start = from + before.length;
  return {
    text: `${text.slice(0, from)}${before}${inner}${after}${text.slice(to)}`,
    from: start,
    to: start + inner.length,
  };
}

function wrapCode(state: EditState): EditState {
  const selected = state.text.slice(state.from, state.to);
  // 여러 줄은 코드 블록(펜스)으로, 한 줄은 인라인 코드로 감싼다.
  if (selected.includes('\n')) {
    const fence = { before: `${CODE_FENCE}\n`, after: `\n${CODE_FENCE}` };
    return wrapSelection(state, { ...fence, placeholder: PLACEHOLDER.code });
  }
  return wrapSelection(state, { before: '`', after: '`', placeholder: PLACEHOLDER.code });
}

/** [글자](주소): 선택한 글자를 링크 글자로 쓰고 주소 자리를 선택한다. 빈 선택이면 링크 글자 자리를 선택한다. */
function insertLink(state: EditState): EditState {
  const { text, from, to } = state;
  const label = from === to ? PLACEHOLDER.linkText : text.slice(from, to);
  const inserted = `[${label}](${PLACEHOLDER.linkUrl})`;
  const labelStart = from + 1;
  const urlStart = labelStart + label.length + 2;
  const selection =
    from === to
      ? { from: labelStart, to: labelStart + label.length }
      : { from: urlStart, to: urlStart + PLACEHOLDER.linkUrl.length };
  return { text: `${text.slice(0, from)}${inserted}${text.slice(to)}`, ...selection };
}

/** ![설명](주소): 선택한 글자는 설명으로 쓰고 주소 자리를, 빈 선택이면 설명 자리를 선택한다. */
function insertImage(state: EditState): EditState {
  const { text, from, to } = state;
  const alt = from === to ? PLACEHOLDER.imageAlt : text.slice(from, to);
  const inserted = `![${alt}](${PLACEHOLDER.imageUrl})`;
  const altStart = from + 2;
  const urlStart = altStart + alt.length + 2;
  const selection =
    from === to
      ? { from: altStart, to: altStart + alt.length }
      : { from: urlStart, to: urlStart + PLACEHOLDER.imageUrl.length };
  return { text: `${text.slice(0, from)}${inserted}${text.slice(to)}`, ...selection };
}

const lineStartOf = (text: string, position: number) => text.lastIndexOf('\n', position - 1) + 1;

function lineEndOf(text: string, position: number): number {
  const end = text.indexOf('\n', position);
  return end < 0 ? text.length : end;
}

/**
 * 선택이 걸친 줄마다 접두어를 붙인다. 제목(h2·h3)은 이미 있는 제목 표시(#…)를 바꾼다.
 * 선택 범위는 같은 글자를 가리키도록 옮긴다(접두어 안에 있던 위치는 접두어 바로 뒤로).
 */
function prefixLines(state: EditState, prefix: string, replaces?: RegExp): EditState {
  const { text, from, to } = state;
  const blockStart = lineStartOf(text, from);
  const blockEnd = lineEndOf(text, to);
  const lines = text.slice(blockStart, blockEnd).split('\n');

  let oldLineStart = blockStart;
  let shift = 0;
  let newFrom = from;
  let newTo = to;
  const mapped = lines.map((line) => {
    const oldPrefixLength = replaces?.exec(line)?.[0].length ?? 0;
    const nextLine = `${prefix}${line.slice(oldPrefixLength)}`;
    const delta = prefix.length - oldPrefixLength;
    const move = (position: number) => {
      if (position < oldLineStart) return position;
      const insidePrefix = position < oldLineStart + oldPrefixLength;
      return insidePrefix ? oldLineStart + shift + prefix.length : position + shift + delta;
    };
    if (from >= oldLineStart) newFrom = move(from);
    if (to >= oldLineStart) newTo = move(to);
    oldLineStart += line.length + 1;
    shift += delta;
    return nextLine;
  });

  return {
    text: `${text.slice(0, blockStart)}${mapped.join('\n')}${text.slice(blockEnd)}`,
    from: newFrom,
    to: newTo,
  };
}

/** GFM 표는 문단에 붙으면 표로 읽히지 않으므로 빈 줄로 띄워 줄 시작에 넣는다. 첫 머리글 칸을 선택한다. */
function insertTable(state: EditState): EditState {
  const { text, to } = state;
  const lineStart = lineStartOf(text, to);
  const lineEnd = lineEndOf(text, to);
  const lineIsBlank = text.slice(lineStart, lineEnd).trim() === '';
  const insertAt = lineIsBlank ? lineStart : lineEnd;
  const before = text.slice(0, insertAt);
  const after = text.slice(insertAt);

  let leading = '\n\n';
  if (before === '' || before.endsWith('\n\n')) leading = '';
  else if (before.endsWith('\n')) leading = '\n';
  let trailing = '';
  if (after.startsWith('\n')) trailing = '\n';
  else if (after !== '') trailing = '\n\n';

  const headerStart = insertAt + leading.length + 2;
  return {
    text: `${before}${leading}${TABLE_TEMPLATE}${trailing}${after}`,
    from: headerStart,
    to: headerStart + PLACEHOLDER.tableHeader.length,
  };
}

export function applyMarkdownCommand(command: MarkdownCommand, input: EditState): EditState {
  const state = normalized(input);
  switch (command) {
    case 'h2':
      return prefixLines(state, '## ', HEADING_PREFIX);
    case 'h3':
      return prefixLines(state, '### ', HEADING_PREFIX);
    case 'quote':
      return prefixLines(state, '> ');
    case 'bold':
      return wrapSelection(state, { before: '**', after: '**', placeholder: PLACEHOLDER.bold });
    case 'italic':
      return wrapSelection(state, { before: '*', after: '*', placeholder: PLACEHOLDER.italic });
    case 'code':
      return wrapCode(state);
    case 'link':
      return insertLink(state);
    case 'image':
      return insertImage(state);
    case 'table':
      return insertTable(state);
  }
}
