import { describe, expect, it } from 'vitest';

/**
 * M4-06a ① 선작성: `/projects` 쿼리 정규화 (지시서 규약 4·5).
 * 구현자가 만들 모듈: `features/projects/lib/project-list-query.ts`
 *   parseProjectQuery(raw) -> { tech?: string }  (여러 개면 첫 값, 빈 문자열은 없음)
 *   projectsCanonicalPath(query) -> '/projects' | '/projects?tech=<slug>'
 */

type RawValue = string | string[] | undefined;
type Parsed = { tech?: string };

// 구현 전에도 파일이 컴파일되도록 동적 import로 읽는다.
const MODULE_PATH = './project-list-query';

async function load() {
  return (await import(/* @vite-ignore */ MODULE_PATH)) as {
    parseProjectQuery: (raw: { tech?: RawValue }) => Parsed;
    projectsCanonicalPath: (query: Parsed) => string;
  };
}

describe('parseProjectQuery', () => {
  it('쿼리가 없으면 필터가 없다', async () => {
    const { parseProjectQuery } = await load();

    expect(parseProjectQuery({}).tech).toBeUndefined();
  });

  it('tech가 있으면 그 값을 쓴다', async () => {
    const { parseProjectQuery } = await load();

    expect(parseProjectQuery({ tech: 'typescript' })).toMatchObject({ tech: 'typescript' });
  });

  it('빈 문자열 tech는 없는 것으로 본다', async () => {
    const { parseProjectQuery } = await load();

    expect(parseProjectQuery({ tech: '' }).tech).toBeUndefined();
  });

  it('같은 키가 여러 번 오면(배열) 첫 값을 쓴다', async () => {
    const { parseProjectQuery } = await load();

    expect(parseProjectQuery({ tech: ['typescript', 'nestjs'] }).tech).toBe('typescript');
  });

  it('빈 배열이면 필터가 없다', async () => {
    const { parseProjectQuery } = await load();

    expect(parseProjectQuery({ tech: [] }).tech).toBeUndefined();
  });

  it('배열의 첫 값이 빈 문자열이면 필터가 없다', async () => {
    const { parseProjectQuery } = await load();

    expect(parseProjectQuery({ tech: ['', 'nestjs'] }).tech).toBeUndefined();
  });
});

describe('projectsCanonicalPath', () => {
  it('필터가 없으면 /projects다', async () => {
    const { projectsCanonicalPath } = await load();

    expect(projectsCanonicalPath({})).toBe('/projects');
  });

  it('필터 중이면 /projects?tech=<slug>다', async () => {
    const { projectsCanonicalPath } = await load();

    expect(projectsCanonicalPath({ tech: 'typescript' })).toBe('/projects?tech=typescript');
  });

  it('slug는 주소 문자로 인코딩한다', async () => {
    const { projectsCanonicalPath } = await load();

    expect(projectsCanonicalPath({ tech: 'c++ & go' })).toBe(
      `/projects?tech=${encodeURIComponent('c++ & go')}`,
    );
  });
});
