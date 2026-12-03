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
const MARKER = /^\{([a-z]+=[^\s{}]+(?:[ \t]+[a-z]+=[^\s{}]+)*)\}/;

const isWidth = (value: string): value is Width => (WIDTHS as readonly string[]).includes(value);
const isAlign = (value: string): value is Align => (ALIGNS as readonly string[]).includes(value);

// 표시에서 읽은 값을 이미지에 묶어 둔다(허용 값이 하나도 없으면 빈 객체).
const layoutOf = new WeakMap<Image, Layout>();

/** 표시 안의 쌍을 읽는다. 허용 목록 밖 키·값은 무시하고, 같은 키가 또 나오면 마지막 값을 쓴다. */
function parseLayout(inside: string): Layout {
  const layout: Layout = {};
  for (const pair of inside.split(/[ \t]+/)) {
    const [key, value] = pair.split('=', 2) as [string, string];
    if (key === 'width' && isWidth(value)) layout.width = value;
    if (key === 'align' && isAlign(value)) layout.align = value;
  }
  return layout;
}

const isParent = (node: { type: string }): node is Parent => 'children' in node;

/** 이미지 바로 뒤의 표시를 글자에서 떼어 이미지에 묶는다. 글자가 남지 않으면 그 노드를 지운다. */
function stripMarkers(parent: Parent) {
  const children = parent.children as PhrasingContent[];
  for (let index = 0; index < children.length - 1; index++) {
    const image = children[index];
    const next = children[index + 1];
    if (image?.type !== 'image' || next?.type !== 'text') continue;
    const match = MARKER.exec(next.value);
    if (!match) continue;
    layoutOf.set(image, parseLayout(match[1] ?? ''));
    next.value = next.value.slice(match[0].length);
    if (next.value === '') children.splice(index + 1, 1);
  }
}

function stripAllMarkers(parent: Parent) {
  for (const child of parent.children) if (isParent(child)) stripAllMarkers(child);
  stripMarkers(parent);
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
    if (!isParent(child)) return child;
    layoutImages(child);
    return child.type === 'paragraph' ? layoutParagraph(child) : child;
  }) as typeof parent.children;
}

// ───── 갤러리 ─────

/** 문단 안 한 줄. 이미지 하나(media), 빈 줄(blank), 갤러리 표시 줄, 그 밖(other)으로 나눈다. */
type Line = { kind: 'media'; media: Media } | { kind: 'blank' | 'open' | 'close' | 'other' };

/** 줄바꿈(soft break는 text 안의 \n, 줄 끝 공백 둘은 break 노드)으로 문단 내용을 줄 단위로 나눈다. */
function splitLines(paragraph: Paragraph): PhrasingContent[][] {
  const lines: PhrasingContent[][] = [[]];
  for (const node of paragraph.children) {
    if (node.type === 'break') {
      lines.push([]);
      continue;
    }
    if (node.type !== 'text') {
      lines.at(-1)?.push(node);
      continue;
    }
    node.value.split('\n').forEach((piece, pieceIndex) => {
      if (pieceIndex > 0) lines.push([]);
      if (piece !== '') lines.at(-1)?.push({ type: 'text', value: piece } satisfies Text);
    });
  }
  return lines;
}

function classifyLine(nodes: PhrasingContent[]): Line {
  const content = nodes.filter((node) => node.type !== 'text' || node.value.trim() !== '');
  if (content.length === 0) return { kind: 'blank' };
  const [only] = content;
  if (content.length > 1 || !only) return { kind: 'other' };
  if (only.type === 'text') {
    const text = only.value.trim();
    if (text === GALLERY_OPEN) return { kind: 'open' };
    return { kind: text === GALLERY_CLOSE ? 'close' : 'other' };
  }
  const media = asMedia(only);
  return media ? { kind: 'media', media } : { kind: 'other' };
}

type GalleryScan = { done: false } | { done: true; ok: boolean };

/** 문단 한 개의 줄을 훑어 이미지를 모은다. 닫는 줄을 만나면 갤러리가 성립하는지와 함께 끝낸다. */
function scanParagraph(paragraph: Paragraph, isStart: boolean, items: Media[]): GalleryScan {
  const lines = splitLines(paragraph).map(classifyLine);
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
function readGallery(blocks: RootContent[], start: number): { items: Media[]; end: number } | null {
  const items: Media[] = [];
  for (let index = start; index < blocks.length; index++) {
    const block = blocks[index];
    if (block?.type !== 'paragraph') return null;
    const scan = scanParagraph(block, index === start, items);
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

/** 문서 최상위의 갤러리만 바꾼다(목록·인용·콜아웃 안은 건드리지 않는다). */
function replaceGalleries(root: Root) {
  for (let index = 0; index < root.children.length; index++) {
    const gallery = readGallery(root.children, index);
    if (!gallery) continue;
    const count = gallery.end - index + 1;
    root.children.splice(index, count, galleryBlock(gallery.items));
  }
}

export const remarkImageLayout: Plugin<[], Root> = () => (tree) => {
  stripAllMarkers(tree);
  replaceGalleries(tree);
  layoutImages(tree);
};
