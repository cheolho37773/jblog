import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  pendingForever,
  type LocationMock,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import { politeText } from '../../../../test/admin/post-editor-harness';

/**
 * M4-T3 ① 선작성: 메뉴 설정 화면의 "공개 화면 테마" 칸 PublicThemeSettings (지시서 동작 규약 8~11).
 * - h2 "공개 화면 테마", 안내 문단(라디오 묶음의 aria-describedby), role="radiogroup"(이름 "공개 화면 테마") 안 radio 3개:
 *   라이트(LIGHT)·다크(DARK)·기기 설정(SYSTEM). "기기 설정" 보조 문구.
 * - 고르면 확인창 없이 PATCH {publicTheme}. 요청 중 라디오 3개 disabled. 낙관적 반영 없음(응답 뒤 선택이 바뀐다 — 실패하면 원래 값).
 * - 성공 aria-live="polite" "공개 화면 테마를 <이름>(으)로 바꿨습니다.", 실패 role="alert", 401은 안내 없음. 안내는 다음 선택 때 지운다.
 * - 불러오기: 로딩 aria-live / 실패 role="alert" / 401 안내 없음. 로딩·실패 중에는 라디오를 그리지 않는다. 세 값 밖이면 SYSTEM으로 보인다.
 * - 캐시: SITE_SETTINGS_QUERY_KEY ['admin','site-settings']. 200이면 응답으로 캐시를 바로 바꾼다.
 * 클릭은 fireEvent(SiteMenuSettings 테스트와 같은 방식). 가짜 서버는 테스트마다 새로 만든다.
 */

const http = installHttpMock();

const nav = vi.hoisted(() => ({
  router: {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => '/admin/settings/menus',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

const SETTINGS_PATH = '/api/admin/site-settings';

const TEXT = {
  heading: '공개 화면 테마',
  description: '공개 사이트에만 적용됩니다. 관리자 화면의 테마는 오른쪽 위 버튼으로 따로 바꿉니다.',
  systemHelp: '방문자 기기의 라이트·다크 설정을 따릅니다.',
  loading: '공개 화면 테마를 불러오고 있습니다…',
  loadFailed: '공개 화면 테마를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  changeFailed: '공개 화면 테마를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const;

const OPTIONS = [
  { name: '라이트', value: 'LIGHT', changedText: '공개 화면 테마를 라이트로 바꿨습니다.' },
  { name: '다크', value: 'DARK', changedText: '공개 화면 테마를 다크로 바꿨습니다.' },
  { name: '기기 설정', value: 'SYSTEM', changedText: '공개 화면 테마를 기기 설정으로 바꿨습니다.' },
] as const;

type Reply = (call: RecordedCall) => Response | Promise<Response>;

const bodyOf = (call: RecordedCall) => JSON.parse(call.body ?? '{}') as Record<string, unknown>;

class FakeSiteSettings {
  publicTheme: string;
  onGet: Reply | undefined;
  onPatch: Reply | undefined;

  constructor(publicTheme: string) {
    this.publicTheme = publicTheme;
  }

  handle(call: RecordedCall): Response | Promise<Response> {
    const path = call.path.split('?')[0]!;
    if (path !== SETTINGS_PATH) return errorResponse(500, 'UNPLANNED');
    if (call.method === 'GET') {
      return this.onGet ? this.onGet(call) : jsonResponse(200, { publicTheme: this.publicTheme });
    }
    if (call.method === 'PATCH') return this.onPatch ? this.onPatch(call) : this.update(call);
    return errorResponse(500, 'UNPLANNED');
  }

  private update(call: RecordedCall): Response {
    this.publicTheme = String(bodyOf(call).publicTheme);
    return jsonResponse(200, { publicTheme: this.publicTheme });
  }
}

function deferred() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { gate, release };
}

let fake: FakeSiteSettings;
let client: QueryClient;
let location: LocationMock;

async function renderSettings() {
  const path = './PublicThemeSettings';
  const loaded = (await import(/* @vite-ignore */ path)) as { PublicThemeSettings: ComponentType };
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <loaded.PublicThemeSettings />
      </QueryClientProvider>,
    );
  });
}

/** 라디오가 그려진 상태로 연다. */
async function openSettings() {
  await renderSettings();
  await screen.findByRole('radio', { name: '라이트' });
}

const callsOf = (method: string) =>
  http.calls.filter((call) => call.method === method && call.path.startsWith(SETTINGS_PATH));
const patchCalls = () => callsOf('PATCH');
const getCalls = () => callsOf('GET');
const radio = (name: string) => screen.getByRole('radio', { name });
const group = () => screen.getByRole('radiogroup', { name: TEXT.heading });
const alerts = () => screen.queryAllByRole('alert').filter((alert) => alert.textContent?.trim());
const checkedName = () =>
  OPTIONS.filter((option) => (radio(option.name) as HTMLInputElement).checked).map(
    (option) => option.name,
  );

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/settings/menus');
  fake = new FakeSiteSettings('SYSTEM');
  http.respondWith((call) => fake.handle(call));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  location.restore();
  client.clear();
});

