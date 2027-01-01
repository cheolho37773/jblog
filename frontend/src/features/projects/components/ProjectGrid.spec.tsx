import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-06a ① 선작성: ProjectGrid (지시서 규약 7).
 * - ul[aria-label="프로젝트"] 안에 프로젝트마다 li 하나, 카드 제목은 h2. 순서는 받은 그대로, 페이지 나눔 없음.
 * - 카드 링크는 /projects/{slug}. 열 수·간격은 E2E가 계산값으로 확인한다.
 */

type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];

const MODULE_PATH = './ProjectGrid';

async function renderGrid(projects: ProjectSummaryDto[]) {
  const { ProjectGrid } = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    ProjectGrid: ComponentType<{ projects: ProjectSummaryDto[] }>;
  };
  return render(<ProjectGrid projects={projects} />);
}

const project = (n: number): ProjectSummaryDto => ({
  slug: `project-${n}`,
  title: `프로젝트 ${n}`,
  summary: `요약 ${n}`,
  role: 'Backend',
  startedOn: '2025-03-01',
  endedOn: null,
  isFeatured: false,
  thumbnailUrl: `/uploads/dummy-${n}.png`,
  techStacks: [{ name: 'TypeScript', slug: 'typescript', iconKey: 'typescript' }],
});

describe('ProjectGrid', () => {
  it('목록 "프로젝트" 안에 프로젝트마다 항목이 하나 있다', async () => {
    await renderGrid([project(1), project(2), project(3)]);

    const list = screen.getByRole('list', { name: '프로젝트' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
  });

  it('카드 제목은 h2이다', async () => {
    await renderGrid([project(1), project(2)]);

    expect(screen.getByRole('heading', { level: 2, name: '프로젝트 1' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 2, name: '프로젝트 2' })).toBeVisible();
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
  });

  it('받은 순서 그대로 그린다(정렬하지 않는다)', async () => {
    await renderGrid([project(3), project(1), project(2)]);

    const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titles).toEqual(['프로젝트 3', '프로젝트 1', '프로젝트 2']);
  });

  it('첫 줄 3장의 그림만 먼저 받고 나머지는 늦게 받는다(M5-02)', async () => {
    const { container } = await renderGrid([project(1), project(2), project(3), project(4)]);

    const images = [...container.querySelectorAll('img')];
    expect(images.map((img) => img.getAttribute('fetchpriority'))).toEqual([
      'high',
      null,
      null,
      null,
    ]);
    expect(images.map((img) => img.getAttribute('loading'))).toEqual([null, null, null, 'lazy']);
  });

  it('카드 링크는 /projects/{slug}로 간다', async () => {
    await renderGrid([project(1), project(2)]);

    expect(screen.getByRole('link', { name: '프로젝트 1' })).toHaveAttribute(
      'href',
      '/projects/project-1',
    );
    expect(screen.getByRole('link', { name: '프로젝트 2' })).toHaveAttribute(
      'href',
      '/projects/project-2',
    );
  });

  it('개수를 자르지 않는다(13개 모두)', async () => {
    await renderGrid(Array.from({ length: 13 }, (_, i) => project(i + 1)));

    expect(screen.getAllByRole('listitem')).toHaveLength(13);
  });

  it('"더 보기" 같은 페이지 나눔 버튼이 없다', async () => {
    await renderGrid([project(1)]);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
