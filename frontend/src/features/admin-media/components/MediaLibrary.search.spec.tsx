import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import {
  deferred,
  documentNamed,
  FakeLibraryMedia,
  imageNamed,
  MEDIA_PATH,
  ORIGIN,
  uploadOf,
} from '../../../../test/admin/media-library-harness';
import {
  imageFile,
  installNodeFormData,
  politeText,
} from '../../../../test/admin/post-editor-harness';

/**
 * M4-U8d ① 선작성: 관리자 미디어 화면의 파일 이름 검색 (지시서 동작 규약 2~9·11).
 * - 검색 칸 searchbox "파일 이름 검색". 입력을 멈춘 뒤 300ms, Enter는 바로 주소(q)를 바꾼다. 주소가 원천이라 조회도 따라간다.
 * - 주소 순서 kind·unused·q·page. 검색하면 1쪽, 탭·"미사용만"·쪽을 바꿔도 검색어는 유지된다.
 * - 가짜 타이머는 저장소의 기존 방식(shouldAdvanceTime + userEvent advanceTimers)을 따른다.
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
  pathname: '/admin/media',
  searchParams: new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => nav.pathname,
  useSearchParams: () => nav.searchParams,
  redirect: vi.fn(),
}));

const REFRESH_PATH = '/api/auth/refresh';
const DEBOUNCE_MS = 300;
const NO_RESULT = '검색 결과가 없습니다.';
const LOADING = '미디어 목록을 불러오고 있습니다…';

let fake: FakeLibraryMedia;
let client: QueryClient;
let location: LocationMock;
let restoreFormData: () => void;
let rerenderLibrary: () => void = () => {};
let unmountLibrary: () => void = () => {};

async function renderLibrary(search = '') {
  nav.searchParams = new URLSearchParams(search);
  const path = './MediaLibrary';
  const { MediaLibrary } = (await import(/* @vite-ignore */ path)) as {
    MediaLibrary: ComponentType;
  };
  const element = () => (
    <QueryClientProvider client={client}>
      <MediaLibrary />
    </QueryClientProvider>
  );
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = render(element());
  });
  rerenderLibrary = () => view!.rerender(element());
  unmountLibrary = () => view!.unmount();
}

function followRouter(href: unknown) {
  const url = new URL(String(href), ORIGIN);
  nav.pathname = url.pathname;
  nav.searchParams = new URLSearchParams(url.search);
  queueMicrotask(() => act(() => rerenderLibrary()));
}

/** 주소창을 직접 바꾼 것(뒤로·앞으로 가기)처럼 쿼리를 바꾸고 다시 그린다. */
async function goTo(search: string) {
  nav.searchParams = new URLSearchParams(search);
  await act(async () => rerenderLibrary());
}

const pushed = () => nav.router.push.mock.calls.map(([href]) => String(href));
const replaced = () => nav.router.replace.mock.calls.map(([href]) => String(href));
const navigated = () => [...pushed(), ...replaced()];
const listCalls = () => http.callsTo(MEDIA_PATH, 'GET');
const queryOfCall = (index: number) => new URL(listCalls()[index]!.path, ORIGIN).searchParams;
const lastListQuery = () => queryOfCall(listCalls().length - 1);
const searchbox = () => screen.getByRole('searchbox', { name: '파일 이름 검색' });
const titles = () => [...document.querySelectorAll('li h2')].map((heading) => heading.textContent);
const button = (name: string) => screen.getByRole('button', { name });
const tab = (name: string) => screen.getByRole('tab', { name });
const checkbox = () => screen.getByRole('checkbox', { name: '미사용만' });

const named = (prefix: string, count: number, kind: 'image' | 'document' = 'image') =>
  Array.from({ length: count }, (_, index) => {
    const name = `${prefix}-${String(index + 1).padStart(2, '0')}`;
    return kind === 'image' ? imageNamed(`${name}.png`) : documentNamed(`${name}.pdf`);
  });

/** 앞 검색어 그대로 두고 한 글자 쳐서 입력 칸에 글자를 넣는다(제출·타이머는 호출 쪽이 정한다). */
function setText(value: string) {
  fireEvent.change(searchbox(), { target: { value } });
}

