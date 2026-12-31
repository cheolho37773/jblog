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
 * M4-05b ① 선작성: 메뉴 설정 화면의 "Home 포트폴리오 섹션" 칸 HomeSectionSettings (지시서 동작 규약 1~8).
 * - h2 "Home 포트폴리오 섹션", 안내 문단(group의 aria-describedby), role="group" 안 role="switch" 3개:
 *   프로필 소개 표시(showHomeProfile)·기술 로고 표시(showHomeTechStacks)·대표 프로젝트 표시(showHomeProjects). ul·li 없음.
 * - 누르면 확인창 없이 PATCH에 그 필드 하나만. 요청 중에는 그 스위치만 disabled. 낙관적 반영 없음.
 * - 성공 aria-live="polite", 실패 role="alert", 401 안내 없음. 안내는 이 칸에서 다음 스위치를 누를 때 지운다.
 * - 불러오기: SITE_SETTINGS_QUERY_KEY 공유, 로딩 aria-live / 실패 role="alert". 필드가 없거나 true가 아니면 꺼짐.
 * - 캐시: 응답 전체가 아니라 그 요청이 바꾼 필드만 합친다(응답이 뒤바뀌어도 다른 값이 되돌아가지 않는다).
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
const CACHE_KEY = ['admin', 'site-settings'];

const TEXT = {
  heading: 'Home 포트폴리오 섹션',
  description:
    '켠 섹션만 Home에 나옵니다. 켜도 입력한 내용이 없으면 보이지 않습니다. About·Projects 페이지에는 영향이 없습니다.',
  loading: 'Home 섹션 설정을 불러오고 있습니다…',
  loadFailed: 'Home 섹션 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  changeFailed: 'Home 섹션 설정을 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const;

type SectionKey = 'showHomeProfile' | 'showHomeTechStacks' | 'showHomeProjects';

const SECTIONS = [
  {
    key: 'showHomeProfile',
    name: '프로필 소개 표시',
    row: '프로필 소개',
    shown: '프로필 소개를 Home에 표시합니다.',
    hidden: '프로필 소개를 Home에서 숨겼습니다.',
  },
  {
    key: 'showHomeTechStacks',
    name: '기술 로고 표시',
    row: '기술 로고',
    shown: '기술 로고를 Home에 표시합니다.',
    hidden: '기술 로고를 Home에서 숨겼습니다.',
  },
  {
    key: 'showHomeProjects',
    name: '대표 프로젝트 표시',
    row: '대표 프로젝트',
    shown: '대표 프로젝트를 Home에 표시합니다.',
    hidden: '대표 프로젝트를 Home에서 숨겼습니다.',
  },
] as const;

type Reply = (call: RecordedCall) => Response | Promise<Response>;
type Flags = Record<SectionKey, boolean>;

const bodyOf = (call: RecordedCall) => JSON.parse(call.body ?? '{}') as Record<string, unknown>;

class FakeSiteSettings {
  publicTheme = 'SYSTEM';
  flags: Flags = { showHomeProfile: false, showHomeTechStacks: false, showHomeProjects: false };
  onGet: Reply | undefined;
  onPatch: Reply | undefined;

  handle(call: RecordedCall): Response | Promise<Response> {
    const path = call.path.split('?')[0]!;
    if (path !== SETTINGS_PATH) return errorResponse(500, 'UNPLANNED');
    if (call.method === 'GET') return this.onGet ? this.onGet(call) : this.snapshotResponse();
    if (call.method === 'PATCH') return this.onPatch ? this.onPatch(call) : this.update(call);
    return errorResponse(500, 'UNPLANNED');
  }

  snapshot() {
    return { publicTheme: this.publicTheme, ...this.flags };
  }

  private snapshotResponse() {
    return jsonResponse(200, this.snapshot());
  }

  private update(call: RecordedCall): Response {
    const sent = bodyOf(call);
    for (const { key } of SECTIONS) {
      if (typeof sent[key] === 'boolean') this.flags[key] = sent[key];
    }
    return this.snapshotResponse();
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
  const path = './HomeSectionSettings';
  const loaded = (await import(/* @vite-ignore */ path)) as { HomeSectionSettings: ComponentType };
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <loaded.HomeSectionSettings />
      </QueryClientProvider>,
    );
  });
}

