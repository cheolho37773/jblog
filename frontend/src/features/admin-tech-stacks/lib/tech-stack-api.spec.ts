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
 * M4-08a ① 선작성: 관리자 기술스택 API (지시서 "계약 기준"·"테스트 대상 인터페이스" tech-stack-api.ts).
 * - 모두 adminApi + CSRF 헤더 + 쿠키(credentials include). 실패는 TechStackApiError(status·code·items·isSignedOut).
 * - 순서 409 TECH_STACK_ORDER_OUTDATED의 최신 목록은 본문 `items`다(카테고리의 categories와 이름이 다르다).
 */

const http = installHttpMock();

const TECH_STACKS_PATH = '/api/admin/tech-stacks';

const techStack = (id: number, name = `기술${id}`) => ({
  id,
  name,
  slug: `slug-${id}`,
  iconKey: 'react',
  category: null,
  showOnHome: true,
  sortOrder: id,
  projectCount: 0,
});

interface TechStackApiModule {
  TECH_STACK_QUERY_KEY: readonly string[];
  TechStackApiError: new (
    status: number,
    code?: string,
    extra?: unknown,
  ) => Error & { status: number; code?: string; items?: unknown[]; isSignedOut: boolean };
  fetchAdminTechStacks(): Promise<unknown[]>;
  createTechStack(input: {
    name: string;
    iconKey: string;
    slug?: string;
    showOnHome: boolean;
  }): Promise<unknown>;
  updateTechStack(
    id: number,
    patch: { name?: string; slug?: string; iconKey?: string; showOnHome?: boolean },
  ): Promise<unknown>;
  reorderTechStacks(ids: number[]): Promise<unknown[]>;
  deleteTechStack(id: number): Promise<void>;
}

async function loadApi(): Promise<TechStackApiModule> {
  const path = './tech-stack-api';
  return (await import(/* @vite-ignore */ path)) as TechStackApiModule;
}

let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/tech-stacks');
});

afterEach(() => location.restore());

describe('TECH_STACK_QUERY_KEY (규약 17)', () => {
  it('["admin","tech-stacks"]다', async () => {
    const api = await loadApi();

    expect(api.TECH_STACK_QUERY_KEY).toEqual(['admin', 'tech-stacks']);
  });
});

describe('fetchAdminTechStacks: GET /api/admin/tech-stacks', () => {
  it('목록을 서버 순서 그대로 돌려주고 쿠키를 싣는다', async () => {
    const body = [techStack(2), techStack(1)];
    http.respondWith(() => jsonResponse(200, body));
    const { fetchAdminTechStacks } = await loadApi();

    await expect(fetchAdminTechStacks()).resolves.toEqual(body);

    const [call] = http.calls;
    expect(call!.method).toBe('GET');
    expect(call!.path).toBe(TECH_STACKS_PATH);
    expect(call!.credentials).toBe('include');
  });

  it('실패는 TechStackApiError(status·code)로 던진다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    const { fetchAdminTechStacks, TechStackApiError } = await loadApi();

    const failure = await fetchAdminTechStacks().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(TechStackApiError);
    expect(failure).toMatchObject({ status: 500, code: 'INTERNAL_ERROR', isSignedOut: false });
  });

  it('401이면 isSignedOut이 true다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { fetchAdminTechStacks } = await loadApi();

    const failure = await fetchAdminTechStacks().catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
  });
});

describe('createTechStack: POST /api/admin/tech-stacks', () => {
  it('이름·아이콘 키·Home 노출만 보내면 slug 없이 본문을 보내고 CSRF 헤더를 싣는다', async () => {
    http.respondWith(() => jsonResponse(201, techStack(7, '새 기술')));
    const { createTechStack } = await loadApi();

    const created = await createTechStack({ name: '새 기술', iconKey: 'react', showOnHome: true });

    expect(created).toEqual(techStack(7, '새 기술'));
    const [call] = http.calls;
    expect(call!.method).toBe('POST');
    expect(call!.path).toBe(TECH_STACKS_PATH);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
    expect(JSON.parse(call!.body!)).toEqual({
      name: '새 기술',
      iconKey: 'react',
      showOnHome: true,
    });
  });

  it('slug와 Home 숨김(false)도 그대로 보낸다', async () => {
    http.respondWith(() => jsonResponse(201, techStack(8)));
    const { createTechStack } = await loadApi();

    await createTechStack({ name: '값', iconKey: 'nodedotjs', slug: 'my-slug', showOnHome: false });

    expect(JSON.parse(http.calls[0]!.body!)).toEqual({
      name: '값',
      iconKey: 'nodedotjs',
      slug: 'my-slug',
      showOnHome: false,
    });
  });

  it.each(['TECH_STACK_NAME_TAKEN', 'TECH_STACK_SLUG_TAKEN'])(
    '409 %s는 상태·코드를 담은 TechStackApiError다',
    async (code) => {
      http.respondWith(() => errorResponse(409, code));
      const { createTechStack, TechStackApiError } = await loadApi();

      const failure = await createTechStack({ name: 'x', iconKey: 'x', showOnHome: true }).catch(
        (error: unknown) => error,
      );

      expect(failure).toBeInstanceOf(TechStackApiError);
      expect(failure).toMatchObject({ status: 409, code });
    },
  );

  it('400 VALIDATION_FAILED도 TechStackApiError다', async () => {
    http.respondWith(() => errorResponse(400, 'VALIDATION_FAILED'));
    const { createTechStack } = await loadApi();

    const failure = await createTechStack({ name: 'x', iconKey: 'x', showOnHome: true }).catch(
      (error: unknown) => error,
    );

    expect(failure).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
  });
});