function submit() {
  fireEvent.submit(screen.getByRole('search'));
}

function useFakeClock() {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function idle(ms = 30) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

beforeEach(async () => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/media');
  restoreFormData = await installNodeFormData();
  nav.pathname = '/admin/media';
  nav.searchParams = new URLSearchParams();
  nav.router.push.mockReset();
  nav.router.replace.mockReset();
  nav.router.push.mockImplementation(followRouter);
  nav.router.replace.mockImplementation(followRouter);
  fake = new FakeLibraryMedia();
  http.respondWith((call) => fake.handle(call));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

afterEach(() => {
  vi.useRealTimers();
  restoreFormData();
  location.restore();
  client.clear();
  Reflect.deleteProperty(navigator, 'clipboard');
});

// ───────────────────────── 구조·배치 순서 (규약 10) ─────────────────────────

describe('검색 칸 구조 (규약 1·10)', () => {
  it('form[role=search] 안에 이름·placeholder가 "파일 이름 검색"인 검색 칸이 있다', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary();

    const input = searchbox();
    expect(input).toHaveAttribute('type', 'search');
    expect(input).toHaveAttribute('placeholder', '파일 이름 검색');
    expect(screen.getByRole('search')).toContainElement(input);
  });

  it('DOM 순서는 탭 → "미사용만" → 검색 칸이고 검색 칸은 Tab으로 닿는다', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary();

    const follows = (earlier: Element, later: Element) =>
      Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(tab('문서'), checkbox())).toBe(true);
    expect(follows(checkbox(), searchbox())).toBe(true);
    expect(searchbox().tabIndex).toBeGreaterThanOrEqual(0);
  });
});

// ───────────────────────── 찾는 때·주소 (규약 2·3) ─────────────────────────

