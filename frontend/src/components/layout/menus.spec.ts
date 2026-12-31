import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MENUS, RSS_HREF } from './menus';

/**
 * M2-09 ① 단계: 메뉴별 prefetch 값 (#43 복원). `menus.ts`의 전역 `PREFETCH = false`를 없애고
 * 메뉴(`Menu`)마다 `prefetch: boolean`을 갖게 한다. 페이지가 있는 `/blog`만 true였고, M4-06a: `/projects`도 true, M4-07a: `/about`·`/about#contact`도 true(복원).
 */

// 구현 전에도 컴파일되도록 `prefetch` 속성을 느슨한 타입으로 읽는다.
const prefetchOf = (href: string): unknown =>
  (MENUS.find((menu) => menu.href === href) as Record<string, unknown> | undefined)?.prefetch;

describe('메뉴별 prefetch', () => {
  it.each(['/blog', '/projects'])('페이지가 있는 %s는 prefetch한다 (M4-06a 규약 11)', (href) => {
    expect(prefetchOf(href)).toBe(true);
  });

  // M4-07a 규약 15: /about 페이지가 생겼으므로 기본값(true)으로 되돌린다.
  it.each(['/about', '/about#contact'])(
    '페이지가 생긴 %s는 prefetch한다 (M4-07a 규약 15)',
    (href) => {
      expect(prefetchOf(href)).toBe(true);
    },
  );

  it('prefetch를 끈 메뉴는 하나도 없다(페이지가 없는 메뉴가 더는 없다)', () => {
    expect(MENUS.filter((menu) => menu.prefetch === false)).toEqual([]);
  });

  it('menus.ts에 "페이지가 아직 없다"는 낡은 설명이 남아 있지 않다 (M4-07a 규약 15)', () => {
    const source = readFileSync(path.resolve(__dirname, 'menus.ts'), 'utf8');
    expect(source).not.toMatch(/아직 없는 메뉴|M4-07\)로 바꾼다|미리 불러오기가 404/);
  });

  it('모든 메뉴가 prefetch 값을 true/false로 명시한다(전역 값에 기대지 않는다)', () => {
    for (const menu of MENUS) {
      expect(typeof (menu as Record<string, unknown>).prefetch, menu.href).toBe('boolean');
    }
  });

  it('전역 PREFETCH 상수는 더 이상 내보내지 않는다', async () => {
    const menus = (await import('./menus')) as Record<string, unknown>;
    expect('PREFETCH' in menus).toBe(false);
  });

  it('RSS는 메뉴가 아니라 일반 링크 주소다', () => {
    expect(RSS_HREF).toBe('/feed.xml');
    expect(MENUS.some((menu) => menu.href === RSS_HREF)).toBe(false);
  });
});
