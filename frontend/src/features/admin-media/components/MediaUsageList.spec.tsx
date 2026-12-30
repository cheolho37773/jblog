import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import { deferred, usageItem, type UsageItem } from '../../../../test/admin/media-library-harness';

/**
 * M4-U8f ① 선작성: 사용처 목록 MediaUsageList (지시서 규약 1~6). props: { mediaId }.
 * 제목 없이 상태와 목록만 그린다. 목록은 `ul` 이름 "사용처". 창 안 배치·포커스 이동·화살표 키는 MediaPreviewDialog 스펙과 E2E가 본다.
 * 요청: GET /api/admin/media/{mediaId}/usages → { items }. 순서는 API가 준 그대로다(아래 시험은 일부러 정렬되지 않은 순서를 준다).
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/media',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

const FILE_A = '00000000-0000-4000-8000-0000000000a1';
const FILE_B = '00000000-0000-4000-8000-0000000000b2';
const usagesPath = (id: string) => `/api/admin/media/${id}/usages`;

const TEXT = {
  loading: '사용처를 불러오고 있습니다…',
  empty: '사용하는 곳이 없습니다.',
  failed: '사용처를 불러오지 못했습니다.',
  notFound: '이미 삭제된 파일입니다.',
  retry: '다시 시도',
  deleted: '삭제된 항목',
} as const;

type Props = { mediaId: string };
let client: QueryClient;
let location: LocationMock;
let byFile: Map<string, UsageItem[]>;

async function loadList(): Promise<ComponentType<Props>> {
  const path = './MediaUsageList';
  return ((await import(/* @vite-ignore */ path)) as { MediaUsageList: ComponentType<Props> })
    .MediaUsageList;
}

const tree = (List: ComponentType<Props>, mediaId: string) => (
  <QueryClientProvider client={client}>
    <List mediaId={mediaId} />
  </QueryClientProvider>
);

async function draw(mediaId = FILE_A) {
  const List = await loadList();
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = render(tree(List, mediaId));
  });
  return {
    view: view!,
    show: (id: string) => act(async () => view!.rerender(tree(List, id))),
  };
}

const usageCalls = (id: string) => http.callsTo(usagesPath(id), 'GET');
const usageList = () => screen.findByRole('list', { name: '사용처' });
const itemTexts = (list: HTMLElement) =>
  within(list)
    .getAllByRole('listitem')
    .map((item) => item.textContent?.replace(/\s+/g, ''));

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/media');
  byFile = new Map();
  http.respondWith((call) => {
    const id = /^\/api\/admin\/media\/([^/]+)\/usages$/.exec(call.path.split('?')[0]!)?.[1];
    if (call.method === 'GET' && id) return jsonResponse(200, { items: byFile.get(id) ?? [] });
    return errorResponse(500, 'UNPLANNED');
  });
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  location.restore();
  client.clear();
});

describe('이름과 이동 (규약 1·3)', () => {
  // 종류 순서·이름순이 아닌 순서로 준다: 화면은 API가 준 순서 그대로여야 한다.
  const GIVEN: UsageItem[] = [
    usageItem('experience', { ownerId: '8', title: '가나다 주식회사' }),
    usageItem('post_draft', { ownerId: '77', title: '캐시 이야기 수정', postId: 12 }),
    usageItem('profile', { ownerId: '1' }),
    usageItem('post', { ownerId: '41', title: '캐시 이야기', postId: 12 }),
    usageItem('project', { ownerId: '5', title: 'jblog' }),
  ];

  it('ul "사용처"에 API가 준 순서 그대로 종류 표시와 이름을 보인다(프로필은 이름만)', async () => {
    byFile.set(FILE_A, GIVEN);
    await draw();

    const list = await usageList();

    expect(list.tagName).toBe('UL');
    expect(itemTexts(list)).toEqual([
      '경력가나다주식회사',
      '수정본캐시이야기수정',
      '프로필',
      '글캐시이야기',
      '프로젝트jblog',
    ]);
  });

  it('종류 표시는 점이 없는 StatusTag다(프로필에는 없다)', async () => {
    byFile.set(FILE_A, GIVEN);
    await draw();

    const items = within(await usageList()).getAllByRole('listitem');

    expect(within(items[0]!).getByText('경력')).toBeInTheDocument();
    expect(items[0]!.querySelector('.rounded-full')).toBeNull();
    expect(items[2]!.querySelector('span')).toBeNull();
  });

  it('이름이 링크이고 같은 탭에서 이동한다: 글·수정본은 글 편집, 프로젝트·경력·프로필은 각 화면', async () => {
    byFile.set(FILE_A, GIVEN);
    await draw();
    await usageList();

    const hrefOf = (name: string) => {
      const link = screen.getByRole('link', { name });
      expect(link).not.toHaveAttribute('target');
      return link.getAttribute('href');
    };

    expect(hrefOf('캐시 이야기')).toBe('/admin/posts/12');
    expect(hrefOf('캐시 이야기 수정')).toBe('/admin/posts/12');
    expect(hrefOf('jblog')).toBe('/admin/projects/5');
    expect(hrefOf('가나다 주식회사')).toBe('/admin/experiences');
    expect(hrefOf('프로필')).toBe('/admin/profile');
  });

  it('링크의 접근 가능한 이름은 종류 표시를 빼고 이름만이다', async () => {
    byFile.set(FILE_A, [usageItem('post', { ownerId: '41', title: '캐시 이야기', postId: 12 })]);
    await draw();
    await usageList();

    expect(
      screen
        .getAllByRole('link')
        .map((link) => link.getAttribute('aria-label') ?? link.textContent),
    ).toEqual(['캐시 이야기']);
  });
});