describe('찾는 때와 주소 (규약 2·3)', () => {
  it('Enter는 바로 /admin/media?q=… 로 이동하고 그 검색어로 조회한다', async () => {
    fake.items = [...named('cache', 2), imageNamed('other.png')];
    await renderLibrary();
    await screen.findByText('other.png');

    setText('cache');
    submit();

    expect(pushed()).toEqual(['/admin/media?q=cache']);
    await waitFor(() => expect(lastListQuery().get('q')).toBe('cache'));
    expect(lastListQuery().get('page')).toBe('1');
    await waitFor(() => expect(titles()).toEqual(['cache-01.png', 'cache-02.png']));
  });

  it('입력을 멈춘 뒤 300ms에 한 번 이동한다(그 전에는 이동도 조회도 없다)', async () => {
    const actor = useFakeClock();
    fake.items = [imageNamed('cache-a.png')];
    await renderLibrary();
    await screen.findByText('cache-a.png');
    const before = listCalls().length;

    await actor.type(searchbox(), 'cache');
    await advance(DEBOUNCE_MS - 100);
    expect(navigated()).toEqual([]);
    expect(listCalls()).toHaveLength(before);

    await advance(150);
    expect(pushed()).toEqual(['/admin/media?q=cache']);
    await waitFor(() => expect(lastListQuery().get('q')).toBe('cache'));
  });

  it('Enter 뒤 300ms가 지나도 같은 검색이 한 번 더 나가지 않는다', async () => {
    const actor = useFakeClock();
    fake.items = [imageNamed('cache-a.png')];
    await renderLibrary();
    await screen.findByText('cache-a.png');

    await actor.type(searchbox(), 'cache{Enter}');
    await advance(DEBOUNCE_MS * 2);

    expect(pushed()).toEqual(['/admin/media?q=cache']);
    expect(listCalls().filter((call) => call.path.includes('q=cache'))).toHaveLength(1);
  });

  it('검색어의 앞뒤 공백은 빼고 주소에 담는다', async () => {
    await renderLibrary();

    setText('  cache  ');
    submit();

    expect(pushed()).toEqual(['/admin/media?q=cache']);
  });

  it('한글·%·&·#·공백이 든 검색어는 인코딩되어 주소에 담기고 그대로 조회된다', async () => {
    await renderLibrary();
    const q = '100% 캐시 & #1';

    setText(q);
    submit();

    const href = pushed()[0]!;
    expect(href.split('#')).toHaveLength(1);
    expect(new URLSearchParams(href.split('?')[1]).getAll('q')).toEqual([q]);
    await waitFor(() => expect(lastListQuery().getAll('q')).toEqual([q]));
  });

  it('검색 칸을 비우고 Enter하면 q를 주소에서 빼고 전체 목록으로 돌아온다', async () => {
    fake.items = [...named('cache', 1), imageNamed('other.png')];
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');

    setText('');
    submit();

    expect(pushed()).toEqual(['/admin/media']);
    await screen.findByText('other.png');
    expect(lastListQuery().has('q')).toBe(false);
  });

  it('검색하면 쪽 번호는 1쪽으로 가고 탭·"미사용만"은 그대로다', async () => {
    fake.items = named('doc', 30, 'document');
    await renderLibrary('kind=document&unused=true&q=doc&page=2');
    await screen.findByText('doc-21.pdf');

    setText('doc-1');
    submit();

    expect(pushed()).toEqual(['/admin/media?kind=document&unused=true&q=doc-1']);
  });

  it('주소의 q로 처음 열면 검색 칸에 그 글자가 있고 그 검색어로 조회한다(새로고침)', async () => {
    fake.items = [...named('캐시', 2), imageNamed('other.png')];
    await renderLibrary(`q=${encodeURIComponent('캐시')}`);

    await waitFor(() => expect(titles()).toEqual(['캐시-01.png', '캐시-02.png']));
    expect(searchbox()).toHaveValue('캐시');
    expect(listCalls()[0] && queryOfCall(0).get('q')).toBe('캐시');
  });

  it('주소의 q 앞뒤 공백은 지우고 조회한다', async () => {
    fake.items = named('cache', 1);
    await renderLibrary('q=%20%20cache%20');

    await screen.findByText('cache-01.png');
    expect(queryOfCall(0).get('q')).toBe('cache');
  });

  it('뒤로·앞으로 가기로 주소가 바뀌면 검색 칸의 글자와 목록이 주소를 따른다', async () => {
    fake.items = [...named('cache', 1), ...named('react', 1)];
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');

    await goTo('q=react');
    await screen.findByText('react-01.png');
    expect(searchbox()).toHaveValue('react');

    await goTo('');
    await waitFor(() => expect(titles()).toEqual(['cache-01.png', 'react-01.png']));
    expect(searchbox()).toHaveValue('');

    await goTo('q=cache');
    await waitFor(() => expect(titles()).toEqual(['cache-01.png']));
    expect(searchbox()).toHaveValue('cache');
  });

  it('치고 있는 글자는 늦게 바뀐 주소가 덮지 않는다', async () => {
    const actor = useFakeClock();
    await renderLibrary();
    await actor.type(searchbox(), 'ab');
    await advance(DEBOUNCE_MS + 50);
    expect(pushed()).toEqual(['/admin/media?q=ab']);

    await actor.type(searchbox(), 'c');
    await goTo('q=ab');

    expect(searchbox()).toHaveValue('abc');
  });

  it('뒤로 간 다음 탭을 바꾸면 돌아온 주소의 조건에 더한다(떠난 검색어가 되살아나지 않는다)', async () => {
    fake.items = [...named('react', 1), ...named('react', 1, 'document')];
    await renderLibrary('unused=true&q=react&page=1');
    await screen.findByText('react-01.png');

    await goTo('');
    fireEvent.click(tab('문서'));

    expect(pushed()).toEqual(['/admin/media?kind=document']);
  });

  it('글자를 치고 300ms 안에 뒤로 가면 예약된 검색은 나가지 않고 칸이 주소를 따른다', async () => {
    const actor = useFakeClock();
    fake.items = [...named('cache', 1), ...named('react', 1)];
    await renderLibrary('q=react');
    await screen.findByText('react-01.png');

    await actor.type(searchbox(), 'x');
    await advance(DEBOUNCE_MS - 100);
    await goTo('');
    await advance(DEBOUNCE_MS * 2);

    expect(navigated()).toEqual([]);
    expect(searchbox()).toHaveValue('');
    await waitFor(() => expect(titles()).toEqual(['cache-01.png', 'react-01.png']));
  });

  it('화면을 떠나면 예약된 검색은 주소를 바꾸지 않는다', async () => {
    const actor = useFakeClock();
    await renderLibrary();

    await actor.type(searchbox(), 'cache');
    unmountLibrary();
    await advance(DEBOUNCE_MS * 2);

    expect(navigated()).toEqual([]);
  });
});

