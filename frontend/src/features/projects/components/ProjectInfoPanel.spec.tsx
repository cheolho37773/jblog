import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it } from 'vitest';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type { components } from '@/generated/api-types';

/**
 * M4-06b ① 선작성: 프로젝트 상세 정보 패널 ProjectInfoPanel (지시서 규약 6·7·8, UI §7.4).
 * - `data-testid="project-info"`, 테두리 있는 표. `<dl>`에 기간·역할·기술 스택 줄(값이 없는 줄은 통째로 생략).
 * - 기술은 전부, 받은 순서대로 soft md 배지이고 링크가 아니다. 기간은 formatPeriod 결과.
 * - 버튼: githubUrl이 있으면 "GitHub"(pillSolid), demoUrl이 있으면 "Demo"(pillOutline). 새 탭 + rel="noopener noreferrer",
 *   접근 가능한 이름 "GitHub (새 탭)"·"Demo (새 탭)". 둘 다 없으면 버튼 줄이 없다.
 * - 보일 줄도 버튼도 없으면 아무것도 그리지 않는다.
 * 간격·폭·색·반지름은 E2E가 계산값으로 확인한다.
 */

type Project = Pick<
  components['schemas']['InternalProjectDetailDto'],
  'startedOn' | 'endedOn' | 'role' | 'techStacks' | 'githubUrl' | 'demoUrl'
>;
type PanelProps = { project: Project; className?: string };

const MODULE_PATH = './ProjectInfoPanel';

async function renderPanel(project: Partial<Project> = {}, className?: string) {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    ProjectInfoPanel?: ComponentType<PanelProps>;
  };
  if (!mod.ProjectInfoPanel) throw new Error('ProjectInfoPanel export가 없다');
  const Panel = mod.ProjectInfoPanel;
  return render(<Panel project={{ ...EMPTY, ...project }} className={className} />);
}

const EMPTY: Project = {
  startedOn: null,
  endedOn: null,
  role: null,
  techStacks: [],
  githubUrl: null,
  demoUrl: null,
};
const tech = (name: string) => ({ name, slug: name.toLowerCase(), iconKey: 'typescript' });
const FULL: Project = {
  startedOn: '2025-02-01',
  endedOn: '2025-07-31',
  role: 'Full-stack',
  techStacks: [tech('TypeScript'), tech('Next'), tech('NestJS'), tech('Docker')],
  githubUrl: 'https://git.example.invalid/dummy',
  demoUrl: 'https://demo.example.invalid/dummy',
};

const classesOf = (element: HTMLElement) => element.className.split(' ').filter(Boolean);

/** 기대하는 클래스는 해당 컴포넌트가 그린 결과와 같다(클래스 이름을 복사해 두지 않는다). */
function softMdBadgeClasses(): string[] {
  const { container, unmount } = render(
    <Badge variant="soft" size="md">
      x
    </Badge>,
  );
  const classes = classesOf(container.firstElementChild as HTMLElement);
  unmount();
  return classes;
}
function buttonClasses(variant: 'pillSolid' | 'pillOutline'): string[] {
  const { container, unmount } = render(
    <Button variant={variant} asChild>
      <a href="/x">x</a>
    </Button>,
  );
  const classes = classesOf(container.firstElementChild as HTMLElement);
  unmount();
  return classes;
}

describe('ProjectInfoPanel: 구성 (규약 6)', () => {
  it('data-testid="project-info" 패널 안에 <dl>이 있고 기간·역할·기술 스택 줄이 이 순서로 있다', async () => {
    await renderPanel(FULL);

    const panel = screen.getByTestId('project-info');
    const terms = [...panel.querySelectorAll('dl dt')].map((dt) => dt.textContent);
    expect(terms).toEqual(['기간', '역할', '기술 스택']);
    for (const dt of panel.querySelectorAll('dl dt')) {
      expect(dt.nextElementSibling?.tagName).toBe('DD');
    }
  });

  it('값이 있는 줄은 항목 이름과 값이 짝을 이룬다(기간·역할)', async () => {
    await renderPanel(FULL);

    const panel = screen.getByTestId('project-info');
    const ddOf = (term: string) =>
      [...panel.querySelectorAll('dt')].find((dt) => dt.textContent === term)?.nextElementSibling;
    expect(ddOf('기간')).toHaveTextContent('2025.02 – 2025.07');
    expect(ddOf('역할')).toHaveTextContent('Full-stack');
  });

  it('기술은 전부(4개) 받은 순서대로 soft md 배지이고 링크가 아니다', async () => {
    await renderPanel(FULL);

    const panel = screen.getByTestId('project-info');
    const dd = [...panel.querySelectorAll('dt')].find((dt) => dt.textContent === '기술 스택')
      ?.nextElementSibling as HTMLElement;
    const names = ['TypeScript', 'Next', 'NestJS', 'Docker'];
    const badges = names.map((name) => within(dd).getByText(name));
    expect(badges.map((badge) => badge.textContent)).toEqual(names);
    for (const badge of badges) {
      expect(badge).toHaveClass(...softMdBadgeClasses());
      expect(badge.closest('a')).toBeNull();
    }
    const text = dd.textContent ?? '';
    names.slice(1).forEach((name, i) => {
      expect(text.indexOf(name)).toBeGreaterThan(text.indexOf(names[i] as string));
    });
  });

  it('같은 이름의 기술이 slug만 달라도 모두 그린다(key 충돌 없이)', async () => {
    await renderPanel({
      techStacks: [
        { name: 'Same', slug: 'a', iconKey: 'x' },
        { name: 'Same', slug: 'b', iconKey: 'x' },
      ],
    });

    expect(screen.getAllByText('Same')).toHaveLength(2);
  });

  it('className을 패널 루트에 붙인다', async () => {
    await renderPanel(FULL, 'extra-class');

    expect(screen.getByTestId('project-info')).toHaveClass('extra-class');
  });
});

