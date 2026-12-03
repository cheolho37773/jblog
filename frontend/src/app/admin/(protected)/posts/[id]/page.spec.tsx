import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderPage, settledPromise } from '../../../../../../test/admin/post-editor-harness';

/**
 * M3-11 ① 선작성: /admin/posts/[id] (지시서 동작 규약 1, 테스트 대상 인터페이스 "화면").
 * 편집 페이지는 경로의 id를 숫자로 바꿔 PostEditor에 넘긴다. 에디터는 모의한다(본체 동작은 PostEditor.*.spec).
 * params는 page props(Promise)와 useParams 둘 다로 준다(구현이 어느 쪽을 써도 같게).
 */

vi.mock('@/features/admin-posts/components/PostEditor', () => ({
  PostEditor: ({ postId }: { postId: number | 'new' }) => (
    <p data-testid="post-editor-mock">{`PostEditor:${typeof postId}:${String(postId)}`}</p>
  ),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/posts/12',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ id: '12' }),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));

type PageProps = { params: Promise<{ id: string }> };

async function loadPage() {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    default?: (props: PageProps) => unknown;
  };
  if (!loaded.default) throw new Error('편집 페이지(default export)가 없다');
  return loaded.default;
}

describe('/admin/posts/[id]', () => {
  it('경로 id를 숫자로 바꿔 PostEditor에 넘긴다', async () => {
    const Page = await loadPage();

    await renderPage(Page, { params: settledPromise({ id: '12' }) });

    expect(await screen.findByTestId('post-editor-mock')).toHaveTextContent('PostEditor:number:12');
  });
});
