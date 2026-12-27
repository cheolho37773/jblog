import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M4-09c ① 선작성: 관리자 메뉴 AdminNav (지시서 동작 규약 1~4·6).
 * - 구성: nav "관리자 메뉴" 안에 그룹 5개·링크 10개. 하위 목록은 그룹 이름을 접근성 이름으로 가진 list다.
 * - 768 이상 동작: 상위 메뉴 button(aria-expanded·aria-controls), 마우스·Enter·Space로 접고 펼침, 여러 그룹 함께 펼침,
 *   처음엔 지금 그룹만 펼침(첫 렌더부터), 다른 그룹으로 옮기면 그 그룹을 펼치고 나머지는 그대로, 접힌 현재 그룹은 bg-primary-soft.
 * jsdom은 Tailwind·미디어 쿼리를 모른다. "보이지 않음"·Tab 이동·폭별 모양은 E2E(admin-menu-groups.spec.ts)에서 본다.
 * 그래서 링크는 { hidden: true }로 찾아 구현이 접힘을 hidden으로 하든 CSS로 하든 구조 검사가 같게 한다.
 * 새 파일이라 동적으로 불러온다(없는 동안 다른 테스트의 컴파일을 깨지 않는다).
 */

const nav = vi.hoisted(() => ({ pathname: '/admin/posts' }));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

type NavComponent = ComponentType<{ className?: string }>;

async function loadNav(): Promise<NavComponent> {
  const path = './AdminNav';
  const loaded = (await import(/* @vite-ignore */ path)) as { AdminNav?: NavComponent };
  if (!loaded.AdminNav) throw new Error('AdminNav(named export)가 없다');
  return loaded.AdminNav;
}

const GROUPS = ['블로그', '프로젝트', 'About', '공통', '설정'];
const LINKS_BY_GROUP: Record<string, { name: string; href: string }[]> = {
  블로그: [
    { name: '글', href: '/admin/posts' },
    { name: '카테고리', href: '/admin/categories' },
  ],
  프로젝트: [
    { name: '프로젝트', href: '/admin/projects' },
    { name: '기술스택', href: '/admin/tech-stacks/project' },
  ],
  About: [
    { name: '프로필', href: '/admin/profile' },
    { name: '경력', href: '/admin/experiences' },
    { name: '기술스택', href: '/admin/tech-stacks/about' },
  ],
  공통: [{ name: '미디어', href: '/admin/media' }],
  설정: [
    { name: '메뉴 설정', href: '/admin/settings/menus' },
    { name: '보안 설정', href: '/admin/settings/security' },
  ],
};

async function renderNav(pathname: string) {
  nav.pathname = pathname;
  const AdminNav = await loadNav();
  const view = render(<AdminNav />);
  return {
    ...view,
    // 경로만 바꿔 다시 그린다(같은 컴포넌트 인스턴스라 상태가 이어진다 = 화면을 옮긴 것과 같다).
    moveTo(next: string) {
      nav.pathname = next;
      view.rerender(<AdminNav />);
    },
  };
}

const groupButton = (name: string) => screen.getByRole('button', { name, hidden: true });
const groupList = (name: string) => screen.getByRole('list', { name, hidden: true });
const expanded = (name: string) => groupButton(name).getAttribute('aria-expanded');
const expandedStates = () => GROUPS.map((group) => expanded(group));

beforeEach(() => {
  nav.pathname = '/admin/posts';
});

describe('구성 (규약 1)', () => {
  it('nav "관리자 메뉴" 안에 링크 10개가 지시서 순서로 한 벌만 있다', async () => {
    await renderNav('/admin/posts');

    const menu = screen.getByRole('navigation', { name: '관리자 메뉴' });
    const links = within(menu).getAllByRole('link', { hidden: true });
    expect(links.map((link) => link.textContent?.trim())).toEqual([
      '글',
      '카테고리',
      '프로젝트',
      '기술스택',
      '프로필',
      '경력',
      '기술스택',
      '미디어',
      '메뉴 설정',
      '보안 설정',
    ]);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      GROUPS.flatMap((group) => LINKS_BY_GROUP[group]!.map((link) => link.href)),
    );
  });

  it.each(GROUPS)(
    '그룹 "%s"의 하위 목록은 그룹 이름을 이름으로 가진 list이고 링크를 순서대로 담는다',
    async (group) => {
      await renderNav('/admin/posts');

      const links = within(groupList(group)).getAllByRole('link', { hidden: true });
      expect(links.map((link) => link.textContent?.trim())).toEqual(
        LINKS_BY_GROUP[group]!.map((link) => link.name),
      );
    },
  );

  it('이름이 같은 "기술스택" 링크 두 개는 그룹 목록으로 구분한다(프로젝트 → project, About → about)', async () => {
    await renderNav('/admin/posts');

    expect(
      within(groupList('프로젝트')).getByRole('link', { name: '기술스택', hidden: true }),
    ).toHaveAttribute('href', '/admin/tech-stacks/project');
    expect(
      within(groupList('About')).getByRole('link', { name: '기술스택', hidden: true }),
    ).toHaveAttribute('href', '/admin/tech-stacks/about');
  });

  it('className을 nav에 적용한다(AdminShell이 격자 위치를 정하는 데 쓴다)', async () => {
    const AdminNav = await loadNav();
    nav.pathname = '/admin/posts';
    render(<AdminNav className="grid-place-test" />);

    expect(screen.getByRole('navigation', { name: '관리자 메뉴' })).toHaveClass('grid-place-test');
  });
});

