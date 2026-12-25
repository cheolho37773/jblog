import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M4-T3 ① 선작성: 공개 화면 테마 조회 loadPublicTheme (지시서 동작 규약 5).
 * - createServerApi(['site-settings'])로 GET /api/site-settings. 성공하면 publicTheme(LIGHT·DARK·SYSTEM).
 * - 예외(5xx·네트워크)·4xx·data 없음·publicTheme이 세 값 밖이면 'SYSTEM' — 오류 페이지(예외)를 내지 않는다.
 * - React cache로 감싼다. 비밀값·응답 본문을 로그에 남기지 않는다.
 * 서버 전용 모듈이라 server-only와 createServerApi를 가짜로 바꾼다(load-visible-menus.spec과 같은 방식).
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

type LoadPublicTheme = () => Promise<string>;

// 구현 전에도 파일이 컴파일되도록 경로를 변수로 둔다(없으면 각 테스트가 모듈 없음으로 실패한다).
const MODULE_PATH = './load-public-theme';

async function load() {
  vi.resetModules();
  return (await import(/* @vite-ignore */ MODULE_PATH)) as {
    SITE_SETTINGS_CACHE_TAG: string;
    loadPublicTheme: LoadPublicTheme;
  };
}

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

describe('SITE_SETTINGS_CACHE_TAG', () => {
  it('"site-settings"다 (백엔드 캐시 이벤트·재검증 태그와 같다)', async () => {
    const { SITE_SETTINGS_CACHE_TAG } = await load();

    expect(SITE_SETTINGS_CACHE_TAG).toBe('site-settings');
  });
});

describe('loadPublicTheme: 성공', () => {
  it('createServerApi(["site-settings"])로 GET /api/site-settings를 부른다', async () => {
    api.get.mockResolvedValue({ data: { publicTheme: 'DARK' }, response: { status: 200 } });
    const { loadPublicTheme } = await load();

    await loadPublicTheme();

    expect(api.createServerApi).toHaveBeenCalledWith(['site-settings']);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get.mock.calls[0]![0]).toBe('/api/site-settings');
  });

  it.each(['LIGHT', 'DARK', 'SYSTEM'])('응답이 %s이면 그대로 돌려준다', async (publicTheme) => {
    api.get.mockResolvedValue({ data: { publicTheme }, response: { status: 200 } });
    const { loadPublicTheme } = await load();

    await expect(loadPublicTheme()).resolves.toBe(publicTheme);
  });
});

describe('loadPublicTheme: 조회 실패·이상 응답이면 SYSTEM (오류 페이지를 내지 않는다)', () => {
  it('5xx(createServerApi가 던지는 예외)는 SYSTEM으로 대신한다', async () => {
    api.get.mockRejectedValue(new Error('API 서버 오류: 503'));
    const { loadPublicTheme } = await load();

    await expect(loadPublicTheme()).resolves.toBe('SYSTEM');
  });

  it('네트워크 오류는 SYSTEM으로 대신한다', async () => {
    api.get.mockRejectedValue(new TypeError('fetch failed'));
    const { loadPublicTheme } = await load();

    await expect(loadPublicTheme()).resolves.toBe('SYSTEM');
  });

  it('4xx(data 없음, error 있음)는 SYSTEM으로 대신한다', async () => {
    api.get.mockResolvedValue({
      data: undefined,
      error: { code: 'NOT_FOUND' },
      response: { status: 404 },
    });
    const { loadPublicTheme } = await load();

    await expect(loadPublicTheme()).resolves.toBe('SYSTEM');
  });

  it('data가 없으면 SYSTEM으로 대신한다', async () => {
    api.get.mockResolvedValue({ response: { status: 200 } });
    const { loadPublicTheme } = await load();

    await expect(loadPublicTheme()).resolves.toBe('SYSTEM');
  });

  it.each([
    ['세 값 밖 문자열', { publicTheme: 'SEPIA' }],
    ['소문자', { publicTheme: 'dark' }],
    ['publicTheme 없음', {}],
    ['publicTheme이 null', { publicTheme: null }],
    ['publicTheme이 숫자', { publicTheme: 1 }],
    ['객체가 아닌 문자열', 'DARK'],
    ['null', null],
    ['배열', ['DARK']],
  ])('data가 이상하면(%s) SYSTEM으로 대신한다', async (_name, payload) => {
    api.get.mockResolvedValue({ data: payload, response: { status: 200 } });
    const { loadPublicTheme } = await load();

    await expect(loadPublicTheme()).resolves.toBe('SYSTEM');
  });

  it('조회가 실패해도 예외를 던지지 않는다', async () => {
    api.get.mockRejectedValue(new Error('boom'));
    const { loadPublicTheme } = await load();

    await expect(loadPublicTheme()).resolves.toBeDefined();
  });

  it('실패해도 응답 본문을 로그에 남기지 않는다', async () => {
    api.get.mockResolvedValue({
      data: { marker: BODY_MARKER },
      error: { marker: BODY_MARKER },
      response: { status: 502 },
    });
    const { loadPublicTheme } = await load();

    await loadPublicTheme();

    const logged = logSpies.flatMap((spy) => spy.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.some((line) => line.includes(BODY_MARKER))).toBe(false);
  });
});

describe('loadPublicTheme: 한 요청 안에서 조회 1번 (규약 1·5)', () => {
  // React cache를 "같은 함수는 한 번만 실행하는 요청 단위 메모"로 흉내 낸다. 구조(누가 cache를 감쌌는지)가 아니라 동작을 본다.
  async function loadWithRequestCache() {
    vi.resetModules();
    vi.doMock('react', async (importOriginal) => ({
      ...(await importOriginal<typeof import('react')>()),
      cache: <T extends (...args: never[]) => unknown>(fn: T): T => {
        let done = false;
        let value: unknown;
        return ((...args: never[]) => {
          if (!done) {
            done = true;
            value = fn(...args);
          }
          return value;
        }) as T;
      },
    }));
    return (await import(/* @vite-ignore */ MODULE_PATH)) as { loadPublicTheme: LoadPublicTheme };
  }

  afterEach(() => {
    vi.doUnmock('react');
  });

  it('여러 번(순차) 불러도 GET /api/site-settings는 1번이고 결과가 같다', async () => {
    api.get.mockResolvedValue({ data: { publicTheme: 'LIGHT' }, response: { status: 200 } });
    const { loadPublicTheme } = await loadWithRequestCache();

    const results = [await loadPublicTheme(), await loadPublicTheme(), await loadPublicTheme()];

    expect(results).toEqual(['LIGHT', 'LIGHT', 'LIGHT']);
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('동시에 불러도 1번이다', async () => {
    api.get.mockResolvedValue({ data: { publicTheme: 'DARK' }, response: { status: 200 } });
    const { loadPublicTheme } = await loadWithRequestCache();

    await Promise.all([loadPublicTheme(), loadPublicTheme()]);

    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('조회가 실패해도 여러 번 불러도 1번이고 SYSTEM이다', async () => {
    api.get.mockRejectedValue(new Error('API 서버 오류: 503'));
    const { loadPublicTheme } = await loadWithRequestCache();

    await expect(loadPublicTheme()).resolves.toBe('SYSTEM');
    await expect(loadPublicTheme()).resolves.toBe('SYSTEM');

    expect(api.get).toHaveBeenCalledTimes(1);
  });
});
