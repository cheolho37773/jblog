import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDateTime } from '@/lib/format-date-time';
import {
  emptyResponse,
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  pendingForever,
  polyfillDialog,
  type LocationMock,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import {
  documentNamed,
  imageNamed,
  numberedImages,
  usageItem,
  type UsageItem,
} from '../../../../test/admin/media-library-harness';
import { politeText, type MediaListItem } from '../../../../test/admin/post-editor-harness';

/**
 * M3-12c ① 선작성: 관리자 미디어 화면 MediaLibrary (지시서 동작 규약 1~10, 필수 검증 성공·거부).
 * - 조건(kind·unused·page)은 URL 쿼리가 원천이다. 탭·필터·페이지를 바꾸면 router.push(주소), 주소가 바뀌면 다시 조회한다.
 * - 요청: GET /api/admin/media?kind=<kind>&page=<page>&size=20 (+ &unused=true).
 * - 삭제: 확인창 → DELETE /api/admin/media/{id}. 204·409(사용처)·404·그 밖·401 결과별 안내, 캐시 무효화(['admin','media'] 접두).
 * 클릭은 fireEvent로 한다: userEvent.setup()이 navigator.clipboard를 자기 스텁으로 바꿔 복사 테스트를 가리기 때문이다.
 * 라우터 이동은 mock이 주소(searchParams)를 바꾸고 다시 그린다(글 목록 테스트와 같은 방식).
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

const MEDIA_PATH = '/api/admin/media';
const REFRESH_PATH = '/api/auth/refresh';
const ORIGIN = 'http://localhost:3000';
const PAGE_SIZE = 20;

const TEXT = {
  loading: '미디어 목록을 불러오고 있습니다…',
  loadFailed: '미디어 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '업로드한 파일이 없습니다.',
  emptyUnused: '사용하지 않는 파일이 없습니다.',
  copied: '주소를 복사했습니다.',
  copyFailed: '주소를 복사하지 못했습니다.',
  deleted: '파일을 삭제했습니다.',
  inUse: '사용 중인 파일이라 삭제할 수 없습니다. 아래 사용처에서 먼저 빼 주세요.',
  alreadyDeleted: '이미 삭제된 파일입니다.',
  deleteFailed: '파일을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  confirmTitle: '파일을 삭제할까요?',
} as const;

const confirmDescription = (name: string) => `"${name}"을(를) 삭제합니다. 되돌릴 수 없습니다.`;

type Usage = { ownerType: string; ownerId: string };

// ───────────────────────── 가짜 미디어 API ─────────────────────────

type Reply = (call: RecordedCall) => Response | Promise<Response>;

/** 최신순 목록을 가진 가짜. GET은 kind·unused·page·size를 지키고, DELETE는 기본으로 지우고 204를 준다. */
class FakeMedia {
  items: MediaListItem[];
  onDelete: Reply | undefined;
  /** 파일 id → 사용처 조회(GET .../usages) 응답의 항목. 없으면 빈 배열이다(M4-U8f). */
  usagesById = new Map<string, UsageItem[]>();

  constructor(items: MediaListItem[] = []) {
    this.items = [...items];
  }

  handle(call: RecordedCall): Response | Promise<Response> {
    const url = new URL(call.path, ORIGIN);
    if (call.method === 'GET' && url.pathname === MEDIA_PATH) return this.list(url.searchParams);
    if (call.method === 'GET') return this.usages(url.pathname) ?? errorResponse(500, 'UNPLANNED');
    const id = /^\/api\/admin\/media\/([^/]+)$/.exec(url.pathname)?.[1];
    if (call.method === 'DELETE' && id)
      return this.onDelete ? this.onDelete(call) : this.remove(id);
    return errorResponse(500, 'UNPLANNED');
  }

  /** GET .../{id}/usages(M4-U8f). 주소가 맞지 않으면 undefined. */
  private usages(pathname: string): Response | undefined {
    const usagesId = /^\/api\/admin\/media\/([^/]+)\/usages$/.exec(pathname)?.[1];
    if (!usagesId) return undefined;
    return jsonResponse(200, { items: this.usagesById.get(usagesId) ?? [] });
  }

  remove(id: string): Response {
    this.items = this.items.filter((item) => item.id !== id);
    return emptyResponse(204);
  }

  private list(query: URLSearchParams): Response {
    const kind = (query.get('kind') ?? 'image').toUpperCase();
    const unusedOnly = query.get('unused') === 'true';
    const page = Number(query.get('page') ?? 1);
    const size = Number(query.get('size') ?? PAGE_SIZE);
    const matching = this.items.filter(
      (item) => item.kind === kind && (!unusedOnly || item.usageCount === 0),
    );
    return jsonResponse(200, {
      items: matching.slice((page - 1) * size, page * size),
      page,
      size,
      totalItems: matching.length,
      totalPages: Math.ceil(matching.length / size),
    });
  }
}

const inUseReply =
  (usages: Usage[]): Reply =>
  (call) =>
    jsonResponse(409, {
      statusCode: 409,
      code: 'MEDIA_IN_USE',
      message: 'MEDIA_IN_USE',
      path: call.path,
      timestamp: new Date(0).toISOString(),
      usages,
    });

function deferred() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { gate, release };
}

