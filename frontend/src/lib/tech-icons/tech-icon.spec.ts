import * as simpleIcons from 'simple-icons';
import { describe, expect, it, vi } from 'vitest';

/**
 * M4-08a ① 선작성: 로고 검색·조회 searchTechIcons·pickTechIcons (지시서 동작 규약 11~14·18,
 * "테스트 대상 인터페이스" lib/tech-icons/tech-icon.ts). findTechIcon은 features/profile/lib에서 옮긴 것이고 이전 경로는 다시 내보낸다.
 *
 * 규약 13: 대소문자 무시, 제목·slug에 검색어 포함 또는 영문·숫자만 남긴 값끼리 포함이면 일치(nodejs·node.js 모두 Node.js).
 *   순서는 완전히 같은 것 → 앞부분이 같은 것 → 나머지, 같은 등급은 제목 순.
 * 규약 13의 보충(오케스트레이터 확정): 결과의 key는 API의 ^[a-z0-9]+$에 맞는 것만 준다(slug에 `_`가 든 spring_creators 등은 저장이 안 되므로 뺀다).
 * 라이브러리(16.38)에 java·aws·amazon·csharp·openai 로고는 없다. 기대값은 라이브러리에서 읽거나 위 사실에 기댄다.
 */

vi.mock('server-only', () => ({}));

type TechIconOption = { key: string; title: string; path: string };
interface TechIconModule {
  searchTechIcons(query: string, limit: number): TechIconOption[];
  pickTechIcons(keys: string[]): TechIconOption[];
  findTechIcon(key: string): { path: string; hoverColor: string | null } | null;
}

async function load(): Promise<TechIconModule> {
  const path = './tech-icon';
  return (await import(/* @vite-ignore */ path)) as TechIconModule;
}

type LibraryIcon = { slug: string; title: string; path: string };
const libraryIcons = (Object.values(simpleIcons) as Partial<LibraryIcon>[]).filter(
  (icon): icon is LibraryIcon =>
    typeof icon.slug === 'string' &&
    typeof icon.title === 'string' &&
    typeof icon.path === 'string',
);
const API_KEY_PATTERN = /^[a-z0-9]+$/;
const keysOf = (options: TechIconOption[]) => options.map((option) => option.key);
const alnum = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

describe('searchTechIcons: 일치 규칙 (규약 13)', () => {
  it('시험 전제: 라이브러리에 아이콘이 충분하고 `_`가 든 slug가 있으며 java·aws·csharp·openai 로고는 없다', () => {
    const slugs = new Set(libraryIcons.map((icon) => icon.slug));

    expect(libraryIcons.length).toBeGreaterThan(1000);
    expect(slugs.has('spring_creators')).toBe(true);
    for (const missing of ['java', 'aws', 'amazon', 'csharp', 'openai']) {
      expect(slugs.has(missing), missing).toBe(false);
    }
  });

  it('결과는 key·title·path를 라이브러리 값 그대로 담는다', async () => {
    const { searchTechIcons } = await load();
    const react = libraryIcons.find((icon) => icon.slug === 'react')!;

    const found = searchTechIcons('react', 50).find((option) => option.key === 'react');

    expect(found).toEqual({ key: 'react', title: react.title, path: react.path });
  });

  it.each(['react', 'REACT', 'React'])('대소문자를 구분하지 않는다: %s', async (query) => {
    const { searchTechIcons } = await load();

    expect(keysOf(searchTechIcons(query, 50))).toContain('react');
  });

  it.each(['nodejs', 'node.js', 'Node.JS', 'node js'])(
    '"%s"로 검색해도 Node.js(nodedotjs)가 나온다',
    async (query) => {
      const { searchTechIcons } = await load();

      expect(keysOf(searchTechIcons(query, 12))).toContain('nodedotjs');
    },
  );

  it('slug에만 든 검색어로도 찾는다(제목에는 없는 nextdotjs ← "dotjs")', async () => {
    const { searchTechIcons } = await load();

    expect(keysOf(searchTechIcons('nextdotjs', 12))).toContain('nextdotjs');
  });

  it('제목에 든 검색어로 찾는다(제목 "Spring Boot" ← "boot")', async () => {
    const { searchTechIcons } = await load();

    expect(keysOf(searchTechIcons('boot', 50))).toContain('springboot');
  });

  it('맞는 것이 없으면 빈 배열이다(라이브러리에 없는 java 로고 이름 그대로는 JavaScript만 걸린다)', async () => {
    const { searchTechIcons } = await load();

    expect(searchTechIcons('zzzzqqqq-no-such-icon', 12)).toEqual([]);
    expect(keysOf(searchTechIcons('aws', 12))).toEqual([]);
    expect(keysOf(searchTechIcons('csharp', 12))).toEqual([]);
  });

  it('영문·숫자가 하나도 없는 검색어는 제목 비교만 한다(기호만으로 모든 로고가 걸리지 않는다)', async () => {
    const { searchTechIcons } = await load();

    const found = searchTechIcons('...', 3000);

    expect(found.length).toBeLessThan(libraryIcons.length / 10);
    for (const option of found) {
      expect(option.title.toLowerCase()).toContain('...');
      expect(alnum('...')).toBe('');
    }
  });
});

