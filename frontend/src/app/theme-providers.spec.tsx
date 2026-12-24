import { render } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

/**
 * M4-T3 ① 선작성: 테마 provider를 영역별로 둔다 (지시서 동작 규약 1).
 * next-themes는 provider를 겹치면 안쪽을 무시하므로 루트 레이아웃의 provider를 없애고 영역별로 둔다.
 *  ① 공개: SiteChrome 안(SiteChrome.theme.spec이 본다)  ② 관리자: app/admin/layout.tsx의 AdminThemeProvider
 *  ③ 개발용 페이지: 관리자와 같은 provider(components E2E가 본다)  ④ 루트 app/error.tsx: PublicThemeProvider publicTheme="SYSTEM"
 * 루트 레이아웃에는 어떤 테마 provider도 없다. provider는 표시용 가짜로 바꿔 어느 것이 어디에 있는지만 본다.
 */

vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ connection: async () => undefined }));
vi.mock('@/lib/env', () => ({
  env: { public: { NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' } },
}));
vi.mock('./fonts', () => ({ fontVariableClassNames: 'font-variables' }));
vi.mock('./globals.css', () => ({}));
vi.mock('@/components/admin/AdminQueryProvider', () => ({
  AdminQueryProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/lib/markdown/CodeCopyButton', () => ({ CodeCopyButton: () => null }));
vi.mock('@/components/layout/ErrorNotice', () => ({
  ErrorNotice: () => <p>오류 안내</p>,
}));
vi.mock('@/components/layout/Container', () => ({
  Container: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

// 옛 이름 ThemeProvider(루트에 있던 것)도 표시용으로 둔다. 남아 있으면 단언이 실패해 이유가 보인다.
vi.mock('@/components/ui/ThemeProvider', () => ({
  ThemeProvider: ({ children }: { children: ReactNode }) => (
    <div data-testid="legacy-theme-provider">{children}</div>
  ),
  PublicThemeProvider: ({
    publicTheme,
    children,
  }: {
    publicTheme: string;
    children: ReactNode;
  }) => (
    <div data-testid="public-theme-provider" data-public-theme={publicTheme}>
      {children}
    </div>
  ),
  AdminThemeProvider: ({ children }: { children: ReactNode }) => (
    <div data-testid="admin-theme-provider">{children}</div>
  ),
}));

const PROVIDER_IDS = ['legacy-theme-provider', 'public-theme-provider', 'admin-theme-provider'];

function parse(markup: string): Document {
  return new DOMParser().parseFromString(markup, 'text/html');
}

describe('루트 레이아웃 (규약 1)', () => {
  it('테마 provider를 두지 않는다(공개·관리자·옛 이름 모두)', async () => {
    const { default: RootLayout } = await import('./layout');

    const doc = parse(
      renderToStaticMarkup(
        <RootLayout>
          <p>자식</p>
        </RootLayout>,
      ),
    );

    for (const id of PROVIDER_IDS) {
      expect(doc.querySelector(`[data-testid="${id}"]`), id).toBeNull();
    }
  });

  it('그래도 자식은 body 안에 그린다', async () => {
    const { default: RootLayout } = await import('./layout');

    const doc = parse(
      renderToStaticMarkup(
        <RootLayout>
          <p>자식</p>
        </RootLayout>,
      ),
    );

    // DOMParser 노드는 jest-dom과 다른 realm이라 toHaveTextContent를 쓸 수 없어 textContent·getAttribute로 비교한다.
    expect(doc.body.textContent).toContain('자식');
    expect(doc.documentElement.getAttribute('lang')).toBe('ko');
  });
});

describe('관리자 레이아웃 /admin/** (규약 1-②)', () => {
  it('AdminThemeProvider가 자식을 감싼다(로그인 포함 /admin/** 전체)', async () => {
    const { default: AdminRootLayout } = await import('./admin/layout');

    const doc = parse(
      renderToStaticMarkup(await AdminRootLayout({ children: <p>관리자 화면</p> })),
    );

    const provider = doc.querySelector('[data-testid="admin-theme-provider"]');
    expect(provider).not.toBeNull();
    expect(provider?.textContent).toContain('관리자 화면');
  });

  it('공개 provider나 옛 provider는 쓰지 않는다', async () => {
    const { default: AdminRootLayout } = await import('./admin/layout');

    const doc = parse(
      renderToStaticMarkup(await AdminRootLayout({ children: <p>관리자 화면</p> })),
    );

    expect(doc.querySelector('[data-testid="public-theme-provider"]')).toBeNull();
    expect(doc.querySelector('[data-testid="legacy-theme-provider"]')).toBeNull();
  });
});

describe('루트 오류 화면 app/error.tsx (규약 1-④)', () => {
  it('PublicThemeProvider publicTheme="SYSTEM"으로 감싼다(관리자 밖 오류 화면은 방문자 기기 설정)', async () => {
    const { default: RootError } = await import('./error');
    const Page = RootError as ComponentType<{ error: Error; reset: () => void }>;

    const { container } = render(<Page error={new Error('boom')} reset={() => undefined} />);

    const provider = container.querySelector('[data-testid="public-theme-provider"]');
    expect(provider).not.toBeNull();
    expect(provider).toHaveAttribute('data-public-theme', 'SYSTEM');
    expect(provider).toHaveTextContent('오류 안내');
  });

  it('관리자·옛 provider는 쓰지 않는다', async () => {
    const { default: RootError } = await import('./error');
    const Page = RootError as ComponentType<{ error: Error; reset: () => void }>;

    const { container } = render(<Page error={new Error('boom')} reset={() => undefined} />);

    expect(container.querySelector('[data-testid="admin-theme-provider"]')).toBeNull();
    expect(container.querySelector('[data-testid="legacy-theme-provider"]')).toBeNull();
  });
});