// ───────────────────────── 렌더 도구 ─────────────────────────

let fake: FakeMedia;
let client: QueryClient;
let location: LocationMock;
let rerenderLibrary: () => void = () => {};
let writeText: ReturnType<typeof vi.fn>;

async function loadLibrary(): Promise<ComponentType> {
  const path = './MediaLibrary';
  const loaded = (await import(/* @vite-ignore */ path)) as { MediaLibrary: ComponentType };
  return loaded.MediaLibrary;
}

async function renderLibrary(search = '') {
  nav.searchParams = new URLSearchParams(search);
  const MediaLibrary = await loadLibrary();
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
}

function followRouter(href: unknown) {
  const url = new URL(String(href), ORIGIN);
  nav.pathname = url.pathname;
  nav.searchParams = new URLSearchParams(url.search);
  queueMicrotask(() => act(() => rerenderLibrary()));
}

/** 주소창을 직접 바꾼 것(뒤로 가기·새로고침 뒤 같은 주소)처럼 쿼리를 바꾸고 다시 그린다. */
async function goTo(search: string) {
  nav.searchParams = new URLSearchParams(search);
  await act(async () => rerenderLibrary());
}

const pushed = () => nav.router.push.mock.calls.map(([href]) => String(href));
const replaced = () => nav.router.replace.mock.calls.map(([href]) => String(href));
const listCalls = () =>
  http.calls.filter((call) => call.method === 'GET' && call.path.split('?')[0] === MEDIA_PATH);
const deleteCalls = () => http.calls.filter((call) => call.method === 'DELETE');
const lastListQuery = () => new URL(listCalls().at(-1)!.path, ORIGIN).searchParams;

/** 파일 이름(h2)이 있는 카드(li). M4-U8a부터 표 행 대신 카드다. */
const cardOf = (name: string) => screen.getByText(name).closest('li') as HTMLElement;
const mediaList = () => screen.getByRole('list', { name: '미디어 목록' });
const button = (name: string) => screen.getByRole('button', { name });
const isDisabled = (element: HTMLElement) =>
  (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';

async function listLoaded(name: string) {
  await screen.findByText(name);
}

async function openDeleteDialog(name: string) {
  fireEvent.click(button(`${name} 삭제`));
  return screen.findByRole('dialog', { name: TEXT.confirmTitle });
}

async function confirmDelete(name: string) {
  const dialog = await openDeleteDialog(name);
  fireEvent.click(within(dialog).getByRole('button', { name: '확인' }));
}

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/media');
  nav.pathname = '/admin/media';
  nav.searchParams = new URLSearchParams();
  nav.router.push.mockReset();
  nav.router.replace.mockReset();
  nav.router.push.mockImplementation(followRouter);
  nav.router.replace.mockImplementation(followRouter);
  fake = new FakeMedia();
  http.respondWith((call) => fake.handle(call));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  location.restore();
  client.clear();
  Reflect.deleteProperty(navigator, 'clipboard');
});

// ───────────────────────── 조건·URL (규약 2·3) ─────────────────────────

