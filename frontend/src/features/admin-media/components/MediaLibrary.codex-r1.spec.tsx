import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  emptyResponse,
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  polyfillDialog,
  type LocationMock,
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';
import { mediaItem, type MediaListItem } from '../../../../test/admin/post-editor-harness';

/**
 * M3-12c Codex r1 지적 1 재현: 삭제 안내(409 사용처·성공·기타 실패)는 URL 조건(kind·unused·page)이
 * 바뀌면 지운다 — 뒤로·앞으로 가기·주소 직접 입력도 포함. 예외: 삭제 뒤 마지막 쪽 보정 replace로 page만 바뀐 경우는 성공 안내 유지.
 * 뒤로·앞으로 가기는 router 호출 없이 useSearchParams 값만 바꿔 다시 그리는 것으로 흉내 낸다.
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
const ORIGIN = 'http://localhost:3000';
const PAGE_SIZE = 20;

const TEXT = {
  deleted: '파일을 삭제했습니다.',
  inUse: '사용 중인 파일이라 삭제할 수 없습니다. 아래 사용처에서 먼저 빼 주세요.',
  deleteFailed: '파일을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  confirmTitle: '파일을 삭제할까요?',
} as const;

const document = (name: string) =>
  mediaItem({
    originalName: name,
    kind: 'DOCUMENT',
    mimeType: 'application/pdf',
    url: `/uploads/2026/12/${name}`,
    width: null,
    height: null,
  });

const numberedImages = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    mediaItem({ originalName: `file-${String(index + 1).padStart(2, '0')}.png` }),
  );

type Reply = (call: RecordedCall) => Response | Promise<Response>;

class FakeMedia {
  items: MediaListItem[] = [];
  onDelete: Reply | undefined;

  handle(call: RecordedCall): Response | Promise<Response> {
    const url = new URL(call.path, ORIGIN);
    if (call.method === 'GET' && url.pathname === MEDIA_PATH) return this.list(url.searchParams);
    // M4-U8f: 409 안내 아래의 사용처 목록은 사용처 조회가 준다. 모든 파일에 글 하나를 돌려준다.
    if (call.method === 'GET' && /^\/api\/admin\/media\/[^/]+\/usages$/.test(url.pathname)) {
      return jsonResponse(200, {
        items: [{ ownerType: 'post', ownerId: '41', title: '글 열둘', postId: 12 }],
      });
    }
    const id = /^\/api\/admin\/media\/([^/]+)$/.exec(url.pathname)?.[1];
    if (call.method === 'DELETE' && id) {
      if (this.onDelete) return this.onDelete(call);
      this.items = this.items.filter((item) => item.id !== id);
      return emptyResponse(204);
    }
    return errorResponse(500, 'UNPLANNED');
  }

  private list(query: URLSearchParams): Response {
    const kind = (query.get('kind') ?? 'image').toUpperCase();
    const unusedOnly = query.get('unused') === 'true';
    const page = Number(query.get('page') ?? 1);
    const matching = this.items.filter(
      (item) => item.kind === kind && (!unusedOnly || item.usageCount === 0),
    );
    return jsonResponse(200, {
      items: matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      page,
      size: PAGE_SIZE,
      totalItems: matching.length,
      totalPages: Math.ceil(matching.length / PAGE_SIZE),
    });
  }
}

const inUseReply: Reply = (call) =>
  jsonResponse(409, {
    statusCode: 409,
    code: 'MEDIA_IN_USE',
    message: 'MEDIA_IN_USE',
    path: call.path,
    timestamp: new Date(0).toISOString(),
    usages: [{ ownerType: 'post', ownerId: '41' }],
  });

let fake: FakeMedia;
let client: QueryClient;
let location: LocationMock;
let rerenderLibrary: () => void = () => {};

async function renderLibrary(search = '') {
  nav.searchParams = new URLSearchParams(search);
  const { MediaLibrary } = (await import('./MediaLibrary')) as { MediaLibrary: ComponentType };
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

/** 뒤로·앞으로 가기·주소 직접 입력: router 호출 없이 주소(쿼리)만 바뀐다. */
async function goTo(search: string) {
  nav.searchParams = new URLSearchParams(search);
  await act(async () => rerenderLibrary());
}

/**
 * 보정 replace가 나갔지만 주소에는 반영되지 않은 채 끝난 상태까지 기다린다.
 * 호출만 확인하고 바로 이동하면 보정 transition이 아직 진행 중일 수 있고, 그때의 이동은 보정으로 판정돼 안내가 남는다(#280).
 */
async function waitForUnappliedCorrection() {
  await vi.waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith('/admin/media'));
  await act(async () => {});
}

function followRouter(href: unknown) {
  const url = new URL(String(href), ORIGIN);
  nav.pathname = url.pathname;
  nav.searchParams = new URLSearchParams(url.search);
  queueMicrotask(() => act(() => rerenderLibrary()));
}

async function confirmDelete(name: string) {
  fireEvent.click(screen.getByRole('button', { name: `${name} 삭제` }));
  const dialog = await screen.findByRole('dialog', { name: TEXT.confirmTitle });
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
});

afterEach(() => {
  location.restore();
  client.clear();
});

const CONDITION_CHANGES = [
  ['kind(탭)', 'kind=document'],
  ['unused(미사용만)', 'unused=true'],
  ['page(쪽)', 'page=2'],
] as const;

