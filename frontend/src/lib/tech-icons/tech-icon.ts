import 'server-only';
import * as simpleIcons from 'simple-icons';

export type TechIcon = { path: string; hoverColor: string | null };

// hover 원색이 Light·Dark 배경 모두에서 3:1 이상 대비를 내는 상대 휘도 범위 (UI §6.2).
// 너무 어두우면 Dark 배경에서, 너무 밝으면 Light 배경에서 안 보인다.
const MIN_HOVER_LUMINANCE = 0.13;
const MAX_HOVER_LUMINANCE = 0.3;
const SRGB_LINEAR_THRESHOLD = 0.04045;
const RED_WEIGHT = 0.2126;
const GREEN_WEIGHT = 0.7152;
const BLUE_WEIGHT = 0.0722;
const HEX_CHANNEL_MAX = 255;
// sRGB → 선형 값 변환 상수 (WCAG 상대 휘도 정의)
const SRGB_LINEAR_SLOPE_DIVISOR = 12.92;
const SRGB_GAMMA_OFFSET = 0.055;
const SRGB_GAMMA_SCALE = 1.055;
const SRGB_GAMMA_EXPONENT = 2.4;

type LibraryIcon = { slug: string; title: string; path: string; hex: string };

// 전체 아이콘 조회는 서버에서만 한다(server-only). 브라우저 번들에는 쓰는 아이콘만 들어간다.
const ICONS_BY_SLUG: ReadonlyMap<string, LibraryIcon> = new Map(
  (Object.values(simpleIcons) as Partial<LibraryIcon>[])
    .filter(
      (icon): icon is LibraryIcon =>
        typeof icon.slug === 'string' &&
        typeof icon.title === 'string' &&
        typeof icon.path === 'string' &&
        typeof icon.hex === 'string',
    )
    .map((icon) => [icon.slug, icon]),
);

function linearChannel(hex: string, start: number): number {
  const channel = parseInt(hex.slice(start, start + 2), 16) / HEX_CHANNEL_MAX;
  return channel <= SRGB_LINEAR_THRESHOLD
    ? channel / SRGB_LINEAR_SLOPE_DIVISOR
    : ((channel + SRGB_GAMMA_OFFSET) / SRGB_GAMMA_SCALE) ** SRGB_GAMMA_EXPONENT;
}

function relativeLuminance(hex: string): number {
  return (
    RED_WEIGHT * linearChannel(hex, 0) +
    GREEN_WEIGHT * linearChannel(hex, 2) +
    BLUE_WEIGHT * linearChannel(hex, 4)
  );
}

function pickHoverColor(hex: string): string | null {
  const luminance = relativeLuminance(hex);
  if (luminance < MIN_HOVER_LUMINANCE || luminance > MAX_HOVER_LUMINANCE) return null;
  return `#${hex}`;
}

/** iconKey를 simple-icons slug와 대조한다. 없으면 null이고, 호출한 쪽이 이름 글자로 대신한다. */
export function findTechIcon(iconKey: string): TechIcon | null {
  const icon = ICONS_BY_SLUG.get(iconKey);
  if (!icon) return null;
  return { path: icon.path, hoverColor: pickHoverColor(icon.hex) };
}

/** 로고 선택 창이 보이는 한 개. key는 저장할 iconKey로 그대로 쓸 수 있는 값이다. */
export type TechIconOption = { key: string; title: string; path: string };

// API가 받는 iconKey 형식(^[a-z0-9]+$). slug에 `_`가 든 몇 개는 저장이 안 되므로 검색 결과에서 뺀다.
const SAVABLE_KEY_PATTERN = /^[a-z0-9]+$/;
const NON_ALPHANUMERIC = /[^a-z0-9]/g;

/** 대소문자를 없애고 영문·숫자만 남긴다. nodejs와 Node.js를 같게 본다. */
const alphanumeric = (value: string) => value.toLowerCase().replace(NON_ALPHANUMERIC, '');

type SearchEntry = {
  option: TechIconOption;
  title: string;
  slug: string;
  titleAlnum: string;
  slugAlnum: string;
};

const TITLE_ORDER_LOCALE = 'en';

// 검색마다 3,400개를 다시 가공하지 않도록 한 번만 만든다. 같은 등급의 순서가 되는 제목 순으로 미리 정렬해 둔다.
const SEARCH_ENTRIES: readonly SearchEntry[] = [...ICONS_BY_SLUG.values()]
  .filter((icon) => SAVABLE_KEY_PATTERN.test(icon.slug))
  .map((icon) => ({
    option: { key: icon.slug, title: icon.title, path: icon.path },
    title: icon.title.toLowerCase(),
    slug: icon.slug.toLowerCase(),
    titleAlnum: alphanumeric(icon.title),
    slugAlnum: alphanumeric(icon.slug),
  }))
  .sort((a, b) => a.title.localeCompare(b.title, TITLE_ORDER_LOCALE));

type Query = { text: string; alnum: string };

function matches(entry: SearchEntry, { text, alnum }: Query): boolean {
  if (entry.title.includes(text)) return true;
  // 영문·숫자가 하나도 없는 검색어(기호만)는 제목 비교만 한다. 아니면 빈 문자열이 모든 로고에 들어맞는다.
  if (alnum === '') return false;
  return (
    entry.slug.includes(text) || entry.titleAlnum.includes(alnum) || entry.slugAlnum.includes(alnum)
  );
}

const RANK_EXACT = 0;
const RANK_PREFIX = 1;
const RANK_CONTAINS = 2;

/** 완전히 같은 것 → 앞부분이 같은 것 → 나머지. */
function rankOf(entry: SearchEntry, { text, alnum }: Query): number {
  const names = [entry.title, entry.slug, ...(alnum ? [entry.titleAlnum, entry.slugAlnum] : [])];
  const needles = [text, text, ...(alnum ? [alnum, alnum] : [])];
  if (names.some((name, i) => name === needles[i])) return RANK_EXACT;
  if (names.some((name, i) => name.startsWith(needles[i]!))) return RANK_PREFIX;
  return RANK_CONTAINS;
}

/** 입력으로 로고를 찾는다. 같은 등급은 제목 순이고 limit개까지 돌려준다. */
export function searchTechIcons(query: string, limit: number): TechIconOption[] {
  const text = query.trim().toLowerCase();
  const parsed: Query = { text, alnum: alphanumeric(text) };
  return (
    SEARCH_ENTRIES.filter((entry) => matches(entry, parsed))
      .map((entry) => ({ entry, rank: rankOf(entry, parsed) }))
      // Array.sort는 안정 정렬이라 같은 등급은 위에서 만든 제목 순이 그대로다.
      .sort((a, b) => a.rank - b.rank)
      .slice(0, limit)
      .map(({ entry }) => entry.option)
  );
}

/** 키로 로고를 조회한다. 있는 것만, 받은 순서대로 돌려준다. */
export function pickTechIcons(keys: string[]): TechIconOption[] {
  return keys.flatMap((key) => {
    const icon = ICONS_BY_SLUG.get(key);
    return icon ? [{ key: icon.slug, title: icon.title, path: icon.path }] : [];
  });
}