describe('searchTechIcons: 순서·개수 (규약 13)', () => {
  it('spring: 완전히 같은 것 → 앞부분이 같은 것(제목 순) → 나머지 순이다', async () => {
    const { searchTechIcons } = await load();

    // spring_creators는 `_` 때문에 빠진다. 앞부분이 같은 Spring Boot < Spring Security는 제목 순.
    expect(keysOf(searchTechIcons('spring', 20))).toEqual([
      'spring',
      'springboot',
      'springsecurity',
      'teespring',
    ]);
  });

  it('react: 완전히 같은 react가 맨 앞이고 앞부분이 같은 것들이 중간에 든 것(preact)보다 앞선다', async () => {
    const { searchTechIcons } = await load();

    const keys = keysOf(searchTechIcons('react', 100));

    expect(keys[0]).toBe('react');
    expect(keys.indexOf('reactrouter')).toBeLessThan(keys.indexOf('preact'));
    expect(keys.indexOf('reactquery')).toBeLessThan(keys.indexOf('createreactapp'));
  });

  it('limit만큼만 돌려준다', async () => {
    const { searchTechIcons } = await load();

    expect(searchTechIcons('a', 5)).toHaveLength(5);
    expect(searchTechIcons('a', 12)).toHaveLength(12);
    expect(searchTechIcons('react', 3)).toHaveLength(3);
  });

  it('limit이 있어도 정렬 앞쪽을 자른다(react 1개면 react)', async () => {
    const { searchTechIcons } = await load();

    expect(keysOf(searchTechIcons('react', 1))).toEqual(['react']);
  });

  it('돌려주는 key는 모두 ^[a-z0-9]+$에 맞는다(`_`가 든 spring_creators 등은 뺀다)', async () => {
    const { searchTechIcons } = await load();

    for (const query of ['spring', 'graphite', 'backstage', 'hive', 'a']) {
      for (const option of searchTechIcons(query, 3000)) {
        expect(option.key, `${query} → ${option.key}`).toMatch(API_KEY_PATTERN);
      }
    }
    expect(keysOf(searchTechIcons('spring', 20))).not.toContain('spring_creators');
  });

  it('같은 검색은 같은 결과다(순서가 흔들리지 않는다)', async () => {
    const { searchTechIcons } = await load();

    expect(searchTechIcons('type', 12)).toEqual(searchTechIcons('type', 12));
  });
});

describe('pickTechIcons (규약 14)', () => {
  it('있는 키만, 받은 순서대로 돌려준다', async () => {
    const { pickTechIcons } = await load();

    const picked = pickTechIcons(['typescript', 'no-such-icon', 'react', 'java']);

    expect(keysOf(picked)).toEqual(['typescript', 'react']);
  });

  it('title·path는 라이브러리 값 그대로다', async () => {
    const { pickTechIcons } = await load();
    const ts = libraryIcons.find((icon) => icon.slug === 'typescript')!;

    expect(pickTechIcons(['typescript'])).toEqual([
      { key: 'typescript', title: ts.title, path: ts.path },
    ]);
  });

  it('빈 배열이면 빈 배열이다', async () => {
    const { pickTechIcons } = await load();

    expect(pickTechIcons([])).toEqual([]);
  });

  it('대소문자가 다른 키는 맞는 것으로 치지 않는다(키는 slug 그대로 대조한다)', async () => {
    const { pickTechIcons } = await load();

    expect(pickTechIcons(['React', 'TYPESCRIPT'])).toEqual([]);
  });
});

describe('findTechIcon: 옮긴 뒤에도 같다 (규약 18)', () => {
  it('새 위치에서 react의 path와 hoverColor를 돌려주고 없는 키는 null이다', async () => {
    const { findTechIcon } = await load();
    const react = libraryIcons.find((icon) => icon.slug === 'react')!;

    expect(findTechIcon('react')?.path).toBe(react.path);
    expect(findTechIcon('no-such-icon')).toBeNull();
  });

  it('이전 경로(features/profile/lib/tech-icon)도 같은 함수를 다시 내보낸다', async () => {
    const { findTechIcon } = await load();
    const oldPath = '../../features/profile/lib/tech-icon';

    const old = (await import(/* @vite-ignore */ oldPath)) as TechIconModule;

    expect(old.findTechIcon).toBe(findTechIcon);
  });
});
