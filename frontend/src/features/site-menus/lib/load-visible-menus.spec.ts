import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MENUS } from '@/components/layout/menus';

/**
 * M3-20 ① 선작성: 공개 메뉴 조회 loadVisibleMenus (지시서 동작 규약 11).
 * - createServerApi(['site-menus'])로 GET /api/site-menus. 성공하면 visibleMenus(응답).
 * - 예외(5xx·네트워크)·4xx·data 없음·배열 아님이면 모든 메뉴 — 오류 페이지(예외)를 내지 않는다.
 * - React cache로 감싼다. 비밀값·응답 본문을 로그에 남기지 않는다.
 * 서버 전용 모듈이라 server-only와 createServerApi를 가짜로 바꾼다.
 */

vi.mock('server-only', () => ({}));

const api = vi.hoisted(() => ({
  get: vi.fn(),
  createServerApi: vi.fn(),
}));

vi.mock('@/lib/api/server', () => ({
  createServerApi: (...args: unknown[]) => {
    api.createServerApi(...args);
    return { GET: api.get };
  },
}));

type LoadVisibleMenus = () => Promise<readonly { label: string }[]>;

// 구현 전에도 파일이 컴파일되도록 경로를 변수로 둔다(없으면 각 테스트가 모듈 없음으로 실패한다).
const MODULE_PATH = './load-visible-menus';

async function load() {
  vi.resetModules();
  const loaded = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    SITE_MENU_CACHE_TAG: string;
    loadVisibleMenus: LoadVisibleMenus;
  };
  return loaded;
}

const labelsOf = (menus: readonly { label: string }[]) => menus.map((menu) => menu.label);
const ALL_LABELS = MENUS.map((menu) => menu.label);
const KEYS = ['HOME', 'BLOG', 'PROJECTS', 'ABOUT', 'CONTACT'];
const state = (key: string, isActive: boolean) => ({ key, isActive });
const BODY_MARKER = 'dummy-body-marker-not-secret';

let logSpies: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  api.get.mockReset();
  api.createServerApi.mockReset();
  logSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  );
});

afterEach(() => {
  logSpies.forEach((spy) => spy.mockRestore());
});

describe('SITE_MENU_CACHE_TAG', () => {
  it('"site-menus"다 (백엔드 캐시 이벤트·재검증 태그와 같다)', async () => {
    const { SITE_MENU_CACHE_TAG } = await load();

    expect(SITE_MENU_CACHE_TAG).toBe('site-menus');
  });
});

describe('loadVisibleMenus: 성공', () => {
  it('createServerApi(["site-menus"])로 GET /api/site-menus를 부른다', async () => {
    api.get.mockResolvedValue({ data: [], response: { status: 200 } });
    const { loadVisibleMenus } = await load();

    await loadVisibleMenus();

    expect(api.createServerApi).toHaveBeenCalledWith(['site-menus']);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get.mock.calls[0]![0]).toBe('/api/site-menus');
  });

  it('모두 켜짐이면 5개 메뉴를 돌려준다', async () => {
    api.get.mockResolvedValue({
      data: KEYS.map((key) => state(key, true)),
      response: { status: 200 },
    });
    const { loadVisibleMenus } = await load();

    expect(labelsOf(await loadVisibleMenus())).toEqual(ALL_LABELS);
  });

  it('꺼진 메뉴는 Home도 빼고 나머지는 순서대로 남긴다', async () => {
    api.get.mockResolvedValue({
      data: [
        state('HOME', false),
        state('BLOG', false),
        state('PROJECTS', true),
        state('ABOUT', true),
        state('CONTACT', false),
      ],
      response: { status: 200 },
    });
    const { loadVisibleMenus } = await load();

    expect(labelsOf(await loadVisibleMenus())).toEqual(['Projects', 'About']);
  });

  it('다섯 개 모두 꺼지면 빈 목록이다', async () => {
    api.get.mockResolvedValue({
      data: KEYS.map((key) => state(key, false)),
      response: { status: 200 },
    });
    const { loadVisibleMenus } = await load();

    expect(labelsOf(await loadVisibleMenus())).toEqual([]);
  });
});

describe('loadVisibleMenus: 조회 실패면 모든 메뉴 (오류 페이지를 내지 않는다)', () => {
  it('5xx(createServerApi가 던지는 예외)는 모든 메뉴로 대신한다', async () => {
    api.get.mockRejectedValue(new Error('API 서버 오류: 503'));
    const { loadVisibleMenus } = await load();

    await expect(loadVisibleMenus()).resolves.toEqual(MENUS);
  });

  it('네트워크 오류는 모든 메뉴로 대신한다', async () => {
    api.get.mockRejectedValue(new TypeError('fetch failed'));
    const { loadVisibleMenus } = await load();

    await expect(loadVisibleMenus()).resolves.toEqual(MENUS);
  });

  it('4xx(data 없음, error 있음)는 모든 메뉴로 대신한다', async () => {
    api.get.mockResolvedValue({
      data: undefined,
      error: { code: 'NOT_FOUND' },
      response: { status: 404 },
    });
    const { loadVisibleMenus } = await load();

    await expect(loadVisibleMenus()).resolves.toEqual(MENUS);
  });

  it('data가 없으면 모든 메뉴로 대신한다', async () => {
    api.get.mockResolvedValue({ response: { status: 200 } });
    const { loadVisibleMenus } = await load();

    await expect(loadVisibleMenus()).resolves.toEqual(MENUS);
  });

  it.each([
    ['객체', { menus: [] }],
    ['문자열', 'not-an-array'],
    ['숫자', 7],
    ['null', null],
  ])('data가 배열이 아니면(%s) 모든 메뉴로 대신한다', async (_name, notArray) => {
    api.get.mockResolvedValue({ data: notArray, response: { status: 200 } });
    const { loadVisibleMenus } = await load();

    await expect(loadVisibleMenus()).resolves.toEqual(MENUS);
  });

  it('조회가 실패해도 예외를 던지지 않는다', async () => {
    api.get.mockRejectedValue(new Error('boom'));
    const { loadVisibleMenus } = await load();

    await expect(loadVisibleMenus()).resolves.toBeDefined();
  });

  it('실패해도 응답 본문을 로그에 남기지 않는다', async () => {
    api.get.mockResolvedValue({
      data: { marker: BODY_MARKER },
      error: { marker: BODY_MARKER },
      response: { status: 502 },
    });
    const { loadVisibleMenus } = await load();

    await loadVisibleMenus();

    const logged = logSpies.flatMap((spy) => spy.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.some((line) => line.includes(BODY_MARKER))).toBe(false);
  });
});

describe('loadVisibleMenus: React cache (규약 11)', () => {
  it('react의 cache로 한 번 감싼 함수를 내보낸다(한 요청 안에서 한 번만 조회)', async () => {
    vi.resetModules();
    const cacheSpy = vi.fn(<T extends (...args: never[]) => unknown>(fn: T) => fn);
    vi.doMock('react', async (importOriginal) => ({
      ...(await importOriginal<typeof import('react')>()),
      cache: cacheSpy,
    }));
    api.get.mockResolvedValue({ data: [], response: { status: 200 } });

    const loaded = (await import(/* @vite-ignore */ MODULE_PATH)) as {
      loadVisibleMenus: LoadVisibleMenus;
    };

    expect(cacheSpy).toHaveBeenCalledTimes(1);
    expect(typeof cacheSpy.mock.calls[0]![0]).toBe('function');
    expect(loaded.loadVisibleMenus).toBe(cacheSpy.mock.results[0]!.value);
    vi.doUnmock('react');
  });
});
