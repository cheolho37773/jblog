import { render, screen, within } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Badge } from '@/components/ui/Badge';
import type { components } from '@/generated/api-types';

/**
 * M4-05c ① 선작성: 프로젝트 카드 ProjectCard (지시서 동작 규약 15·16).
 * - 카드 전체가 /projects/{slug} 링크 하나(이름=프로젝트명). 썸네일 <img alt="" lazy>.
 * - 라벨(역할 · 시작 연도, 없는 값은 빼고 둘 다 없으면 줄 생략) → 프로젝트명 → 요약 → 기술 배지 앞 3개(soft sm).
 * - 제목 단계 headingLevel 2·3(기본 3). 화살표는 장식. prefetch 기본값(M4-06b에서 복원).
 * 간격·색·hover는 E2E가 계산값으로 확인한다.
 * 가정: 라벨 구분자는 " · "(공백·가운뎃점·공백), 시작 연도는 startedOn 문자열의 앞 4자리다.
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
type CardProps = { project: ProjectSummaryDto; headingLevel?: 2 | 3 };

const MODULE_PATH = './ProjectCard';

async function renderCard(project: ProjectSummaryDto, headingLevel?: 2 | 3) {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    ProjectCard?: ComponentType<CardProps>;
  };
  if (!mod.ProjectCard) throw new Error('ProjectCard export가 없다');
  const Card = mod.ProjectCard;
  return render(<Card project={project} headingLevel={headingLevel} />);
}

const tech = (name: string) => ({ name, slug: name.toLowerCase(), iconKey: 'typescript' });

function makeProject(overrides: Partial<ProjectSummaryDto> = {}): ProjectSummaryDto {
  return {
    slug: 'dummy-project',
    title: '더미 프로젝트',
    summary: '더미 한 줄 요약입니다',
    role: 'Backend',
    startedOn: '2025-03-01',
    endedOn: null,
    isFeatured: true,
    thumbnailUrl: '/uploads/dummy-thumb.png',
    techStacks: [tech('TypeScript'), tech('NestJS'), tech('Prisma')],
    ...overrides,
  };
}

// 구현 전에는 Badge 타입에 'sm'이 없어 컴파일이 깨지므로 타입만 좁혀 둔다(구현 뒤에도 그대로 유효하다).
const SM_SIZE = 'sm' as unknown as 'md';

/** 기대하는 배지 클래스는 Badge 컴포넌트가 soft·sm으로 그린 결과와 같다(클래스 이름을 복사해 두지 않는다). */
function softSmBadgeClasses(): string[] {
  const { container, unmount } = render(
    <Badge variant="soft" size={SM_SIZE}>
      x
    </Badge>,
  );
  const classes = (container.firstElementChild as HTMLElement).className.split(' ').filter(Boolean);
  unmount();
  return classes;
}

describe('ProjectCard: 링크·제목 (규약 15)', () => {
  it('카드 전체가 /projects/{slug} 링크 하나이고 이름은 프로젝트명이다', async () => {
    await renderCard(makeProject({ title: '카드 제목', slug: 'my-project' }));

    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: '카드 제목' })).toHaveAttribute(
      'href',
      '/projects/my-project',
    );
  });

  it('링크 안에 링크가 중첩되지 않는다', async () => {
    const { container } = await renderCard(makeProject());

    expect(container.querySelector('a a')).toBeNull();
  });

  it('/projects/{slug} 링크는 prefetch를 기본값으로 둔다(false로 끄지 않는다, M4-06b 규약 13)', async () => {
    await renderCard(makeProject());

    expect(screen.getByRole('link')).not.toHaveAttribute('data-prefetch', 'false');
  });

  it('제목은 기본 h3이고 headingLevel로 h2로 바꿀 수 있다', async () => {
    const first = await renderCard(makeProject({ title: '기본 제목' }));
    expect(screen.getByRole('heading', { level: 3, name: '기본 제목' })).toBeVisible();
    first.unmount();

    await renderCard(makeProject({ title: '바꾼 제목' }), 2);
    expect(screen.getByRole('heading', { level: 2, name: '바꾼 제목' })).toBeVisible();
  });

  it('제목은 토큰 글자 클래스(project-title·font-display·strong)를 쓴다', async () => {
    await renderCard(makeProject({ title: '카드 제목' }));

    expect(screen.getByRole('heading', { name: '카드 제목' })).toHaveClass(
      'text-project-title',
      'font-display',
      'text-strong',
    );
  });

  it('제목은 단어(띄어쓰기) 단위로 줄바꿈하고 한 줄보다 긴 단어만 꺾는다(break-keep·wrap-anywhere, M4-06a 규약 13)', async () => {
    await renderCard(makeProject({ title: '카드 제목' }));

    expect(screen.getByRole('heading', { name: '카드 제목' })).toHaveClass(
      'break-keep',
      'wrap-anywhere',
    );
  });
});

