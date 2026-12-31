import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderPage, settledPromise } from '../../../../../../test/admin/post-editor-harness';

/**
 * M4-10b ① 선작성: /admin/projects/[id] (지시서 동작 규약 9, 테스트 대상 인터페이스 page.tsx).
 * 편집 화면 본체 ProjectEditor는 모의한다(동작은 ProjectEditor.*.spec).
 */

vi.mock('@/features/admin-projects/components/ProjectEditor', () => ({
  ProjectEditor: ({ projectId }: { projectId: number | 'new' }) => (
    <p data-testid="project-editor-mock">{`ProjectEditor:${typeof projectId}:${String(projectId)}`}</p>
  ),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/projects/[id]',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  notFound: vi.fn(),
  redirect: vi.fn(),
}));

type PageProps = { params: Promise<{ id: string }> };

async function loadPage() {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    default?: (props: PageProps) => unknown;
  };
  if (!loaded.default) throw new Error('페이지(default export)가 없다');
  return loaded.default;
}

describe('/admin/projects/[id]', () => {
  it('경로 id를 숫자로 바꿔 ProjectEditor에 넘긴다', async () => {
    const Page = await loadPage();

    await renderPage(Page, { params: settledPromise({ id: '12' }) });

    expect(await screen.findByTestId('project-editor-mock')).toHaveTextContent(
      'ProjectEditor:number:12',
    );
  });

  it.each(['abc', '0', '-1', '1.5', '12abc'])(
    '양의 정수가 아닌 id(%s)면 편집 화면 없이 "프로젝트를 찾을 수 없습니다."를 보인다',
    async (id) => {
      const Page = await loadPage();

      await renderPage(Page, { params: settledPromise({ id }) });

      expect(await screen.findByText('프로젝트를 찾을 수 없습니다.')).toBeInTheDocument();
      expect(screen.queryByTestId('project-editor-mock')).toBeNull();
    },
  );
});
