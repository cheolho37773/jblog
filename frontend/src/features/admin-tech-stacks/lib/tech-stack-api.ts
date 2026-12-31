import type { components } from '@/generated/api-types';
import { adminApi } from '@/lib/api/client';
import { CSRF_HEADERS } from '@/lib/auth/refresh-session';

// 관리자 기술스택 API 호출 모음 (지시서 M4-08a "계약 기준"). 모두 adminApi(쿠키·CSRF 헤더·401 refresh 1회 재시도)를 쓴다.
// 실패는 TechStackApiError(상태·코드)로 던진다. 순서 409 본문의 지금 목록(items)은 화면이 바로 쓰도록 함께 담는다.

type Schemas = components['schemas'];
export type AdminTechStack = Schemas['AdminTechStackDto'];

export type TechStackScope = NonNullable<Schemas['CreateTechStackDto']['scope']>;

/** 화면(scope)마다 목록이 따로라, 한 화면의 변경·늦은 응답이 다른 화면의 목록을 바꾸지 않는다. */
export const techStackQueryKey = (scope: TechStackScope) =>
  ['admin', 'tech-stacks', scope] as const;

const HTTP_UNAUTHORIZED = 401;

/** 관리자 기술스택 API 실패. 401이면 adminApi가 이미 로그인 페이지로 보내는 중이다. */
export class TechStackApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    /** 409 TECH_STACK_ORDER_OUTDATED 본문의 지금 관리자 목록. */
    readonly items?: AdminTechStack[],
  ) {
    super(`관리자 기술스택 API 요청 실패: ${status}${code ? ` ${code}` : ''}`);
    this.name = 'TechStackApiError';
  }

  get isSignedOut(): boolean {
    return this.status === HTTP_UNAUTHORIZED;
  }
}

type ApiResult<T> = { data?: T; error?: unknown; response: Response };

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

function failureOf(response: Response, error: unknown): TechStackApiError {
  const body = asRecord(error);
  const code = typeof body.code === 'string' ? body.code : undefined;
  const items = Array.isArray(body.items) ? (body.items as AdminTechStack[]) : undefined;
  return new TechStackApiError(response.status, code, items);
}

function dataOrThrow<T>({ data: payload, error, response }: ApiResult<T>): T {
  if (!response.ok || payload === undefined) throw failureOf(response, error);
  return payload;
}

const withCsrf = <T extends object>(params: T) => ({ ...params, header: CSRF_HEADERS });

export type TechStackCreateInput = {
  name: string;
  iconKey: string;
  slug?: string;
  /** 프로젝트용 화면은 보내지 않는다(서버는 PROJECT에 true를 거부한다). */
  showOnHome?: boolean;
};
export type TechStackPatch = {
  name?: string;
  slug?: string;
  iconKey?: string;
  showOnHome?: boolean;
};

export async function fetchAdminTechStacks(scope: TechStackScope): Promise<AdminTechStack[]> {
  return dataOrThrow(
    await adminApi.GET('/api/admin/tech-stacks', { params: { query: { scope } } }),
  );
}

export async function createTechStack(
  scope: TechStackScope,
  input: TechStackCreateInput,
): Promise<AdminTechStack> {
  return dataOrThrow(
    await adminApi.POST('/api/admin/tech-stacks', {
      params: withCsrf({}),
      body: { ...input, scope },
    }),
  );
}

/** 보낸 필드만 바꾼다(PATCH). */
export async function updateTechStack(id: number, patch: TechStackPatch): Promise<AdminTechStack> {
  return dataOrThrow(
    await adminApi.PATCH('/api/admin/tech-stacks/{id}', {
      params: withCsrf({ path: { id } }),
      body: patch,
    }),
  );
}

/** ids는 화면이 본 전체 목록의 새 순서다. 목록이 그사이 바뀌었으면 409(TECH_STACK_ORDER_OUTDATED). */
export async function reorderTechStacks(
  scope: TechStackScope,
  ids: number[],
): Promise<AdminTechStack[]> {
  return dataOrThrow(
    await adminApi.PATCH('/api/admin/tech-stacks/order', {
      params: withCsrf({}),
      body: { ids, scope },
    }),
  );
}

export async function deleteTechStack(id: number): Promise<void> {
  const { error, response } = await adminApi.DELETE('/api/admin/tech-stacks/{id}', {
    params: withCsrf({ path: { id } }),
  });
  if (!response.ok) throw failureOf(response, error);
}