describe('ProjectCard: 썸네일', () => {
  it('썸네일은 alt가 빈 지연 로딩 일반 img이다', async () => {
    const { container } = await renderCard(makeProject({ thumbnailUrl: '/uploads/a-thumb.png' }));

    const image = container.querySelector('img');
    expect(image).not.toBeNull();
    expect(image).toHaveAttribute('src', '/uploads/a-thumb.png');
    expect(image).toHaveAttribute('alt', '');
    expect(image).toHaveAttribute('loading', 'lazy');
  });
});

describe('ProjectCard: 라벨 (역할 · 시작 연도)', () => {
  it('역할과 시작 연도가 모두 있으면 "역할 · 연도"로 보인다', async () => {
    await renderCard(makeProject({ role: 'Backend', startedOn: '2025-03-01' }));

    const label = screen.getByText('Backend · 2025');
    expect(label).toBeVisible();
    expect(label).toHaveClass('text-project-label', 'font-display', 'text-muted');
  });

  it('연도는 날짜 문자열의 연도 그대로다(시간대로 밀리지 않는다)', async () => {
    await renderCard(makeProject({ role: 'Backend', startedOn: '2026-01-01' }));

    expect(screen.getByText('Backend · 2026')).toBeVisible();
  });

  it('역할만 있으면 역할만 보이고 구분자가 없다', async () => {
    const { container } = await renderCard(makeProject({ role: 'Frontend', startedOn: null }));

    expect(screen.getByText('Frontend')).toBeVisible();
    expect(container.textContent).not.toContain('·');
  });

  it('시작 연도만 있으면 연도만 보이고 구분자가 없다', async () => {
    const { container } = await renderCard(makeProject({ role: null, startedOn: '2024-12-31' }));

    expect(screen.getByText('2024')).toBeVisible();
    expect(container.textContent).not.toContain('·');
  });

  it('둘 다 없으면 라벨 줄이 없다(빈 글자·구분자 없음)', async () => {
    const { container } = await renderCard(makeProject({ role: null, startedOn: null }));

    expect(container.querySelector('.text-project-label')).toBeNull();
    expect(container.textContent).not.toContain('·');
    expect(container.textContent).not.toContain('null');
    expect(container.textContent).not.toContain('undefined');
  });
});

describe('ProjectCard: 요약·기술 배지', () => {
  it('요약을 보여 주고 토큰 글자 클래스(b5·body)를 쓴다', async () => {
    await renderCard(makeProject({ summary: '한 줄 요약 글' }));

    const summary = screen.getByText('한 줄 요약 글');
    expect(summary).toBeVisible();
    expect(summary).toHaveClass('text-b5', 'text-body');
  });

  it('기술 배지는 앞 3개만 보이고 순서가 같다', async () => {
    const { container } = await renderCard(
      makeProject({
        techStacks: [tech('First'), tech('Second'), tech('Third'), tech('Fourth')],
      }),
    );

    const link = screen.getByRole('link');
    expect(within(link).getByText('First')).toBeVisible();
    expect(within(link).getByText('Second')).toBeVisible();
    expect(within(link).getByText('Third')).toBeVisible();
    expect(within(link).queryByText('Fourth')).not.toBeInTheDocument();
    const text = container.textContent ?? '';
    expect(text.indexOf('First')).toBeLessThan(text.indexOf('Second'));
    expect(text.indexOf('Second')).toBeLessThan(text.indexOf('Third'));
  });

  it('배지는 Badge soft sm과 같은 클래스이고 링크가 아니다', async () => {
    await renderCard(makeProject({ techStacks: [tech('First')] }));

    const badge = screen.getByText('First');
    expect(badge).toHaveClass(...softSmBadgeClasses());
    expect(badge.closest('a')).toBe(screen.getByRole('link'));
    expect(badge.tagName.toLowerCase()).not.toBe('a');
  });

  it('기술이 없으면 배지 없이 그려진다', async () => {
    await renderCard(makeProject({ techStacks: [] }));

    expect(screen.getByRole('link', { name: '더미 프로젝트' })).toBeInTheDocument();
  });

  it('오른쪽 화살표 아이콘은 장식이다(접근 가능한 이름이 없다)', async () => {
    await renderCard(makeProject());

    const link = screen.getByRole('link');
    const arrows = [...link.querySelectorAll('svg')];
    expect(arrows.length).toBeGreaterThanOrEqual(1);
    expect(arrows.every((svg) => svg.getAttribute('aria-hidden') === 'true')).toBe(true);
  });
});