describe('주소만 바뀐 이력 이동 시 삭제 안내 초기화 (Codex r1 지적 1)', () => {
  beforeEach(() => {
    fake.items = [...numberedImages(25), document('doc.pdf')];
  });

  it.each(CONDITION_CHANGES)(
    '삭제 409 사용처 안내는 뒤로·앞으로 가기로 %s가 바뀌면 사라진다',
    async (_label, search) => {
      fake.onDelete = inUseReply;
      await renderLibrary();
      await screen.findByText('file-01.png');
      await confirmDelete('file-01.png');
      expect(await screen.findByText(TEXT.inUse)).toBeInTheDocument();
      // 번호("글 #12")가 아니라 사용처 조회의 이름이 보인다. 조건이 바뀌면 안내와 함께 사라져야 한다.
      expect(await screen.findByRole('link', { name: '글 열둘' })).toBeInTheDocument();

      await goTo(search);

      expect(screen.queryByText(TEXT.inUse)).toBeNull();
      expect(screen.queryByRole('list', { name: '사용처' })).toBeNull();
      expect(screen.queryByRole('link', { name: '글 열둘' })).toBeNull();
    },
  );

  it.each(CONDITION_CHANGES)(
    '삭제 성공 안내는 뒤로·앞으로 가기로 %s가 바뀌면 사라진다',
    async (_label, search) => {
      await renderLibrary();
      await screen.findByText('file-01.png');
      await confirmDelete('file-01.png');
      expect(await screen.findByText(TEXT.deleted)).toBeInTheDocument();

      await goTo(search);

      expect(screen.queryByText(TEXT.deleted)).toBeNull();
    },
  );

  it.each(CONDITION_CHANGES)(
    '삭제 기타 실패 안내는 뒤로·앞으로 가기로 %s가 바뀌면 사라진다',
    async (_label, search) => {
      fake.onDelete = () => errorResponse(500, 'INTERNAL_ERROR');
      await renderLibrary();
      await screen.findByText('file-01.png');
      await confirmDelete('file-01.png');
      expect(await screen.findByText(TEXT.deleteFailed)).toBeInTheDocument();

      await goTo(search);

      expect(screen.queryByText(TEXT.deleteFailed)).toBeNull();
    },
  );
});

describe('마지막 쪽 보정 replace는 성공 안내를 유지한다 (Codex r1 회귀 방지)', () => {
  it('마지막 쪽의 마지막 파일을 삭제해 page만 바뀌어도 "파일을 삭제했습니다."가 남는다', async () => {
    fake.items = numberedImages(21);
    await renderLibrary('page=2');
    await screen.findByText('file-21.png');

    await confirmDelete('file-21.png');

    await screen.findByText('file-20.png');
    expect(nav.router.replace).toHaveBeenCalledWith('/admin/media');
    expect(screen.getByText(TEXT.deleted)).toBeInTheDocument();
  });
});

describe('마지막 쪽으로의 일반 이동은 삭제 안내를 지운다 (자체 검사 2)', () => {
  // 25개 = 2쪽. 1쪽에서 안내가 뜬 뒤 2쪽(=마지막 쪽)으로 이동한다. 보정 replace가 아니므로 예외가 아니다.
  beforeEach(() => {
    fake.items = numberedImages(25);
  });

  it('삭제 성공 안내는 1쪽에서 마지막 쪽(page=2)으로 이동하면 사라진다', async () => {
    await renderLibrary();
    await screen.findByText('file-01.png');
    await confirmDelete('file-01.png');
    expect(await screen.findByText(TEXT.deleted)).toBeInTheDocument();

    await goTo('page=2');

    expect(screen.queryByText(TEXT.deleted)).toBeNull();
  });

  it('삭제 기타 실패 안내는 1쪽에서 마지막 쪽(page=2)으로 이동하면 사라진다', async () => {
    fake.onDelete = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderLibrary();
    await screen.findByText('file-01.png');
    await confirmDelete('file-01.png');
    expect(await screen.findByText(TEXT.deleteFailed)).toBeInTheDocument();

    await goTo('page=2');

    expect(screen.queryByText(TEXT.deleteFailed)).toBeNull();
  });
});

describe('보정 replace가 아닌 이동이 마지막 쪽으로 향해도 안내를 지운다 (자체 검사 2 경계)', () => {
  // 21개 = 2쪽. 2쪽의 마지막 파일이 지워지면 응답이 "2쪽은 범위 밖, 마지막 쪽은 1"을 알려 준다.
  // 보정 replace가 아직 주소에 반영되지 않은 사이에 사용자가 뒤로 가기로 1쪽(=마지막 쪽)에 가면 그것은 일반 이동이다.
  beforeEach(() => {
    fake.items = numberedImages(21);
    nav.router.replace.mockImplementation(() => {});
  });

  it('삭제 성공 안내는 보정 전에 뒤로 가기로 마지막 쪽(page=1)에 가면 사라진다', async () => {
    await renderLibrary('page=2');
    await screen.findByText('file-21.png');
    await confirmDelete('file-21.png');
    expect(await screen.findByText(TEXT.deleted)).toBeInTheDocument();
    await waitForUnappliedCorrection();

    await goTo('');

    expect(screen.queryByText(TEXT.deleted)).toBeNull();
  });

  it('삭제 기타 실패 안내는 보정 전에 뒤로 가기로 마지막 쪽(page=1)에 가면 사라진다', async () => {
    fake.onDelete = (call) => {
      fake.items = fake.items.filter((item) => !call.path.endsWith(item.id));
      return errorResponse(500, 'INTERNAL_ERROR');
    };
    await renderLibrary('page=2');
    await screen.findByText('file-21.png');
    await confirmDelete('file-21.png');
    expect(await screen.findByText(TEXT.deleteFailed)).toBeInTheDocument();
    await waitForUnappliedCorrection();

    await goTo('');

    expect(screen.queryByText(TEXT.deleteFailed)).toBeNull();
  });
});
