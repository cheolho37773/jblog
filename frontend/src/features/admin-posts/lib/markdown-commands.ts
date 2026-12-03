// 툴바·단축키의 Markdown 텍스트 변환 (지시서 M3-11 규약 11). 순수 함수다: 문서 전체와 선택 범위를 받아
// 바뀐 문서 전체와 새 선택 범위를 돌려준다. 에디터(CodeMirror)는 결과를 한 트랜잭션으로 넣는다(판정 2).

export type MarkdownCommand =
  'h2' | 'h3' | 'bold' | 'italic' | 'link' | 'code' | 'quote' | 'image' | 'table' | 'gallery';

// 이미지 배치 표시 `{width=… align=…}`의 허용 값 (프론트엔드 §5.3 "확장 문법"). 렌더러의 허용 목록과 같다.
export type ImageWidth = '25%' | '33%' | '50%' | '75%' | '100%';
export type ImageAlign = 'left' | 'center' | 'right';
export interface ImageLayout {
  width: ImageWidth;
  align: ImageAlign;
}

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

const GALLERY_OPEN = ':::gallery';
const GALLERY_CLOSE = ':::';
const GALLERY_MIN_IMAGES = 2;
const GALLERY_MAX_IMAGES = 3;
const GALLERY_TEMPLATE = [
  GALLERY_OPEN,
  `![${PLACEHOLDER.imageAlt}](${PLACEHOLDER.imageUrl})`,
  `![${PLACEHOLDER.imageAlt}](${PLACEHOLDER.imageUrl})`,
  GALLERY_CLOSE,
].join('\n');

// 이미지 문법(캡션 안의 `)`는 따옴표 안이면 허용)과 그 바로 뒤 배치 표시. 렌더러 규약 1과 같은 모양이다.
const IMAGE_SOURCE = String.raw`!\[[^\]\n]*\]\((?:[^)"\n]|"[^"\n]*")*\)`;
const MARKER_SOURCE = String.raw`\{[a-z]+=[^\s{}]+(?:[ \t]+[a-z]+=[^\s{}]+)*\}`;
const IMAGE_WITH_MARKER = new RegExp(`(${IMAGE_SOURCE})(${MARKER_SOURCE})?`, 'g');
// 갤러리 줄: 이미지 하나(배치 표시·링크 감싸기 허용)만 있는 줄
const GALLERY_IMAGE_LINE = new RegExp(
  String.raw`^[ \t]*(?:${IMAGE_SOURCE}(?:${MARKER_SOURCE})?|\[${IMAGE_SOURCE}(?:${MARKER_SOURCE})?\]\([^)\n]*\))[ \t]*$`,
);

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

/** 선택 시작이 닿는 줄에서 이미지 범위(`!`부터 표시의 `}` 또는 `)` 바로 뒤까지, 경계 포함)를 찾는다. */
function findImageAt(text: string, position: number) {
  const lineStart = lineStartOf(text, position);
  const line = text.slice(lineStart, lineEndOf(text, position));
  for (const match of line.matchAll(IMAGE_WITH_MARKER)) {
    const start = lineStart + match.index;
    const end = start + match[0].length;
    if (position < start || position > end) continue;
    return { start, imageEnd: start + (match[1] ?? '').length, end, marker: match[2] };
  }
  return null;
}

/** 표시 안의 width·align 값을 바꾸고, 없으면 덧붙인다. 다른 키와 그 순서는 그대로 둔다. */
function updatedMarker(marker: string | undefined, { width, align }: ImageLayout): string {
  const pairs = marker ? marker.slice(1, -1).split(/[ \t]+/) : [];
  const values: Record<string, string> = { width, align };
  const written = new Set<string>();
  const replaced = pairs.map((pair) => {
    const key = pair.split('=')[0] ?? '';
    if (!(key in values)) return pair;
    written.add(key);
    return `${key}=${values[key]}`;
  });
  const missing = Object.keys(values)
    .filter((key) => !written.has(key))
    .map((key) => `${key}=${values[key]}`);
  return `{${[...replaced, ...missing].join(' ')}}`;
}

/**
 * 이미지의 폭·정렬을 정한다. 커서(선택 시작)가 이미지 문법이나 그 바로 뒤 표시에 있으면 그 이미지의 표시를 넣거나 바꾸고
 * 커서를 표시 뒤에 둔다. 이미지가 없으면 커서 위치에 틀을 넣고 "설명"을 선택한다.
 */