describe('없어진 대상 (규약 2)', () => {
  it('프로필이 아닌데 title이 null이면 종류 표시와 "삭제된 항목"을 보이고 링크로 만들지 않는다', async () => {
    byFile.set(FILE_A, [
      usageItem('post', { ownerId: '41', title: null }),
      usageItem('project', { ownerId: '5', title: null }),
      usageItem('profile', { ownerId: '1' }),
    ]);
    await draw();

    const items = within(await usageList()).getAllByRole('listitem');

    expect(items[0]!.textContent?.replace(/\s+/g, '')).toBe('글삭제된항목');
    expect(items[1]!.textContent?.replace(/\s+/g, '')).toBe('프로젝트삭제된항목');
    expect(within(items[0]!).queryByRole('link')).toBeNull();
    expect(within(items[1]!).queryByRole('link')).toBeNull();
    expect(within(items[2]!).getByRole('link', { name: '프로필' })).toBeInTheDocument();
  });
});

describe('상태 (규약 4)', () => {
  it('불러오는 중에는 role="status"로 "사용처를 불러오고 있습니다…"를 보이고, 끝나면 사라진다', async () => {
    const gate = deferred();
    byFile.set(FILE_A, [usageItem('project', { ownerId: '5', title: 'jblog' })]);
    http.respondWith(async () => {
      await gate.gate;
      return jsonResponse(200, { items: byFile.get(FILE_A) });
    });
    await draw();

    expect(screen.getByRole('status')).toHaveTextContent(TEXT.loading);
    expect(screen.queryByRole('list', { name: '사용처' })).toBeNull();

    gate.release();
    await usageList();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('사용처가 없으면 "사용하는 곳이 없습니다."를 보이고 목록·오류는 없다', async () => {
    await draw();

    expect(await screen.findByText(TEXT.empty)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('실패하면 role="alert"에 "사용처를 불러오지 못했습니다."와 "다시 시도" 버튼을 보인다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    await draw();

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(TEXT.failed);
    expect(screen.getByRole('button', { name: TEXT.retry })).toBeInTheDocument();
  });

  it('404는 "이미 삭제된 파일입니다."이고 다시 시도 버튼이 없다', async () => {
    http.respondWith(() => errorResponse(404, 'MEDIA_NOT_FOUND'));
    await draw();

    expect(await screen.findByText(TEXT.notFound)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: TEXT.retry })).toBeNull();
    expect(screen.queryByText(TEXT.failed)).toBeNull();
  });

  it('401이면 로그인으로 보내는 중이라 상태·오류·목록·버튼이 아무것도 보이지 않는다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { view } = await draw();

    await waitFor(() =>
      expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true),
    );
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(view.container.textContent).toBe('');
  });
});