// ───────────────────────── 조건 함께 쓰기 (규약 4) ─────────────────────────

describe('조건과 함께 쓰기 (규약 4)', () => {
  it('"문서" 탭을 누르면 검색어를 유지한 채 1쪽으로 간다', async () => {
    fake.items = [...named('cache', 1), ...named('cache', 1, 'document')];
    await renderLibrary('q=cache&page=2');
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(0));

    fireEvent.click(tab('문서'));

    expect(pushed()).toEqual(['/admin/media?kind=document&q=cache']);
  });

  it('"미사용만"을 바꿔도 검색어를 유지하고 1쪽으로 간다', async () => {
    fake.items = named('cache', 3);
    await renderLibrary('q=cache&page=2');
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(0));

    fireEvent.click(checkbox());

    expect(pushed()).toEqual(['/admin/media?unused=true&q=cache']);
  });

  it('쪽을 옮겨도 검색어를 유지한다', async () => {
    fake.items = named('cache', 25);
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');

    fireEvent.click(button('다음'));

    expect(pushed()).toEqual(['/admin/media?q=cache&page=2']);
    await screen.findByText('cache-21.png');
    expect(lastListQuery().get('q')).toBe('cache');
  });

  it('검색 결과보다 큰 쪽 번호면 검색어를 유지한 채 마지막 쪽으로 보정한다', async () => {
    fake.items = [...named('cache', 25), imageNamed('other.png')];
    await renderLibrary('q=cache&page=9');

    await waitFor(() => expect(replaced()).toEqual(['/admin/media?q=cache&page=2']));
    await screen.findByText('cache-21.png');
  });

  it('검색 결과만 쪽수를 센다(결과가 20개 이하면 다음 쪽이 없다)', async () => {
    fake.items = [...named('cache', 3), ...named('file', 30)];
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');

    expect(titles()).toHaveLength(3);
    const next = screen.queryByRole('button', { name: '다음' });
    if (next) expect(next).toHaveAttribute('aria-disabled', 'true');
  });
});

// ───────────────────────── 늦게 나가는 검색 (규약 5) ─────────────────────────