describe('화면 구성 (규약 8)', () => {
  it('h2 "공개 화면 테마"와 안내 문단을 보인다', async () => {
    await openSettings();

    expect(screen.getByRole('heading', { level: 2, name: TEXT.heading })).toBeInTheDocument();
    expect(screen.getByText(TEXT.description)).toBeInTheDocument();
  });

  it('라디오 묶음(radiogroup)의 이름은 "공개 화면 테마"이고 안내 문단이 aria-describedby로 이어진다', async () => {
    await openSettings();

    const describedBy = group().getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    const description = document.getElementById(describedBy!.split(' ')[0]!);
    expect(description).toHaveTextContent(TEXT.description);
    expect(screen.getAllByText(TEXT.description)).toHaveLength(1);
  });

  it('묶음 안에 input type="radio" 3개가 라이트·다크·기기 설정 순서로 있다', async () => {
    await openSettings();

    const radios = within(group()).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios.map((item) => item.tagName)).toEqual(['INPUT', 'INPUT', 'INPUT']);
    expect(radios.map((item) => item.getAttribute('type'))).toEqual(['radio', 'radio', 'radio']);
    const [light, dark, system] = OPTIONS.map((option) => radio(option.name));
    expect(radios).toEqual([light, dark, system]);
  });

  it.each(OPTIONS)('라디오 "$name"을 이름으로 찾을 수 있다', async ({ name }) => {
    await openSettings();

    expect(radio(name)).toBeInTheDocument();
  });

  it('"기기 설정" 보조 문구를 보이고 라디오 이름에는 섞이지 않는다', async () => {
    await openSettings();

    expect(within(group()).getByText(TEXT.systemHelp)).toBeInTheDocument();
    expect(screen.getAllByText(TEXT.systemHelp)).toHaveLength(1);
    expect(radio('기기 설정')).toBeInTheDocument();
  });

  it('처음에는 안내(alert·성공 문구)가 없다', async () => {
    await openSettings();

    expect(alerts()).toHaveLength(0);
    expect(politeText().trim()).toBe('');
  });

  it('GET /api/admin/site-settings를 쿠키와 함께 한 번 부른다', async () => {
    await openSettings();

    expect(getCalls()).toHaveLength(1);
    expect(getCalls()[0]!.credentials).toBe('include');
  });

  it('처음에는 라디오 3개를 모두 누를 수 있다', async () => {
    await openSettings();

    for (const { name } of OPTIONS) expect(radio(name)).toBeEnabled();
  });
});

describe('서버 값 반영 (규약 10)', () => {
  it.each(OPTIONS)('서버 값이 $value이면 "$name"만 선택돼 있다', async ({ name, value }) => {
    fake.publicTheme = value;
    await openSettings();

    expect(checkedName()).toEqual([name]);
  });

  it.each([
    ['세 값 밖 문자열', { publicTheme: 'SEPIA' }],
    ['소문자', { publicTheme: 'dark' }],
    ['publicTheme 없음', {}],
    ['publicTheme이 null', { publicTheme: null }],
  ])('응답 publicTheme이 이상하면(%s) 기기 설정으로 보인다', async (_name, body) => {
    fake.onGet = () => jsonResponse(200, body);
    await openSettings();

    expect(checkedName()).toEqual(['기기 설정']);
  });
});