describe('제목·탭·필터 구조 (규약 2·3)', () => {
  it('h1 "미디어", 탭 "이미지"(선택)·"문서", 체크박스 "미사용만"(해제)이 있다', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary();
    await listLoaded('a.png');

    expect(screen.getByRole('heading', { level: 1, name: '미디어' })).toBeInTheDocument();
    const tablist = screen.getByRole('tablist', { name: '파일 종류' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(['이미지', '문서']);
    expect(within(tablist).getByRole('tab', { name: '이미지' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(tablist).getByRole('tab', { name: '문서' })).toHaveAttribute(
      'aria-selected',
      'false',
    );
    expect(screen.getByRole('checkbox', { name: '미사용만' })).not.toBeChecked();
  });

  it('쿼리가 없으면 GET ?kind=image&page=1&size=20을 보내고 unused는 보내지 않는다', async () => {
    await renderLibrary();
    await waitFor(() => expect(listCalls()).toHaveLength(1));

    const call = listCalls()[0]!;
    expect(call.credentials).toBe('include');
    const query = lastListQuery();
    expect(query.get('kind')).toBe('image');
    expect(query.get('page')).toBe('1');
    expect(query.get('size')).toBe('20');
    expect(query.has('unused')).toBe(false);
  });

  it('?kind=document&unused=true&page=2면 그 조건으로 조회하고 문서 탭·미사용만 체크로 보인다', async () => {
    fake.items = Array.from({ length: 25 }, (_, index) =>
      documentNamed(`doc-${String(index + 1).padStart(2, '0')}.pdf`),
    );
    await renderLibrary('kind=document&unused=true&page=2');
    await listLoaded('doc-21.pdf');

    const query = lastListQuery();
    expect(query.get('kind')).toBe('document');
    expect(query.get('unused')).toBe('true');
    expect(query.get('page')).toBe('2');
    expect(query.get('size')).toBe('20');
    expect(screen.getByRole('tab', { name: '문서' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: '이미지' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('checkbox', { name: '미사용만' })).toBeChecked();
  });

  it('잘못된 쿼리(kind=video·page=0·unused=yes)는 기본값(이미지·해제·1쪽)으로 조회한다', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary('kind=video&page=0&unused=yes');
    await listLoaded('a.png');

    const query = lastListQuery();
    expect(query.get('kind')).toBe('image');
    expect(query.get('page')).toBe('1');
    expect(query.has('unused')).toBe(false);
    expect(screen.getByRole('tab', { name: '이미지' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('checkbox', { name: '미사용만' })).not.toBeChecked();
  });

  it('주소가 바뀌면(뒤로 가기) 바뀐 조건으로 다시 조회한다', async () => {
    fake.items = [imageNamed('a.png'), documentNamed('doc-a.pdf')];
    await renderLibrary();
    await listLoaded('a.png');

    await goTo('kind=document');

    await listLoaded('doc-a.pdf');
    expect(lastListQuery().get('kind')).toBe('document');
    expect(screen.getByRole('tab', { name: '문서' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('탭·필터·페이지 이동은 URL로 한다 (규약 3)', () => {
  it('"문서" 탭을 누르면 /admin/media?kind=document로 이동한다', async () => {
    await renderLibrary();
    await waitFor(() => expect(listCalls()).toHaveLength(1));

    fireEvent.click(screen.getByRole('tab', { name: '문서' }));

    expect(pushed()).toEqual(['/admin/media?kind=document']);
  });

  it('문서 탭에서 "이미지" 탭을 누르면 기본값이라 쿼리 없는 /admin/media로 이동한다', async () => {
    await renderLibrary('kind=document');
    await waitFor(() => expect(listCalls()).toHaveLength(1));

    fireEvent.click(screen.getByRole('tab', { name: '이미지' }));

    expect(pushed()).toEqual(['/admin/media']);
  });

  it('"미사용만"을 체크하면 ?unused=true로, 해제하면 쿼리에서 뺀다', async () => {
    await renderLibrary();
    await waitFor(() => expect(listCalls()).toHaveLength(1));

    fireEvent.click(screen.getByRole('checkbox', { name: '미사용만' }));
    expect(pushed()).toEqual(['/admin/media?unused=true']);
    await waitFor(() => expect(screen.getByRole('checkbox', { name: '미사용만' })).toBeChecked());

    fireEvent.click(screen.getByRole('checkbox', { name: '미사용만' }));
    expect(pushed()).toEqual(['/admin/media?unused=true', '/admin/media']);
  });

  it('탭을 바꾸면 1쪽으로 간다(2쪽에서 "문서" → page 없음)', async () => {
    fake.items = numberedImages(25);
    await renderLibrary('page=2');
    await listLoaded('file-21.png');

    fireEvent.click(screen.getByRole('tab', { name: '문서' }));

    expect(pushed()).toEqual(['/admin/media?kind=document']);
  });

  it('미사용만을 바꾸면 1쪽으로 가고 문서 탭은 유지한다', async () => {
    fake.items = Array.from({ length: 45 }, (_, index) =>
      documentNamed(`doc-${String(index + 1).padStart(2, '0')}.pdf`),
    );
    await renderLibrary('kind=document&page=3');
    await listLoaded('doc-41.pdf');

    fireEvent.click(screen.getByRole('checkbox', { name: '미사용만' }));

    expect(pushed()).toEqual(['/admin/media?kind=document&unused=true']);
  });

  it('45개면 "1 / 3"이 보이고 "다음"은 ?page=2로, 첫 쪽의 "이전"은 비활성이다', async () => {
    fake.items = numberedImages(45);
    await renderLibrary();
    await listLoaded('file-01.png');

    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    expect(isDisabled(button('이전'))).toBe(true);
    fireEvent.click(button('다음'));

    expect(pushed()).toEqual(['/admin/media?page=2']);
  });

  it('2쪽의 "이전"은 page를 뺀 /admin/media로, 마지막 쪽의 "다음"은 비활성이다', async () => {
    fake.items = numberedImages(45);
    await renderLibrary('page=2');
    await listLoaded('file-21.png');
    fireEvent.click(button('이전'));
    expect(pushed()).toEqual(['/admin/media']);

    await goTo('page=3');
    await listLoaded('file-41.png');
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    expect(isDisabled(button('다음'))).toBe(true);
  });

  it('한 쪽뿐이면 쪽 이동 버튼이 없다', async () => {
    fake.items = numberedImages(3);
    await renderLibrary();
    await listLoaded('file-01.png');

    expect(screen.queryByRole('button', { name: '이전' })).toBeNull();
    expect(screen.queryByRole('button', { name: '다음' })).toBeNull();
  });

  it('page가 마지막 쪽을 넘으면 다른 조건은 둔 채 마지막 쪽 주소로 replace한다', async () => {
    fake.items = Array.from({ length: 25 }, (_, index) =>
      documentNamed(`doc-${String(index + 1).padStart(2, '0')}.pdf`),
    );
    await renderLibrary('kind=document&unused=true&page=9');

    await waitFor(() =>
      expect(replaced()).toEqual(['/admin/media?kind=document&unused=true&page=2']),
    );
    expect(pushed()).toEqual([]);
  });

  it('범위를 벗어난 쪽에서는 "업로드한 파일이 없습니다."를 보이지 않는다', async () => {
    fake.items = numberedImages(25);
    let emptySeen = false;
    const observer = new MutationObserver(() => {
      if (document.body.textContent?.includes(TEXT.empty)) emptySeen = true;
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    await renderLibrary('page=7');
    await listLoaded('file-21.png');
    observer.disconnect();

    expect(emptySeen).toBe(false);
  });
});

// ───────────────────────── 카드 목록 (M4-U8a 규약 1~4) ─────────────────────────

describe('제목 줄 (M4-U8a 규약 1)', () => {
  it('h1 아래에 끌어 놓기 안내가 있고 이미지 탭에는 주 버튼 "이미지 올리기"가 있다', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary();
    await listLoaded('a.png');

    expect(screen.getByText('파일을 이 화면에 끌어 놓아도 올라갑니다.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '이미지 올리기' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'PDF 올리기' })).toBeNull();
  });

  it('문서 탭에는 "PDF 올리기"가 있다', async () => {
    fake.items = [documentNamed('doc.pdf')];
    await renderLibrary('kind=document');
    await listLoaded('doc.pdf');

    expect(screen.getByRole('button', { name: 'PDF 올리기' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '이미지 올리기' })).toBeNull();
  });
});

describe('목록 카드 (M4-U8a 규약 3·4)', () => {
  it('표가 아니라 "미디어 목록" 목록이다(열 머리·행이 없다)', async () => {
    fake.items = [imageNamed('a.png')];
    await renderLibrary();
    await listLoaded('a.png');

    expect(mediaList().tagName).toBe('UL');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryAllByRole('columnheader')).toHaveLength(0);
    expect(screen.queryAllByRole('row')).toHaveLength(0);
  });

  it('이미지 카드: 미리보기(alt="" lazy)·이름 h2·"가로 × 세로 · 크기 · 올린 날짜"·"미사용"·작업 버튼', async () => {
    const item = imageNamed('photo.png', { sizeBytes: 2048, usageCount: 0 });
    fake.items = [item];
    await renderLibrary();
    await listLoaded('photo.png');

    const card = cardOf('photo.png');
    const thumbnail = card.querySelector('img');
    expect(thumbnail).not.toBeNull();
    expect(thumbnail).toHaveAttribute('alt', '');
    expect(thumbnail).toHaveAttribute('loading', 'lazy');
    expect(thumbnail).toHaveAttribute('src', item.url);
    expect(within(card).getByRole('heading', { level: 2, name: 'photo.png' })).toBeInTheDocument();
    expect(card.textContent).toContain(`640 × 480 · 2.0 KB · ${formatDateTime(item.createdAt)}`);
    expect(within(card).getByText('미사용')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'photo.png 다운로드' })).toHaveAttribute(
      'href',
      item.url,
    );
    expect(within(card).getByRole('button', { name: 'photo.png 주소 복사' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'photo.png 삭제' })).toBeInTheDocument();
  });

  it('사용처가 있으면 "사용 <n>곳"으로 보인다', async () => {
    fake.items = [imageNamed('used.png', { usageCount: 3 })];
    await renderLibrary();
    await listLoaded('used.png');

    const card = cardOf('used.png');
    expect(within(card).getByText('사용 3곳')).toBeInTheDocument();
    expect(within(card).queryByText('미사용')).toBeNull();
  });

  it('문서 카드: 미리보기 칸에 "PDF"가 있고 이미지·크게 보기 버튼은 없다. 크기는 MB 단위도 쓰고 가로·세로는 없다', async () => {
    fake.items = [documentNamed('resume.pdf', { sizeBytes: 2.5 * 1024 * 1024 })];
    await renderLibrary('kind=document');
    await listLoaded('resume.pdf');

    const card = cardOf('resume.pdf');
    expect(within(card).getByText('PDF')).toBeInTheDocument();
    expect(card.querySelector('img')).toBeNull();
    expect(within(card).queryByRole('button', { name: 'resume.pdf 크게 보기' })).toBeNull();
    expect(card.textContent).toContain('2.5 MB');
    expect(card.textContent).not.toContain('×');
  });

  it('목록은 API가 준 순서(최신순)대로 그린다', async () => {
    fake.items = [imageNamed('newest.png'), imageNamed('older.png'), imageNamed('oldest.png')];
    await renderLibrary();
    await listLoaded('newest.png');

    const names = within(mediaList())
      .getAllByRole('listitem')
      .map((card) => within(card).getByRole('heading', { level: 2 }).textContent);
    expect(names).toEqual(['newest.png', 'older.png', 'oldest.png']);
  });
});

// ───────────────────────── 상태 문구 (규약 6) ─────────────────────────

describe('상태 문구 (규약 6)', () => {
  it('불러오는 중에는 aria-live="polite"로 "미디어 목록을 불러오고 있습니다…"를 보인다', async () => {
    http.respondWith(() => pendingForever());
    await renderLibrary();

    const loading = await screen.findByText(TEXT.loading);
    expect(loading.closest('[aria-live="polite"]')).not.toBeNull();
  });

  it('목록 조회 실패는 role="alert"로 안내한다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    await renderLibrary();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(TEXT.loadFailed);
    expect(screen.queryByText(TEXT.loading)).toBeNull();
  });

  it('401이면 로그인으로 보내는 중이므로 안내하지 않는다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    await renderLibrary();

    await waitFor(() =>
      expect(location.visits.some((v) => v.startsWith('/admin/login'))).toBe(true),
    );
    expect(http.callsTo(REFRESH_PATH, 'POST').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(TEXT.loadFailed)).toBeNull();
  });

  it('파일이 하나도 없으면 "업로드한 파일이 없습니다."', async () => {
    await renderLibrary();

    expect(await screen.findByText(TEXT.empty)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: '미디어 목록' })).toBeNull();
  });

  it('미사용만인데 비었으면 "사용하지 않는 파일이 없습니다."', async () => {
    fake.items = [imageNamed('used.png', { usageCount: 2 })];
    await renderLibrary('unused=true');

    expect(await screen.findByText(TEXT.emptyUnused)).toBeInTheDocument();
    expect(screen.queryByText(TEXT.empty)).toBeNull();
  });

  it('쪽을 옮기는 동안은 이전 목록을 유지하고 로딩 문구를 함께 보인다', async () => {
    fake.items = numberedImages(25);
    const held = deferred();
    http.respondWith(async (call) => {
      if (new URL(call.path, ORIGIN).searchParams.get('page') === '2') await held.gate;
      return fake.handle(call);
    });
    await renderLibrary();
    await listLoaded('file-01.png');

    fireEvent.click(button('다음'));

    expect(await screen.findByText(TEXT.loading)).toBeInTheDocument();
    expect(screen.getByText('file-01.png')).toBeInTheDocument();
    held.release();
    await listLoaded('file-21.png');
    expect(screen.queryByText(TEXT.loading)).toBeNull();
  });
});

// ───────────────────────── 주소 복사 (규약 7) ─────────────────────────

describe('주소 복사 (규약 7)', () => {
  it('API가 준 url을 그대로 클립보드에 쓰고 aria-live "주소를 복사했습니다."를 알린다', async () => {
    const item = imageNamed('copy-me.png', { url: '/uploads/2026/12/42-copy-me.webp' });
    fake.items = [item];
    await renderLibrary();
    await listLoaded('copy-me.png');

    fireEvent.click(button('copy-me.png 주소 복사'));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith('/uploads/2026/12/42-copy-me.webp');
    await waitFor(() => expect(politeText()).toContain(TEXT.copied));
  });

  it('클립보드 쓰기를 거부당하면 "주소를 복사하지 못했습니다."', async () => {
    fake.items = [imageNamed('deny.png')];
    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    await renderLibrary();
    await listLoaded('deny.png');

    fireEvent.click(button('deny.png 주소 복사'));

    await waitFor(() => expect(politeText()).toContain(TEXT.copyFailed));
    expect(politeText()).not.toContain(TEXT.copied);
  });

  it('navigator.clipboard가 없어도(비보안 문맥) 던지지 않고 같은 실패 안내를 한다', async () => {
    fake.items = [imageNamed('nocb.png')];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    await renderLibrary();
    await listLoaded('nocb.png');

    fireEvent.click(button('nocb.png 주소 복사'));

    await waitFor(() => expect(politeText()).toContain(TEXT.copyFailed));
  });
});

// ───────────────────────── 삭제 (규약 8·9) ─────────────────────────

describe('삭제 확인 (규약 8)', () => {
  it('"삭제"를 누르면 제목·설명이 있는 확인창이 뜨고 요청은 아직 없다', async () => {
    fake.items = [imageNamed('target.png')];
    await renderLibrary();
    await listLoaded('target.png');

    const dialog = await openDeleteDialog('target.png');

    expect(within(dialog).getByText(confirmDescription('target.png'))).toBeInTheDocument();
    expect(deleteCalls()).toHaveLength(0);
  });

  it('사용처 수와 관계없이(사용 중이어도) 삭제 버튼을 누를 수 있다', async () => {
    fake.items = [imageNamed('busy.png', { usageCount: 4 })];
    await renderLibrary();
    await listLoaded('busy.png');

    expect(isDisabled(button('busy.png 삭제'))).toBe(false);
    expect(await openDeleteDialog('busy.png')).toBeInTheDocument();
  });

  it('확인창 "취소"는 창만 닫고 요청을 보내지 않는다', async () => {
    fake.items = [imageNamed('keep.png')];
    await renderLibrary();
    await listLoaded('keep.png');
    const dialog = await openDeleteDialog('keep.png');

    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deleteCalls()).toHaveLength(0);
    expect(screen.getByText('keep.png')).toBeInTheDocument();
  });

  it('"확인"하면 창을 닫고 DELETE /api/admin/media/<id>를 CSRF 헤더와 함께 한 번 보낸다', async () => {
    const item = imageNamed('gone.png');
    fake.items = [item, imageNamed('stay.png')];
    await renderLibrary();
    await listLoaded('gone.png');

    await confirmDelete('gone.png');

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    const [call] = deleteCalls();
    expect(call!.path).toBe(`${MEDIA_PATH}/${item.id}`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('요청 중에는 그 파일의 "삭제"가 비활성이라 같은 파일 중복 요청이 없고 다른 파일은 누를 수 있다', async () => {
    fake.items = [imageNamed('slow.png'), imageNamed('other.png')];
    const held = deferred();
    fake.onDelete = async (call) => {
      await held.gate;
      return fake.remove(call.path.split('/').at(-1)!);
    };
    await renderLibrary();
    await listLoaded('slow.png');

    await confirmDelete('slow.png');

    await waitFor(() => expect(isDisabled(button('slow.png 삭제'))).toBe(true));
    fireEvent.click(button('slow.png 삭제'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isDisabled(button('other.png 삭제'))).toBe(false);
    expect(deleteCalls()).toHaveLength(1);
    held.release();
    await waitFor(() => expect(screen.queryByText('slow.png')).toBeNull());
    expect(deleteCalls()).toHaveLength(1);
  });
});

describe('삭제 결과 (규약 9)', () => {
  it('204: 안내 "파일을 삭제했습니다."(aria-live)와 함께 목록에서 사라진다', async () => {
    fake.items = [imageNamed('gone.png'), imageNamed('stay.png')];
    await renderLibrary();
    await listLoaded('gone.png');
    const listsBefore = listCalls().length;

    await confirmDelete('gone.png');

    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
    await waitFor(() => expect(screen.queryByText('gone.png')).toBeNull());
    expect(screen.getByText('stay.png')).toBeInTheDocument();
    expect(listCalls().length).toBeGreaterThan(listsBefore);
  });

  it('204: 미디어 쿼리(["admin","media"] 접두 — 이미지 선택 창 목록 포함)를 무효화하고 다른 범위는 건드리지 않는다', async () => {
    fake.items = [imageNamed('gone.png')];
    // 화면이 보고 있지 않은(구독자 없는) 캐시: 이미지 선택 창 목록처럼 접두 아래에 있는 것과 무관한 글 목록.
    client.setQueryData(['admin', 'media', 'image', 1], { items: [] });
    client.setQueryData(['admin', 'media', 'document', 5], { items: [] });
    client.setQueryData(['admin', 'posts', 'list', 'all', '', 1], { items: [] });
    await renderLibrary();
    await listLoaded('gone.png');
    expect(client.getQueryState(['admin', 'media', 'image', 1])?.isInvalidated).toBe(false);

    await confirmDelete('gone.png');

    await waitFor(() =>
      expect(client.getQueryState(['admin', 'media', 'image', 1])?.isInvalidated).toBe(true),
    );
    expect(client.getQueryState(['admin', 'media', 'document', 5])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['admin', 'posts', 'list', 'all', '', 1])?.isInvalidated).toBe(
      false,
    );
  });

  it.each([
    ['409 MEDIA_IN_USE', () => inUseReply([{ ownerType: 'post', ownerId: '12' }])],
    ['404 MEDIA_NOT_FOUND', () => () => errorResponse(404, 'MEDIA_NOT_FOUND')],
    ['500', () => () => errorResponse(500, 'INTERNAL_ERROR')],
  ])(
    '삭제 실패(%s)에서도 이미지 선택 창 목록이 있는 ["admin","media"] 접두를 무효화한다',
    async (_name, reply) => {
      fake.items = [imageNamed('busy.png')];
      fake.onDelete = reply();
      client.setQueryData(['admin', 'media', 'image', 1], { items: [] });
      await renderLibrary();
      await listLoaded('busy.png');
      expect(client.getQueryState(['admin', 'media', 'image', 1])?.isInvalidated).toBe(false);

      await confirmDelete('busy.png');

      await waitFor(() =>
        expect(client.getQueryState(['admin', 'media', 'image', 1])?.isInvalidated).toBe(true),
      );
    },
  );

  // M4-U8f 규약 13: 409 본문의 번호("글 #12")로 적던 것을 없애고, 그 파일의 사용처 조회(이름·종류·이동)를 alert 아래에 보인다.
  it('409 MEDIA_IN_USE: 창을 닫고 alert에는 안내 문구만, 그 아래(alert 밖)에 그 파일의 사용처 목록을 이름으로 보이며 파일은 남는다', async () => {
    const busy = imageNamed('busy.png', { usageCount: 5 });
    fake.items = [busy, imageNamed('other.png')];
    fake.usagesById.set(busy.id, [
      usageItem('post', { ownerId: '41', title: '캐시 이야기', postId: 12 }),
      usageItem('post_draft', { ownerId: '77', title: '캐시 이야기 수정', postId: 12 }),
      usageItem('project', { ownerId: '5', title: 'jblog' }),
      usageItem('experience', { ownerId: '8', title: '가나다 주식회사' }),
      usageItem('profile', { ownerId: '1' }),
    ]);
    fake.onDelete = inUseReply([
      { ownerType: 'post', ownerId: '41' },
      { ownerType: 'post_draft', ownerId: '77' },
      { ownerType: 'project', ownerId: '5' },
      { ownerType: 'experience', ownerId: '8' },
      { ownerType: 'profile', ownerId: '1' },
    ]);
    await renderLibrary();
    await listLoaded('busy.png');
    const listsBefore = listCalls().length;

    await confirmDelete('busy.png');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(TEXT.inUse);
    expect(alert.textContent?.trim()).toBe(TEXT.inUse);
    expect(screen.queryByRole('dialog')).toBeNull();
    const list = await screen.findByRole('list', { name: '사용처' });
    expect(alert.contains(list)).toBe(false);
    expect(alert.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.replace(/\s+/g, '')),
    ).toEqual([
      '글캐시이야기',
      '수정본캐시이야기수정',
      '프로젝트jblog',
      '경력가나다주식회사',
      '프로필',
    ]);
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['캐시 이야기', '/admin/posts/12'],
      ['캐시 이야기 수정', '/admin/posts/12'],
      ['jblog', '/admin/projects/5'],
      ['가나다 주식회사', '/admin/experiences'],
      ['프로필', '/admin/profile'],
    ]);
    expect(screen.queryByText(/글 #\d+/)).toBeNull();
    expect(screen.getByText('busy.png')).toBeInTheDocument();
    expect(http.callsTo(`${MEDIA_PATH}/${busy.id}/usages`, 'GET').length).toBeGreaterThanOrEqual(1);
    // 사용처 수는 서버 값으로 갱신하려고 다시 불러온다.
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
    expect(politeText()).not.toContain(TEXT.deleted);
  });

  it('409: 사용처 조회가 실패해도 거부 안내는 그대로이고, 목록 쪽에 "다시 시도"가 따로 있다', async () => {
    const busy = imageNamed('busy.png');
    fake.items = [busy];
    fake.onDelete = inUseReply([{ ownerType: 'post', ownerId: '41' }]);
    const base = http;
    base.respondWith((call) =>
      /\/usages$/.test(call.path) ? errorResponse(500, 'INTERNAL_ERROR') : fake.handle(call),
    );
    await renderLibrary();
    await listLoaded('busy.png');

    await confirmDelete('busy.png');

    await screen.findByText('사용처를 불러오지 못했습니다.');
    expect(screen.getByText(TEXT.inUse)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument();
  });

  it('409: 사용처 "다시 시도"에 포커스가 있다가 성공해 버튼이 사라지면 포커스를 body로 잃지 않는다', async () => {
    const busy = imageNamed('busy.png');
    fake.items = [busy];
    fake.onDelete = inUseReply([{ ownerType: 'project', ownerId: '5' }]);
    let attempt = 0;
    http.respondWith((call) => {
      if (!/\/usages$/.test(call.path)) return fake.handle(call);
      attempt += 1;
      return attempt === 1
        ? errorResponse(500, 'INTERNAL_ERROR')
        : jsonResponse(200, {
            items: [usageItem('project', { ownerId: '5', title: 'jblog' })],
          });
    });
    await renderLibrary();
    await listLoaded('busy.png');
    await confirmDelete('busy.png');
    const retry = await screen.findByRole('button', { name: '다시 시도' });
    retry.focus();

    fireEvent.click(retry);

    await screen.findByRole('link', { name: 'jblog' });
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('409 아닌 삭제 실패(500·404)에는 사용처 목록을 보이지 않고 조회도 하지 않는다', async () => {
    const item = imageNamed('err.png');
    fake.items = [item];
    fake.onDelete = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderLibrary();
    await listLoaded('err.png');

    await confirmDelete('err.png');

    expect(await screen.findByText(TEXT.deleteFailed)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: '사용처' })).toBeNull();
    expect(http.callsTo(`${MEDIA_PATH}/${item.id}/usages`, 'GET')).toHaveLength(0);
  });

  it('404: "이미 삭제된 파일입니다."를 알리고 목록을 다시 불러온다', async () => {
    const item = imageNamed('ghost.png');
    fake.items = [item, imageNamed('stay.png')];
    fake.onDelete = () => {
      fake.items = fake.items.filter((other) => other.id !== item.id);
      return errorResponse(404, 'MEDIA_NOT_FOUND');
    };
    await renderLibrary();
    await listLoaded('ghost.png');
    const listsBefore = listCalls().length;

    await confirmDelete('ghost.png');

    expect(await screen.findByText(TEXT.alreadyDeleted)).toBeInTheDocument();
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(listsBefore));
    await waitFor(() => expect(screen.queryByText('ghost.png')).toBeNull());
    expect(screen.queryByText(TEXT.inUse)).toBeNull();
  });

  it('그 밖의 실패(500): "파일을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요."', async () => {
    fake.items = [imageNamed('err.png')];
    fake.onDelete = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderLibrary();
    await listLoaded('err.png');

    await confirmDelete('err.png');

    expect(await screen.findByText(TEXT.deleteFailed)).toBeInTheDocument();
    expect(screen.getByText('err.png')).toBeInTheDocument();
    expect(deleteCalls()).toHaveLength(1);
  });

  it('401이면 로그인으로 보내는 중이므로 삭제 실패 안내를 하지 않는다', async () => {
    fake.items = [imageNamed('auth.png')];
    http.respondWith((call) =>
      call.method === 'GET' ? fake.handle(call) : errorResponse(401, 'UNAUTHORIZED'),
    );
    await renderLibrary();
    await listLoaded('auth.png');

    await confirmDelete('auth.png');

    await waitFor(() =>
      expect(location.visits.some((v) => v.startsWith('/admin/login'))).toBe(true),
    );
    expect(screen.queryByText(TEXT.deleteFailed)).toBeNull();
    expect(screen.queryByText(TEXT.alreadyDeleted)).toBeNull();
    expect(screen.queryByText(TEXT.inUse)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('이전 안내는 다음 삭제를 시작하면 지운다', async () => {
    fake.items = [imageNamed('busy.png'), imageNamed('free.png')];
    const reply409 = inUseReply([{ ownerType: 'post', ownerId: '12' }]);
    fake.onDelete = (call) =>
      call.path.endsWith(fake.items[0]!.id)
        ? reply409(call)
        : fake.remove(call.path.split('/').at(-1)!);
    await renderLibrary();
    await listLoaded('busy.png');
    await confirmDelete('busy.png');
    expect(await screen.findByText(TEXT.inUse)).toBeInTheDocument();

    await confirmDelete('free.png');

    await waitFor(() => expect(screen.queryByText(TEXT.inUse)).toBeNull());
    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
  });

  it('조건(탭)을 바꾸면 이전 삭제 실패 안내를 지운다', async () => {
    fake.items = [imageNamed('err.png'), documentNamed('doc.pdf')];
    fake.onDelete = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderLibrary();
    await listLoaded('err.png');
    await confirmDelete('err.png');
    expect(await screen.findByText(TEXT.deleteFailed)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '문서' }));

    await listLoaded('doc.pdf');
    expect(screen.queryByText(TEXT.deleteFailed)).toBeNull();
  });

  it('마지막 쪽의 마지막 파일을 삭제하면 이전 쪽으로 replace한다', async () => {
    fake.items = numberedImages(21);
    await renderLibrary('page=2');
    await listLoaded('file-21.png');

    await confirmDelete('file-21.png');

    await waitFor(() => expect(replaced()).toEqual(['/admin/media']));
    await listLoaded('file-20.png');
    expect(screen.queryByText('file-21.png')).toBeNull();
  });
});
