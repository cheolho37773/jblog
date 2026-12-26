import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M4-05c ① 선작성: Home 섹션 표시 설정 loadHomeSections (지시서 동작 규약 1).
 * - 테마와 같은 조회 한 번(GET /api/site-settings, 태그 site-settings)에서 읽는다.
 * - 값이 `=== true`일 때만 켜짐. 조회 실패·4xx·빠진 필드는 셋 다(또는 해당 필드만) 꺼짐이고 예외를 던지지 않는다.
 * - loadPublicTheme의 동작은 그대로이고, 같은 요청 안에서 둘을 함께 불러도 설정 요청은 1번이다.
 * 서버 전용 모듈이라 server-only와 createServerApi를 가짜로 바꾼다(load-public-theme.spec과 같은 방식).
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

type HomeSections = { profile: boolean; techStacks: boolean; projects: boolean };

// 구현 전에도 파일이 컴파일되도록 경로를 변수로 둔다(없으면 각 테스트가 모듈 없음으로 실패한다).
const SECTIONS_PATH = './load-home-sections';
const THEME_PATH = './load-public-theme';

async function load() {
  vi.resetModules();
  return (await import(/* @vite-ignore */ SECTIONS_PATH)) as {
    loadHomeSections: () => Promise<HomeSections>;
  };
}

const ALL_OFF: HomeSections = { profile: false, techStacks: false, projects: false };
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

function respond(body: unknown) {
  api.get.mockResolvedValue({ data: body, response: { status: 200 } });
}

describe('loadHomeSections: 성공', () => {
  it('createServerApi(["site-settings"])로 GET /api/site-settings를 한 번 부른다', async () => {
    respond({ publicTheme: 'SYSTEM' });
    const { loadHomeSections } = await load();

    await loadHomeSections();

    expect(api.createServerApi).toHaveBeenCalledWith(['site-settings']);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get.mock.calls[0]![0]).toBe('/api/site-settings');
  });

  it('세 필드가 모두 true이면 세 섹션이 모두 켜진다', async () => {
    respond({
      publicTheme: 'SYSTEM',
      showHomeProfile: true,
      showHomeTechStacks: true,
      showHomeProjects: true,
    });
    const { loadHomeSections } = await load();

    await expect(loadHomeSections()).resolves.toEqual({
      profile: true,
      techStacks: true,
      projects: true,
    });
  });

  it.each([
    ['showHomeProfile', { profile: true, techStacks: false, projects: false }],
    ['showHomeTechStacks', { profile: false, techStacks: true, projects: false }],
    ['showHomeProjects', { profile: false, techStacks: false, projects: true }],
  ])('%s만 true이면 그 섹션만 켜진다', async (field, expected) => {
    respond({
      publicTheme: 'SYSTEM',
      showHomeProfile: false,
      showHomeTechStacks: false,
      showHomeProjects: false,
      [field]: true,
    });
    const { loadHomeSections } = await load();

    await expect(loadHomeSections()).resolves.toEqual(expected);
  });

  it('세 필드가 모두 false이면 모두 꺼짐이다', async () => {
    respond({
      publicTheme: 'DARK',
      showHomeProfile: false,
      showHomeTechStacks: false,
      showHomeProjects: false,
    });
    const { loadHomeSections } = await load();

    await expect(loadHomeSections()).resolves.toEqual(ALL_OFF);
  });
});

describe('loadHomeSections: 엄격한 true만 켜짐 (규약 1)', () => {
  it.each([
    ['문자열 "true"', 'true'],
    ['숫자 1', 1],
    ['객체', {}],
    ['null', null],
    ['문자열 "TRUE"', 'TRUE'],
  ])('값이 %s이면 꺼짐이다', async (_name, value) => {
    respond({
      showHomeProfile: value,
      showHomeTechStacks: value,
      showHomeProjects: value,
    });
    const { loadHomeSections } = await load();

    await expect(loadHomeSections()).resolves.toEqual(ALL_OFF);
  });

  it('빠진 필드는 그 섹션만 꺼짐이고 나머지는 값을 따른다', async () => {
    respond({ publicTheme: 'SYSTEM', showHomeProfile: true });
    const { loadHomeSections } = await load();

    await expect(loadHomeSections()).resolves.toEqual({
      profile: true,
      techStacks: false,
      projects: false,
    });
  });
});

