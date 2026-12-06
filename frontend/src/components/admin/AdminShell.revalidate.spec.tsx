import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  type LocationMock,
  type RecordedCall,
} from '../../../test/admin/browser-mocks';

/**
 * M3-12b3 ① 선작성: AdminShell이 캐시 갱신 실패 배너를 본문 맨 위에 둔다 (지시서 동작 규약 1).
 * - 실패 N ≥ 1: main 안, 화면 내용(children)보다 앞에 role="status" 배너. 0건이면 배너 문구·버튼 없음(빈 라이브 영역은 있음).
 * 다른 화면(글 목록·에디터·미디어·보안 설정)은 모두 AdminShell 안에 그려지므로 경로별로 같은 배너가 보이는지 확인한다.
 */

const http = installHttpMock();

const nav = vi.hoisted(() => ({ pathname: '/admin/posts' }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn(), theme: 'light' }),
  ThemeProvider: ({ children }: { children: ReactNode }) => children,
}));

const EVENTS_PATH = '/api/admin/revalidate/events';
const CHILD_TEXT = '관리자 화면 내용(더미)';

type ShellProps = { githubLogin: string; avatarUrl: string | null; children: ReactNode };

let failedTotal = 0;
let location: LocationMock;

function respond(call: RecordedCall) {
  if (call.path.split('?')[0] !== EVENTS_PATH) return errorResponse(500, 'UNPLANNED');
  return jsonResponse(200, {
    items: [],
    page: 1,
    size: 1,
    totalItems: failedTotal,
    totalPages: failedTotal,
  });
}

async function renderShell(pathname: string) {
  nav.pathname = pathname;
  const path = './AdminShell';
  const { AdminShell } = (await import(/* @vite-ignore */ path)) as {
    AdminShell: ComponentType<ShellProps>;
  };
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <AdminShell githubLogin="dummy-admin-login" avatarUrl={null}>
        <p>{CHILD_TEXT}</p>
      </AdminShell>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/posts');
  http.respondWith(respond);
});

afterEach(() => {
  location.restore();
});

describe('AdminShell: 캐시 갱신 실패 배너 (규약 1)', () => {
  it.each(['/admin/posts', '/admin/posts/12', '/admin/media', '/admin/settings/security'])(
    '실패 2건이면 %s에서도 main 안 본문 맨 위(내용보다 앞)에 배너가 보인다',
    async (pathname) => {
      failedTotal = 2;
      await renderShell(pathname);

      const banner = (await screen.findByText('캐시 갱신 실패 2건')).closest('[role="status"]');
      const main = screen.getByRole('main');
      expect(banner).not.toBeNull();
      expect(main).toContainElement(banner as HTMLElement);
      expect(within(main).getByRole('button', { name: '재시도' })).toBeInTheDocument();
      const child = screen.getByText(CHILD_TEXT);
      expect(
        (banner as HTMLElement).compareDocumentPosition(child) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );

  it('실패 0건이면 배너 없이 화면 내용만 그린다(빈 자리 없음)', async () => {
    failedTotal = 0;
    await renderShell('/admin/posts');

    await waitFor(() => expect(http.callsTo(EVENTS_PATH, 'GET').length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getByText(CHILD_TEXT)).toBeInTheDocument());
    expect(screen.queryByText(/캐시 갱신 실패/)).toBeNull();
    const main = screen.getByRole('main');
    expect(within(main).queryByRole('button', { name: '재시도' })).toBeNull();
    // 라이브 영역(status·alert)은 비어 있는 채로 항상 있다.
    expect(main.querySelector('[role="status"]'), 'role=status 영역').not.toBeNull();
    expect(main.querySelector('[role="alert"]'), 'role=alert 영역').not.toBeNull();
    expect(main.querySelector('[role="status"]')?.textContent).toBe('');
    expect(main.querySelector('[role="alert"]')?.textContent).toBe('');
  });

  it('실패 건수 조회가 실패해도 화면 내용은 그대로 그린다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    await renderShell('/admin/posts');

    expect(await screen.findByText(CHILD_TEXT)).toBeInTheDocument();
    await waitFor(() => expect(http.callsTo(EVENTS_PATH, 'GET').length).toBeGreaterThan(0));
    expect(screen.queryByText(/캐시 갱신 실패/)).toBeNull();
  });
});
