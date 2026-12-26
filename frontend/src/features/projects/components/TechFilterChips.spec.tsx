import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-06a ① 선작성: TechFilterChips (지시서 규약 6).
 * - nav 이름 "기술 스택". "All"(/projects) + 받은 기술 순서 그대로, 각 칩은 /projects?tech=<slug>.
 * - 선택 칩은 solid + aria-current="page", 나머지는 soft. activeSlug가 없으면 All이 선택.
 * - 칩 이름 옆에 프로젝트 수를 넣지 않는다.
 */

type TechStackDto = components['schemas']['TechStackDto'];
type ChipsProps = { techStacks: TechStackDto[]; activeSlug?: string };

const TECH: TechStackDto[] = [
  { name: 'TypeScript', slug: 'typescript', iconKey: 'typescript', category: null },
  { name: 'Next.js', slug: 'next-js', iconKey: 'nextdotjs', category: null },
  { name: 'C++ & Go', slug: 'c++ go', iconKey: 'cplusplus', category: null },
];

const MODULE_PATH = './TechFilterChips';

async function renderChips(props: ChipsProps) {
  const { TechFilterChips } = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    TechFilterChips: ComponentType<ChipsProps>;
  };
  return render(<TechFilterChips {...props} />);
}

describe('TechFilterChips', () => {
  it('nav 랜드마크 "기술 스택" 안에 All과 기술마다 링크가 있다', async () => {
    await renderChips({ techStacks: TECH });

    const nav = screen.getByRole('navigation', { name: '기술 스택' });
    expect(within(nav).getAllByRole('link')).toHaveLength(4);
  });

  it('첫 칩은 All이고 /projects로 간다', async () => {
    await renderChips({ techStacks: TECH });

    const [first] = screen.getAllByRole('link');
    expect(first).toHaveTextContent(/^All$/);
    expect(first).toHaveAttribute('href', '/projects');
  });

  it('각 칩은 기술 이름을 보이고 /projects?tech=<slug>로 간다(slug는 인코딩)', async () => {
    await renderChips({ techStacks: TECH });

    expect(screen.getByRole('link', { name: 'TypeScript' })).toHaveAttribute(
      'href',
      '/projects?tech=typescript',
    );
    expect(screen.getByRole('link', { name: 'Next.js' })).toHaveAttribute(
      'href',
      '/projects?tech=next-js',
    );
    expect(screen.getByRole('link', { name: 'C++ & Go' })).toHaveAttribute(
      'href',
      `/projects?tech=${encodeURIComponent('c++ go')}`,
    );
  });

  it('받은 순서 그대로 그린다', async () => {
    await renderChips({ techStacks: TECH });

    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'All',
      'TypeScript',
      'Next.js',
      'C++ & Go',
    ]);
  });

  it('activeSlug가 없으면 All이 선택(aria-current=page, solid)이고 나머지는 soft다', async () => {
    await renderChips({ techStacks: TECH });

    const all = screen.getByRole('link', { name: 'All' });
    expect(all).toHaveAttribute('aria-current', 'page');
    expect(all.className).toContain('bg-primary-strong');
    const other = screen.getByRole('link', { name: 'TypeScript' });
    expect(other).not.toHaveAttribute('aria-current');
    expect(other.className).toContain('bg-primary-soft');
  });

  it('activeSlug인 칩만 aria-current=page이고 solid이며 All은 soft다', async () => {
    await renderChips({ techStacks: TECH, activeSlug: 'next-js' });

    const active = screen.getByRole('link', { name: 'Next.js' });
    expect(active).toHaveAttribute('aria-current', 'page');
    expect(active.className).toContain('bg-primary-strong');
    expect(screen.getAllByRole('link').filter((l) => l.getAttribute('aria-current'))).toHaveLength(
      1,
    );
    expect(screen.getByRole('link', { name: 'All' }).className).toContain('bg-primary-soft');
    expect(screen.getByRole('link', { name: 'TypeScript' }).className).toContain('bg-primary-soft');
  });

  it('기술이 하나도 없어도 All 칩은 그린다(칩 줄을 숨길지는 페이지가 정한다)', async () => {
    await renderChips({ techStacks: [] });

    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'All' })).toHaveAttribute('href', '/projects');
  });
});