describe('상위 메뉴 button (규약 2)', () => {
  it('그룹 이름을 이름으로, 하위 목록을 aria-controls로 가리키는 button이 그룹 5개다', async () => {
    await renderNav('/admin/posts');

    const buttons = screen.getAllByRole('button', { hidden: true });
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(GROUPS);
    for (const group of GROUPS) {
      const controls = groupButton(group).getAttribute('aria-controls');
      expect(controls, `${group} aria-controls`).toBeTruthy();
      expect(document.getElementById(controls!), `${group} 대상`).toBe(groupList(group));
    }
  });

  it('누르면 접고 다시 누르면 펼친다(마우스)', async () => {
    await renderNav('/admin/posts');
    expect(expanded('블로그')).toBe('true');

    await userEvent.click(groupButton('블로그'));
    expect(expanded('블로그')).toBe('false');

    await userEvent.click(groupButton('블로그'));
    expect(expanded('블로그')).toBe('true');
  });

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])('키보드 %s로도 접고 펼친다', async (_name, key) => {
    await renderNav('/admin/posts');
    groupButton('공통').focus();

    await userEvent.keyboard(key);
    expect(expanded('공통')).toBe('true');

    await userEvent.keyboard(key);
    expect(expanded('공통')).toBe('false');
  });

  it('여러 그룹을 함께 펼칠 수 있다(다른 그룹을 펼쳐도 앞서 펼친 그룹이 접히지 않는다)', async () => {
    await renderNav('/admin/posts');

    await userEvent.click(groupButton('About'));
    await userEvent.click(groupButton('설정'));

    expect(expandedStates()).toEqual(['true', 'false', 'true', 'false', 'true']);
  });

  it('button은 type="button"이다(링크처럼 이동하지 않는다)', async () => {
    await renderNav('/admin/posts');

    for (const group of GROUPS) expect(groupButton(group)).toHaveAttribute('type', 'button');
  });
});

describe('처음 펼침 (규약 3)', () => {
  it.each([
    ['/admin/posts', ['true', 'false', 'false', 'false', 'false']],
    ['/admin/posts/12', ['true', 'false', 'false', 'false', 'false']],
    ['/admin/projects', ['false', 'true', 'false', 'false', 'false']],
    ['/admin/tech-stacks/project', ['false', 'true', 'false', 'false', 'false']],
    ['/admin/tech-stacks/about', ['false', 'false', 'true', 'false', 'false']],
    ['/admin/experiences', ['false', 'false', 'true', 'false', 'false']],
    ['/admin/media', ['false', 'false', 'false', 'true', 'false']],
    ['/admin/settings/security', ['false', 'false', 'false', 'false', 'true']],
  ])('%s 를 열면 지금 화면의 그룹만 펼쳐져 있다', async (pathname, expectedStates) => {
    await renderNav(pathname);

    expect(expandedStates()).toEqual(expectedStates);
  });

  it('첫 렌더(서버에서 그린 HTML)부터 지금 그룹이 펼쳐져 있다 — 효과로 나중에 펼치지 않는다', async () => {
    nav.pathname = '/admin/experiences';
    const AdminNav = await loadNav();

    const html = renderToString(<AdminNav />);

    const container = document.createElement('div');
    container.innerHTML = html;
    const states = [...container.querySelectorAll('button[aria-expanded]')].map((button) => [
      button.textContent?.trim(),
      button.getAttribute('aria-expanded'),
    ]);
    expect(states).toEqual([
      ['블로그', 'false'],
      ['프로젝트', 'false'],
      ['About', 'true'],
      ['공통', 'false'],
      ['설정', 'false'],
    ]);
  });

  it('펼침 상태를 저장하지 않는다: 직접 펼친 그룹도 다시 열면 지금 그룹만 펼쳐져 있다', async () => {
    const first = await renderNav('/admin/posts');
    await userEvent.click(groupButton('설정'));
    expect(expanded('설정')).toBe('true');
    first.unmount();

    await renderNav('/admin/posts');

    expect(expandedStates()).toEqual(['true', 'false', 'false', 'false', 'false']);
  });
});

