import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { AdminProjectListItem } from '../lib/project-api';

/**
 * M4-U7 ① 선작성: 프로젝트 카드 목록 ProjectCardList (지시서 테스트 대상 인터페이스, 규약 2·3).
 * 표(ProjectTable)를 대신한다. props는 { projects, orderLocked, onMove, onDelete }이고
 * 핸들러는 표 때와 같은 모양이다: onMove(project, 'up' | 'down'), onDelete(project).
 * 요청·확인창·포커스는 ProjectManager 스펙이 본다. 여기서는 구조·이름·잠금·콜백만 본다.
 */

type Props = {
  projects: AdminProjectListItem[];
  orderLocked: boolean;
  onMove: (project: AdminProjectListItem, direction: 'up' | 'down') => void;
  onDelete: (project: AdminProjectListItem) => void;
};

async function loadList(): Promise<ComponentType<Props>> {
  const path = './ProjectCardList';
  return ((await import(/* @vite-ignore */ path)) as { ProjectCardList: ComponentType<Props> })
    .ProjectCardList;
}

const item = (id: number, title: string, extra: Partial<AdminProjectListItem> = {}) =>
  ({
    id,
    slug: `p-${id}`,
    title,
    summary: `${title} 요약`,
    thumbnailUrl: null,
    isPublished: false,
    isFeatured: false,
    sortOrder: id - 1,
    updatedAt: '2026-11-30T16:30:00.000Z',
    ...extra,
  }) satisfies AdminProjectListItem;

const PROJECTS = [
  item(1, '첫째', { thumbnailUrl: '/uploads/a.png', isPublished: true, isFeatured: true }),
  item(2, '둘째'),
  item(3, '셋째', { isPublished: true }),
];

async function draw(props: Partial<Props> = {}) {
  const ProjectCardList = await loadList();
  const onMove = vi.fn();
  const onDelete = vi.fn();
  render(
    <ProjectCardList
      projects={PROJECTS}
      orderLocked={false}
      onMove={onMove}
      onDelete={onDelete}
      {...props}
    />,
  );
  return { onMove, onDelete };
}

describe('구조', () => {
  it('ol "프로젝트 목록" 안에 프로젝트마다 li가 하나이고 받은 순서 그대로다', async () => {
    await draw();

    const list = screen.getByRole('list', { name: '프로젝트 목록' });
    expect(list.tagName).toBe('OL');
    const items = within(list).getAllByRole('listitem');
    expect(items.map((li) => within(li).getByRole('heading', { level: 2 }).textContent)).toEqual([
      '첫째',
      '둘째',
      '셋째',
    ]);
  });

  it('제목은 h2 안의 링크이고 이름이 제목이다. 편집 링크 "<제목> 편집"은 같은 주소다', async () => {
    await draw();

    const heading = screen.getByRole('heading', { level: 2, name: '둘째' });
    expect(within(heading).getByRole('link', { name: '둘째' })).toHaveAttribute(
      'href',
      '/admin/projects/2',
    );
    expect(screen.getByRole('link', { name: '둘째 편집' })).toHaveAttribute(
      'href',
      '/admin/projects/2',
    );
  });

  it('카드마다 "<제목> 위로 이동·아래로 이동·삭제" 버튼이 그 카드 안에 있다', async () => {
    await draw();

    for (const title of ['첫째', '둘째', '셋째']) {
      const card = screen.getByRole('heading', { level: 2, name: title }).closest('li')!;
      for (const label of ['위로 이동', '아래로 이동', '삭제']) {
        expect(within(card).getByRole('button', { name: `${title} ${label}` })).toBeInTheDocument();
      }
    }
  });

  it('작업 줄에 순서 번호(1부터)가 보인다', async () => {
    await draw();

    for (const [index, title] of ['첫째', '둘째', '셋째'].entries()) {
      const card = screen.getByRole('heading', { level: 2, name: title }).closest('li')!;
      expect(within(card).getByText(String(index + 1), { exact: true })).toBeInTheDocument();
    }
  });
});

describe('순서·삭제 버튼', () => {
  it('첫 카드의 위로와 마지막 카드의 아래로는 꺼져 있다', async () => {
    await draw();

    expect(screen.getByRole('button', { name: '첫째 위로 이동' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '셋째 아래로 이동' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '둘째 위로 이동' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '둘째 아래로 이동' })).toBeEnabled();
  });

  it('orderLocked이면 모든 순서 버튼이 꺼지고 삭제 버튼은 켜져 있다', async () => {
    await draw({ orderLocked: true });

    for (const title of ['첫째', '둘째', '셋째']) {
      expect(screen.getByRole('button', { name: `${title} 위로 이동` })).toBeDisabled();
      expect(screen.getByRole('button', { name: `${title} 아래로 이동` })).toBeDisabled();
      expect(screen.getByRole('button', { name: `${title} 삭제` })).toBeEnabled();
    }
  });

  it('순서 버튼은 그 프로젝트와 방향으로 onMove를 부른다', async () => {
    const { onMove } = await draw();

    fireEvent.click(screen.getByRole('button', { name: '둘째 위로 이동' }));
    fireEvent.click(screen.getByRole('button', { name: '둘째 아래로 이동' }));

    expect(onMove.mock.calls).toEqual([
      [PROJECTS[1], 'up'],
      [PROJECTS[1], 'down'],
    ]);
  });

  it('삭제 버튼은 그 프로젝트로 onDelete를 부르고 다른 콜백은 부르지 않는다', async () => {
    const { onDelete, onMove } = await draw();

    fireEvent.click(screen.getByRole('button', { name: '셋째 삭제' }));

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledWith(PROJECTS[2]);
    expect(onMove).not.toHaveBeenCalled();
  });
});

describe('카드 내용', () => {
  it('썸네일이 있으면 alt=""인 이미지, 없으면 그림 없이 "썸네일 없음"(스크린리더용)이다', async () => {
    await draw();

    const withImage = screen.getByRole('heading', { level: 2, name: '첫째' }).closest('li')!;
    expect(withImage.querySelector('img')).toHaveAttribute('src', '/uploads/a.png');
    expect(withImage.querySelector('img')).toHaveAttribute('alt', '');
    const without = screen.getByRole('heading', { level: 2, name: '둘째' }).closest('li')!;
    expect(without.querySelector('img')).toBeNull();
    expect(within(without).getByText('썸네일 없음')).toHaveClass('sr-only');
  });

  it('상태 표시: 공개·비공개와 Featured, 한 줄 요약. 수정일은 없다', async () => {
    await draw();

    const first = screen.getByRole('heading', { level: 2, name: '첫째' }).closest('li')!;
    expect(within(first).getByText('공개', { exact: true })).toBeInTheDocument();
    expect(within(first).getByText('Featured', { exact: true })).toBeInTheDocument();
    expect(within(first).getByText('첫째 요약')).toBeInTheDocument();
    const second = screen.getByRole('heading', { level: 2, name: '둘째' }).closest('li')!;
    expect(within(second).getByText('비공개', { exact: true })).toBeInTheDocument();
    expect(within(second).queryByText('Featured')).toBeNull();
    expect(screen.getByRole('list', { name: '프로젝트 목록' }).querySelector('time')).toBeNull();
  });
});
