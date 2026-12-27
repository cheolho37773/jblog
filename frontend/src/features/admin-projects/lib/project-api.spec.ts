import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  emptyResponse,
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';

/**
 * M4-10b ① 선작성: 관리자 프로젝트 API (지시서 "계약 기준"·"테스트 대상 인터페이스" project-api.ts).
 * - 모두 adminApi + 쿠키, 변경 요청은 CSRF 헤더. 실패는 ProjectApiError(status·code·items·isSignedOut).
 * - 순서 409 PROJECT_ORDER_OUTDATED의 최신 목록은 본문 `items`다.
 * - 고를 수 있는 기술스택은 `?scope=PROJECT`로만 부른다.
 */

const http = installHttpMock();

const LIST = '/api/admin/projects';

const listItem = (id: number) => ({
  id,
  slug: `project-${id}`,
  title: `프로젝트 ${id}`,
  summary: '요약',
  thumbnailUrl: null,
  isPublished: false,
  isFeatured: false,
  sortOrder: id,
  updatedAt: '2026-12-01T00:00:00.000Z',
});
const project = (id: number) => ({
  ...listItem(id),
  contentMd: null,
  role: null,
  startedOn: null,
  endedOn: null,
  githubUrl: null,
  demoUrl: null,
  techStacks: [],
});

interface ProjectApiModule {
  PROJECT_LIST_QUERY_KEY: readonly string[];
  PROJECT_TECH_QUERY_KEY: readonly string[];
  ProjectApiError: new (
    status: number,
    code?: string,
    items?: unknown[],
  ) => Error & { status: number; code?: string; items?: unknown[]; isSignedOut: boolean };
  fetchAdminProjects(): Promise<unknown[]>;
  fetchAdminProject(id: number): Promise<unknown>;
  createProject(input: Record<string, unknown>): Promise<unknown>;
  updateProject(id: number, patch: Record<string, unknown>): Promise<unknown>;
  reorderProjects(ids: number[]): Promise<unknown[]>;
  deleteProject(id: number): Promise<void>;
  fetchProjectTechOptions(): Promise<unknown[]>;
}

async function loadApi(): Promise<ProjectApiModule> {
  const path = './project-api';
  return (await import(/* @vite-ignore */ path)) as ProjectApiModule;
}

const failureOf = (work: Promise<unknown>) => work.catch((error: unknown) => error);

let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/projects');
});

afterEach(() => location.restore());

describe('쿼리 키 (규약 7·테스트 대상 인터페이스)', () => {
  it('목록은 ["admin","projects"], 기술스택은 ["admin","project-tech-options"]다', async () => {
    const api = await loadApi();

    expect(api.PROJECT_LIST_QUERY_KEY).toEqual(['admin', 'projects']);
    expect(api.PROJECT_TECH_QUERY_KEY).toEqual(['admin', 'project-tech-options']);
  });
});

describe('조회', () => {
  it('fetchAdminProjects: 목록을 서버 순서 그대로 돌려주고 쿠키를 싣는다', async () => {
    const body = [listItem(2), listItem(1)];
    http.respondWith(() => jsonResponse(200, body));
    const { fetchAdminProjects } = await loadApi();

    await expect(fetchAdminProjects()).resolves.toEqual(body);

    const [call] = http.calls;
    expect(call!.method).toBe('GET');
    expect(call!.path).toBe(LIST);
    expect(call!.credentials).toBe('include');
  });

  it('fetchAdminProject: 상세를 id로 부른다', async () => {
    http.respondWith(() => jsonResponse(200, project(7)));
    const { fetchAdminProject } = await loadApi();

    await expect(fetchAdminProject(7)).resolves.toEqual(project(7));

    expect(http.calls[0]!.method).toBe('GET');
    expect(http.calls[0]!.path).toBe(`${LIST}/7`);
  });

  it('fetchAdminProject: 404 PROJECT_NOT_FOUND는 ProjectApiError다', async () => {
    http.respondWith(() => errorResponse(404, 'PROJECT_NOT_FOUND'));
    const { fetchAdminProject, ProjectApiError } = await loadApi();

    const failure = await failureOf(fetchAdminProject(9));

    expect(failure).toBeInstanceOf(ProjectApiError);
    expect(failure).toMatchObject({ status: 404, code: 'PROJECT_NOT_FOUND', isSignedOut: false });
  });

  it('fetchProjectTechOptions: scope=PROJECT 목록만 부른다', async () => {
    const options = [{ id: 1, name: 'TypeScript', slug: 'typescript', iconKey: 'typescript' }];
    http.respondWith(() => jsonResponse(200, options));
    const { fetchProjectTechOptions } = await loadApi();

    const loaded = await fetchProjectTechOptions();

    expect(loaded).toMatchObject([{ id: 1, name: 'TypeScript' }]);
    expect(http.calls[0]!.path).toBe('/api/admin/tech-stacks?scope=PROJECT');
  });

  it.each(['fetchAdminProjects', 'fetchProjectTechOptions'] as const)(
    '%s: 500은 ProjectApiError, 401은 isSignedOut이다',
    async (name) => {
      http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
      const api = await loadApi();
      const failure = await failureOf(api[name]());
      expect(failure).toBeInstanceOf(api.ProjectApiError);
      expect(failure).toMatchObject({ status: 500, isSignedOut: false });

      http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
      expect(await failureOf(api[name]())).toMatchObject({ status: 401, isSignedOut: true });
    },
  );
});

