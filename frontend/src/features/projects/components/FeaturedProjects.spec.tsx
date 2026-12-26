import { render, screen, within } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-05c ① 선작성: 대표 프로젝트 섹션 FeaturedProjects (지시서 동작 규약 13·16).
 * - 0개면 null. section#projects > h2 "Projects" → 카드 그리드 → outline 버튼 "View All Projects"(/projects).
 * - 카드 제목은 h3(섹션 제목이 h2). 열 수·간격·폭은 E2E(/dev/home-portfolio)가 계산값으로 확인한다.
 * 가정: 앞 4개로 자르는 일은 loadHomePortfolio가 하므로 이 컴포넌트는 받은 목록을 그대로 그린다(5개 이상 입력은 시험하지 않는다).
 */

vi.mock('next/link', () => ({
  default: ({
    href,
    prefetch,
    children,
    ...rest
  }: {
    href: string;
    prefetch?: boolean;
    children: ReactNode;
  }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];

const MODULE_PATH = './FeaturedProjects';

async function renderSection(projects: ProjectSummaryDto[]) {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    FeaturedProjects?: ComponentType<{ projects: ProjectSummaryDto[] }>;
  };
  if (!mod.FeaturedProjects) throw new Error('FeaturedProjects export가 없다');
  const Section = mod.FeaturedProjects;
  return render(<Section projects={projects} />);
}

const project = (n: number): ProjectSummaryDto => ({
  slug: `project-${n}`,
  title: `프로젝트 ${n}`,
  summary: `요약 ${n}`,
  role: null,
  startedOn: null,
  endedOn: null,
  isFeatured: true,
  thumbnailUrl: `/uploads/dummy-${n}.png`,
  techStacks: [],
});

describe('FeaturedProjects', () => {
  it('0개면 아무것도 그리지 않는다(빈 제목·버튼도 없다)', async () => {
    const { container } = await renderSection([]);

    expect(container).toBeEmptyDOMElement();
  });

  it('id="projects"인 section이고 제목 h2 "Projects"가 있다', async () => {
    const { container } = await renderSection([project(1)]);

    const section = container.querySelector('section#projects');
    expect(section).not.toBeNull();
    const heading = within(section as HTMLElement).getByRole('heading', {
      level: 2,
      name: 'Projects',
    });
    expect(heading).toHaveClass('text-display-section', 'font-display', 'text-gradient-orange');
  });

  it('프로젝트마다 /projects/{slug} 카드 링크가 API 순서대로 있다', async () => {
    await renderSection([project(1), project(2), project(3), project(4)]);

    const cardLinks = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('/projects/'));
    expect(cardLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/projects/project-1',
      '/projects/project-2',
      '/projects/project-3',
      '/projects/project-4',
    ]);
  });

  it('카드 제목은 h3이다', async () => {
    await renderSection([project(1), project(2)]);

    expect(screen.getByRole('heading', { level: 3, name: '프로젝트 1' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 3, name: '프로젝트 2' })).toBeVisible();
  });

  it('"View All Projects" 버튼은 /projects로 가고 prefetch를 끄지 않는다 (M4-06a 규약 11)', async () => {
    await renderSection([project(1)]);

    const link = screen.getByRole('link', { name: 'View All Projects' });
    expect(link).toHaveAttribute('href', '/projects');
    expect(link).not.toHaveAttribute('data-prefetch', 'false');
  });

  it('제목 → 카드 → "View All Projects" 순서이다', async () => {
    await renderSection([project(1)]);

    const heading = screen.getByRole('heading', { level: 2, name: 'Projects' });
    const card = screen.getByRole('link', { name: '프로젝트 1' });
    const viewAll = screen.getByRole('link', { name: 'View All Projects' });
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(heading, card)).toBe(true);
    expect(follows(card, viewAll)).toBe(true);
  });
});
