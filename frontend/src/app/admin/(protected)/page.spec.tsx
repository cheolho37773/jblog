import { describe, expect, it, vi } from 'vitest';

/**
 * M3-11 ① 선작성: /admin 은 /admin/posts 로 서버 리다이렉트한다(지시서 동작 규약 1, M3 결정 5 "관리자 첫 화면 = 글 목록").
 * M3-10의 관리자 홈(제목 "관리자"·보안 설정 링크)은 규약 1에 따라 없어진다.
 * redirect는 Next처럼 던지게 모의하고, 어디로 보냈는지만 본다.
 */

const navigation = vi.hoisted(() => {
  const redirectSignal = new Error('NEXT_REDIRECT(mock)');
  return {
    redirectSignal,
    redirect: vi.fn<(path: string) => never>(() => {
      throw redirectSignal;
    }),
    permanentRedirect: vi.fn<(path: string) => never>(() => {
      throw redirectSignal;
    }),
  };
});

vi.mock('next/navigation', () => ({
  redirect: navigation.redirect,
  permanentRedirect: navigation.permanentRedirect,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin',
  useSearchParams: () => new URLSearchParams(),
}));

async function loadAdminRoot(): Promise<() => unknown> {
  const path = './page';
  const loaded = (await import(/* @vite-ignore */ path)) as { default?: () => unknown };
  if (!loaded.default) throw new Error('/admin 페이지(default export)가 없다');
  return loaded.default;
}

describe('/admin', () => {
  it('redirect("/admin/posts")로 글 목록에 보낸다(임시 리다이렉트)', async () => {
    const AdminRoot = await loadAdminRoot();

    await expect(Promise.resolve().then(() => AdminRoot())).rejects.toBe(navigation.redirectSignal);

    expect(navigation.redirect).toHaveBeenCalledTimes(1);
    expect(navigation.redirect.mock.calls[0]?.[0]).toBe('/admin/posts');
    expect(navigation.permanentRedirect).not.toHaveBeenCalled();
  });
});
