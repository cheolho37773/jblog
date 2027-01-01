import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 관리자 메뉴 AdminNav.
 * M4-09c: 구성(그룹 5개·링크 11개, 하위 목록은 그룹 이름을 접근성 이름으로 가진 list)·현재 위치·이전 주소.
 * M4-U3 (지시서 규약 2·4): 그룹별 접기는 2026-12-28 개발자 결정으로 없어졌다. 그룹은 항상 모두 펼쳐져 있고 그룹 이름은 버튼이 아닌 글자다.
 *   collapsed(기본 false)이면 아이콘만 보이고 링크 이름·title이 "그룹 메뉴"다(예: "About 기술스택").
 * jsdom은 Tailwind·미디어 쿼리를 모른다. 폭·색·구분선·768 미만 모양은 E2E(admin-shell.spec.ts, admin-menu-groups.spec.ts)가 본다.
 * 새 props가 아직 없는 동안에도 다른 테스트의 컴파일을 깨지 않도록 동적으로 불러온다.
 */

const nav = vi.hoisted(() => ({ pathname: '/admin/posts' }));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

type NavComponent = ComponentType<{ collapsed?: boolean; className?: string }>;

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
const ALL_LINKS = GROUPS.flatMap((group) =>
  LINKS_BY_GROUP[group]!.map((link) => ({ group, ...link })),
);
// M5-04: 대시보드는 그룹 이름 없이 맨 위에 혼자 있다.
const DASHBOARD = { name: '대시보드', href: '/admin' };
const LINKS_IN_ORDER = [DASHBOARD, ...ALL_LINKS];

async function renderNav(pathname: string, props: { collapsed?: boolean } = {}) {
  nav.pathname = pathname;
  const AdminNav = await loadNav();
  const view = render(<AdminNav {...props} />);
  return {
    ...view,
    moveTo(next: string) {
      nav.pathname = next;
      view.rerender(<AdminNav {...props} />);
    },
  };
}

const links = () =>
  within(screen.getByRole('navigation', { name: '관리자 메뉴' })).getAllByRole('link', {
    hidden: true,
  });
const groupList = (name: string) => screen.getByRole('list', { name, hidden: true });
/** 그룹 이름 글자: 링크 안의 글자(같은 이름의 메뉴 "프로젝트")는 뺀다. */
const groupLabelTexts = (group: string) =>
  screen.queryAllByText(group, { exact: true }).filter((element) => element.closest('a') === null);

beforeEach(() => {
  nav.pathname = '/admin/posts';
});