describe('createProject: POST /api/admin/projects', () => {
  it('받은 입력을 그대로 본문으로 보내고 CSRF 헤더·쿠키를 싣는다', async () => {
    http.respondWith(() => jsonResponse(201, project(7)));
    const { createProject } = await loadApi();
    const input = { title: '새', summary: '요약', isPublished: false, techStackIds: [3, 1] };

    await expect(createProject(input)).resolves.toEqual(project(7));

    const [call] = http.calls;
    expect(call!.method).toBe('POST');
    expect(call!.path).toBe(LIST);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
    expect(JSON.parse(call!.body!)).toEqual(input);
  });

  it.each([
    [400, 'VALIDATION_FAILED'],
    [409, 'PROJECT_SLUG_TAKEN'],
    [422, 'THUMBNAIL_REQUIRED'],
  ])('%i %s는 상태와 코드를 담은 ProjectApiError다', async (status, code) => {
    http.respondWith(() => errorResponse(status, code));
    const { createProject, ProjectApiError } = await loadApi();

    const failure = await failureOf(createProject({ title: 'a', summary: 'b' }));

    expect(failure).toBeInstanceOf(ProjectApiError);
    expect(failure).toMatchObject({ status, code });
  });
});

describe('updateProject: PATCH /api/admin/projects/{id}', () => {
  it('보낸 필드만 싣고 null(비우기)·techStackIds 순서를 그대로 보낸다', async () => {
    http.respondWith(() => jsonResponse(200, project(3)));
    const { updateProject } = await loadApi();
    const patch = { role: null, thumbnailUrl: null, techStackIds: [5, 2, 9] };

    await updateProject(3, patch);

    const [call] = http.calls;
    expect(call!.method).toBe('PATCH');
    expect(call!.path).toBe(`${LIST}/3`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(JSON.parse(call!.body!)).toEqual(patch);
  });

  it('404는 ProjectApiError다', async () => {
    http.respondWith(() => errorResponse(404, 'PROJECT_NOT_FOUND'));
    const { updateProject } = await loadApi();

    expect(await failureOf(updateProject(9, { title: 'x' }))).toMatchObject({
      status: 404,
      code: 'PROJECT_NOT_FOUND',
    });
  });
});

describe('reorderProjects: PATCH /api/admin/projects/order', () => {
  it('ids를 본문으로 보내고 응답 목록을 돌려준다', async () => {
    const body = [listItem(2), listItem(1)];
    http.respondWith(() => jsonResponse(200, body));
    const { reorderProjects } = await loadApi();

    await expect(reorderProjects([2, 1])).resolves.toEqual(body);

    const [call] = http.calls;
    expect(call!.method).toBe('PATCH');
    expect(call!.path).toBe(`${LIST}/order`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(JSON.parse(call!.body!)).toEqual({ ids: [2, 1] });
  });

  it('409 PROJECT_ORDER_OUTDATED는 본문의 items를 담고, 없으면 비어 있다', async () => {
    const current = [listItem(1), listItem(2), listItem(3)];
    http.respondWith(() =>
      jsonResponse(409, {
        statusCode: 409,
        code: 'PROJECT_ORDER_OUTDATED',
        message: 'PROJECT_ORDER_OUTDATED',
        path: `${LIST}/order`,
        timestamp: new Date(0).toISOString(),
        items: current,
      }),
    );
    const { reorderProjects, ProjectApiError } = await loadApi();

    const failure = await failureOf(reorderProjects([2, 1]));

    expect(failure).toBeInstanceOf(ProjectApiError);
    expect(failure).toMatchObject({ status: 409, code: 'PROJECT_ORDER_OUTDATED', items: current });
    http.respondWith(() => errorResponse(409, 'PROJECT_ORDER_OUTDATED'));
    const bare = (await failureOf(reorderProjects([2, 1]))) as { items?: unknown };
    expect(bare.items).toBeUndefined();
  });
});

describe('deleteProject: DELETE /api/admin/projects/{id}', () => {
  it('204면 값 없이 끝나고 CSRF 헤더를 싣는다', async () => {
    http.respondWith(() => emptyResponse(204));
    const { deleteProject } = await loadApi();

    await expect(deleteProject(4)).resolves.toBeUndefined();

    const [call] = http.calls;
    expect(call!.method).toBe('DELETE');
    expect(call!.path).toBe(`${LIST}/4`);
    expect(hasCsrfHeader(call!)).toBe(true);
  });

  it('404는 ProjectApiError, 401은 isSignedOut이다', async () => {
    http.respondWith(() => errorResponse(404, 'PROJECT_NOT_FOUND'));
    const { deleteProject, ProjectApiError } = await loadApi();

    const failure = await failureOf(deleteProject(4));

    expect(failure).toBeInstanceOf(ProjectApiError);
    expect(failure).toMatchObject({ status: 404, isSignedOut: false });
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    expect(await failureOf(deleteProject(4))).toMatchObject({ status: 401, isSignedOut: true });
  });
});
