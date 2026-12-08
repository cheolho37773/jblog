import { describe, expect, it } from 'vitest';
import { MENUS } from './menus';

/**
 * M3-20 ① 선작성: 공개 메뉴 계산 visibleMenus (지시서 동작 규약 10)와 Menu.key.
 * - null이면 MENUS 전체. 배열이면 같은 key가 isActive: false인 메뉴만 뺀다(Home 포함, 2026-12-08 G2).
 * - 응답에 없는 키는 남기고, 응답의 모르는 키는 무시한다. 순서는 MENUS 그대로. 다 꺼지면 빈 목록.
 * 구현 전에도 컴파일되도록 동적 import와 느슨한 타입으로 읽는다.
 */

type SiteMenuState = { key: string; isActive: boolean };
type VisibleMenus = (siteMenus: readonly SiteMenuState[] | null) => readonly { label: string }[];

async function load(): Promise<VisibleMenus> {
  const loaded = (await import('./menus')) as { visibleMenus?: VisibleMenus };
  if (!loaded.visibleMenus) throw new Error('visibleMenus를 내보내지 않는다');
  return loaded.visibleMenus;
}

const labelsOf = (menus: readonly { label: string }[]) => menus.map((menu) => menu.label);
const ALL_LABELS = ['Home', 'Blog', 'Projects', 'About', 'Contact'];
const state = (key: string, isActive: boolean): SiteMenuState => ({ key, isActive });
const KEYS = ['HOME', 'BLOG', 'PROJECTS', 'ABOUT', 'CONTACT'];
const allOn = () => KEYS.map((key) => state(key, true));

describe('Menu.key (규약 10, 인터페이스)', () => {
  it('key는 HOME·BLOG·PROJECTS·ABOUT·CONTACT 순서다(Home도 키가 있다)', () => {
    const keys = MENUS.map((menu) => (menu as { key?: unknown }).key);

    expect(keys).toEqual(KEYS);
  });

  it('key를 더해도 기존 필드(label·href·match·prefetch) 값은 그대로다', () => {
    const plain = MENUS.map(({ label, href, match, prefetch }) => ({
      label,
      href,
      match,
      prefetch,
    }));

    expect(plain).toEqual([
      { label: 'Home', href: '/', match: 'exact', prefetch: true },
      { label: 'Blog', href: '/blog', match: 'prefix', prefetch: true },
      { label: 'Projects', href: '/projects', match: 'prefix', prefetch: false },
      { label: 'About', href: '/about', match: 'prefix', prefetch: false },
      { label: 'Contact', href: '/about#contact', match: 'none', prefetch: false },
    ]);
  });
});

describe('visibleMenus (규약 10)', () => {
  it('null이면 모든 메뉴를 MENUS 순서로 돌려준다(조회 실패 때의 기본)', async () => {
    const visibleMenus = await load();

    expect(visibleMenus(null)).toEqual(MENUS);
  });

  it('모두 켜짐이면 5개 모두 남는다', async () => {
    const visibleMenus = await load();

    expect(labelsOf(visibleMenus(allOn()))).toEqual(ALL_LABELS);
  });

  it('빈 배열이면(꺼진 메뉴가 없으면) 모두 남는다', async () => {
    const visibleMenus = await load();

    expect(labelsOf(visibleMenus([]))).toEqual(ALL_LABELS);
  });

  it.each([
    ['HOME', 'Home'],
    ['BLOG', 'Blog'],
    ['PROJECTS', 'Projects'],
    ['ABOUT', 'About'],
    ['CONTACT', 'Contact'],
  ])('%s만 꺼지면 %s만 빠지고 순서는 그대로다', async (key, label) => {
    const visibleMenus = await load();
    const siteMenus = allOn().map((item) => (item.key === key ? state(key, false) : item));

    expect(labelsOf(visibleMenus(siteMenus))).toEqual(ALL_LABELS.filter((name) => name !== label));
  });

  it('Home·Blog·Contact가 꺼지면 Projects·About만 남는다', async () => {
    const visibleMenus = await load();
    const siteMenus = [
      state('HOME', false),
      state('BLOG', false),
      state('PROJECTS', true),
      state('ABOUT', true),
      state('CONTACT', false),
    ];

    expect(labelsOf(visibleMenus(siteMenus))).toEqual(['Projects', 'About']);
  });

  it('다섯 개 모두 꺼지면 빈 목록이다', async () => {
    const visibleMenus = await load();
    const siteMenus = KEYS.map((key) => state(key, false));

    expect(visibleMenus(siteMenus)).toEqual([]);
  });

  it('응답에 없는 키는 켜진 것으로 보고 남긴다', async () => {
    const visibleMenus = await load();

    expect(labelsOf(visibleMenus([state('BLOG', false)]))).toEqual([
      'Home',
      'Projects',
      'About',
      'Contact',
    ]);
  });

  it('응답의 모르는 키는 무시한다(꺼져 있어도 어떤 메뉴도 빼지 않는다)', async () => {
    const visibleMenus = await load();

    expect(labelsOf(visibleMenus([state('UNKNOWN', false), state('SIDEBAR', false)]))).toEqual(
      ALL_LABELS,
    );
  });

  it('응답 순서와 상관없이 MENUS 순서를 지킨다', async () => {
    const visibleMenus = await load();
    const siteMenus = [state('CONTACT', true), state('ABOUT', false), state('BLOG', true)];

    expect(labelsOf(visibleMenus(siteMenus))).toEqual(['Home', 'Blog', 'Projects', 'Contact']);
  });

  it('돌려주는 메뉴는 MENUS의 항목 그대로다(href·match·prefetch 보존)', async () => {
    const visibleMenus = await load();

    const result = visibleMenus([state('PROJECTS', false)]);

    expect(result).toEqual(MENUS.filter((menu) => menu.label !== 'Projects'));
  });

  it('입력 배열과 MENUS를 바꾸지 않는다', async () => {
    const visibleMenus = await load();
    const siteMenus = [state('BLOG', false)];
    const before = JSON.stringify(MENUS);

    visibleMenus(siteMenus);

    expect(siteMenus).toEqual([state('BLOG', false)]);
    expect(JSON.stringify(MENUS)).toBe(before);
    expect(MENUS).toHaveLength(5);
  });
});