describe('구성 (그대로)', () => {
  it('nav "관리자 메뉴" 안에 링크 11개가 지시서 순서로 한 벌만 있다', async () => {
    await renderNav('/admin/posts');

    expect(links().map((link) => link.textContent?.trim())).toEqual(
      LINKS_IN_ORDER.map((link) => link.name),
    );
    expect(links().map((link) => link.getAttribute('href'))).toEqual(
      LINKS_IN_ORDER.map((link) => link.href),
    );
  });

  it.each(GROUPS)(
    '그룹 "%s"의 하위 목록은 그룹 이름을 이름으로 가진 list이고 링크를 순서대로 담는다',
    async (group) => {
      await renderNav('/admin/posts');

      const inList = within(groupList(group)).getAllByRole('link', { hidden: true });
      expect(inList.map((link) => link.textContent?.trim())).toEqual(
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

  it('className을 nav에 적용한다(AdminShell이 위치를 정하는 데 쓴다)', async () => {
    const AdminNav = await loadNav();
    nav.pathname = '/admin/posts';
    render(<AdminNav className="grid-place-test" />);

    expect(screen.getByRole('navigation', { name: '관리자 메뉴' })).toHaveClass('grid-place-test');
  });

  it('링크 높이는 터치 기준(min-h-11)을 지킨다', async () => {
    await renderNav('/admin/posts');

    for (const link of links()) expect(link, link.textContent ?? '').toHaveClass('min-h-11');
  });
});

describe('그룹은 항상 모두 펼쳐져 있다 (규약 2)', () => {
  it('그룹 버튼이 없다(접고 펼치는 button·aria-expanded·aria-controls가 없다)', async () => {
    const { container } = await renderNav('/admin/posts');

    expect(screen.queryAllByRole('button', { hidden: true })).toHaveLength(0);
    expect(container.querySelector('[aria-expanded]')).toBeNull();
    expect(container.querySelector('[aria-controls]')).toBeNull();
  });

  it.each(['/admin/posts', '/admin/projects', '/admin/media', '/admin/settings/security'])(
    '%s 에서도 링크 11개가 모두 숨겨지지 않고 보인다',
    async (pathname) => {
      await renderNav(pathname);

      for (const link of screen.getAllByRole('link')) expect(link).toBeVisible();
      expect(screen.getAllByRole('link')).toHaveLength(11);
    },
  );

  it('첫 렌더(서버에서 그린 HTML)부터 모든 그룹의 링크가 있다', async () => {
    nav.pathname = '/admin/experiences';
    const AdminNav = await loadNav();

    const html = renderToString(<AdminNav />);

    const container = document.createElement('div');
    container.innerHTML = html;
    expect(container.querySelectorAll('a')).toHaveLength(11);
    expect(container.querySelector('button')).toBeNull();
  });

  it('그룹 이름은 버튼이 아닌 글자로 5개 모두 있다', async () => {
    await renderNav('/admin/posts');

    for (const group of GROUPS) {
      const labels = groupLabelTexts(group);
      expect(labels, `${group} 그룹 이름 글자`).toHaveLength(1);
      expect(labels[0]!.closest('button')).toBeNull();
    }
  });

  it('펼친 상태의 링크 이름은 메뉴 이름 그대로이고 아이콘(장식)을 함께 그린다', async () => {
    await renderNav('/admin/posts');

    for (const link of links()) {
      expect(link).toHaveAccessibleName(link.textContent!.trim());
      expect(link).not.toHaveAttribute('title');
      const icon = link.querySelector('svg');
      expect(icon, `${link.textContent} 아이콘`).not.toBeNull();
      expect(icon).toHaveAttribute('aria-hidden', 'true');
      expect(icon).toHaveAttribute('width', '17');
    }
  });
});

describe('닫은 메뉴 collapsed (규약 4)', () => {
  it.each(ALL_LINKS)(
    '"$group $name" 링크의 이름·title은 "$group $name"이다',
    async ({ group, name, href }) => {
      await renderNav('/admin/posts', { collapsed: true });

      const link = screen.getByRole('link', { name: `${group} ${name}` });
      expect(link).toHaveAttribute('href', href);
      expect(link).toHaveAttribute('aria-label', `${group} ${name}`);
      expect(link).toHaveAttribute('title', `${group} ${name}`);
    },
  );

  it('대시보드는 그룹이 없어 이름·title이 메뉴 이름이다 (M5-04)', async () => {
    await renderNav('/admin/posts', { collapsed: true });

    const link = screen.getByRole('link', { name: '대시보드' });
    expect(link).toHaveAttribute('href', '/admin');
    expect(link).toHaveAttribute('title', '대시보드');
  });

  it('링크 11개 모두 아이콘(19, 장식)만 남기고 메뉴 이름 글자는 보이지 않는다', async () => {
    await renderNav('/admin/posts', { collapsed: true });

    expect(links()).toHaveLength(11);
    for (const link of links()) {
      expect(link.textContent?.trim(), link.getAttribute('aria-label') ?? '').toBe('');
      const icon = link.querySelector('svg');
      expect(icon).toHaveAttribute('aria-hidden', 'true');
      expect(icon).toHaveAttribute('width', '19');
    }
  });

  it('그룹 이름 글자가 없다', async () => {
    await renderNav('/admin/posts', { collapsed: true });

    for (const group of GROUPS) expect(groupLabelTexts(group), group).toHaveLength(0);
  });

  it.each(GROUPS)(
    '하위 목록 "%s"의 접근성 이름(그룹 이름)은 닫혀 있어도 유지한다',
    async (group) => {
      await renderNav('/admin/posts', { collapsed: true });

      expect(within(groupList(group)).getAllByRole('link', { hidden: true }), group).toHaveLength(
        LINKS_BY_GROUP[group]!.length,
      );
    },
  );

  it('닫아도 그룹 버튼이 생기지 않고 링크 높이 기준(min-h-11)을 지킨다', async () => {
    await renderNav('/admin/posts', { collapsed: true });

    expect(screen.queryAllByRole('button', { hidden: true })).toHaveLength(0);
    for (const link of links()) expect(link).toHaveClass('min-h-11');
  });

  it('collapsed를 false로 되돌리면 이름·글자가 다시 보인다', async () => {
    const AdminNav = await loadNav();
    nav.pathname = '/admin/posts';
    const view = render(<AdminNav collapsed />);
    expect(screen.queryByRole('link', { name: '글' })).toBeNull();

    view.rerender(<AdminNav collapsed={false} />);

    expect(screen.getByRole('link', { name: '글' })).toBeInTheDocument();
    expect(groupLabelTexts('블로그')).toHaveLength(1);
  });
});

describe('현재 위치 표시', () => {
  it.each([
    ['/admin', '대시보드', '/admin'],
    ['/admin/posts', '글', '/admin/posts'],
    ['/admin/posts/new', '글', '/admin/posts'],
    ['/admin/settings/menus/anything', '메뉴 설정', '/admin/settings/menus'],
    ['/admin/tech-stacks/about', '기술스택', '/admin/tech-stacks/about'],
    ['/admin/tech-stacks/project', '기술스택', '/admin/tech-stacks/project'],
  ])(
    '%s 에서는 href가 %s 인 "%s" 링크 하나만 aria-current="page"다',
    async (pathname, name, href) => {
      await renderNav(pathname);

      const current = links().filter((link) => link.getAttribute('aria-current') === 'page');
      expect(current).toHaveLength(1);
      expect(current[0]).toHaveTextContent(name);
      expect(current[0]).toHaveAttribute('href', href);
    },
  );

  it('닫은 메뉴에서도 현재 링크만 aria-current="page"다', async () => {
    await renderNav('/admin/profile', { collapsed: true });

    const current = links().filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute('aria-label', 'About 프로필');
  });

  it('화면을 옮기면 현재 위치 표시가 따라 바뀐다', async () => {
    const view = await renderNav('/admin/posts');

    view.moveTo('/admin/media');

    const current = links().filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.getAttribute('href'))).toEqual(['/admin/media']);
  });

  it('이전 주소 /admin/tech-stacks에서는 aria-current인 링크가 없다(리다이렉트되는 주소다)', async () => {
    await renderNav('/admin/tech-stacks');

    expect(links().filter((link) => link.getAttribute('aria-current') === 'page')).toHaveLength(0);
  });
});
