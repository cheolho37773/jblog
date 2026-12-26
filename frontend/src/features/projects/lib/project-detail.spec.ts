import { describe, expect, it } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-06b ① 선작성: 프로젝트 상세 내부 API 응답 분기 (지시서 규약 2).
 * 구현자가 만들 모듈: `features/projects/lib/project-detail.ts`
 *   resolveProjectDetail(result: { data?: InternalProjectDto; response: { status: number } })
 *     -> { kind: 'found'; project: InternalProjectDetailDto } | { kind: 'not-found' }
 *   - 200 + `project`가 있는 data -> found(프로젝트만 꺼내 준다)
 *   - 404 -> not-found (없는·비공개·이전 slug. 이동 없음)
 *   - 401·400·403·429 등 그 밖의 4xx, 5xx, data가 비어 있는 200 -> Error(404로 바꾸지 않는다)
 * 가정: 400도 "그 밖의 4xx"라 던진다(글 상세는 400을 not-found로 보지만 규약 2는 404만 없음으로 정한다).
 */

type Schemas = components['schemas'];
type Project = Schemas['InternalProjectDetailDto'];
type Input = { data?: Schemas['InternalProjectDto']; response: { status: number } };
type Outcome = { kind: 'found'; project: Project } | { kind: 'not-found' };

async function load(): Promise<(input: Input) => Outcome> {
  const path = './project-detail';
  const mod = (await import(/* @vite-ignore */ path)) as {
    resolveProjectDetail: (input: Input) => Outcome;
  };
  return mod.resolveProjectDetail;
}

const project: Project = {
  slug: 'dummy-project',
  title: '더미 프로젝트',
  summary: '더미 요약',
  role: 'Backend',
  startedOn: '2025-09-01',
  endedOn: null,
  isFeatured: false,
  thumbnailUrl: '/uploads/dummy.png',
  techStacks: [{ name: 'TypeScript', slug: 'typescript', iconKey: 'typescript' }],
  githubUrl: null,
  demoUrl: null,
  contentMd: '## 제목',
  updatedAt: '2026-12-20T03:00:00.000Z',
};

describe('resolveProjectDetail', () => {
  it('프로젝트가 있으면 found와 프로젝트(감싼 { project }를 벗긴 값)를 돌려준다', async () => {
    const resolve = await load();
    expect(resolve({ data: { project }, response: { status: 200 } })).toEqual({
      kind: 'found',
      project,
    });
  });

  it('본문이 null인 프로젝트도 found다', async () => {
    const resolve = await load();
    const noBody = { ...project, contentMd: null };
    expect(resolve({ data: { project: noBody }, response: { status: 200 } })).toEqual({
      kind: 'found',
      project: noBody,
    });
  });

  it('상태 404는 not-found다(없음·비공개·이전 slug)', async () => {
    const resolve = await load();
    expect(resolve({ response: { status: 404 } })).toEqual({ kind: 'not-found' });
  });

  it.each([400, 401, 403, 429])(
    '상태 %i는 404로 바꾸지 않고 오류로 끝낸다(키 문제 등을 없는 프로젝트로 숨기지 않는다)',
    async (status) => {
      const resolve = await load();
      expect(() => resolve({ response: { status } })).toThrow();
    },
  );

  it.each([500, 502, 503])('상태 %i(5xx)는 오류다', async (status) => {
    const resolve = await load();
    expect(() => resolve({ response: { status } })).toThrow();
  });

  it('200인데 data가 비어 있으면 오류다', async () => {
    const resolve = await load();
    expect(() => resolve({ response: { status: 200 } })).toThrow();
  });

  it('200인데 data 안에 project가 없으면(빈 본문) 오류다', async () => {
    const resolve = await load();
    const empty = {} as unknown as Schemas['InternalProjectDto'];
    expect(() => resolve({ data: empty, response: { status: 200 } })).toThrow();
  });
});