describe('300ms 안에 탭·"미사용만"을 바꾸면 (규약 5)', () => {
  it('예약된 검색은 바뀐 탭에 검색어를 더하고 탭을 되돌리지 않는다', async () => {
    const actor = useFakeClock();
    fake.items = [...named('cache', 1), ...named('cache', 2, 'document')];
    await renderLibrary();
    await screen.findByText('cache-01.png');

    await actor.type(searchbox(), 'cache');
    await advance(100);
    fireEvent.click(tab('문서'));
    expect(pushed()).toEqual(['/admin/media?kind=document']);
    await advance(DEBOUNCE_MS);

    expect(pushed().at(-1)).toBe('/admin/media?kind=document&q=cache');
    expect(
      pushed().filter((href) => !href.includes('kind=document') && href !== '/admin/media'),
    ).toEqual([]);
    expect(tab('문서')).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(titles()).toEqual(['cache-01.pdf', 'cache-02.pdf']));
  });

  it('예약된 검색은 바뀐 "미사용만"에 검색어를 더하고 체크를 되돌리지 않는다', async () => {
    const actor = useFakeClock();
    fake.items = named('cache', 2);
    await renderLibrary();
    await screen.findByText('cache-01.png');

    await actor.type(searchbox(), 'cache');
    await advance(100);
    fireEvent.click(checkbox());
    await advance(DEBOUNCE_MS);

    expect(pushed().at(-1)).toBe('/admin/media?unused=true&q=cache');
    expect(checkbox()).toBeChecked();
    expect(searchbox()).toHaveValue('cache');
  });

  it('탭을 누른 직후 주소가 바뀌기 전에 타이머가 끝나도 눌린 탭에 검색어를 더한다', async () => {
    const actor = useFakeClock();
    fake.items = [...named('cache', 1), ...named('cache', 2, 'document')];
    await renderLibrary();
    await screen.findByText('cache-01.png');

    await actor.type(searchbox(), 'cache');
    await advance(100);
    // 이동이 아직 주소에 반영되지 않은 상태(router.push만 불리고 searchParams는 그대로)
    nav.router.push.mockImplementation(() => {});
    fireEvent.click(tab('문서'));
    expect(pushed()).toEqual(['/admin/media?kind=document']);
    await advance(DEBOUNCE_MS);

    expect(pushed().at(-1)).toBe('/admin/media?kind=document&q=cache');
  });

  it('"미사용만"을 누른 직후 주소가 바뀌기 전에 타이머가 끝나도 체크를 되돌리지 않는다', async () => {
    const actor = useFakeClock();
    fake.items = named('cache', 2);
    await renderLibrary();
    await screen.findByText('cache-01.png');

    await actor.type(searchbox(), 'cache');
    await advance(100);
    nav.router.push.mockImplementation(() => {});
    fireEvent.click(checkbox());
    await advance(DEBOUNCE_MS);

    expect(pushed().at(-1)).toBe('/admin/media?unused=true&q=cache');
  });

  it('Enter로 바로 보낸 검색은 그 뒤에 바꾼 탭의 조건에 영향이 없다(탭이 q를 유지한다)', async () => {
    fake.items = [...named('cache', 1), ...named('cache', 1, 'document')];
    await renderLibrary();
    await screen.findByText('cache-01.png');

    setText('cache');
    submit();
    fireEvent.click(tab('문서'));

    await waitFor(() => expect(pushed().at(-1)).toBe('/admin/media?kind=document&q=cache'));
  });
});

// ───────────────────────── 결과 없음 (규약 6) ─────────────────────────

