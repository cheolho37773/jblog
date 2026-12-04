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

// 이미지 배치 표시 `{key=value …}`. 렌더러 규약 1과 같은 모양이다. 이미지 끝 바로 다음 글자가 `{`일 때만 표시다.
// 값은 영문·숫자·`%`·`.`·`-`만 허용한다(렌더러와 같다). 문법 밖 `{…}`는 표시가 아니라 글자다.
const MARKER_AT_START = /^\{[a-z]+=[A-Za-z0-9%.-]+(?:[ \t]+[a-z]+=[A-Za-z0-9%.-]+)*\}/;
const BLANK_LINE = /\n[ \t]*\n/;
const IMAGE_START = '![';

// 주소·캡션 사이의 공백은 줄바꿈 하나까지 허용한다(빈 줄은 이미지 전체를 검사할 때 거른다).
const isSpace = (char: string | undefined) => char === ' ' || char === '\t' || char === '\n';
const isAsciiPunctuation = (char: string | undefined) => !!char && /[!-/:-@[-`{-~]/.test(char);

/** `\x` 이스케이프를 한 덩어리로 보고, 다음 위치를 돌려준다. */
const skipEscape = (line: string, index: number) =>
  line[index] === '\\' && isAsciiPunctuation(line[index + 1]) ? index + 2 : index + 1;

/** `index`의 백틱 덩어리와 같은 길이로 닫히는 코드 구간 뒤 위치. 닫히지 않으면 백틱은 글자이므로 덩어리 뒤를 돌려준다. */
function skipCodeSpan(line: string, index: number): number {
  const fence = /^`+/.exec(line.slice(index))?.[0] ?? '`';
  const afterFence = index + fence.length;
  for (
    let close = line.indexOf(fence, afterFence);
    close >= 0;
    close = line.indexOf(fence, close + 1)
  ) {
    const isExactRun = line[close - 1] !== '`' && line[close + fence.length] !== '`';
    if (isExactRun) return close + fence.length;
  }
  return afterFence;
}

/** `![설명]`의 닫는 `]` 바로 다음 위치. 설명 안의 `[…]`·이스케이프·코드 구간(`` `]` ``)은 끝이 아니다. 없으면 -1. */
function skipImageAlt(line: string, start: number): number {
  let depth = 0;
  let index = start + IMAGE_START.length - 1;
  while (index < line.length) {
    if (line[index] === '`') {
      index = skipCodeSpan(line, index);
      continue;
    }
    if (line[index] === '[') depth++;
    if (line[index] === ']' && --depth === 0) return index + 1;
    index = skipEscape(line, index);
  }
  return -1;
}

/** `<…>` 주소의 다음 위치. `<`·`>`는 이스케이프하지 않으면 안에 올 수 없다. 닫히지 않으면 -1. */
function skipAngleDestination(line: string, start: number): number {
  for (let index = start + 1; index < line.length; index = skipEscape(line, index)) {
    if (line[index] === '>') return index + 1;
    if (line[index] === '<' || line[index] === '\n') return -1;
  }
  return -1;
}

/** 꺾쇠 없는 주소의 다음 위치. 공백 전까지이고 균형 잡힌 괄호는 주소의 일부다. */
function skipBareDestination(line: string, start: number): number {
  let depth = 0;
  let index = start;
  while (index < line.length && !isSpace(line[index])) {
    if (line[index] === '(') depth++;
    if (line[index] === ')' && depth-- === 0) return index;
    index = skipEscape(line, index);
  }
  return depth === 0 ? index : -1;
}

const TITLE_CLOSERS: Record<string, string> = { '"': '"', "'": "'", '(': ')' };

/** 캡션(`"…"`·`'…'`·`(…)`)의 다음 위치. 안의 `)`와 이스케이프한 따옴표는 끝이 아니다. 닫히지 않으면 -1. */
function skipTitle(line: string, start: number): number {
  const closer = TITLE_CLOSERS[line[start] ?? ''];
  if (!closer) return -1;
  for (let index = start + 1; index < line.length; index = skipEscape(line, index)) {
    if (line[index] === closer) return index + 1;
    if (line[index] === '(' && closer === ')') return -1;
  }
  return -1;
}

const skipSpaces = (line: string, from: number) => {
  let index = from;
  while (isSpace(line[index])) index++;
  return index;
};

/** `(`로 시작하는 링크 대상 `(주소 "캡션")`이 끝나는 위치(`)` 바로 뒤). 대상이 아니면 -1. */
function findTargetEnd(line: string, open: number): number {
  if (line[open] !== '(') return -1;
  let index = skipSpaces(line, open + 1);
  if (line[index] !== ')') {
    index =
      line[index] === '<' ? skipAngleDestination(line, index) : skipBareDestination(line, index);
    if (index < 0) return -1;
    const afterDestination = skipSpaces(line, index);
    if (afterDestination > index && line[afterDestination] !== ')') {
      index = skipTitle(line, afterDestination);
      if (index < 0) return -1;
    }
    index = skipSpaces(line, index);
  }
  return line[index] === ')' ? index + 1 : -1;
}

/** `start`의 `![`로 시작하는 이미지가 끝나는 위치(`)` 바로 뒤)를 CommonMark 규칙대로 찾는다. 이미지가 아니면 -1. */
function findImageEnd(line: string, start: number): number {
  const altEnd = skipImageAlt(line, start);
  const end = altEnd < 0 ? -1 : findTargetEnd(line, altEnd);
  // 이미지는 한 문단 안이다: 빈 줄을 건너뛰어 이어지면 이미지가 아니다.
  return end < 0 || BLANK_LINE.test(line.slice(start, end)) ? -1 : end;
}

interface ImageSpan {
  start: number;
  imageEnd: number;
  end: number;
  marker: string | undefined;
}

/** `start`의 이미지와, 끝 바로 뒤에 붙은 배치 표시를 읽는다. 이미지가 아니면 null. */
function readImageAt(line: string, start: number): ImageSpan | null {
  if (!line.startsWith(IMAGE_START, start)) return null;
  const imageEnd = findImageEnd(line, start);
  if (imageEnd < 0) return null;
  const marker = MARKER_AT_START.exec(line.slice(imageEnd))?.[0];
  return { start, imageEnd, end: imageEnd + (marker?.length ?? 0), marker };
}

/** 갤러리 줄: 이미지 하나(배치 표시 허용) 또는 그것만 감싼 링크 `[![…](…){…}](주소)`만 있는 줄이다. */
function isGalleryImageLine(rawLine: string): boolean {
  const line = rawLine.trim();
  const linked = line.startsWith('[');
  const image = readImageAt(line, linked ? 1 : 0);
  if (!image) return false;
  if (!linked) return image.end === line.length;
  // 감싸는 링크의 `](주소)`도 이미지와 같은 괄호·이스케이프 규칙으로 끝을 찾는다.
  const tail = line.slice(image.end);
  return tail.startsWith(']') && findTargetEnd(tail, 1) === tail.length;
}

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

/** 선택 시작이 닿는 문단에서 이미지 범위(`!`부터 표시의 `}` 또는 `)` 바로 뒤까지, 경계 포함)를 찾는다. */
function findImageAt(text: string, position: number): ImageSpan | null {
  // 이미지는 여러 줄에 걸칠 수 있으므로 커서가 있는 문단(빈 줄 사이) 전체에서 찾는다.
  let base = 0;
  for (const blank of text.slice(0, position).matchAll(new RegExp(BLANK_LINE, 'g'))) {
    base = blank.index + blank[0].length;
  }
  const paragraphEnd = text.slice(position).search(BLANK_LINE);
  const paragraph = text.slice(base, paragraphEnd < 0 ? text.length : position + paragraphEnd);
  const cursor = position - base;
  for (
    let index = paragraph.indexOf(IMAGE_START);
    index >= 0 && index <= cursor;
    index = paragraph.indexOf(IMAGE_START, index + 1)
  ) {
    const image = readImageAt(paragraph, index);
    if (!image || cursor > image.end) continue;
    return {
      start: base + image.start,
      imageEnd: base + image.imageEnd,
      end: base + image.end,
      marker: image.marker,
    };
  }
  return null;
}

/** 표시 안의 width·align 값을 바꾸고, 없으면 덧붙인다. 다른 키와 그 순서는 그대로 둔다. */
function updatedMarker(marker: string | undefined, { width, align }: ImageLayout): string {
  const pairs = marker ? marker.slice(1, -1).split(/[ \t]+/) : [];
  // Map이라 `constructor` 같은 상속 속성 이름도 보통 키로 다룬다.
  const values = new Map([
    ['width', width],
    ['align', align],
  ]);
  const written = new Set<string>();
  const replaced = pairs.map((pair) => {
    const key = pair.split('=')[0] ?? '';
    const value = values.get(key);
    if (value === undefined) return pair;
    written.add(key);
    return `${key}=${value}`;
  });
  const missing = [...values]
    .filter(([key]) => !written.has(key))
    .map(([key, value]) => `${key}=${value}`);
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
  if (!countOk || !nonBlank.every((line) => isGalleryImageLine(line))) return null;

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

// ───────────────────────── 업로드한 이미지 넣기 (지시서 M3-12a 규약 9·10) ─────────────────────────

const FALLBACK_ALT = 'image';
// `\`·`[`·`]`는 alt 글자가 아니라 Markdown 문법으로 읽히지 않게 앞에 `\`를 붙인다.
const ALT_ESCAPE = /[\\[\]]/g;
// 줄바꿈·탭을 포함한 제어 문자(C0·DEL). alt는 한 줄이어야 문법이 깨지지 않는다.
// eslint-disable-next-line no-control-regex -- 제어 문자를 찾는 것이 목적이다
const ALT_CONTROL = /[\u0000-\u001f\u007f]/g;

/** 업로드한 이미지를 본문에 넣는 글자. alt는 원래 파일 이름(확장자 포함)이다. */
export function imageMarkdown(originalName: string, url: string): string {
  const alt = originalName.replace(ALT_CONTROL, ' ').replace(ALT_ESCAPE, '\\$&');
  return `![${alt || FALLBACK_ALT}](${url})`;
}

/** 업로드가 끝나기 전에 그 자리를 잡아 두는 글자. n은 편집 화면에서 장마다 늘어난다. */
export function uploadPlaceholder(n: number): string {
  return `![업로드 중...](uploading-${n})`;
}

/**
 * 본문의 [change.from, change.to) 구간이 insertLength 글자로 바뀌었을 때, 그 전에 잡아 둔 범위를 맞춘다
 * (선택 창이 열린 사이 끝난 업로드의 치환). change는 바뀌기 전 본문 기준이다. 규칙은 위에서부터 먼저 맞는 것을 쓴다.
 */
export function shiftRange(
  range: { from: number; to: number },
  change: { from: number; to: number; insertLength: number },
): { from: number; to: number } {
  const { from, to } = range;
  const delta = change.insertLength - (change.to - change.from);
  // 빈 선택(커서)에서 바뀐 구간이 커서 자리에서 시작하면 커서 뒤의 변경이다(placeholder는 커서 뒤에 있다).
  if (from === to && change.from === from) return range;
  if (change.to <= from) return { from: from + delta, to: to + delta };
  if (change.from >= to) return range;
  if (from <= change.from && change.to <= to) return { from, to: to + delta };
  // 바뀐 구간이 범위 경계에 걸치는 경우는 생기지 않는다(placeholder는 통째로 바뀐다). 생기면 바뀐 구간 끝으로 접는다.
  const folded = change.from + change.insertLength;
  return { from: folded, to: folded };
}
