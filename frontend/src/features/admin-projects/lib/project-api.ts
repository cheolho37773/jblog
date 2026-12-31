import type { components } from '@/generated/api-types';
import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';

// 관리자 프로젝트 API 호출 모음 (지시서 M4-10b "계약 기준"). 모두 adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.
// 실패는 ProjectApiError(상태·코드)로 던진다. 순서 409 본문의 지금 목록(items)은 화면이 바로 쓰도록 함께 담는다.

type Schemas = components['schemas'];
export type AdminProject = Schemas['AdminProjectDto'];
export type AdminProjectListItem = Schemas['AdminProjectListItemDto'];
/** 고를 수 있는 프로젝트용 기술스택. */
export type ProjectTechOption = Schemas['AdminTechStackDto'];
export type ProjectCreateInput = Schemas['CreateProjectDto'];
/** 바뀐 필드만. 비운 선택 필드는 null이다. */
export type ProjectPatch = Schemas['UpdateProjectDto'];

export const PROJECT_LIST_QUERY_KEY = ['admin', 'projects'] as const;
export const PROJECT_TECH_QUERY_KEY = ['admin', 'project-tech-options'] as const;

const HTTP_UNAUTHORIZED = 401;

/** 관리자 프로젝트 API 실패. 401이면 adminApi가 이미 로그인 페이지로 보내는 중이다. */
export class ProjectApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    /** 409 PROJECT_ORDER_OUTDATED 본문의 지금 관리자 목록. */
    readonly items?: AdminProjectListItem[],
  ) {
    super(`관리자 프로젝트 API 요청 실패: ${status}${code ? ` ${code}` : ''}`);
    this.name = 'ProjectApiError';
  }

  get isSignedOut(): boolean {
    return this.status === HTTP_UNAUTHORIZED;
  }
}

type ApiResult<T> = { data?: T; error?: unknown; response: Response };

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

function failureOf(response: Response, error: unknown): ProjectApiError {
  const body = asRecord(error);
  const code = typeof body.code === 'string' ? body.code : undefined;
  const items = Array.isArray(body.items) ? (body.items as AdminProjectListItem[]) : undefined;
  return new ProjectApiError(response.status, code, items);
}

function dataOrThrow<T>({ data: payload, error, response }: ApiResult<T>): T {
  if (!response.ok || payload === undefined) throw failureOf(response, error);
  return payload;
}

const withCsrf = <T extends object>(params: T) => ({ ...params, header: CSRF_HEADERS });

export async function fetchAdminProjects(): Promise<AdminProjectListItem[]> {
  return dataOrThrow(await adminApi.GET('/api/admin/projects'));
}

export async function fetchAdminProject(id: number): Promise<AdminProject> {
  return dataOrThrow(await adminApi.GET('/api/admin/projects/{id}', { params: { path: { id } } }));
}

/** 새 프로젝트는 서버가 목록 맨 뒤에 넣는다. */
export async function createProject(input: ProjectCreateInput): Promise<AdminProject> {
  return dataOrThrow(
    await adminApi.POST('/api/admin/projects', { params: withCsrf({}), body: input }),
  );
}

/** 보낸 필드만 바꾼다(PATCH). techStackIds는 연결 전체를 바꾼다. */
export async function updateProject(id: number, patch: ProjectPatch): Promise<AdminProject> {
  return dataOrThrow(
    await adminApi.PATCH('/api/admin/projects/{id}', {
      params: withCsrf({ path: { id } }),
      body: patch,
    }),
  );
}

/** ids는 화면이 본 전체 목록의 새 순서다. 목록이 그사이 바뀌었으면 409(PROJECT_ORDER_OUTDATED). */
export async function reorderProjects(ids: number[]): Promise<AdminProjectListItem[]> {
  return dataOrThrow(
    await adminApi.PATCH('/api/admin/projects/order', { params: withCsrf({}), body: { ids } }),
  );
}

export async function deleteProject(id: number): Promise<void> {
  const { error, response } = await adminApi.DELETE('/api/admin/projects/{id}', {
    params: withCsrf({ path: { id } }),
  });
  if (!response.ok) throw failureOf(response, error);
}

/** 프로젝트에 고를 수 있는 기술스택만 부른다(About용은 고르면 저장이 400이다). */
export async function fetchProjectTechOptions(): Promise<ProjectTechOption[]> {
  return dataOrThrow(
    await adminApi.GET('/api/admin/tech-stacks', { params: { query: { scope: 'PROJECT' } } }),
  );
}
