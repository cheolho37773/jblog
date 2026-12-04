import type {
  Image,
  Link,
  Paragraph,
  Parent,
  PhrasingContent,
  Root,
  RootContent,
  Text,
} from 'mdast';
import type { Plugin } from 'unified';
import { figureBlock } from './remark-image-caption';

// 이미지 배치 표시 `![설명](주소){width=50% align=left}`와 갤러리 `:::gallery … :::` (프론트엔드 §5.3 "확장 문법").
// remark-image-caption보다 먼저 돈다: 캡션 플러그인은 캡션 이미지를 figure로 올리면서 뒤따르는 `{…}` 글자를
// 떼어 놓기 때문에, 그 전에 표시를 읽어 지우고 figure를 직접 만들어야 한다.
//
// 처리 순서
// 1. 모든 이미지 바로 뒤의 표시를 읽고 글자에서 지운다(적용 위치와 상관없이 표시는 사라진다). 읽은 값은 이미지에 묶어 둔다.
// 2. 문서 최상위에서 갤러리를 찾아 바꾼다. 성립하지 않는 블록은 건드리지 않는다.
// 3. 이미지 하나(또는 그 이미지만 감싼 링크)만 든 문단에 폭·정렬을 적용해 figure로 바꾼다.

const WIDTHS = ['25%', '33%', '50%', '75%', '100%'] as const;
const ALIGNS = ['left', 'center', 'right'] as const;
type Width = (typeof WIDTHS)[number];
type Align = (typeof ALIGNS)[number];
interface Layout {
  width?: Width;
  align?: Align;
}

const DEFAULT_WIDTH: Width = '100%';
const DEFAULT_ALIGN: Align = 'center';
const GALLERY_MIN_ITEMS = 2;
const GALLERY_MAX_ITEMS = 3;
const GALLERY_OPEN = ':::gallery';
const GALLERY_CLOSE = ':::';

// 이미지 `)` 바로 뒤의 `{키=값 키=값}`. 공백 없이 붙어야 하고, 같은 줄에서 닫혀야 한다.
// 값은 영문·숫자·`%`·`.`·`-`만 허용한다: 이스케이프·문자 참조·서식 기호가 낄 여지를 없애, 원문 글자와 디코딩된 글자가 같게 한다.
const MARKER = /^\{[a-z]+=[A-Za-z0-9%.-]+(?:[ \t]+[a-z]+=[A-Za-z0-9%.-]+)*\}/;

const isWidth = (value: string): value is Width => (WIDTHS as readonly string[]).includes(value);
const isAlign = (value: string): value is Align => (ALIGNS as readonly string[]).includes(value);

// 표시에서 읽은 값을 이미지에 묶어 둔다(허용 값이 하나도 없으면 빈 객체).
const layoutOf = new WeakMap<Image, Layout>();

/** 표시 안의 쌍을 읽는다. 키별 마지막 값을 먼저 정한 뒤 허용 목록을 검사한다(마지막 값이 허용 밖이면 그 키는 무시). */
function parseLayout(inside: string): Layout {
  const lastValues = new Map<string, string>();
  for (const pair of inside.split(/[ \t]+/)) {
    const separator = pair.indexOf('=');
    lastValues.set(pair.slice(0, separator), pair.slice(separator + 1));
  }
  const layout: Layout = {};
  const width = lastValues.get('width') ?? '';
  const align = lastValues.get('align') ?? '';
  if (isWidth(width)) layout.width = width;
  if (isAlign(align)) layout.align = align;
  return layout;
}

const isParent = (node: { type: string }): node is Parent => 'children' in node;

// 각주 정의 안은 기존 출력 그대로 둔다(표시 제거·배치·갤러리 모두 하지 않는다).
const isUntouched = (node: { type: string }) => node.type === 'footnoteDefinition';

const startOffset = (node: { position?: { start: { offset?: number } } }) =>
  node.position?.start.offset;
const endOffset = (node: { position?: { end: { offset?: number } } }) => node.position?.end.offset;

/**
 * 이미지 바로 뒤 text 노드 맨 앞에서 배치 표시를 찾는다. 표시는 그 노드 안에서 닫혀야 하고, 원문 글자가 디코딩된
 * 글자와 같아야 한다(`\{`·`\%`·`&#37;`처럼 파서가 푼 글자가 섞이면 표시가 아니다).
 */
function readMarker(image: PhrasingContent, text: Text, source: string): string | null {
  const start = startOffset(text);
  if (start === undefined || start !== endOffset(image)) return null;
  const marker = MARKER.exec(text.value)?.[0];
  if (!marker || source.slice(start, start + marker.length) !== marker) return null;
  return marker;
}