export function applyImageLayout(input: EditState, layout: ImageLayout): EditState {
  const state = normalized(input);
  const { text, from } = state;
  const image = findImageAt(text, from);
  if (!image) {
    const frame = `![${PLACEHOLDER.imageAlt}](${PLACEHOLDER.imageUrl})${updatedMarker(undefined, layout)}`;
    const altStart = from + 2;
    return {
      text: `${text.slice(0, from)}${frame}${text.slice(from)}`,
      from: altStart,
      to: altStart + PLACEHOLDER.imageAlt.length,
    };
  }
  const marker = updatedMarker(image.marker, layout);
  const caret = image.imageEnd + marker.length;
  return {
    text: `${text.slice(0, image.imageEnd)}${marker}${text.slice(image.end)}`,
    from: caret,
    to: caret,
  };
}

const isBlankLine = (line: string) => line.trim() === '';

/** 블록 앞뒤가 내용과 붙지 않게 넣을 줄바꿈. 문서 처음·끝과 이미 있는 빈 줄 옆에서는 더하지 않는다. */
function blockPadding(before: string, after: string) {
  let leading = '\n\n';
  if (before === '' || before.endsWith('\n\n')) leading = '';
  else if (before.endsWith('\n')) leading = '\n';
  let trailing = '';
  if (after.startsWith('\n') && !after.startsWith('\n\n') && after !== '\n') trailing = '\n';
  else if (after !== '' && !after.startsWith('\n')) trailing = '\n\n';
  return { leading, trailing };
}

/** 선택한 줄들을 갤러리 표시 줄로 감싼다. 감쌀 수 없으면 null이다. */
function wrapGallery(state: EditState): EditState | null {
  const { text, from, to } = state;
  const blockStart = lineStartOf(text, from);
  // 선택이 다음 줄 맨 앞에서 끝나면 그 줄은 선택한 줄이 아니다.
  const lastPosition = to > from && text[to - 1] === '\n' ? to - 1 : to;
  const blockEnd = lineEndOf(text, lastPosition);
  const lines = text.slice(blockStart, blockEnd).split('\n');
  const nonBlank = lines.filter((line) => !isBlankLine(line));
  const countOk = nonBlank.length >= GALLERY_MIN_IMAGES && nonBlank.length <= GALLERY_MAX_IMAGES;
  if (!countOk || !nonBlank.every((line) => GALLERY_IMAGE_LINE.test(line))) return null;

  // 감싸는 범위는 첫·마지막 이미지 줄까지다. 양끝의 빈 줄은 블록 밖에 그대로 둔다.
  const firstIndex = lines.findIndex((line) => !isBlankLine(line));
  const lastIndex = lines.findLastIndex((line) => !isBlankLine(line));
  const wrapStart = blockStart + lines.slice(0, firstIndex).reduce((n, l) => n + l.length + 1, 0);
  const wrapped = lines.slice(firstIndex, lastIndex + 1).join('\n');
  const wrapEnd = wrapStart + wrapped.length;
  const before = text.slice(0, wrapStart);
  const after = text.slice(wrapEnd);
  const { leading, trailing } = blockPadding(before, after);
  const block = `${GALLERY_OPEN}\n${wrapped}\n${GALLERY_CLOSE}`;
  const blockFrom = before.length + leading.length;
  return {
    text: `${before}${leading}${block}${trailing}${after}`,
    from: blockFrom,
    to: blockFrom + block.length,
  };
}

/** 커서 줄 다음에 갤러리 틀을 넣고 첫 "설명"을 선택한다. */
function insertGalleryTemplate(state: EditState): EditState {
  const { text, to } = state;
  const lineStart = lineStartOf(text, to);
  const lineEnd = lineEndOf(text, to);
  const insertAt = isBlankLine(text.slice(lineStart, lineEnd)) ? lineStart : lineEnd;
  const before = text.slice(0, insertAt);
  const after = text.slice(insertAt);
  const { leading, trailing } = blockPadding(before, after);
  const altStart = before.length + leading.length + `${GALLERY_OPEN}\n![`.length;
  return {
    text: `${before}${leading}${GALLERY_TEMPLATE}${trailing}${after}`,
    from: altStart,
    to: altStart + PLACEHOLDER.imageAlt.length,
  };
}

const COMMANDS: Record<MarkdownCommand, (state: EditState) => EditState> = {
  h2: (state) => prefixLines(state, '## ', HEADING_PREFIX),
  h3: (state) => prefixLines(state, '### ', HEADING_PREFIX),
  quote: (state) => prefixLines(state, '> '),
  bold: (state) =>
    wrapSelection(state, { before: '**', after: '**', placeholder: PLACEHOLDER.bold }),
  italic: (state) =>
    wrapSelection(state, { before: '*', after: '*', placeholder: PLACEHOLDER.italic }),
  code: wrapCode,
  link: insertLink,
  image: insertImage,
  table: insertTable,
  gallery: (state) => wrapGallery(state) ?? insertGalleryTemplate(state),
};

export function applyMarkdownCommand(command: MarkdownCommand, input: EditState): EditState {
  return COMMANDS[command](normalized(input));
}
