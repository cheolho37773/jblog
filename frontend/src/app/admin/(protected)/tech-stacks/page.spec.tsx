import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M4-09c ① 선작성: 이전 주소 /admin/tech-stacks (지시서 동작 규약 7). 새 주소 /admin/tech-stacks/about으로 보낸다.
 * 서버 컴포넌트의 redirect()는 예외를 던져 렌더를 끊는다. 모의도 같은 방식으로 던져 "이동 뒤 아무것도 그리지 않음"을 확인한다.
 */

const redirectTo = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  redirect: (target: string) => {
    redirectTo(target);
    throw new Error('NEXT_REDIRECT');
  },
}));

type PageComponent = () => unknown;

async function loadPage(): Promise<PageComponent> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: PageComponent };
  if (!loaded.default) throw new Error('이전 주소 페이지(default export)가 없다');
  return loaded.default;
}

beforeEach(() => {
  vi.resetModules();
  redirectTo.mockReset();
});

describe('이전 주소 /admin/tech-stacks', () => {
  it('/admin/tech-stacks/about으로 redirect한다', async () => {
    const Page = await loadPage();

    expect(() => Page()).toThrow('NEXT_REDIRECT');

    expect(redirectTo).toHaveBeenCalledTimes(1);
    expect(redirectTo).toHaveBeenCalledWith('/admin/tech-stacks/about');
  });
});