/** 이미지 바로 뒤의 표시를 글자에서 떼어 이미지에 묶는다. 글자가 남지 않으면 그 노드를 지운다. */
function stripMarkers(parent: Parent, source: string) {
  const children = parent.children as PhrasingContent[];
  for (let index = 0; index < children.length - 1; index++) {
    const image = children[index];
    const next = children[index + 1];
    if (image?.type !== 'image' || next?.type !== 'text') continue;
    const marker = readMarker(image, next, source);
    if (!marker) continue;
    layoutOf.set(image, parseLayout(marker.slice(1, -1)));
    next.value = next.value.slice(marker.length);
    if (next.value === '') children.splice(index + 1, 1);
  }
}

function stripAllMarkers(parent: Parent, source: string) {
  for (const child of parent.children) {
    if (isParent(child) && !isUntouched(child)) stripAllMarkers(child, source);
  }
  stripMarkers(parent, source);
}

// ───── 이미지(media) 다루기: 이미지 또는 이미지 하나만 감싼 링크 ─────

type Media = Image | (Link & { children: [Image] });

function imageOfMedia(media: Media): Image {
  return media.type === 'image' ? media : media.children[0];
}

/** 이미지 또는 이미지 하나만 든 링크면 media로 본다. */
function asMedia(node: PhrasingContent): Media | null {
  if (node.type === 'image') return node;
  const [only, ...rest] = node.type === 'link' ? node.children : [];
  if (node.type === 'link' && only?.type === 'image' && rest.length === 0) {
    return node as Media;
  }
  return null;
}

/** 캡션(title)을 꺼내고, 캡션이 화면에 보이므로 이미지의 title 속성은 지운다. */
function splitCaption(media: Media): { media: Media; caption: string | null } {
  const image = imageOfMedia(media);
  const plain: Image = { ...image, title: null };
  const copy = media.type === 'image' ? plain : ({ ...media, children: [plain] } as Media);
  return { media: copy, caption: image.title || null };
}

const figureOfMedia = (media: Media, classNames: string[]) =>
  figureBlock(splitCaption(media), classNames);

// ───── 이미지 하나 + 배치 ─────

/** 허용된 폭·정렬이 하나도 없으면 null. 폭만 주면 정렬은 가운데, 정렬만 주면 폭은 100%다. */
function figureClassNames({ width, align }: Layout): string[] | null {
  if (!width && !align) return null;
  const widthName = (width ?? DEFAULT_WIDTH).replace('%', '');
  return ['md-figure', `md-w-${widthName}`, `md-align-${align ?? DEFAULT_ALIGN}`];
}

/** 그 이미지(또는 이미지만 감싼 링크)만 든 문단이 배치 표시를 가졌으면 figure로 바꾼다. */
function layoutParagraph(paragraph: Paragraph): Paragraph {
  const [only, ...rest] = paragraph.children;
  const media = only && rest.length === 0 ? asMedia(only) : null;
  const layout = media && layoutOf.get(imageOfMedia(media));
  const classNames = layout && figureClassNames(layout);
  return media && classNames ? figureOfMedia(media, classNames) : paragraph;
}

function layoutImages(parent: Parent) {
  parent.children = parent.children.map((child) => {
    if (!isParent(child) || isUntouched(child)) return child;
    layoutImages(child);
    return child.type === 'paragraph' ? layoutParagraph(child) : child;
  }) as typeof parent.children;
}

// ───── 갤러리 ─────

/** 문단 안 한 줄. 이미지 하나(media), 빈 줄(blank), 갤러리 표시 줄, 그 밖(other)으로 나눈다. */
type Line = { kind: 'media'; media: Media } | { kind: 'blank' | 'open' | 'close' | 'other' };

/** 문단 안의 한 줄: 내용 노드와, 이 줄 바로 앞의 줄바꿈(첫 줄은 없음). */
interface SourceLine {
  nodes: PhrasingContent[];
  separator: PhrasingContent | null;
  // 줄 끝이 백슬래시 줄바꿈이거나 원문을 확인할 수 없는 줄바꿈이면 true. 이런 줄은 갤러리 표시 줄이 아니다.
  endsWithBackslashBreak?: boolean;
}

const SOFT_BREAK = (): Text => ({ type: 'text', value: '\n' });

// 줄로 나눈 text 조각의 원문 글자. 파서가 `\:::`를 `:::`로 풀어 놓으므로, 갤러리 표시 줄은 원문으로 다시 확인한다.
const rawOfPiece = new WeakMap<Text, string>();