describe('ProjectInfoPanel: 기간 줄 (규약 8)', () => {
  it.each([
    ['2025-09-01', null, '2025.09 – 진행 중'],
    ['2025-09-01', '2025-09-30', '2025.09'],
    [null, '2024-12-31', '– 2024.12'],
  ])('시작 %s·종료 %s -> %s', async (startedOn, endedOn, expected) => {
    await renderPanel({ ...FULL, startedOn, endedOn });

    expect(screen.getByTestId('project-info')).toHaveTextContent(expected);
  });
});

describe('ProjectInfoPanel: 값이 없는 줄은 줄째 생략 (규약 6)', () => {
  it('기간(시작·종료 모두 없음)이 없으면 기간 줄이 없다', async () => {
    await renderPanel({ ...FULL, startedOn: null, endedOn: null });

    const panel = screen.getByTestId('project-info');
    expect(within(panel).queryByText('기간')).not.toBeInTheDocument();
    expect(within(panel).getByText('역할')).toBeInTheDocument();
  });

  it('역할이 null이면 역할 줄이 없다', async () => {
    await renderPanel({ ...FULL, role: null });

    expect(within(screen.getByTestId('project-info')).queryByText('역할')).not.toBeInTheDocument();
  });

  it('역할이 빈 문자열이어도 줄을 그리지 않는다', async () => {
    await renderPanel({ ...FULL, role: '' });

    expect(within(screen.getByTestId('project-info')).queryByText('역할')).not.toBeInTheDocument();
  });

  it('기술이 하나도 없으면 기술 스택 줄이 없다', async () => {
    await renderPanel({ ...FULL, techStacks: [] });

    expect(
      within(screen.getByTestId('project-info')).queryByText('기술 스택'),
    ).not.toBeInTheDocument();
  });

  it('빈 값 글자("null"·"undefined"·구분자만 남은 줄)가 화면에 나오지 않는다', async () => {
    await renderPanel({ ...FULL, role: null, startedOn: null, endedOn: null });

    const text = screen.getByTestId('project-info').textContent ?? '';
    expect(text).not.toContain('null');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('–');
  });

  it('줄이 하나도 없어도 버튼이 있으면 패널을 그린다(<dl>은 없다)', async () => {
    await renderPanel({ githubUrl: FULL.githubUrl });

    const panel = screen.getByTestId('project-info');
    expect(panel.querySelector('dl')).toBeNull();
    expect(within(panel).getByRole('link', { name: 'GitHub (새 탭)' })).toBeInTheDocument();
  });

  it('보일 줄도 버튼도 없으면 아무것도 그리지 않는다', async () => {
    const { container } = await renderPanel({});

    expect(screen.queryByTestId('project-info')).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });

  it('값 없는 줄만 있는 경우 말고, 기술만 있으면 패널과 기술 줄만 있다', async () => {
    await renderPanel({ techStacks: [tech('TypeScript')] });

    const panel = screen.getByTestId('project-info');
    expect([...panel.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(['기술 스택']);
    expect(within(panel).queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('ProjectInfoPanel: 버튼 (규약 7)', () => {
  it('두 링크가 있으면 GitHub(pillSolid) → Demo(pillOutline) 순서이고 href는 받은 주소다', async () => {
    await renderPanel(FULL);

    const links = within(screen.getByTestId('project-info')).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([FULL.githubUrl, FULL.demoUrl]);
    expect(links[0]).toHaveClass(...buttonClasses('pillSolid'));
    expect(links[1]).toHaveClass(...buttonClasses('pillOutline'));
    expect(links[0]).toHaveTextContent('GitHub');
    expect(links[1]).toHaveTextContent('Demo');
  });

  it('접근 가능한 이름은 "GitHub (새 탭)"·"Demo (새 탭)"이다', async () => {
    await renderPanel(FULL);

    expect(screen.getByRole('link', { name: 'GitHub (새 탭)' })).toHaveAttribute(
      'href',
      FULL.githubUrl,
    );
    expect(screen.getByRole('link', { name: 'Demo (새 탭)' })).toHaveAttribute(
      'href',
      FULL.demoUrl,
    );
  });

  it('외부 링크라 새 탭이고 rel에 noopener noreferrer가 있다', async () => {
    await renderPanel(FULL);

    for (const link of within(screen.getByTestId('project-info')).getAllByRole('link')) {
      expect(link).toHaveAttribute('target', '_blank');
      const rel = (link.getAttribute('rel') ?? '').split(/\s+/);
      expect(rel).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
    }
  });

  it('githubUrl만 있으면 GitHub 버튼만 있다', async () => {
    await renderPanel({ ...FULL, demoUrl: null });

    expect(screen.getByRole('link', { name: 'GitHub (새 탭)' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Demo/ })).not.toBeInTheDocument();
  });

  it('demoUrl만 있으면 Demo 버튼만 있다', async () => {
    await renderPanel({ ...FULL, githubUrl: null });

    expect(screen.getByRole('link', { name: 'Demo (새 탭)' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /GitHub/ })).not.toBeInTheDocument();
  });

  it('링크 값이 빈 문자열이면 버튼을 그리지 않는다', async () => {
    await renderPanel({ ...FULL, githubUrl: '', demoUrl: '' });

    expect(within(screen.getByTestId('project-info')).queryByRole('link')).not.toBeInTheDocument();
  });

  it('둘 다 없으면 버튼 줄이 없다(링크 0개)', async () => {
    await renderPanel({ ...FULL, githubUrl: null, demoUrl: null });

    expect(within(screen.getByTestId('project-info')).queryByRole('link')).not.toBeInTheDocument();
  });
});
