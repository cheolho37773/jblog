import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderPage, settledPromise } from '../../../../../../test/admin/post-editor-harness';

/**
 * M3-11 ① 선작성: /admin/posts/new (지시서 동작 규약 1, 테스트 대상 인터페이스 "화면").
 * 새 글 페이지는 에디터 본체 PostEditor를 postId="new"로 그린다. 에디터는 모의한다(본체 동작은 PostEditor.*.spec).
 */

vi.mock('@/features/admin-posts/components/PostEditor', () => ({
  PostEditor: ({ postId }: { postId: number | 'new' }) => (
    <p data-testid="post-editor-mock">{`PostEditor:${typeof postId}:${String(postId)}`}</p>
  ),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/posts/new',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));

type PageProps = { params?: Promise<Record<string, string>> };

async function loadPage() {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    default?: (props: PageProps) => unknown;
  };
  if (!loaded.default) throw new Error('새 글 페이지(default export)가 없다');
  return loaded.default;
}

describe('/admin/posts/new', () => {
  it('PostEditor를 postId="new"로 그린다', async () => {
    const Page = await loadPage();

    await renderPage(Page, { params: settledPromise({}) });

    expect(await screen.findByTestId('post-editor-mock')).toHaveTextContent(
      'PostEditor:string:new',
    );
  });
});