/** text 노드를 줄바꿈으로 나눈 조각마다의 원문. 원문 줄 수가 맞지 않으면(`&#10;` 등) 알 수 없다(null). */
function rawPiecesOf(node: Text, source: string): (string | null)[] {
  const pieces = node.value.split('\n');
  const start = startOffset(node);
  const end = endOffset(node);
  const raw =
    rawOfPiece.get(node) ??
    (start === undefined || end === undefined ? undefined : source.slice(start, end));
  const rawPieces = raw?.split('\n');
  return rawPieces?.length === pieces.length ? rawPieces : pieces.map(() => null);
}

/** 줄 끝 공백 둘로 만든 강제 줄바꿈인지(원문 글자로 확인). 백슬래시이거나 위치를 알 수 없으면 아니다. */
function isTrailingSpaceBreak(node: PhrasingContent, source: string): boolean {
  const start = startOffset(node);
  return start !== undefined && source[start] === ' ';
}

/** 줄바꿈(soft break는 text 안의 \n, 줄 끝 공백 둘은 break 노드)으로 문단 내용을 줄 단위로 나눈다. */
function splitLines(paragraph: Paragraph, source: string): SourceLine[] {
  const lines: SourceLine[] = [{ nodes: [], separator: null }];
  for (const node of paragraph.children) {
    if (node.type === 'break') {
      const previous = lines.at(-1);
      if (previous) previous.endsWithBackslashBreak = !isTrailingSpaceBreak(node, source);
      lines.push({ nodes: [], separator: node });
      continue;
    }
    if (node.type !== 'text') {
      lines.at(-1)?.nodes.push(node);
      continue;
    }
    const rawPieces = rawPiecesOf(node, source);
    node.value.split('\n').forEach((piece, pieceIndex) => {
      if (pieceIndex > 0) lines.push({ nodes: [], separator: SOFT_BREAK() });
      if (piece === '') return;
      const pieceNode: Text = { type: 'text', value: piece };
      const raw = rawPieces[pieceIndex];
      if (raw != null) rawOfPiece.set(pieceNode, raw);
      lines.at(-1)?.nodes.push(pieceNode);
    });
  }
  return lines;
}

/** 갤러리 항목은 원문 한 줄 안에서 끝나야 한다(여러 줄 alt·캡션·링크는 항목이 아니다). */
function oneLineMedia(node: PhrasingContent): Media | null {
  const media = asMedia(node);
  return media?.position?.start.line === media?.position?.end.line ? media : null;
}

function classifyLine({ nodes, endsWithBackslashBreak }: SourceLine): Line {
  const content = nodes.filter((node) => node.type !== 'text' || node.value.trim() !== '');
  if (content.length === 0) return { kind: 'blank' };
  const [only] = content;
  if (content.length > 1 || !only) return { kind: 'other' };
  if (only.type === 'text') {
    // 원문 줄로 판정한다: 이스케이프한 `\:::`는 풀린 값이 `:::`여도 일반 글자이고,
    // 원문 줄과 대응을 확인할 수 없는 조각(`&#10;` 등)은 경계로 인정하지 않는다.
    const raw = rawOfPiece.get(only);
    // 줄 끝 백슬래시는 원문 줄의 일부이므로(`:::gallery\\`) 표시 줄이 아니다.
    if (raw === undefined || endsWithBackslashBreak) return { kind: 'other' };
    const text = raw.trim();
    if (text === GALLERY_OPEN) return { kind: 'open' };
    return { kind: text === GALLERY_CLOSE ? 'close' : 'other' };
  }
  const media = oneLineMedia(only);
  return media ? { kind: 'media', media } : { kind: 'other' };
}

type GalleryScan = { done: false } | { done: true; ok: boolean };

/** 문단 한 개의 줄을 훑어 이미지를 모은다. 닫는 줄을 만나면 갤러리가 성립하는지와 함께 끝낸다. */
function scanParagraph(paragraph: SourceLine[], isStart: boolean, items: Media[]): GalleryScan {
  const lines = paragraph.map(classifyLine);
  for (const [lineIndex, line] of lines.entries()) {
    const isFirstLine = isStart && lineIndex === 0;
    // 시작 줄은 문단 맨 앞에만 있을 수 있고, 다른 줄은 시작 줄일 수 없다.
    if (isFirstLine !== (line.kind === 'open') || line.kind === 'other') {
      return { done: true, ok: false };
    }
    if (line.kind === 'media') items.push(line.media);
    if (line.kind !== 'close') continue;
    const isLastLine = lineIndex === lines.length - 1;
    const countOk = items.length >= GALLERY_MIN_ITEMS && items.length <= GALLERY_MAX_ITEMS;
    return { done: true, ok: isLastLine && countOk };
  }
  return { done: false };
}