describe('불러오기 상태 문구 (규약 10)', () => {
  it('불러오는 동안 aria-live="polite"로 로딩 문구를 보이고 라디오는 그리지 않는다', async () => {
    fake.onGet = () => pendingForever();
    await renderSettings();

    const loading = await screen.findByText(TEXT.loading);
    expect(loading.closest('[aria-live="polite"]')).not.toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('불러오는 동안에도 h2 "공개 화면 테마"는 보인다', async () => {
    fake.onGet = () => pendingForever();
    await renderSettings();

    expect(screen.getByRole('heading', { level: 2, name: TEXT.heading })).toBeInTheDocument();
  });

  it('조회 실패는 role="alert"로 알리고 라디오는 그리지 않는다', async () => {
    fake.onGet = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderSettings();

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('403 조회 실패도 같은 실패 문구를 보인다', async () => {
    fake.onGet = () => errorResponse(403, 'FORBIDDEN');
    await renderSettings();

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
  });

  it('네트워크 오류여도 같은 실패 문구를 보인다', async () => {
    fake.onGet = () => {
      throw new TypeError('Failed to fetch');
    };
    await renderSettings();

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
  });

  it('401(로그인으로 이동 중)은 안내하지 않고 로그인으로 보낸다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    await renderSettings();

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByText(TEXT.loadFailed)).toBeNull();
    expect(alerts()).toHaveLength(0);
  });
});

describe('선택 변경 (규약 9·11)', () => {
  it.each([
    ['LIGHT', '라이트', 'SYSTEM'],
    ['DARK', '다크', 'SYSTEM'],
    ['SYSTEM', '기기 설정', 'DARK'],
  ])(
    '%s("%s")를 고르면 확인창 없이 바로 PATCH {publicTheme}를 CSRF 헤더·쿠키로 보낸다',
    async (value, name, initial) => {
      fake.publicTheme = initial;
      await openSettings();

      fireEvent.click(radio(name));

      await waitFor(() => expect(patchCalls()).toHaveLength(1));
      const [call] = patchCalls();
      expect(call!.path).toBe(SETTINGS_PATH);
      expect(bodyOf(call!)).toEqual({ publicTheme: value });
      expect(hasCsrfHeader(call!)).toBe(true);
      expect(call!.credentials).toBe('include');
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  it.each(OPTIONS)(
    '성공: 안내 "$changedText"를 aria-live="polite"로 보이고 "$name"이 선택된다',
    async ({ name, value, changedText }) => {
      fake.publicTheme = value === 'LIGHT' ? 'DARK' : 'LIGHT';
      await openSettings();

      fireEvent.click(radio(name));

      await waitFor(() => expect(politeText()).toContain(changedText));
      await waitFor(() => expect(checkedName()).toEqual([name]));
      expect(alerts()).toHaveLength(0);
    },
  );

  it('성공 뒤에는 다시 모두 누를 수 있고 다른 값을 또 고를 수 있다', async () => {
    await openSettings();
    fireEvent.click(radio('다크'));
    await waitFor(() => expect(checkedName()).toEqual(['다크']));
    await waitFor(() => expect(radio('라이트')).toBeEnabled());

    fireEvent.click(radio('라이트'));

    await waitFor(() => expect(patchCalls()).toHaveLength(2));
    expect(bodyOf(patchCalls()[1]!)).toEqual({ publicTheme: 'LIGHT' });
    await waitFor(() => expect(politeText()).toContain('공개 화면 테마를 라이트로 바꿨습니다.'));
  });

  it('응답을 받기 전에는 선택을 바꾸지 않는다(낙관적 반영 없음)', async () => {
    const gate = deferred();
    fake.onPatch = async () => {
      await gate.gate;
      return jsonResponse(200, { publicTheme: 'DARK' });
    };
    await openSettings();

    fireEvent.click(radio('다크'));

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(checkedName()).toEqual(['기기 설정']);
    expect(politeText()).not.toContain('공개 화면 테마를 다크로 바꿨습니다.');
    gate.release();
    await waitFor(() => expect(checkedName()).toEqual(['다크']));
  });

  it('요청 중에는 라디오 3개가 모두 disabled이고 끝나면 풀린다', async () => {
    const gate = deferred();
    fake.onPatch = async () => {
      await gate.gate;
      return jsonResponse(200, { publicTheme: 'DARK' });
    };
    await openSettings();

    fireEvent.click(radio('다크'));

    await waitFor(() => expect(radio('다크')).toBeDisabled());
    expect(radio('라이트')).toBeDisabled();
    expect(radio('기기 설정')).toBeDisabled();
    gate.release();
    await waitFor(() => expect(radio('다크')).toBeEnabled());
    expect(radio('라이트')).toBeEnabled();
    expect(radio('기기 설정')).toBeEnabled();
  });

  it('요청 중 다른 값을 눌러도 두 번째 요청이 나가지 않는다', async () => {
    const gate = deferred();
    fake.onPatch = async () => {
      await gate.gate;
      return jsonResponse(200, { publicTheme: 'DARK' });
    };
    await openSettings();

    fireEvent.click(radio('다크'));
    await waitFor(() => expect(radio('다크')).toBeDisabled());
    // 사용자처럼 누른다(disabled 컨트롤은 눌리지 않는다. fireEvent는 jsdom에서 disabled 라디오도 건드린다).
    await userEvent.click(radio('라이트'));
    await userEvent.click(radio('다크'));

    expect(patchCalls()).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(radio('다크')).toBeEnabled());
    expect(patchCalls()).toHaveLength(1);
  });

  it('200이면 응답으로 캐시를 바로 바꾼다(키 ["admin","site-settings"])', async () => {
    await openSettings();
    expect(client.getQueryData(['admin', 'site-settings'])).toEqual({ publicTheme: 'SYSTEM' });

    fireEvent.click(radio('라이트'));

    await waitFor(() =>
      expect(client.getQueryData(['admin', 'site-settings'])).toEqual({ publicTheme: 'LIGHT' }),
    );
  });
});

describe('캐시 반영은 바꾼 필드만 (M4-05b 규약 8)', () => {
  it('테마 저장 응답이 늦게 와서 그 사이 Home 섹션 값이 캐시에 반영돼 있어도, 응답의 옛 Home 값으로 되돌리지 않는다', async () => {
    const gate = deferred();
    fake.onPatch = async () => {
      await gate.gate;
      return jsonResponse(200, {
        publicTheme: 'DARK',
        showHomeProfile: false,
        showHomeTechStacks: false,
        showHomeProjects: false,
      });
    };
    await openSettings();
    fireEvent.click(radio('다크'));
    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    // Home 섹션 스위치 저장이 먼저 끝나 캐시에 반영된 상황.
    act(() => {
      client.setQueryData(['admin', 'site-settings'], {
        publicTheme: 'SYSTEM',
        showHomeProfile: true,
        showHomeTechStacks: true,
        showHomeProjects: false,
      });
    });

    gate.release();

    await waitFor(() => expect(checkedName()).toEqual(['다크']));
    expect(client.getQueryData(['admin', 'site-settings'])).toEqual({
      publicTheme: 'DARK',
      showHomeProfile: true,
      showHomeTechStacks: true,
      showHomeProjects: false,
    });
  });

  it('테마 저장 성공은 캐시의 publicTheme만 바꾸고 Home 섹션 값은 그대로 둔다', async () => {
    fake.onGet = () =>
      jsonResponse(200, {
        publicTheme: 'SYSTEM',
        showHomeProfile: true,
        showHomeTechStacks: false,
        showHomeProjects: true,
      });
    fake.onPatch = () =>
      jsonResponse(200, {
        publicTheme: 'LIGHT',
        showHomeProfile: true,
        showHomeTechStacks: false,
        showHomeProjects: true,
      });
    await openSettings();

    fireEvent.click(radio('라이트'));

    await waitFor(() => expect(checkedName()).toEqual(['라이트']));
    expect(client.getQueryData(['admin', 'site-settings'])).toEqual({
      publicTheme: 'LIGHT',
      showHomeProfile: true,
      showHomeTechStacks: false,
      showHomeProjects: true,
    });
  });
});

describe('변경 실패 (규약 9)', () => {
  it.each([
    [400, 'VALIDATION_FAILED'],
    [403, 'FORBIDDEN'],
    [500, 'INTERNAL_ERROR'],
  ])('%s 응답이면 선택은 원래 값이고 role="alert" 안내를 보인다', async (status, code) => {
    fake.publicTheme = 'LIGHT';
    fake.onPatch = () => errorResponse(status, code);
    await openSettings();

    fireEvent.click(radio('다크'));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.changeFailed);
    expect(checkedName()).toEqual(['라이트']);
    expect(radio('다크')).toBeEnabled();
    expect(politeText()).not.toContain('공개 화면 테마를 다크로 바꿨습니다.');
  });

  it('네트워크 오류여도 선택은 원래 값이고 같은 실패 안내를 보인다', async () => {
    fake.publicTheme = 'LIGHT';
    fake.onPatch = () => {
      throw new TypeError('Failed to fetch');
    };
    await openSettings();

    fireEvent.click(radio('기기 설정'));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.changeFailed);
    expect(checkedName()).toEqual(['라이트']);
    expect(radio('기기 설정')).toBeEnabled();
  });

  it('실패하면 캐시도 그대로다', async () => {
    fake.publicTheme = 'LIGHT';
    fake.onPatch = () => errorResponse(500, 'INTERNAL_ERROR');
    await openSettings();

    fireEvent.click(radio('다크'));

    await screen.findByRole('alert');
    expect(client.getQueryData(['admin', 'site-settings'])).toEqual({ publicTheme: 'LIGHT' });
  });

  it('401이면 안내 없이 로그인으로 보내고 선택은 그대로다', async () => {
    fake.publicTheme = 'LIGHT';
    fake.onPatch = () => errorResponse(401, 'UNAUTHORIZED');
    http.respondWith((call) =>
      call.path.startsWith('/api/auth/refresh')
        ? errorResponse(401, 'UNAUTHORIZED')
        : fake.handle(call),
    );
    await openSettings();

    fireEvent.click(radio('다크'));

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(alerts()).toHaveLength(0);
    expect(screen.queryByText(TEXT.changeFailed)).toBeNull();
    expect(checkedName()).toEqual(['라이트']);
  });

  it('실패 뒤 다시 고르면 다시 요청한다(재시도)', async () => {
    fake.onPatch = () => errorResponse(500, 'INTERNAL_ERROR');
    await openSettings();
    fireEvent.click(radio('다크'));
    await screen.findByRole('alert');

    fake.onPatch = undefined;
    fireEvent.click(radio('다크'));

    await waitFor(() => expect(patchCalls()).toHaveLength(2));
    await waitFor(() => expect(checkedName()).toEqual(['다크']));
  });
});

describe('안내 지우기 (규약 9)', () => {
  it('성공 안내는 다음 선택을 누른 직후(응답 전) 사라진다', async () => {
    await openSettings();
    fireEvent.click(radio('다크'));
    await waitFor(() => expect(politeText()).toContain('공개 화면 테마를 다크로 바꿨습니다.'));
    const gate = deferred();
    fake.onPatch = async () => {
      await gate.gate;
      return jsonResponse(200, { publicTheme: 'LIGHT' });
    };
    await waitFor(() => expect(radio('라이트')).toBeEnabled());

    fireEvent.click(radio('라이트'));

    await waitFor(() => expect(patchCalls()).toHaveLength(2));
    expect(politeText()).not.toContain('공개 화면 테마를 다크로 바꿨습니다.');
    gate.release();
    await waitFor(() => expect(politeText()).toContain('공개 화면 테마를 라이트로 바꿨습니다.'));
  });

  it('실패 안내는 다음 선택을 누른 직후(응답 전) 사라진다', async () => {
    fake.onPatch = () => errorResponse(500, 'INTERNAL_ERROR');
    await openSettings();
    fireEvent.click(radio('다크'));
    await screen.findByRole('alert');
    const gate = deferred();
    fake.onPatch = async () => {
      await gate.gate;
      return jsonResponse(200, { publicTheme: 'LIGHT' });
    };

    fireEvent.click(radio('라이트'));

    await waitFor(() => expect(alerts()).toHaveLength(0));
    gate.release();
    await waitFor(() => expect(politeText()).toContain('공개 화면 테마를 라이트로 바꿨습니다.'));
  });
});
