import { describe, expect, it } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-06a ① 선작성: 기술 필터 칩에 보일 기술 계산 (지시서 규약 6, 개발자 결정 2026-12-26).
 * - 전체 프로젝트 목록의 techStacks(카드에 보이는 앞 3개)에 나온 기술만, /api/tech-stacks 순서로.
 * - 선택한 기술이 그 안에 없으면 /api/tech-stacks 순서의 자리에 더한다.
 */

type TechStackDto = components['schemas']['TechStackDto'];
type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];

const MODULE_PATH = './project-tech-filter';

type Input = { techStacks: TechStackDto[]; projects: ProjectSummaryDto[]; activeSlug?: string };

async function load() {
  return (await import(/* @vite-ignore */ MODULE_PATH)) as {
    visibleTechStacks: (input: Input) => TechStackDto[];
  };
}

const tech = (slug: string): TechStackDto => ({
  name: `Tech ${slug}`,
  slug,
  iconKey: 'typescript',
  category: null,
});

const project = (n: number, techSlugs: string[]): ProjectSummaryDto => ({
  slug: `project-${n}`,
  title: `Project ${n}`,
  summary: `요약 ${n}`,
  role: null,
  startedOn: null,
  endedOn: null,
  isFeatured: false,
  thumbnailUrl: `/uploads/dummy-${n}.png`,
  techStacks: techSlugs.map((slug) => ({ name: `Tech ${slug}`, slug, iconKey: 'typescript' })),
});

const slugsOf = (list: TechStackDto[]) => list.map((item) => item.slug);

// /api/tech-stacks 순서: a, b, c, d, e
const ALL_TECH = ['a', 'b', 'c', 'd', 'e'].map(tech);

describe('visibleTechStacks: 카드에 나온 기술만', () => {
  it('프로젝트 카드에 나온 기술만 /api/tech-stacks 순서로 돌려준다', async () => {
    const { visibleTechStacks } = await load();
    // 프로젝트 쪽 등장 순서(d, b, a)와 상관없이 기술 목록 순서(a, b, d)를 따른다
    const projects = [project(1, ['d', 'b']), project(2, ['a'])];

    expect(slugsOf(visibleTechStacks({ techStacks: ALL_TECH, projects }))).toEqual(['a', 'b', 'd']);
  });

  it('여러 프로젝트가 같은 기술을 써도 한 번만 나온다', async () => {
    const { visibleTechStacks } = await load();
    const projects = [project(1, ['a', 'b']), project(2, ['b', 'a'])];

    expect(slugsOf(visibleTechStacks({ techStacks: ALL_TECH, projects }))).toEqual(['a', 'b']);
  });

  it('아무 카드에도 안 나온 기술(등록만 됨)은 빠진다', async () => {
    const { visibleTechStacks } = await load();
    const projects = [project(1, ['a'])];

    expect(slugsOf(visibleTechStacks({ techStacks: ALL_TECH, projects }))).not.toContain('e');
  });

  it('기술 목록에 없는 slug가 카드에 있어도 새로 만들어 더하지 않는다', async () => {
    const { visibleTechStacks } = await load();
    const projects = [project(1, ['a', 'ghost'])];

    expect(slugsOf(visibleTechStacks({ techStacks: ALL_TECH, projects }))).toEqual(['a']);
  });

  it('프로젝트가 없으면 빈 배열이다', async () => {
    const { visibleTechStacks } = await load();

    expect(visibleTechStacks({ techStacks: ALL_TECH, projects: [] })).toEqual([]);
  });

  it('기술 목록이 비어 있으면 빈 배열이다', async () => {
    const { visibleTechStacks } = await load();

    expect(visibleTechStacks({ techStacks: [], projects: [project(1, ['a'])] })).toEqual([]);
  });

  it('입력 배열을 바꾸지 않는다', async () => {
    const { visibleTechStacks } = await load();
    const techStacks = [...ALL_TECH];

    visibleTechStacks({ techStacks, projects: [project(1, ['b'])], activeSlug: 'e' });

    expect(slugsOf(techStacks)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

describe('visibleTechStacks: 선택한 기술', () => {
  it('선택한 기술이 이미 카드에 나왔으면 그대로 한 번만 나온다', async () => {
    const { visibleTechStacks } = await load();
    const projects = [project(1, ['a', 'c'])];

    expect(slugsOf(visibleTechStacks({ techStacks: ALL_TECH, projects, activeSlug: 'c' }))).toEqual(
      ['a', 'c'],
    );
  });

  it('카드에 안 나온 기술을 선택했으면 /api/tech-stacks 순서의 자리에 더한다', async () => {
    const { visibleTechStacks } = await load();
    // d는 4번째로만 쓰여 카드에 안 나온다. 주소로 들어와도 칩이 있어야 선택 표시를 할 수 있다
    const projects = [project(1, ['a', 'e'])];

    expect(slugsOf(visibleTechStacks({ techStacks: ALL_TECH, projects, activeSlug: 'd' }))).toEqual(
      ['a', 'd', 'e'],
    );
  });

  it('더한 기술이 맨 앞·맨 뒤여도 기술 목록 순서를 따른다', async () => {
    const { visibleTechStacks } = await load();
    const projects = [project(1, ['c'])];

    expect(slugsOf(visibleTechStacks({ techStacks: ALL_TECH, projects, activeSlug: 'a' }))).toEqual(
      ['a', 'c'],
    );
    expect(slugsOf(visibleTechStacks({ techStacks: ALL_TECH, projects, activeSlug: 'e' }))).toEqual(
      ['c', 'e'],
    );
  });

  it('더한 칩은 기술 목록의 이름·아이콘 값을 그대로 쓴다', async () => {
    const { visibleTechStacks } = await load();
    const registered: TechStackDto = {
      name: 'Dummy Tool',
      slug: 'dummy-tool',
      iconKey: 'x',
      category: 'Infra',
    };

    const result = visibleTechStacks({
      techStacks: [...ALL_TECH, registered],
      projects: [project(1, ['a'])],
      activeSlug: 'dummy-tool',
    });

    expect(result).toContainEqual(registered);
  });
});
