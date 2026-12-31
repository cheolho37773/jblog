import * as simpleIcons from 'simple-icons';
import { describe, expect, it, vi } from 'vitest';

/**
 * M4-05c ① 선작성: 기술 아이콘 찾기 findTechIcon (지시서 동작 규약 12).
 * - iconKey를 simple-icons slug와 대조해 { path, hoverColor }를 돌려주고, 없으면 null.
 * - hoverColor(원색)는 상대 휘도가 0.13~0.30일 때만 라이브러리의 값이고, 아니면 null(= text-strong을 쓴다).
 * 기대값은 코드에 hex를 적지 않고 라이브러리 값에서 계산한다.
 * 가정: hoverColor는 라이브러리 hex(6자리)를 그대로 쓰되 '#' 유무는 구현 자유다(비교 때 '#'를 뗀다).
 */

vi.mock('server-only', () => ({}));

type TechIcon = { path: string; hoverColor: string | null };

const MODULE_PATH = './tech-icon';
const MIN_LUMINANCE = 0.13;
const MAX_LUMINANCE = 0.3;
// 경계 근처는 반올림·부등호 포함 여부 해석이 갈릴 수 있어 단언하지 않는다.
const BOUNDARY_MARGIN = 0.005;

async function find(iconKey: string): Promise<TechIcon | null> {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    findTechIcon: (key: string) => TechIcon | null;
  };
  return mod.findTechIcon(iconKey);
}

type LibraryIcon = { slug: string; path: string; hex: string };
const libraryIcons = (Object.values(simpleIcons) as LibraryIcon[]).filter(
  (icon) =>
    typeof icon.slug === 'string' && typeof icon.path === 'string' && typeof icon.hex === 'string',
);
const iconBySlug = (slug: string): LibraryIcon => {
  const icon = libraryIcons.find((candidate) => candidate.slug === slug);
  if (!icon) throw new Error(`simple-icons에 ${slug}가 없다`);
  return icon;
};

function relativeLuminance(hex: string): number {
  const [red, green, blue] = [0, 2, 4].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

const normalizeColor = (color: string | null) => color?.replace('#', '').toUpperCase() ?? null;

describe('findTechIcon: 실제 simple-icons slug', () => {
  it('라이브러리에 아이콘이 충분히 있다(시험 전제)', () => {
    expect(libraryIcons.length).toBeGreaterThan(1000);
  });

  it.each(['typescript', 'nextdotjs', 'react', 'postgresql', 'docker', 'nestjs'])(
    '%s는 라이브러리의 path를 돌려준다',
    async (slug) => {
      const result = await find(slug);

      expect(result).not.toBeNull();
      expect(result!.path).toBe(iconBySlug(slug).path);
    },
  );

  it('typescript는 원색이 허용 범위라 hover 원색을 돌려준다', async () => {
    const icon = iconBySlug('typescript');
    const luminance = relativeLuminance(icon.hex);
    expect(luminance).toBeGreaterThan(MIN_LUMINANCE);
    expect(luminance).toBeLessThan(MAX_LUMINANCE);

    const result = await find('typescript');

    expect(normalizeColor(result!.hoverColor)).toBe(icon.hex.toUpperCase());
  });

  it('nextdotjs는 원색이 검정이라 hover 원색이 없다(null)', async () => {
    const icon = iconBySlug('nextdotjs');
    expect(relativeLuminance(icon.hex)).toBeLessThan(MIN_LUMINANCE);

    const result = await find('nextdotjs');

    expect(result!.hoverColor).toBeNull();
  });

  it('react는 원색이 너무 밝아 hover 원색이 없다(null)', async () => {
    const icon = iconBySlug('react');
    expect(relativeLuminance(icon.hex)).toBeGreaterThan(MAX_LUMINANCE);

    const result = await find('react');

    expect(result!.hoverColor).toBeNull();
  });

  it('모든 simple-icons slug에서 path는 라이브러리 값이고 hover 원색은 휘도 0.13~0.30일 때만 있다', async () => {
    const mismatches: string[] = [];
    for (const icon of libraryIcons) {
      const luminance = relativeLuminance(icon.hex);
      const nearBoundary =
        Math.abs(luminance - MIN_LUMINANCE) < BOUNDARY_MARGIN ||
        Math.abs(luminance - MAX_LUMINANCE) < BOUNDARY_MARGIN;
      const result = await find(icon.slug);
      if (!result || result.path !== icon.path) {
        mismatches.push(`${icon.slug}: path`);
        continue;
      }
      if (nearBoundary) continue;
      const allowed = luminance >= MIN_LUMINANCE && luminance <= MAX_LUMINANCE;
      const expected = allowed ? icon.hex.toUpperCase() : null;
      if (normalizeColor(result.hoverColor) !== expected) mismatches.push(`${icon.slug}: hover`);
    }

    expect(mismatches).toEqual([]);
  });
});

describe('findTechIcon: 모르는 키 (거부)', () => {
  it.each([
    ['라이브러리에 없는 slug', 'definitely-not-an-icon-key'],
    ['빈 문자열', ''],
    ['대문자(정확히 일치해야 한다)', 'TypeScript'],
    ['객체 기본 속성 이름', 'constructor'],
    ['__proto__', '__proto__'],
    ['toString', 'toString'],
  ])('%s는 null이다', async (_name, key) => {
    expect(await find(key)).toBeNull();
  });
});