/** 스위치가 그려진 상태로 연다. */
async function openSettings() {
  await renderSettings();
  await screen.findByRole('switch', { name: SECTIONS[0].name });
}

const callsOf = (method: string) =>
  http.calls.filter((call) => call.method === method && call.path.startsWith(SETTINGS_PATH));
const patchCalls = () => callsOf('PATCH');
const getCalls = () => callsOf('GET');
const toggle = (name: string) => screen.getByRole('switch', { name });
const group = () => screen.getByRole('group', { name: TEXT.heading });
const alerts = () => screen.queryAllByRole('alert').filter((alert) => alert.textContent?.trim());
const states = () =>
  SECTIONS.map((section) => toggle(section.name).getAttribute('aria-checked') === 'true');

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/settings/menus');
  fake = new FakeSiteSettings();
  http.respondWith((call) => fake.handle(call));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  location.restore();
  client.clear();
});

describe('화면 구성 (규약 1~3)', () => {
  it('h2 "Home 포트폴리오 섹션"과 안내 문단을 보인다', async () => {
    await openSettings();

    expect(screen.getByRole('heading', { level: 2, name: TEXT.heading })).toBeInTheDocument();
    expect(screen.getByText(TEXT.description)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('묶음(role="group")의 이름은 "Home 포트폴리오 섹션"이고 안내 문단이 aria-describedby로 이어진다', async () => {
    await openSettings();

    const describedBy = group().getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!.split(' ')[0]!)).toHaveTextContent(
      TEXT.description,
    );
    expect(screen.getAllByText(TEXT.description)).toHaveLength(1);
  });

  it('묶음 안에 button role="switch" 3개가 프로필 소개·기술 로고·대표 프로젝트 순서로 있다', async () => {
    await openSettings();

    const switches = within(group()).getAllByRole('switch');
    expect(switches).toHaveLength(3);
    expect(switches.map((item) => item.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON']);
    expect(switches.map((item) => item.getAttribute('type'))).toEqual([
      'button',
      'button',
      'button',
    ]);
    expect(switches.map((item) => item.getAttribute('aria-label'))).toEqual(
      SECTIONS.map((section) => section.name),
    );
  });

  it.each(SECTIONS)('행 글자 "$row"를 보인다', async ({ row }) => {
    await openSettings();

    expect(within(group()).getByText(row)).toBeInTheDocument();
  });

  it('ul·li(목록)를 쓰지 않는다 — 메뉴 목록과 구분된다', async () => {
    await openSettings();

    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(document.querySelector('ul, li')).toBeNull();
  });

  it('스위치는 메뉴 스위치와 같은 모양(공용 Switch: h-7 w-12, 꺼짐 bg-switch-off)이다', async () => {
    await openSettings();

    for (const { name } of SECTIONS) {
      const className = toggle(name).className;
      for (const token of ['h-7', 'w-12', 'rounded-full', 'after:-inset-2', 'bg-switch-off']) {
        expect(className).toContain(token);
      }
    }
  });

  it('처음에는 안내(alert·성공 문구)가 없고 스위치 3개를 모두 누를 수 있다', async () => {
    await openSettings();

    expect(alerts()).toHaveLength(0);
    expect(politeText().trim()).toBe('');
    for (const { name } of SECTIONS) expect(toggle(name)).toBeEnabled();
  });
});

describe('불러오기 (규약 6·7)', () => {
  it('GET /api/admin/site-settings를 쿠키와 함께 한 번 부른다', async () => {
    await openSettings();

    expect(getCalls()).toHaveLength(1);
    expect(getCalls()[0]!.credentials).toBe('include');
  });

  it('테마 칸과 같은 캐시 키 ["admin","site-settings"]에 응답을 담는다', async () => {
    fake.flags.showHomeTechStacks = true;
    await openSettings();

    expect(client.getQueryData(CACHE_KEY)).toEqual(fake.snapshot());
  });

  it.each([
    ['모두 꺼짐', [false, false, false]],
    ['프로필만 켜짐', [true, false, false]],
    ['기술 로고만 켜짐', [false, true, false]],
    ['대표 프로젝트만 켜짐', [false, false, true]],
    ['모두 켜짐', [true, true, true]],
  ])('서버 값이 %s이면 스위치 aria-checked가 그대로다', async (_name, expected) => {
    fake.flags = {
      showHomeProfile: expected[0]!,
      showHomeTechStacks: expected[1]!,
      showHomeProjects: expected[2]!,
    };
    await openSettings();

    expect(states()).toEqual(expected);
  });

  it.each([
    ['세 필드 없음', { publicTheme: 'SYSTEM' }],
    ['null', { showHomeProfile: null, showHomeTechStacks: null, showHomeProjects: null }],
    [
      '문자열 "true"',
      { showHomeProfile: 'true', showHomeTechStacks: 'true', showHomeProjects: 'true' },
    ],
    ['숫자 1', { showHomeProfile: 1, showHomeTechStacks: 1, showHomeProjects: 1 }],
  ])('필드가 없거나 true가 아니면(%s) 꺼짐으로 본다', async (_name, body) => {
    fake.onGet = () => jsonResponse(200, body);
    await openSettings();

    expect(states()).toEqual([false, false, false]);
  });

  it('일부 필드만 없으면 그 스위치만 꺼짐이다', async () => {
    fake.onGet = () => jsonResponse(200, { publicTheme: 'SYSTEM', showHomeTechStacks: true });
    await openSettings();

    expect(states()).toEqual([false, true, false]);
  });

  it('불러오는 동안 aria-live="polite"로 로딩 문구를 보이고 스위치·묶음은 그리지 않는다', async () => {
    fake.onGet = () => pendingForever();
    await renderSettings();

    const loading = await screen.findByText(TEXT.loading);
    expect(loading.closest('[aria-live="polite"]')).not.toBeNull();
    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('불러오는 동안에도 h2와 안내 문단은 보인다', async () => {
    fake.onGet = () => pendingForever();
    await renderSettings();

    await screen.findByText(TEXT.loading);
    expect(screen.getByRole('heading', { level: 2, name: TEXT.heading })).toBeInTheDocument();
    expect(screen.getByText(TEXT.description)).toBeInTheDocument();
  });

  it('조회가 실패해도 h2와 안내 문단은 보인다', async () => {
    fake.onGet = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderSettings();

    await screen.findByRole('alert');
    expect(screen.getByRole('heading', { level: 2, name: TEXT.heading })).toBeInTheDocument();
    expect(screen.getByText(TEXT.description)).toBeInTheDocument();
  });

  it.each([
    [500, 'INTERNAL_ERROR'],
    [403, 'FORBIDDEN'],
  ])(
    '조회가 %s로 실패하면 role="alert" 실패 문구를 보이고 스위치는 그리지 않는다',
    async (status, code) => {
      fake.onGet = () => errorResponse(status, code);
      await renderSettings();

      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
      expect(screen.queryByRole('group')).toBeNull();
      expect(screen.queryByRole('switch')).toBeNull();
    },
  );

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
    expect(screen.queryByRole('switch')).toBeNull();
  });
});

describe('켜기·끄기 (규약 4·5)', () => {
  it.each(SECTIONS)(
    '"$name"을 켜면 확인창 없이 PATCH에 {$key: true} 하나만 CSRF 헤더·쿠키로 보낸다',
    async ({ name, key }) => {
      await openSettings();

      fireEvent.click(toggle(name));

      await waitFor(() => expect(patchCalls()).toHaveLength(1));
      const [call] = patchCalls();
      expect(call!.path).toBe(SETTINGS_PATH);
      expect(bodyOf(call!)).toEqual({ [key]: true });
      expect(hasCsrfHeader(call!)).toBe(true);
      expect(call!.credentials).toBe('include');
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  it.each(SECTIONS)('"$name"을 끄면 PATCH에 {$key: false} 하나만 보낸다', async ({ name, key }) => {
    fake.flags = { showHomeProfile: true, showHomeTechStacks: true, showHomeProjects: true };
    await openSettings();

    fireEvent.click(toggle(name));

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(bodyOf(patchCalls()[0]!)).toEqual({ [key]: false });
  });

  it.each(SECTIONS)(
    '성공(켜기): "$shown"를 aria-live="polite"로 알리고 그 스위치만 켜진다',
    async ({ name, shown, key }) => {
      await openSettings();

      fireEvent.click(toggle(name));

      await waitFor(() => expect(politeText()).toContain(shown));
      expect(states()).toEqual(SECTIONS.map((section) => section.key === key));
      expect(alerts()).toHaveLength(0);
    },
  );

  it.each(SECTIONS)(
    '성공(끄기): "$hidden"를 알리고 그 스위치만 꺼진다',
    async ({ name, hidden, key }) => {
      fake.flags = { showHomeProfile: true, showHomeTechStacks: true, showHomeProjects: true };
      await openSettings();

      fireEvent.click(toggle(name));

      await waitFor(() => expect(politeText()).toContain(hidden));
      expect(states()).toEqual(SECTIONS.map((section) => section.key !== key));
    },
  );

  it('켰을 때도 데이터가 있는지 따로 조회하지 않는다(site-settings 밖 요청 없음)', async () => {
    await openSettings();

    fireEvent.click(toggle('대표 프로젝트 표시'));

    await waitFor(() => expect(politeText()).toContain('대표 프로젝트를 Home에 표시합니다.'));
    expect(http.calls.every((call) => call.path.startsWith(SETTINGS_PATH))).toBe(true);
    expect(getCalls()).toHaveLength(1);
  });

  it('성공하면 캐시의 그 필드가 바뀌고 다른 값은 그대로다', async () => {
    fake.publicTheme = 'DARK';
    fake.flags.showHomeProjects = true;
    await openSettings();

    fireEvent.click(toggle('프로필 소개 표시'));

    await waitFor(() =>
      expect(client.getQueryData(CACHE_KEY)).toEqual({
        publicTheme: 'DARK',
        showHomeProfile: true,
        showHomeTechStacks: false,
        showHomeProjects: true,
      }),
    );
  });

  it('응답을 받기 전에는 값을 바꾸지 않는다(낙관적 반영 없음)', async () => {
    const hold = deferred();
    fake.onPatch = async (call) => {
      await hold.gate;
      return jsonResponse(200, { ...fake.snapshot(), ...bodyOf(call) });
    };
    await openSettings();

    fireEvent.click(toggle('기술 로고 표시'));

    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    expect(toggle('기술 로고 표시')).toHaveAttribute('aria-checked', 'false');
    expect(politeText()).not.toContain('기술 로고를 Home에 표시합니다.');
    hold.release();
    await waitFor(() => expect(toggle('기술 로고 표시')).toHaveAttribute('aria-checked', 'true'));
  });

  it('요청 중에는 눌린 스위치만 disabled이고 다른 스위치는 쓸 수 있으며 끝나면 풀린다', async () => {
    const hold = deferred();
    fake.onPatch = async (call) => {
      await hold.gate;
      return jsonResponse(200, { ...fake.snapshot(), ...bodyOf(call) });
    };
    await openSettings();

    fireEvent.click(toggle('프로필 소개 표시'));

    await waitFor(() => expect(toggle('프로필 소개 표시')).toBeDisabled());
    expect(toggle('기술 로고 표시')).toBeEnabled();
    expect(toggle('대표 프로젝트 표시')).toBeEnabled();
    hold.release();
    await waitFor(() => expect(toggle('프로필 소개 표시')).toBeEnabled());
  });

  it('같은 스위치를 요청 중에 다시 눌러도 중복 요청이 나가지 않는다', async () => {
    const hold = deferred();
    fake.onPatch = async (call) => {
      await hold.gate;
      return jsonResponse(200, { ...fake.snapshot(), ...bodyOf(call) });
    };
    await openSettings();

    fireEvent.click(toggle('프로필 소개 표시'));
    await waitFor(() => expect(toggle('프로필 소개 표시')).toBeDisabled());
    await userEvent.click(toggle('프로필 소개 표시'));
    await userEvent.click(toggle('프로필 소개 표시'));

    expect(patchCalls()).toHaveLength(1);
    hold.release();
    await waitFor(() => expect(toggle('프로필 소개 표시')).toBeEnabled());
    expect(patchCalls()).toHaveLength(1);
  });

  it('같은 틱에 같은 스위치를 두 번 눌러도 요청은 한 번이다', async () => {
    await openSettings();
    const button = toggle('기술 로고 표시');

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(politeText()).toContain('기술 로고를 Home에 표시합니다.'));
    expect(patchCalls()).toHaveLength(1);
  });

  it('요청 중에 다른 스위치를 누르면 그 필드 하나만 담은 요청이 따로 나간다', async () => {
    const hold = deferred();
    fake.onPatch = async (call) => {
      if ('showHomeProfile' in bodyOf(call)) await hold.gate;
      return jsonResponse(200, { ...fake.snapshot(), ...bodyOf(call) });
    };
    await openSettings();

    fireEvent.click(toggle('프로필 소개 표시'));
    await waitFor(() => expect(toggle('프로필 소개 표시')).toBeDisabled());
    fireEvent.click(toggle('대표 프로젝트 표시'));

    await waitFor(() => expect(patchCalls()).toHaveLength(2));
    expect(patchCalls().map(bodyOf)).toEqual([
      { showHomeProfile: true },
      { showHomeProjects: true },
    ]);
    hold.release();
    await waitFor(() => expect(states()).toEqual([true, false, true]));
  });

  it.each(SECTIONS)(
    '키보드: "$name"에 포커스를 두고 Enter를 누르면 켜진다',
    async ({ name, key }) => {
      await openSettings();
      const user = userEvent.setup();

      toggle(name).focus();
      await user.keyboard('{Enter}');

      await waitFor(() => expect(patchCalls()).toHaveLength(1));
      expect(bodyOf(patchCalls()[0]!)).toEqual({ [key]: true });
    },
  );

  it('키보드: Space로도 켜고 끌 수 있고 Tab으로 다음 스위치로 간다', async () => {
    await openSettings();
    const user = userEvent.setup();

    await user.tab();
    expect(toggle('프로필 소개 표시')).toHaveFocus();
    await user.keyboard(' ');
    await waitFor(() => expect(toggle('프로필 소개 표시')).toHaveAttribute('aria-checked', 'true'));
    await waitFor(() => expect(toggle('프로필 소개 표시')).toBeEnabled());
    await user.tab();

    expect(toggle('기술 로고 표시')).toHaveFocus();
    expect(patchCalls()).toHaveLength(1);
  });
});

describe('저장 실패 (규약 5)', () => {
  it.each([
    [400, 'VALIDATION_FAILED'],
    [403, 'FORBIDDEN'],
    [500, 'INTERNAL_ERROR'],
  ])('%s 응답이면 값은 원래대로이고 role="alert" 안내를 보인다', async (status, code) => {
    fake.flags.showHomeTechStacks = true;
    fake.onPatch = () => errorResponse(status, code);
    await openSettings();

    fireEvent.click(toggle('프로필 소개 표시'));
    fireEvent.click(toggle('기술 로고 표시'));

    const failures = await screen.findAllByRole('alert');
    expect(failures.at(0)).toHaveTextContent(TEXT.changeFailed);
    await waitFor(() => expect(states()).toEqual([false, true, false]));
    for (const { name } of SECTIONS) expect(toggle(name)).toBeEnabled();
    expect(politeText()).not.toContain('Home에 표시합니다.');
    expect(politeText()).not.toContain('Home에서 숨겼습니다.');
  });

  it('네트워크 오류여도 원래 값이고 같은 실패 안내를 보인다', async () => {
    fake.onPatch = () => {
      throw new TypeError('Failed to fetch');
    };
    await openSettings();

    fireEvent.click(toggle('대표 프로젝트 표시'));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.changeFailed);
    expect(states()).toEqual([false, false, false]);
    expect(toggle('대표 프로젝트 표시')).toBeEnabled();
  });

  it('실패하면 캐시도 그대로다', async () => {
    fake.onPatch = () => errorResponse(500, 'INTERNAL_ERROR');
    await openSettings();

    fireEvent.click(toggle('프로필 소개 표시'));

    await screen.findByRole('alert');
    expect(client.getQueryData(CACHE_KEY)).toEqual(fake.snapshot());
  });

  it('401이면 안내 없이 로그인으로 보내고 값은 그대로다', async () => {
    fake.onPatch = () => errorResponse(401, 'UNAUTHORIZED');
    http.respondWith((call) =>
      call.path.startsWith('/api/auth/refresh')
        ? errorResponse(401, 'UNAUTHORIZED')
        : fake.handle(call),
    );
    await openSettings();

    fireEvent.click(toggle('프로필 소개 표시'));

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(alerts()).toHaveLength(0);
    expect(screen.queryByText(TEXT.changeFailed)).toBeNull();
    expect(states()).toEqual([false, false, false]);
  });

  it('실패 뒤 다시 누르면 다시 요청하고 성공하면 실패 안내가 사라진다', async () => {
    fake.onPatch = () => errorResponse(500, 'INTERNAL_ERROR');
    await openSettings();
    fireEvent.click(toggle('프로필 소개 표시'));
    await screen.findByRole('alert');

    fake.onPatch = undefined;
    fireEvent.click(toggle('프로필 소개 표시'));

    await waitFor(() => expect(patchCalls()).toHaveLength(2));
    await waitFor(() => expect(toggle('프로필 소개 표시')).toHaveAttribute('aria-checked', 'true'));
    expect(alerts()).toHaveLength(0);
  });
});

describe('안내 지우기 (규약 5)', () => {
  it('성공 안내는 다음 스위치를 누른 직후(응답 전) 사라진다', async () => {
    await openSettings();
    fireEvent.click(toggle('프로필 소개 표시'));
    await waitFor(() => expect(politeText()).toContain('프로필 소개를 Home에 표시합니다.'));
    const hold = deferred();
    fake.onPatch = async (call) => {
      await hold.gate;
      return jsonResponse(200, { ...fake.snapshot(), ...bodyOf(call) });
    };
    await waitFor(() => expect(toggle('기술 로고 표시')).toBeEnabled());

    fireEvent.click(toggle('기술 로고 표시'));

    await waitFor(() => expect(patchCalls()).toHaveLength(2));
    expect(politeText()).not.toContain('프로필 소개를 Home에 표시합니다.');
    hold.release();
    await waitFor(() => expect(politeText()).toContain('기술 로고를 Home에 표시합니다.'));
  });

  it('실패 안내는 다음 스위치를 누른 직후(응답 전) 사라진다', async () => {
    fake.onPatch = () => errorResponse(500, 'INTERNAL_ERROR');
    await openSettings();
    fireEvent.click(toggle('프로필 소개 표시'));
    await screen.findByRole('alert');
    const hold = deferred();
    fake.onPatch = async (call) => {
      await hold.gate;
      return jsonResponse(200, { ...fake.snapshot(), ...bodyOf(call) });
    };

    fireEvent.click(toggle('대표 프로젝트 표시'));

    await waitFor(() => expect(alerts()).toHaveLength(0));
    hold.release();
    await waitFor(() => expect(politeText()).toContain('대표 프로젝트를 Home에 표시합니다.'));
  });
});

describe('응답이 뒤바뀌어도 다른 값이 되돌아가지 않는다 (규약 8)', () => {
  /** 두 PATCH를 각각 붙잡았다가 원하는 순서로 정해진 응답(전체 설정, 요청 시점 스냅샷)을 돌려준다. */
  function holdBoth(replies: { profile: Record<string, unknown>; techs: Record<string, unknown> }) {
    const profile = deferred();
    const techs = deferred();
    fake.onPatch = async (call) => {
      const sent = bodyOf(call);
      if ('showHomeProfile' in sent) {
        await profile.gate;
        return jsonResponse(200, replies.profile);
      }
      await techs.gate;
      return jsonResponse(200, replies.techs);
    };
    return { profile, techs };
  }

  const base = { publicTheme: 'SYSTEM', showHomeProjects: false };

  it('프로필 → 기술 로고 순으로 눌렀는데 기술 로고 응답이 먼저 오고 프로필 응답(옛 기술 로고 꺼짐)이 나중에 와도 둘 다 켜져 있다', async () => {
    const { profile, techs } = holdBoth({
      profile: { ...base, showHomeProfile: true, showHomeTechStacks: false },
      techs: { ...base, showHomeProfile: false, showHomeTechStacks: true },
    });
    await openSettings();
    fireEvent.click(toggle('프로필 소개 표시'));
    fireEvent.click(toggle('기술 로고 표시'));
    await waitFor(() => expect(patchCalls()).toHaveLength(2));

    techs.release();
    await waitFor(() => expect(toggle('기술 로고 표시')).toHaveAttribute('aria-checked', 'true'));
    profile.release();
    await waitFor(() => expect(toggle('프로필 소개 표시')).toHaveAttribute('aria-checked', 'true'));

    await waitFor(() => expect(toggle('프로필 소개 표시')).toBeEnabled());
    expect(states()).toEqual([true, true, false]);
    expect(client.getQueryData(CACHE_KEY)).toMatchObject({
      showHomeProfile: true,
      showHomeTechStacks: true,
    });
  });

  it('프로필 응답이 먼저 오고 기술 로고 응답(옛 프로필 꺼짐)이 나중에 와도 둘 다 켜져 있다', async () => {
    const { profile, techs } = holdBoth({
      profile: { ...base, showHomeProfile: true, showHomeTechStacks: false },
      techs: { ...base, showHomeProfile: false, showHomeTechStacks: true },
    });
    await openSettings();
    fireEvent.click(toggle('프로필 소개 표시'));
    fireEvent.click(toggle('기술 로고 표시'));
    await waitFor(() => expect(patchCalls()).toHaveLength(2));

    profile.release();
    await waitFor(() => expect(toggle('프로필 소개 표시')).toHaveAttribute('aria-checked', 'true'));
    techs.release();
    await waitFor(() => expect(toggle('기술 로고 표시')).toHaveAttribute('aria-checked', 'true'));

    await waitFor(() => expect(toggle('기술 로고 표시')).toBeEnabled());
    expect(states()).toEqual([true, true, false]);
    expect(client.getQueryData(CACHE_KEY)).toMatchObject({
      showHomeProfile: true,
      showHomeTechStacks: true,
    });
  });

  it('한 스위치의 응답이 다른 스위치의 서버 값을 내려도(옛 스냅샷) 사용자가 방금 켠 값은 유지된다', async () => {
    // 서버에는 대표 프로젝트가 이미 켜져 있었는데 기술 로고 응답이 옛 스냅샷(대표 프로젝트 꺼짐)으로 와도 화면은 응답이 바꾼 필드만 따른다.
    fake.flags.showHomeProjects = true;
    fake.onPatch = () =>
      jsonResponse(200, {
        publicTheme: 'SYSTEM',
        showHomeProfile: false,
        showHomeTechStacks: true,
        showHomeProjects: false,
      });
    await openSettings();

    fireEvent.click(toggle('기술 로고 표시'));

    await waitFor(() => expect(toggle('기술 로고 표시')).toHaveAttribute('aria-checked', 'true'));
    expect(toggle('대표 프로젝트 표시')).toHaveAttribute('aria-checked', 'true');
  });

  it('저장 응답이 처리되는 동안 늦게 도착한 옛 조회 응답이 방금 반영한 값을 되돌리지 않는다(조회 취소 유지)', async () => {
    await openSettings();
    const lateGet = deferred();
    fake.onGet = async () => {
      await lateGet.gate;
      return jsonResponse(200, {
        publicTheme: 'SYSTEM',
        showHomeProfile: false,
        showHomeTechStacks: false,
        showHomeProjects: false,
      });
    };
    void client.invalidateQueries({ queryKey: CACHE_KEY });
    await waitFor(() => expect(getCalls()).toHaveLength(2));

    fireEvent.click(toggle('프로필 소개 표시'));
    await waitFor(() => expect(toggle('프로필 소개 표시')).toHaveAttribute('aria-checked', 'true'));
    lateGet.release();

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(toggle('프로필 소개 표시')).toHaveAttribute('aria-checked', 'true');
  });
});

const SECTION_ICON_CLASS = {
  showHomeProfile: 'lucide-user',
  showHomeTechStacks: 'lucide-cpu',
  showHomeProjects: 'lucide-layout-grid',
} as const;

describe('M4-U9a 카드와 스위치 줄 (규약 4·5)', () => {
  const cardOf = (inner: HTMLElement) =>
    inner.closest<HTMLElement>('[class*="border-admin-line"]') as HTMLElement;

  it('h2 "Home 포트폴리오 섹션"은 카드 안에 있고 설명·묶음이 h2 뒤에 온다', async () => {
    await openSettings();

    const title = screen.getByRole('heading', { level: 2, name: TEXT.heading });
    const card = cardOf(title);
    expect(card).not.toBeNull();
    expect(title.className).toContain('text-b4-medium');
    expect(title.className).toContain('text-strong');
    expect(card).toContainElement(screen.getByText(TEXT.description));
    expect(card).toContainElement(group());
    const description = screen.getByText(TEXT.description);
    expect(description.className).toContain('text-b5');
    expect(description.className).toContain('text-muted');
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(title, description)).toBe(true);
    expect(follows(description, group())).toBe(true);
  });

  it('묶음 자체의 테두리·둥근 모서리는 없고 max-w-2xl도 없다', async () => {
    await openSettings();

    const classes = group().className.split(/\s+/);
    expect(classes).not.toContain('border');
    expect(classes).not.toContain('rounded-lg');
    expect(document.querySelector('.max-w-2xl')).toBeNull();
  });

  it.each(SECTIONS)(
    '"$row" 줄: 장식 아이콘 20·이름 text-b4-medium·스위치 한 개',
    async ({ key, name, row }) => {
      await openSettings();

      const line = toggle(name).parentElement as HTMLElement;
      const icon = line.querySelector('svg');
      expect(icon, `${row} 아이콘`).not.toBeNull();
      expect(icon!.getAttribute('class')).toContain(SECTION_ICON_CLASS[key]);
      expect(icon).toHaveAttribute('aria-hidden', 'true');
      expect(icon).toHaveAttribute('width', '20');
      expect(icon!.getAttribute('class')).toContain('text-muted');
      expect(within(line).getByText(row, { exact: true }).className).toContain('text-b4-medium');
      expect(within(line).getAllByRole('switch')).toHaveLength(1);
    },
  );

  it('로딩 중과 실패에도 h2 카드 안에 문구가 있다 (규약 7)', async () => {
    fake.onGet = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderSettings();

    const failure = await screen.findByText(TEXT.loadFailed);
    expect(cardOf(screen.getByRole('heading', { level: 2, name: TEXT.heading }))).toContainElement(
      failure,
    );
  });
});
