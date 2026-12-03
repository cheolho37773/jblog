import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installHttpMock,
  jsonResponse,
  type RecordedCall,
} from '../../../../../../test/admin/browser-mocks';
import {
  ADMIN_CATEGORIES,
  adminPost,
  postDraft,
  previewNodeOf,
  PUBLIC_CATEGORIES,
  publishedPost,
  renderPage,
  settledPromise,
  type PreviewResult,
} from '../../../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../../../test/admin/render-admin';

/**
 * M3-11 ① 선작성: /admin/preview/[id] (지시서 동작 규약 13).
 * - adminApi로 GET /api/admin/posts/{id} → 작업본이 있으면 작업본, 없으면 공개본 내용을 renderPreview로 렌더한다.
 * - 공개 상세와 같은 순서(제목·카테고리·커버·본문·태그), 상단에 "미리보기 · 작업본"(또는 "· 공개본").
 * - 복사 방지(ProtectedShell, .content-protected)·조회수 기록은 쓰지 않는다. 없는 글(404)은 안내 문구.
 * renderPreview(서버 액션)는 모듈째 모의한다. 결과 노드는 `렌더 결과: <본문>` 문단이다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/preview/12',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ id: '12' }),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock('next/font/google', async () =>
  (await import('../../../../../../test/admin/post-editor-harness')).nextFontGoogleMock(),
);

const preview = vi.hoisted(() => ({
  renderPreview: vi.fn<(markdown: string) => Promise<PreviewResult>>(),
}));
vi.mock('@/features/admin-posts/actions/render-preview', () => ({
  renderPreview: (markdown: string) => preview.renderPreview(markdown),
  MAX_PREVIEW_CHARS: 200_000,
}));

type PageProps = { params: Promise<{ id: string }> };

async function loadPage() {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    default?: (props: PageProps) => unknown;
  };
  if (!loaded.default) throw new Error('미리보기 페이지(default export)가 없다');
  return loaded.default;
}

const POST_ID = 12;
const DETAIL_PATH = `/api/admin/posts/${POST_ID}`;

function respond(detail: { post: unknown; draft: unknown } | 'missing') {
  http.respondWith((call: RecordedCall) => {
    const path = call.path.split('?')[0];
    if (path === '/api/admin/categories') return jsonResponse(200, ADMIN_CATEGORIES);
    if (path === '/api/categories') return jsonResponse(200, PUBLIC_CATEGORIES);
    if (call.method === 'GET' && path === DETAIL_PATH) {
      return detail === 'missing'
        ? errorResponse(404, 'POST_NOT_FOUND')
        : jsonResponse(200, detail);
    }
    return errorResponse(500, 'UNPLANNED');
  });
}

async function renderPreviewPage() {
  const [Page, wrap] = await Promise.all([loadPage(), createQueryWrapper()]);
  return renderPage(Page, { params: settledPromise({ id: String(POST_ID) }) }, wrap);
}

const follows = (first: Element, second: Element) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  http.reset();
  preview.renderPreview.mockReset();
  preview.renderPreview.mockImplementation(async (markdown) => ({
    ok: true,
    node: previewNodeOf(markdown),
  }));
});

describe('/admin/preview/[id]', () => {
  it('작업본이 있으면 작업본 내용을 렌더하고 "미리보기 · 작업본"을 보인다', async () => {
    const draft = postDraft({ title: '작업본 미리보기', contentMd: '작업본 본문 마크다운' });
    respond({ post: publishedPost(), draft });
    const { container } = await renderPreviewPage();

    expect(await screen.findByText(/미리보기\s*·\s*작업본/)).toBeInTheDocument();
    await waitFor(() => expect(preview.renderPreview).toHaveBeenCalledWith('작업본 본문 마크다운'));
    const body = await screen.findByText('렌더 결과: 작업본 본문 마크다운');
    expect(body.closest('.prose-jblog')).not.toBeNull();
    expect(screen.getByRole('heading', { name: '작업본 미리보기' })).toBeInTheDocument();
    expect(screen.getByText('프론트엔드')).toBeInTheDocument();
    expect(screen.getByText(/작업본태그/)).toBeInTheDocument();
    expect(container.querySelector('.content-protected')).toBeNull();
  });

  it('작업본이 없으면 공개본 내용을 렌더하고 "미리보기 · 공개본"을 보인다', async () => {
    respond({ post: publishedPost({ contentMd: '공개본 본문 마크다운' }), draft: null });
    await renderPreviewPage();

    expect(await screen.findByText(/미리보기\s*·\s*공개본/)).toBeInTheDocument();
    await waitFor(() => expect(preview.renderPreview).toHaveBeenCalledWith('공개본 본문 마크다운'));
    expect(await screen.findByText('렌더 결과: 공개본 본문 마크다운')).toBeInTheDocument();
  });

  it('초안(작업본 없음)도 같은 방식으로 본문을 렌더한다', async () => {
    respond({ post: adminPost({ contentMd: '초안 본문' }), draft: null });
    await renderPreviewPage();

    expect(await screen.findByText('렌더 결과: 초안 본문')).toBeInTheDocument();
  });

  it('공개 상세와 같은 순서: 제목 → 카테고리 → 커버 → 본문 → 태그', async () => {
    respond({
      post: publishedPost({
        title: '순서 확인 글',
        categoryId: 1,
        coverImageUrl: '/uploads/order-cover.webp',
        contentMd: '순서 본문',
        tags: [{ name: '순서태그', slug: 'order-tag' }],
      }),
      draft: null,
    });
    const { container } = await renderPreviewPage();

    const body = await screen.findByText('렌더 결과: 순서 본문');
    const title = screen.getByRole('heading', { name: '순서 확인 글' });
    const category = screen.getByText('백엔드');
    const cover = container.querySelector('img[src*="order-cover.webp"]');
    const tag = screen.getByText(/순서태그/);
    expect(cover, '커버 이미지').not.toBeNull();
    expect(follows(title, category)).toBe(true);
    expect(follows(category, cover!)).toBe(true);
    expect(follows(cover!, body)).toBe(true);
    expect(follows(body, tag)).toBe(true);
  });

  it('GET을 adminApi로(쿠키 포함) 부르고 조회수 기록은 보내지 않는다', async () => {
    respond({ post: publishedPost(), draft: null });
    await renderPreviewPage();
    await screen.findByText(/미리보기\s*·\s*공개본/);

    const [load] = http.calls.filter((call) => call.path.split('?')[0] === DETAIL_PATH);
    expect(load?.credentials).toBe('include');
    expect(http.calls.filter((call) => call.path.includes('/views'))).toEqual([]);
    expect(http.calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it('없는 글(404)은 안내 문구를 보이고 렌더하지 않는다', async () => {
    respond('missing');
    await renderPreviewPage();

    expect(await screen.findByText(/찾을 수 없|없는 글|없습니다/)).toBeInTheDocument();
    expect(preview.renderPreview).not.toHaveBeenCalled();
  });

  it('페이지에 h1이 있다', async () => {
    respond({ post: publishedPost(), draft: null });
    await renderPreviewPage();

    await screen.findByText(/미리보기\s*·\s*공개본/);
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });
});

describe('/admin/preview/[id] 렌더 실패 (M3-11 ④ 독립 검증)', () => {
  // 미리보기 페이지도 에디터와 같은 서버 액션을 쓴다. 액션이 렌더를 거부하거나(쿠키 만료) 호출 자체가 실패해도
  // 본문 자리에 원문·결과를 그리지 않고 상태 문구로 알린다.
  const statusTexts = () =>
    screen
      .queryAllByRole('status')
      .map((element) => element.textContent?.trim() ?? '')
      .filter((text) => text !== '');

  it.each([
    ['unauthorized', async () => ({ ok: false as const, reason: 'unauthorized' as const })],
    [
      '호출 실패',
      async (): Promise<PreviewResult> => {
        throw new TypeError('Failed to fetch');
      },
    ],
  ])('%s → 본문을 그리지 않고 role="status" 문구를 보인다', async (_label, reply) => {
    preview.renderPreview.mockImplementation(reply);
    respond({ post: publishedPost({ contentMd: '그리면 안 되는 본문' }), draft: null });
    const { container } = await renderPreviewPage();

    await screen.findByText(/미리보기\s*·\s*공개본/);
    await waitFor(() => expect(statusTexts()).not.toEqual([]));
    expect(container.querySelector('.prose-jblog')).toBeNull();
    expect(screen.queryByText(/그리면 안 되는 본문/)).toBeNull();
  });
});
