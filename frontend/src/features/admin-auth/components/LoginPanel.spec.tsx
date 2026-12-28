import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SilentRefreshOutcome } from '../lib/silent-refresh';
import { LoginPanel } from './LoginPanel';

/**
 * M4-U2 ① 선작성: 로그인 화면의 좌우 두 면 구조와 상태별 자리 (지시서 "테스트 대상 인터페이스"·배치 규약 3·4·5·8·9).
 * 인증 동작(refresh 1회, next 검증, 오류 문구, 409 대기)은 app/admin/login/page.spec.tsx가 맡으므로 되풀이하지 않는다.
 * 실제 배치(좌우 폭·높이·넘침)는 jsdom이 계산하지 못해 e2e/admin-login-layout.spec.ts가 본다.
 */

const silentRefresh = vi.hoisted(() => ({ trySilentRefresh: vi.fn() }));
vi.mock('../lib/silent-refresh', () => silentRefresh);

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const CHECKING_TEXT = '로그인 상태를 확인하고 있습니다…';
const REDIRECTING_TEXT = '로그인되어 있습니다. 이동하고 있습니다…';
const GITHUB_LINK_NAME = 'GitHub로 로그인';
const TAGLINE_WITHOUT_SPACES = '개발자Jason의기술블로그';
const DECORATION_NAME_ATTRIBUTES = ['aria-label', 'aria-labelledby', 'role', 'title'];

const withoutSpaces = (text: string | null) => (text ?? '').replace(/\s+/g, '');

function settleWith(outcome: SilentRefreshOutcome | 'pending') {
  silentRefresh.trySilentRefresh.mockImplementation(() =>
    outcome === 'pending' ? new Promise<never>(() => undefined) : Promise.resolve(outcome),
  );
}

const brand = () => screen.getByTestId('login-brand');
const form = () => screen.getByTestId('login-form');

function expectNoAccessibleName(element: Element) {
  expect(element.getAttribute('aria-hidden')).toBe('true');
  for (const attribute of DECORATION_NAME_ATTRIBUTES) {
    expect(element.hasAttribute(attribute), `${attribute} 없음`).toBe(false);
  }
  expect(element.querySelector('title')).toBeNull();
}

beforeEach(() => {
  silentRefresh.trySilentRefresh.mockReset();
  router.replace.mockReset();
});