/**
 * start 문단에서 시작하는 갤러리를 읽는다. 성립하지 않으면 null이다:
 * 닫는 줄이 없음, 이미지가 아닌 내용 섞임, 이미지 2~3장이 아님, 닫는 줄 뒤에 같은 문단 내용이 이어짐.
 */
function readGallery(
  blocks: RootContent[],
  start: number,
  source: string,
): { items: Media[]; end: number } | null {
  const items: Media[] = [];
  for (let index = start; index < blocks.length; index++) {
    const block = blocks[index];
    if (block?.type !== 'paragraph') return null;
    const scan = scanParagraph(splitLines(block, source), index === start, items);
    if (scan.done) return scan.ok ? { items, end: index } : null;
  }
  return null;
}

function galleryBlock(items: Media[]): Paragraph {
  const itemBlocks = items.map((media) => figureOfMedia(media, ['md-gallery-item']));
  return {
    type: 'paragraph',
    data: {
      hName: 'div',
      hProperties: { className: ['md-gallery', `md-gallery-${items.length}`] },
    },
    children: itemBlocks as unknown as Paragraph['children'],
  };
}

/** 최상위 블록 하나와, 갤러리 판정을 위해 문단을 쪼갠 조각이 어느 원래 블록에서 나왔는지. */
interface Segment {
  block: RootContent;
  origin: RootContent;
}

/** 줄들을 원래 인라인 노드 그대로 한 문단으로 다시 묶는다(줄 사이는 원래의 줄바꿈 노드). */
function paragraphOfLines(lines: SourceLine[]): Paragraph {
  const children = lines.flatMap(({ nodes, separator }, index) =>
    index === 0 || !separator ? nodes : [separator, ...nodes],
  );
  return { type: 'paragraph', children };
}

/**
 * 문단 안에서 한 줄 전체가 `:::gallery`인 줄 앞과 `:::`인 줄 뒤를 경계로 쪼갠다(빈 줄 없이 붙은 경우).
 * 경계가 없으면 문단 그대로 한 조각이다.
 */
function segmentsOf(paragraph: Paragraph, source: string): Segment[] {
  const lines = splitLines(paragraph, source);
  const kinds = lines.map((line) => classifyLine(line).kind);
  const groups: SourceLine[][] = [[]];
  for (const [index, line] of lines.entries()) {
    if (kinds[index] === 'open' && groups.at(-1)?.length) groups.push([]);
    groups.at(-1)?.push(line);
    if (kinds[index] === 'close') groups.push([]);
  }
  const nonEmpty = groups.filter((group) => group.length > 0);
  if (nonEmpty.length <= 1) return [{ block: paragraph, origin: paragraph }];
  return nonEmpty.map((group) => ({ block: paragraphOfLines(group), origin: paragraph }));
}

/** 갤러리가 되지 않아 남은 조각은, 한 블록의 조각이 모두 남았을 때 원래 문단으로 되돌린다(원문 그대로). */
function restoreOrigins(segments: Segment[], original: Segment[]): RootContent[] {
  const total = new Map<RootContent, number>();
  for (const { origin } of original) total.set(origin, (total.get(origin) ?? 0) + 1);
  const kept = new Map<RootContent, number>();
  for (const { origin } of segments) kept.set(origin, (kept.get(origin) ?? 0) + 1);

  const result: RootContent[] = [];
  const restored = new Set<RootContent>();
  for (const { block, origin } of segments) {
    if (kept.get(origin) !== total.get(origin)) {
      result.push(block);
    } else if (!restored.has(origin)) {
      restored.add(origin);
      result.push(origin);
    }
  }
  return result;
}

/** 문서 최상위의 갤러리만 바꾼다(목록·인용·콜아웃 안은 건드리지 않는다). */
function replaceGalleries(root: Root, source: string) {
  const original = root.children.flatMap((block): Segment[] =>
    block.type === 'paragraph' ? segmentsOf(block, source) : [{ block, origin: block }],
  );
  const blocks = original.map((segment) => segment.block);
  const result: Segment[] = [];
  for (let index = 0; index < original.length;) {
    const gallery = readGallery(blocks, index, source);
    const segment = original[index];
    if (!gallery && segment) result.push(segment);
    if (gallery) {
      const block = galleryBlock(gallery.items);
      result.push({ block, origin: block });
    }
    index = gallery ? gallery.end + 1 : index + 1;
  }
  // 갤러리 블록은 original에 없으므로(총 0) 항상 그대로 남는다.
  root.children = restoreOrigins(result, original);
}

export const remarkImageLayout: Plugin<[], Root> = () => (tree, file) => {
  const source = String(file.value);
  stripAllMarkers(tree, source);
  replaceGalleries(tree, source);
  layoutImages(tree);
};