describe('다시 조회 (규약 5)', () => {
  it('창을 다시 열 때마다(다시 그릴 때마다) 새로 조회하고 옛 목록이 남지 않는다', async () => {
    byFile.set(FILE_A, [usageItem('project', { ownerId: '5', title: '옛 프로젝트' })]);
    const first = await draw();
    await screen.findByText('옛 프로젝트');
    first.view.unmount();
    expect(usageCalls(FILE_A)).toHaveLength(1);

    byFile.set(FILE_A, [usageItem('project', { ownerId: '6', title: '새 프로젝트' })]);
    await draw();

    expect(await screen.findByText('새 프로젝트')).toBeInTheDocument();
    expect(usageCalls(FILE_A)).toHaveLength(2);
    await waitFor(() => expect(screen.queryByText('옛 프로젝트')).toBeNull());
  });

  it('다시 열었을 때 응답이 오기 전에는 옛 목록이 아니라 불러오는 중을 보인다', async () => {
    byFile.set(FILE_A, [usageItem('post', { ownerId: '1', title: '옛 제목', postId: 1 })]);
    const { view } = await draw();
    await usageList();
    view.unmount();
    // 안 쓰는 캐시는 다음 타이머에서 지워진다.
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
    const slow = deferred();
    http.respondWith(async () => {
      await slow.gate;
      return jsonResponse(200, { items: [] });
    });

    await draw();

    expect(screen.getByRole('status')).toHaveTextContent(TEXT.loading);
    expect(screen.queryByText('옛 제목')).toBeNull();
    slow.release();
    expect(await screen.findByText(TEXT.empty)).toBeInTheDocument();
  });

  it('같은 파일의 목록이 이미 보이는 채로(삭제 안내) 상세 창을 열어도 새로 조회한다', async () => {
    await draw();
    await screen.findByText(TEXT.empty);
    expect(usageCalls(FILE_A)).toHaveLength(1);

    await draw();

    await waitFor(() => expect(usageCalls(FILE_A)).toHaveLength(2));
  });

  it('삭제 안내의 목록이 떠 있어도 새로 연 영역은 응답 전까지 불러오는 중이고, 안내의 목록은 그대로다', async () => {
    byFile.set(FILE_A, [usageItem('post', { ownerId: '1', title: '옛 제목', postId: 1 })]);
    const notice = await draw();
    await usageList();
    const slow = deferred();
    http.respondWith(async () => {
      await slow.gate;
      return jsonResponse(200, { items: [] });
    });

    const detail = await draw();

    const inDetail = within(detail.view.container);
    const inNotice = within(notice.view.container);
    expect(inDetail.getByRole('status')).toHaveTextContent(TEXT.loading);
    expect(inDetail.queryByText('옛 제목')).toBeNull();
    expect(inNotice.getByText('옛 제목')).toBeInTheDocument();
    slow.release();
    expect(await inDetail.findByText(TEXT.empty)).toBeInTheDocument();
  });

  it('다른 파일로 옮기면 그 파일을 조회하고, 앞 파일의 목록이 새 파일 옆에 보이지 않는다', async () => {
    byFile.set(FILE_A, [usageItem('project', { ownerId: '5', title: 'A의 프로젝트' })]);
    byFile.set(FILE_B, [usageItem('experience', { ownerId: '8', title: 'B의 회사' })]);
    const { show } = await draw(FILE_A);
    await screen.findByText('A의 프로젝트');

    await show(FILE_B);

    expect(screen.queryByText('A의 프로젝트')).toBeNull();
    expect(await screen.findByText('B의 회사')).toBeInTheDocument();
    expect(usageCalls(FILE_B)).toHaveLength(1);
  });

  it('앞 파일의 응답이 늦게 와도 지금 파일의 목록을 덮지 않는다', async () => {
    const slowA = deferred();
    byFile.set(FILE_A, [usageItem('project', { ownerId: '5', title: 'A의 프로젝트' })]);
    byFile.set(FILE_B, [usageItem('experience', { ownerId: '8', title: 'B의 회사' })]);
    http.respondWith(async (call) => {
      const id = /\/media\/([^/]+)\/usages/.exec(call.path)![1]!;
      if (id === FILE_A) await slowA.gate;
      return jsonResponse(200, { items: byFile.get(id) });
    });
    const { show } = await draw(FILE_A);
    expect(screen.getByRole('status')).toHaveTextContent(TEXT.loading);

    await show(FILE_B);
    await screen.findByText('B의 회사');
    await act(async () => {
      slowA.release();
      await Promise.resolve();
    });

    expect(screen.getByText('B의 회사')).toBeInTheDocument();
    expect(screen.queryByText('A의 프로젝트')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('앞 파일의 실패 응답이 늦게 와도 지금 파일의 목록 위에 오류를 띄우지 않는다', async () => {
    const slowA = deferred();
    byFile.set(FILE_B, [usageItem('experience', { ownerId: '8', title: 'B의 회사' })]);
    http.respondWith(async (call) => {
      const id = /\/media\/([^/]+)\/usages/.exec(call.path)![1]!;
      if (id === FILE_A) {
        await slowA.gate;
        return errorResponse(500, 'INTERNAL_ERROR');
      }
      return jsonResponse(200, { items: byFile.get(id) });
    });
    const { show } = await draw(FILE_A);

    await show(FILE_B);
    await screen.findByText('B의 회사');
    await act(async () => {
      slowA.release();
      await Promise.resolve();
    });

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('B의 회사')).toBeInTheDocument();
  });
});

describe('다시 시도 (규약 4·6)', () => {
  it('누르면 다시 조회하고, 조회하는 동안 버튼은 aria-disabled로 남아 다시 눌러도 요청이 늘지 않는다', async () => {
    const gate = deferred();
    let attempt = 0;
    http.respondWith(async () => {
      attempt += 1;
      if (attempt === 1) return errorResponse(500, 'INTERNAL_ERROR');
      await gate.gate;
      return jsonResponse(200, {
        items: [usageItem('project', { ownerId: '5', title: 'jblog' })],
      });
    });
    await draw();
    const retry = await screen.findByRole('button', { name: TEXT.retry });

    fireEvent.click(retry);

    await waitFor(() => expect(usageCalls(FILE_A)).toHaveLength(2));
    expect(screen.getByRole('button', { name: TEXT.retry })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: TEXT.retry }));
    expect(usageCalls(FILE_A)).toHaveLength(2);

    gate.release();
    expect(await screen.findByText('jblog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: TEXT.retry })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('다시 시도가 또 실패하면 오류와 버튼이 남고 다시 누를 수 있다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    await draw();

    fireEvent.click(await screen.findByRole('button', { name: TEXT.retry }));

    await waitFor(() => expect(usageCalls(FILE_A)).toHaveLength(2));
    const retry = await screen.findByRole('button', { name: TEXT.retry });
    await waitFor(() => expect(retry).not.toHaveAttribute('aria-disabled', 'true'));
    expect(screen.getByRole('alert')).toHaveTextContent(TEXT.failed);
    fireEvent.click(retry);
    await waitFor(() => expect(usageCalls(FILE_A)).toHaveLength(3));
  });
});

describe('다시 시도의 상태·포커스 회귀 (M4-U8f ③ 보완)', () => {
  it('다시 시도 중에 다른 파일로 옮기면 앞 파일의 실패·다시 시도 상태가 새 파일에 남지 않는다', async () => {
    const gateA = deferred();
    let attemptA = 0;
    byFile.set(FILE_B, [usageItem('experience', { ownerId: '8', title: 'B의 회사' })]);
    http.respondWith(async (call) => {
      const id = /\/media\/([^/]+)\/usages/.exec(call.path)![1]!;
      if (id === FILE_A) {
        attemptA += 1;
        if (attemptA === 1) return errorResponse(500, 'INTERNAL_ERROR');
        await gateA.gate;
        return errorResponse(500, 'INTERNAL_ERROR');
      }
      return jsonResponse(200, { items: byFile.get(id) });
    });
    const { show } = await draw(FILE_A);
    fireEvent.click(await screen.findByRole('button', { name: TEXT.retry }));
    await waitFor(() => expect(usageCalls(FILE_A)).toHaveLength(2));

    await show(FILE_B);

    expect(await screen.findByText('B의 회사')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: TEXT.retry })).toBeNull();
    await act(async () => {
      gateA.release();
      await Promise.resolve();
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('B의 회사')).toBeInTheDocument();
  });

  it('다시 시도 결과가 404여도 버튼에 있던 포커스를 사용처 영역으로 옮긴다(body로 잃지 않는다)', async () => {
    let attempt = 0;
    http.respondWith(() => {
      attempt += 1;
      return attempt === 1
        ? errorResponse(500, 'INTERNAL_ERROR')
        : errorResponse(404, 'MEDIA_NOT_FOUND');
    });
    const { view } = await draw();
    const retry = await screen.findByRole('button', { name: TEXT.retry });
    retry.focus();
    expect(document.activeElement).toBe(retry);

    fireEvent.click(retry);

    expect(await screen.findByText(TEXT.notFound)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: TEXT.retry })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(view.container.firstElementChild));
    expect(document.activeElement).not.toBe(document.body);
  });

  it('다시 시도가 또 실패하고 포커스를 다른 곳으로 옮긴 뒤 재조회가 성공해도 포커스를 빼앗지 않는다', async () => {
    let ok = false;
    http.respondWith(() =>
      ok
        ? jsonResponse(200, { items: [usageItem('project', { ownerId: '5', title: 'jblog' })] })
        : errorResponse(500, 'INTERNAL_ERROR'),
    );
    await draw();
    const retry = await screen.findByRole('button', { name: TEXT.retry });
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(usageCalls(FILE_A)).toHaveLength(2));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: TEXT.retry })).not.toHaveAttribute(
        'aria-disabled',
        'true',
      ),
    );
    const elsewhere = document.createElement('input');
    document.body.append(elsewhere);
    elsewhere.focus();

    ok = true;
    await act(async () => {
      await client.refetchQueries();
    });

    expect(await screen.findByText('jblog')).toBeInTheDocument();
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });
});