describe('updateTechStack: PATCH /api/admin/tech-stacks/{id}', () => {
  it('보낸 필드만 본문에 싣는다(이름만 보내면 나머지는 없다)', async () => {
    http.respondWith(() => jsonResponse(200, techStack(3, '바뀜')));
    const { updateTechStack } = await loadApi();

    await updateTechStack(3, { name: '바뀜' });

    const [call] = http.calls;
    expect(call!.method).toBe('PATCH');
    expect(call!.path).toBe(`${TECH_STACKS_PATH}/3`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(JSON.parse(call!.body!)).toEqual({ name: '바뀜' });
  });

  it('showOnHome: false도 보낸다(false를 버리지 않는다)', async () => {
    http.respondWith(() => jsonResponse(200, techStack(3)));
    const { updateTechStack } = await loadApi();

    await updateTechStack(3, { showOnHome: false });

    expect(JSON.parse(http.calls[0]!.body!)).toEqual({ showOnHome: false });
  });

  it('아이콘 키·slug도 보낸 것만 싣는다', async () => {
    http.respondWith(() => jsonResponse(200, techStack(3)));
    const { updateTechStack } = await loadApi();

    await updateTechStack(3, { iconKey: 'docker', slug: 'dock' });

    expect(JSON.parse(http.calls[0]!.body!)).toEqual({ iconKey: 'docker', slug: 'dock' });
  });

  it('404 TECH_STACK_NOT_FOUND는 TechStackApiError다', async () => {
    http.respondWith(() => errorResponse(404, 'TECH_STACK_NOT_FOUND'));
    const { updateTechStack } = await loadApi();

    const failure = await updateTechStack(9, { name: 'x' }).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 404, code: 'TECH_STACK_NOT_FOUND' });
  });

  it('409 이름·slug 중복 코드를 그대로 담는다', async () => {
    http.respondWith(() => errorResponse(409, 'TECH_STACK_SLUG_TAKEN'));
    const { updateTechStack } = await loadApi();

    const failure = await updateTechStack(3, { slug: 'x' }).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 409, code: 'TECH_STACK_SLUG_TAKEN' });
  });
});

describe('reorderTechStacks: PATCH /api/admin/tech-stacks/order', () => {
  it('ids를 본문으로 보내고 응답 목록을 돌려준다', async () => {
    const body = [techStack(2), techStack(1)];
    http.respondWith(() => jsonResponse(200, body));
    const { reorderTechStacks } = await loadApi();

    await expect(reorderTechStacks([2, 1])).resolves.toEqual(body);

    const [call] = http.calls;
    expect(call!.method).toBe('PATCH');
    expect(call!.path).toBe(`${TECH_STACKS_PATH}/order`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(JSON.parse(call!.body!)).toEqual({ ids: [2, 1] });
  });

  it('409 TECH_STACK_ORDER_OUTDATED는 본문의 items(categories가 아니다)를 담는다', async () => {
    const current = [techStack(1), techStack(2), techStack(3)];
    http.respondWith((call) =>
      jsonResponse(409, {
        statusCode: 409,
        code: 'TECH_STACK_ORDER_OUTDATED',
        message: 'TECH_STACK_ORDER_OUTDATED',
        path: call.path,
        timestamp: new Date(0).toISOString(),
        items: current,
      }),
    );
    const { reorderTechStacks, TechStackApiError } = await loadApi();

    const failure = await reorderTechStacks([2, 1]).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(TechStackApiError);
    expect(failure).toMatchObject({
      status: 409,
      code: 'TECH_STACK_ORDER_OUTDATED',
      items: current,
    });
  });

  it('409여도 본문에 items가 없으면 items는 비어 있다(오류 본문을 믿지 않는다)', async () => {
    http.respondWith(() => errorResponse(409, 'TECH_STACK_ORDER_OUTDATED'));
    const { reorderTechStacks } = await loadApi();

    const failure = (await reorderTechStacks([2, 1]).catch((error: unknown) => error)) as {
      items?: unknown;
    };

    expect(failure.items).toBeUndefined();
  });
});

describe('deleteTechStack: DELETE /api/admin/tech-stacks/{id}', () => {
  it('쿼리 없이 보내고 204면 값 없이 끝난다', async () => {
    http.respondWith(() => emptyResponse(204));
    const { deleteTechStack } = await loadApi();

    await expect(deleteTechStack(4)).resolves.toBeUndefined();

    const [call] = http.calls;
    expect(call!.method).toBe('DELETE');
    expect(call!.path).toBe(`${TECH_STACKS_PATH}/4`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
  });

  it('404 TECH_STACK_NOT_FOUND는 TechStackApiError다', async () => {
    http.respondWith(() => errorResponse(404, 'TECH_STACK_NOT_FOUND'));
    const { deleteTechStack, TechStackApiError } = await loadApi();

    const failure = await deleteTechStack(4).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(TechStackApiError);
    expect(failure).toMatchObject({
      status: 404,
      code: 'TECH_STACK_NOT_FOUND',
      isSignedOut: false,
    });
  });

  it('500도 TechStackApiError다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    const { deleteTechStack } = await loadApi();

    const failure = await deleteTechStack(4).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 500, isSignedOut: false });
  });
});

describe('401 (규약 6·8·15·16)', () => {
  it('변경 요청의 401은 isSignedOut이다(adminApi가 로그인으로 보내는 중이라 화면은 안내하지 않는다)', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { updateTechStack } = await loadApi();

    const failure = await updateTechStack(3, { name: 'x' }).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
  });
});
