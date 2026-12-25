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

type LibraryIcon = { slug: string; path: string; hex: string };

// 전체 아이콘 조회는 서버에서만 한다(server-only). 브라우저 번들에는 쓰는 아이콘만 들어간다.
const ICONS_BY_SLUG: ReadonlyMap<string, LibraryIcon> = new Map(
  (Object.values(simpleIcons) as Partial<LibraryIcon>[])
    .filter(
      (icon): icon is LibraryIcon =>
        typeof icon.slug === 'string' &&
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