describe('loadHomeSections: 조회 실패·이상 응답이면 모두 꺼짐 (예외 없음)', () => {
  it('5xx(createServerApi가 던지는 예외)는 모두 꺼짐이다', async () => {
    api.get.mockRejectedValue(new Error('API 서버 오류: 503'));
    const { loadHomeSections } = await load();

    await expect(loadHomeSections()).resolves.toEqual(ALL_OFF);
  });

  it('네트워크 오류는 모두 꺼짐이다', async () => {
    api.get.mockRejectedValue(new TypeError('fetch failed'));
    const { loadHomeSections } = await load();

    await expect(loadHomeSections()).resolves.toEqual(ALL_OFF);
  });

  it('4xx(data 없음, error 있음)는 모두 꺼짐이다', async () => {
    api.get.mockResolvedValue({
      data: undefined,
      error: { code: 'NOT_FOUND' },
      response: { status: 404 },
    });
    const { loadHomeSections } = await load();

    await expect(loadHomeSections()).resolves.toEqual(ALL_OFF);
  });

  it.each([
    ['data 없음', undefined],
    ['null', null],
    ['문자열', 'on'],
    ['배열', [true, true, true]],
  ])('data가 %s이면 모두 꺼짐이다', async (_name, payload) => {
    api.get.mockResolvedValue({ data: payload, response: { status: 200 } });
    const { loadHomeSections } = await load();

    await expect(loadHomeSections()).resolves.toEqual(ALL_OFF);
  });

  it('실패해도 응답 본문을 로그에 남기지 않는다', async () => {
    api.get.mockResolvedValue({
      data: { marker: BODY_MARKER },
      error: { marker: BODY_MARKER },
      response: { status: 502 },
    });
    const { loadHomeSections } = await load();

    await loadHomeSections();

    const logged = logSpies.flatMap((spy) => spy.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.some((line) => line.includes(BODY_MARKER))).toBe(false);
  });
});

describe('테마와 같은 조회 한 번 (규약 1)', () => {
  // 한 요청 안에서 같은 함수를 여러 번 부르면 한 번만 실행하는 React cache를 흉내 낸다(인자 없는 함수용).
  // 두 로더가 같은 cache 함수를 나눠 써야 요청이 1번이 된다. 구현이 React cache를 쓴다는 가정이다.
  async function loadBothWithRequestCache() {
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
    const sections = (await import(/* @vite-ignore */ SECTIONS_PATH)) as {
      loadHomeSections: () => Promise<HomeSections>;
    };
    const theme = (await import(/* @vite-ignore */ THEME_PATH)) as {
      loadPublicTheme: () => Promise<string>;
    };
    return { ...sections, ...theme };
  }

  afterEach(() => {
    vi.doUnmock('react');
  });

  it('테마를 먼저 읽고 섹션을 읽어도 GET /api/site-settings는 1번이다', async () => {
    respond({ publicTheme: 'DARK', showHomeProfile: true });
    const { loadHomeSections, loadPublicTheme } = await loadBothWithRequestCache();

    await expect(loadPublicTheme()).resolves.toBe('DARK');
    await expect(loadHomeSections()).resolves.toMatchObject({ profile: true });

    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('섹션을 먼저 읽고 테마를 읽어도 GET /api/site-settings는 1번이다', async () => {
    respond({ publicTheme: 'LIGHT', showHomeProjects: true });
    const { loadHomeSections, loadPublicTheme } = await loadBothWithRequestCache();

    await expect(loadHomeSections()).resolves.toMatchObject({ projects: true });
    await expect(loadPublicTheme()).resolves.toBe('LIGHT');

    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('동시에 불러도 1번이다', async () => {
    respond({ publicTheme: 'SYSTEM', showHomeTechStacks: true });
    const { loadHomeSections, loadPublicTheme } = await loadBothWithRequestCache();

    await Promise.all([loadHomeSections(), loadPublicTheme()]);

    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('조회가 실패하면 테마는 SYSTEM, 섹션은 모두 꺼짐이고 요청은 1번이다', async () => {
    api.get.mockRejectedValue(new Error('API 서버 오류: 500'));
    const { loadHomeSections, loadPublicTheme } = await loadBothWithRequestCache();

    await expect(loadPublicTheme()).resolves.toBe('SYSTEM');
    await expect(loadHomeSections()).resolves.toEqual(ALL_OFF);

    expect(api.get).toHaveBeenCalledTimes(1);
  });
});