describe('결과 없음 (규약 6)', () => {
  it('검색어가 있으면 "검색 결과가 없습니다."이다', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary('q=zzz');

    expect(await screen.findByText(NO_RESULT)).toBeInTheDocument();
    expect(screen.queryByText('업로드한 파일이 없습니다.')).toBeNull();
  });

  it('"미사용만"과 함께여도 같은 문구다', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary('unused=true&q=zzz');

    expect(await screen.findByText(NO_RESULT)).toBeInTheDocument();
    expect(screen.queryByText('사용하지 않는 파일이 없습니다.')).toBeNull();
  });

  it('검색어가 없으면 지금 문구 그대로다("업로드한 파일이 없습니다.", "미사용만"이면 "사용하지 않는 파일이 없습니다.")', async () => {
    await renderLibrary();
    expect(await screen.findByText('업로드한 파일이 없습니다.')).toBeInTheDocument();
    expect(screen.queryByText(NO_RESULT)).toBeNull();

    await goTo('unused=true');
    expect(await screen.findByText('사용하지 않는 파일이 없습니다.')).toBeInTheDocument();
    expect(screen.queryByText(NO_RESULT)).toBeNull();
  });

  it('공백만 있는 q는 검색어가 없는 것이다', async () => {
    await renderLibrary('q=%20%20');

    expect(await screen.findByText('업로드한 파일이 없습니다.')).toBeInTheDocument();
  });

  it('조회가 실패하면 결과 없음이 아니라 실패 안내(alert)다', async () => {
    http.respondWith((call) =>
      call.method === 'GET' ? errorResponse(500, 'INTERNAL_ERROR') : fake.handle(call),
    );
    await renderLibrary('q=cache');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '미디어 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(screen.queryByText(NO_RESULT)).toBeNull();
  });

  it('조회가 401이면(갱신도 실패) 로그인으로 가고 실패 안내를 보이지 않는다', async () => {
    http.respondWith((call) => {
      if (call.path.startsWith(REFRESH_PATH)) return errorResponse(401, 'UNAUTHORIZED');
      return call.method === 'GET' ? errorResponse(401, 'UNAUTHORIZED') : fake.handle(call);
    });
    await renderLibrary('q=cache');

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByText(NO_RESULT)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// ───────────────────────── 안내 (규약 7) ─────────────────────────

async function deleteFile(name: string) {
  fireEvent.click(button(`${name} 삭제`));
  const dialog = await screen.findByRole('dialog', { name: '파일을 삭제할까요?' });
  fireEvent.click(within(dialog).getByRole('button', { name: '확인' }));
}

describe('안내 (규약 7)', () => {
  it('검색어가 바뀌면 이전 삭제 완료 안내를 지운다', async () => {
    fake.items = [...named('cache', 2), imageNamed('other.png')];
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');
    await deleteFile('cache-01.png');
    await waitFor(() => expect(politeText()).toContain('파일을 삭제했습니다.'));

    setText('other');
    submit();

    await screen.findByText('other.png');
    expect(politeText()).not.toContain('파일을 삭제했습니다.');
  });

  it('검색어가 바뀌면 이전 삭제 실패 안내(사용 중)도 지운다', async () => {
    fake.items = named('cache', 1);
    fake.onDelete = (call) =>
      new Response(
        JSON.stringify({
          statusCode: 409,
          code: 'MEDIA_IN_USE',
          message: 'MEDIA_IN_USE',
          path: call.path,
          timestamp: new Date(0).toISOString(),
          usages: [{ ownerType: 'post', ownerId: '1' }],
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      );
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');
    await deleteFile('cache-01.png');
    await screen.findByRole('alert');

    setText('c');
    submit();

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('올리기 실패 안내는 검색해도 남는다', async () => {
    fake.items = named('cache', 1);
    fake.onUpload = () => errorResponse(503, 'SERVICE_UNAVAILABLE');
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, {
      target: { files: [imageFile('bad.png')] },
    });
    const failure = await screen.findByRole('alert');
    expect(failure).toHaveTextContent('bad.png');

    setText('cache-0');
    submit();

    await idle();
    expect(screen.getByRole('alert')).toHaveTextContent('bad.png');
  });

  it('올리는 중 진행 안내는 검색해도 남는다', async () => {
    const gate = deferred();
    fake.onUpload = async (call) => {
      await gate.gate;
      return fake.accept(call);
    };
    await renderLibrary();
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, {
      target: { files: [imageFile('slow.png')] },
    });
    await waitFor(() => expect(http.callsTo(MEDIA_PATH, 'POST')).toHaveLength(1));
    expect(politeText()).toContain('파일을 올리는 중');

    setText('cache');
    submit();
    await idle();

    expect(politeText()).toContain('파일을 올리는 중');
    gate.release();
  });
});

// ───────────────────────── 검색 중 올리기 (규약 8) ─────────────────────────

describe('검색 중 올리기 (규약 8)', () => {
  const chooseFiles = (...files: File[]) =>
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, {
      target: { files },
    });

  it('성공하고 같은 탭이면 검색어를 지우고 1쪽으로 가며 "미사용만"은 유지한다. 검색 칸도 비워진다', async () => {
    fake.items = named('cache', 25);
    await renderLibrary('unused=true&q=cache&page=2');
    await screen.findByText('cache-21.png');
    expect(searchbox()).toHaveValue('cache');

    chooseFiles(imageFile('fresh.png'));

    await waitFor(() => expect(navigated().at(-1)).toBe('/admin/media?unused=true'));
    await waitFor(() => expect(searchbox()).toHaveValue(''));
    await waitFor(() => expect(titles()[0]).toBe('fresh.png'));
  });

  it('1쪽에서 검색 중에 올려도 검색어는 지운다(올린 파일이 보이도록)', async () => {
    fake.items = named('cache', 2);
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');

    chooseFiles(imageFile('fresh.png'));

    await waitFor(() => expect(navigated().at(-1)).toBe('/admin/media'));
    await waitFor(() => expect(titles()[0]).toBe('fresh.png'));
    expect(searchbox()).toHaveValue('');
  });

  it('여러 파일은 모두 끝난 뒤에 한 번 옮긴다', async () => {
    fake.items = named('cache', 2);
    const gates = new Map([
      ['a.png', deferred()],
      ['b.png', deferred()],
    ]);
    fake.onUpload = async (call, name) => {
      await gates.get(name)?.gate;
      return fake.accept(call);
    };
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');

    chooseFiles(imageFile('a.png'), imageFile('b.png'));
    await waitFor(() => expect(http.callsTo(MEDIA_PATH, 'POST')).toHaveLength(1));
    gates.get('a.png')!.release();
    await waitFor(() => expect(http.callsTo(MEDIA_PATH, 'POST')).toHaveLength(2));
    expect(navigated()).toEqual([]);
    gates.get('b.png')!.release();

    await waitFor(() => expect(navigated()).toEqual(['/admin/media']));
  });

  it('모두 실패하면 검색어를 그대로 둔다', async () => {
    fake.items = named('cache', 2);
    fake.onUpload = () => errorResponse(503, 'SERVICE_UNAVAILABLE');
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');

    chooseFiles(imageFile('a.png'));

    await screen.findByRole('alert');
    await idle();
    expect(navigated()).toEqual([]);
    expect(searchbox()).toHaveValue('cache');
  });

  it('일부만 성공해도(1개 이상) 검색어를 지운다', async () => {
    fake.items = named('cache', 2);
    fake.onUpload = (call, name) =>
      name === 'bad.png' ? errorResponse(503, 'SERVICE_UNAVAILABLE') : undefined;
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');

    chooseFiles(imageFile('bad.png'), imageFile('good.png'));

    await waitFor(() => expect(navigated().at(-1)).toBe('/admin/media'));
    expect(uploadOf(http.callsTo(MEDIA_PATH, 'POST')[0]!).name).toBe('bad.png');
  });

  it('401이면 검색어와 주소를 그대로 두고 로그인으로 간다', async () => {
    fake.items = named('cache', 2);
    http.respondWith((call) => {
      if (call.path.startsWith(REFRESH_PATH)) return errorResponse(401, 'UNAUTHORIZED');
      if (call.method === 'POST') return errorResponse(401, 'UNAUTHORIZED');
      return fake.handle(call);
    });
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');

    chooseFiles(imageFile('a.png'));

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    expect(navigated()).toEqual([]);
    expect(searchbox()).toHaveValue('cache');
  });

  it('올리는 동안 다른 탭으로 옮겨 끝나면 검색어를 그대로 둔다', async () => {
    fake.items = [...named('cache', 1), ...named('cache', 1, 'document')];
    const gate = deferred();
    fake.onUpload = async (call) => {
      await gate.gate;
      return fake.accept(call);
    };
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');
    chooseFiles(imageFile('a.png'));
    await waitFor(() => expect(http.callsTo(MEDIA_PATH, 'POST')).toHaveLength(1));
    fireEvent.click(tab('문서'));
    await screen.findByText('cache-01.pdf');

    gate.release();
    await waitFor(() => expect(politeText()).toContain('1개를 올렸습니다.'));
    await idle();

    expect(navigated()).toEqual(['/admin/media?kind=document&q=cache']);
    expect(searchbox()).toHaveValue('cache');
  });
});

// ───────────────────────── 늦은 응답 (규약 9) ─────────────────────────

describe('늦은 응답 (규약 9)', () => {
  it('앞 검색의 응답이 늦게 와도 지금 검색어의 목록을 덮지 않는다', async () => {
    fake.items = [...named('alpha', 1), ...named('beta', 1)];
    const slow = deferred();
    http.respondWith(async (call) => {
      if (call.method === 'GET' && new URL(call.path, ORIGIN).searchParams.get('q') === 'alpha') {
        await slow.gate;
      }
      return fake.handle(call);
    });
    await renderLibrary();
    await screen.findByText('alpha-01.png');

    setText('alpha');
    submit();
    await waitFor(() => expect(lastListQuery().get('q')).toBe('alpha'));
    setText('beta');
    submit();
    await waitFor(() => expect(titles()).toEqual(['beta-01.png']));

    slow.release();
    await idle(60);

    expect(titles()).toEqual(['beta-01.png']);
    expect(searchbox()).toHaveValue('beta');
    expect(nav.searchParams.get('q')).toBe('beta');
  });

  it('불러오는 동안은 이전 목록과 불러오는 중 안내를 함께 보인다', async () => {
    fake.items = [...named('alpha', 1), ...named('beta', 1)];
    const slow = deferred();
    http.respondWith(async (call) => {
      if (call.method === 'GET' && new URL(call.path, ORIGIN).searchParams.get('q') === 'beta') {
        await slow.gate;
      }
      return fake.handle(call);
    });
    await renderLibrary();
    await screen.findByText('alpha-01.png');

    setText('beta');
    submit();

    expect(await screen.findByText(LOADING)).toBeInTheDocument();
    expect(titles()).toContain('alpha-01.png');
    slow.release();
    await waitFor(() => expect(titles()).toEqual(['beta-01.png']));
    expect(screen.queryByText(LOADING)).toBeNull();
  });

  it('빈 결과에서 다른 검색으로 바꾸면 응답이 올 때까지 결과 없음 대신 불러오는 중을 보인다', async () => {
    fake.items = named('beta', 1);
    await renderLibrary('q=none');
    await screen.findByText(NO_RESULT);
    const slow = deferred();
    http.respondWith(async (call) => {
      await slow.gate;
      return fake.handle(call);
    });

    setText('beta');
    submit();

    expect(await screen.findByText(LOADING)).toBeInTheDocument();
    expect(screen.queryByText(NO_RESULT)).toBeNull();
    slow.release();
    await waitFor(() => expect(titles()).toEqual(['beta-01.png']));
    expect(screen.queryByText(LOADING)).toBeNull();
  });
});

// ───────────────────────── 검색 결과에서의 동작 (규약 11) ─────────────────────────

describe('검색 결과에서도 같은 동작 (규약 11)', () => {
  it('크게 보기의 이전·다음은 보고 있는 결과 안에서만 움직인다', async () => {
    fake.items = [
      imageNamed('cache-a.png'),
      imageNamed('other-1.png'),
      imageNamed('cache-b.png'),
      imageNamed('cache-c.png'),
      imageNamed('other-2.png'),
    ];
    await renderLibrary('q=cache');
    await screen.findByText('cache-a.png');

    fireEvent.click(button('cache-b.png 크게 보기'));

    const dialog = await screen.findByRole('dialog', { name: 'cache-b.png' });
    expect(within(dialog).getByText('2 / 3')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '다음 이미지' }));
    const last = await screen.findByRole('dialog', { name: 'cache-c.png' });
    expect(within(last).getByText('3 / 3')).toBeInTheDocument();
    expect(within(last).getByRole('button', { name: '다음 이미지' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('삭제하면 확인창을 거쳐 지우고 검색어는 그대로 목록이 다시 불러와진다', async () => {
    fake.items = [...named('cache', 2), imageNamed('other.png')];
    await renderLibrary('q=cache');
    await screen.findByText('cache-01.png');

    await deleteFile('cache-01.png');

    await waitFor(() => expect(titles()).toEqual(['cache-02.png']));
    expect(http.calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);
    expect(lastListQuery().get('q')).toBe('cache');
    expect(nav.searchParams.get('q')).toBe('cache');
    expect(searchbox()).toHaveValue('cache');
  });

  it('주소 복사와 다운로드 링크는 검색 결과 카드에도 있다', async () => {
    fake.items = [imageNamed('cache-a.png'), imageNamed('other.png')];
    await renderLibrary('q=cache');
    await screen.findByText('cache-a.png');

    expect(screen.getByRole('link', { name: 'cache-a.png 다운로드' })).toBeInTheDocument();
    fireEvent.click(button('cache-a.png 주소 복사'));
    await waitFor(() => expect(politeText()).toContain('주소를 복사했습니다.'));
  });
});