describe('LoginPanel: 두 면의 구조', () => {
  beforeEach(() => settleWith('signed-out'));

  it('가장 바깥은 main#main 하나이고 왼쪽 면과 로그인 칸이 모두 그 안에 있다', async () => {
    const { container } = render(<LoginPanel errorCode={null} nextParam={null} />);
    await screen.findByRole('link', { name: GITHUB_LINK_NAME });

    const main = container.firstElementChild;
    expect(main?.tagName).toBe('MAIN');
    expect(main?.id).toBe('main');
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(main).toContainElement(brand());
    expect(main).toContainElement(form());
  });

  it('왼쪽 면이 오른쪽 로그인 칸보다 앞에 있다(작은 화면에서 위에 놓이는 순서)', async () => {
    render(<LoginPanel errorCode={null} nextParam={null} />);
    await screen.findByRole('link', { name: GITHUB_LINK_NAME });

    const order = brand().compareDocumentPosition(form());
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('h1은 하나이고 오른쪽 면에 있으며 왼쪽 면에는 제목 요소가 없다', async () => {
    render(<LoginPanel errorCode={null} nextParam={null} />);
    await screen.findByRole('link', { name: GITHUB_LINK_NAME });

    const headings = screen.getAllByRole('heading');
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('관리자 로그인');
    expect(headings[0]?.tagName).toBe('H1');
    expect(form()).toContainElement(headings[0] ?? null);
    expect(brand().querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]')).toBeNull();
  });

  it('GitHub 로그인 링크는 오른쪽 면 안에 있다', async () => {
    render(<LoginPanel errorCode={null} nextParam={null} />);

    const link = await screen.findByRole('link', { name: GITHUB_LINK_NAME });
    expect(link).toHaveAttribute('href', '/api/auth/github');
    expect(form()).toContainElement(link);
    expect(brand()).not.toContainElement(link);
  });
});

describe('LoginPanel: 왼쪽 면(브랜드)', () => {
  beforeEach(() => settleWith('signed-out'));

  it('로고 마크와 글자 "jblog", 한 문장으로 읽히는 "개발자 Jason의 기술 블로그"가 있다', async () => {
    render(<LoginPanel errorCode={null} nextParam={null} />);
    await screen.findByRole('link', { name: GITHUB_LINK_NAME });

    expect(brand().querySelector('[data-testid="logo-mark"]')).not.toBeNull();
    expect(screen.getByText('jblog')).toBeInTheDocument();
    expect(brand()).toContainElement(screen.getByText('jblog'));
    expect(withoutSpaces(brand().textContent)).toContain(TAGLINE_WITHOUT_SPACES);
  });

  it('로고 글자 "jblog"가 문구보다 앞에 있다(로고는 위, 문구는 아래)', async () => {
    render(<LoginPanel errorCode={null} nextParam={null} />);
    await screen.findByRole('link', { name: GITHUB_LINK_NAME });

    const text = withoutSpaces(brand().textContent);
    expect(text.indexOf('jblog')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('jblog')).toBeLessThan(text.indexOf(TAGLINE_WITHOUT_SPACES));
  });

  it('왼쪽 면은 테마와 관계없이 같은 모양이 되도록 data-theme="dark"로 고정한다', async () => {
    render(<LoginPanel errorCode={null} nextParam={null} />);
    await screen.findByRole('link', { name: GITHUB_LINK_NAME });

    const logo = brand().querySelector('[data-testid="logo-mark"]');
    expect(logo?.closest('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
    expect(brand().closest('[data-theme="dark"]')).not.toBeNull();
    expect(form().closest('[data-theme="dark"]')).toBeNull();
  });

  it('배경 장식 j는 왼쪽 면의 svg이고 aria-hidden이며 접근 가능한 이름이 없다', async () => {
    render(<LoginPanel errorCode={null} nextParam={null} />);
    await screen.findByRole('link', { name: GITHUB_LINK_NAME });

    const decoration = screen.getByTestId('login-brand-mark');
    expect(decoration.tagName.toLowerCase()).toBe('svg');
    expect(brand()).toContainElement(decoration);
    expectNoAccessibleName(decoration);
  });

  it('로고 마크 svg도 접근 가능한 이름이 없다', async () => {
    render(<LoginPanel errorCode={null} nextParam={null} />);
    await screen.findByRole('link', { name: GITHUB_LINK_NAME });

    expectNoAccessibleName(screen.getByTestId('logo-mark'));
  });

  it('왼쪽 면에는 링크·버튼 같은 조작 요소가 없다', async () => {
    render(<LoginPanel errorCode={null} nextParam={null} />);
    await screen.findByRole('link', { name: GITHUB_LINK_NAME });

    expect(brand().querySelector('a, button, input')).toBeNull();
  });
});

describe('LoginPanel: 오류 상자', () => {
  beforeEach(() => settleWith('signed-out'));

  it('오류가 있으면 오른쪽 면에 role="alert" 상자가 오류 토큰 색·둥근 모서리로 나온다', async () => {
    render(<LoginPanel errorCode="not_allowed" nextParam={null} />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('허용되지 않은 계정입니다.');
    expect(form()).toContainElement(alert);
    expect(alert).toHaveClass('bg-status-danger-bg', 'text-status-danger-text');
    expect(alert).toHaveClass('rounded-admin-control');
  });

  it('오류 상자가 로그인 버튼보다 앞에 있다', async () => {
    render(<LoginPanel errorCode="failed" nextParam={null} />);

    const alert = await screen.findByRole('alert');
    const link = await screen.findByRole('link', { name: GITHUB_LINK_NAME });
    expect(alert.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('오류가 없으면 alert 상자가 없다', async () => {
    render(<LoginPanel errorCode={null} nextParam={null} />);
    await screen.findByRole('link', { name: GITHUB_LINK_NAME });

    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('LoginPanel: 확인 중·이동 중 자리', () => {
  it('확인 중에는 오른쪽 면의 aria-live="polite" 영역에 안내 글자가 있고 버튼은 없다', async () => {
    settleWith('pending');
    render(<LoginPanel errorCode={null} nextParam={null} />);

    const text = await screen.findByText(CHECKING_TEXT);
    expect(text.closest('[aria-live="polite"]')).not.toBeNull();
    expect(form()).toContainElement(text);
    expect(screen.queryByRole('link', { name: GITHUB_LINK_NAME })).toBeNull();
  });

  it('이동 중에는 같은 aria-live 영역에 이동 안내가 나오고 버튼은 없다', async () => {
    settleWith('refreshed');
    render(<LoginPanel errorCode={null} nextParam={null} />);

    const text = await screen.findByText(REDIRECTING_TEXT);
    expect(text.closest('[aria-live="polite"]')).not.toBeNull();
    expect(screen.queryByRole('link', { name: GITHUB_LINK_NAME })).toBeNull();
  });

  it('상태가 확인 중에서 로그인 버튼으로 바뀌어도 aria-live 영역은 같은 DOM 노드로 남는다', async () => {
    let finish: (outcome: SilentRefreshOutcome) => void = () => undefined;
    silentRefresh.trySilentRefresh.mockImplementation(
      () => new Promise<SilentRefreshOutcome>((resolve) => (finish = resolve)),
    );
    const { container } = render(<LoginPanel errorCode={null} nextParam={null} />);
    const liveBefore = (await screen.findByText(CHECKING_TEXT)).closest('[aria-live="polite"]');

    finish('signed-out');
    await screen.findByRole('link', { name: GITHUB_LINK_NAME });

    const liveAfter = container.querySelector('[aria-live="polite"]');
    expect(liveAfter).toBe(liveBefore);
    expect(liveAfter).toBeInTheDocument();
    expect(liveAfter?.textContent).toBe('');
  });

  it('오류 상태에서도 aria-live 영역이 DOM에 남는다', async () => {
    settleWith('signed-out');
    const { container } = render(<LoginPanel errorCode="not_allowed" nextParam={null} />);
    await screen.findByRole('link', { name: GITHUB_LINK_NAME });

    await waitFor(() => expect(container.querySelector('[aria-live="polite"]')).not.toBeNull());
  });
});