describe('화면을 옮길 때 (규약 3·4)', () => {
  it('다른 그룹의 화면으로 옮기면 그 그룹을 펼치고, 이미 펼쳐 둔 그룹은 그대로다', async () => {
    const view = await renderNav('/admin/posts');
    await userEvent.click(groupButton('설정'));

    view.moveTo('/admin/profile');

    expect(expandedStates()).toEqual(['true', 'false', 'true', 'false', 'true']);
  });

  it('직접 접어 둔 그룹은 다른 그룹으로 옮겨도 다시 펼치지 않는다', async () => {
    const view = await renderNav('/admin/posts');
    await userEvent.click(groupButton('블로그'));
    expect(expanded('블로그')).toBe('false');

    view.moveTo('/admin/media');

    expect(expandedStates()).toEqual(['false', 'false', 'false', 'true', 'false']);
  });

  it('같은 그룹 안에서 다른 화면으로 옮기면 접어 둔 현재 그룹을 다시 펼친다', async () => {
    const view = await renderNav('/admin/posts');
    await userEvent.click(groupButton('블로그'));
    expect(expanded('블로그')).toBe('false');

    view.moveTo('/admin/categories');

    expect(expanded('블로그')).toBe('true');
  });

  it('같은 화면 안(하위 경로)에서도 경로가 바뀌면 접어 둔 현재 그룹을 다시 펼친다', async () => {
    const view = await renderNav('/admin/posts');
    await userEvent.click(groupButton('블로그'));

    view.moveTo('/admin/posts/12');

    expect(expanded('블로그')).toBe('true');
  });

  it('경로가 그대로면 직접 접은 그룹은 접힌 채로다(다시 그려도 펼치지 않는다)', async () => {
    const view = await renderNav('/admin/posts');
    await userEvent.click(groupButton('블로그'));

    view.moveTo('/admin/posts');

    expect(expanded('블로그')).toBe('false');
  });
});

describe('현재 위치 표시 (규약 4·6)', () => {
  it('지금 그룹을 접어 두면 그 상위 메뉴에 현재 위치 배경(bg-primary-soft)을 준다', async () => {
    await renderNav('/admin/profile');
    expect(groupButton('About')).not.toHaveClass('bg-primary-soft');

    await userEvent.click(groupButton('About'));

    expect(groupButton('About')).toHaveClass('bg-primary-soft');
  });

  it('지금 그룹이 아닌 접힌 그룹에는 현재 위치 배경이 없다', async () => {
    await renderNav('/admin/profile');

    for (const group of ['블로그', '프로젝트', '공통', '설정'])
      expect(groupButton(group), group).not.toHaveClass('bg-primary-soft');
  });

  it.each([
    ['/admin/posts', '글', '/admin/posts'],
    ['/admin/posts/new', '글', '/admin/posts'],
    ['/admin/settings/menus/anything', '메뉴 설정', '/admin/settings/menus'],
    ['/admin/tech-stacks/about', '기술스택', '/admin/tech-stacks/about'],
    ['/admin/tech-stacks/project', '기술스택', '/admin/tech-stacks/project'],
  ])(
    '%s 에서는 href가 %s 인 "%s" 링크 하나만 aria-current="page"다',
    async (pathname, name, href) => {
      await renderNav(pathname);

      const current = screen
        .getAllByRole('link', { hidden: true })
        .filter((link) => link.getAttribute('aria-current') === 'page');
      expect(current).toHaveLength(1);
      expect(current[0]).toHaveTextContent(name);
      expect(current[0]).toHaveAttribute('href', href);
    },
  );

  it('이전 주소 /admin/tech-stacks에서는 aria-current인 링크가 없다(리다이렉트되는 주소다)', async () => {
    await renderNav('/admin/tech-stacks');

    expect(
      screen
        .getAllByRole('link', { hidden: true })
        .filter((link) => link.getAttribute('aria-current') === 'page'),
    ).toHaveLength(0);
  });

  it('링크 높이는 터치 기준(min-h-11)을 지킨다', async () => {
    await renderNav('/admin/posts');

    for (const link of screen.getAllByRole('link', { hidden: true }))
      expect(link, link.textContent ?? '').toHaveClass('min-h-11');
  });
});
