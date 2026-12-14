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
  type RecordedCall,
} from '../../../../test/admin/browser-mocks';

/**
 * M3-18 ① 선작성: 관리자 카테고리 API (지시서 규약 14·15, "테스트 대상 인터페이스" category-api.ts).
 * - 모두 adminApi + CSRF 헤더 + 쿠키(credentials include). 실패는 CategoryApiError(status·code·counts·categories·isSignedOut).
 * - 삭제는 postAction 옵션에 따라 쿼리가 달라진다(UNSET / MOVE+targetCategoryId / DELETE_POSTS+expectedPostCount).
 */

const http = installHttpMock();

const CATEGORIES_PATH = '/api/admin/categories';
const REFRESH_PATH = '/api/auth/refresh';

const category = (id: number, name = `분류${id}`) => ({
  id,
  name,
  slug: `slug-${id}`,
  sortOrder: id,
  isActive: true,
  postCount: 0,
  draftOnlyCount: 0,
});

type DeleteOptions =
  | { postAction: 'UNSET' }
  | { postAction: 'MOVE'; targetCategoryId: number }
  | { postAction: 'DELETE_POSTS'; expectedPostCount: number };

interface CategoryApiModule {
  CATEGORY_QUERY_KEY: readonly string[];
  CategoryApiError: new (
    status: number,
    code?: string,
    extra?: unknown,
  ) => Error & {
    status: number;
    code?: string;
    counts?: { postCount: number; draftOnlyCount: number };
    categories?: unknown[];
    isSignedOut: boolean;
  };
  fetchAdminCategories(): Promise<unknown[]>;
  createCategory(input: { name: string; slug?: string; isActive: boolean }): Promise<unknown>;
  updateCategory(
    id: number,
    patch: { name?: string; slug?: string; isActive?: boolean },
  ): Promise<unknown>;
  reorderCategories(ids: number[]): Promise<unknown[]>;
  deleteCategory(id: number, options?: DeleteOptions): Promise<void>;
}

async function loadApi(): Promise<CategoryApiModule> {
  const path = './category-api';
  return (await import(/* @vite-ignore */ path)) as CategoryApiModule;
}

const queryOf = (call: RecordedCall) => new URL(call.path, 'http://localhost').searchParams;

let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/categories');
});

afterEach(() => location.restore());

describe('CATEGORY_QUERY_KEY (규약 14)', () => {
  it('["admin","categories"]다', async () => {
    const api = await loadApi();

    expect(api.CATEGORY_QUERY_KEY).toEqual(['admin', 'categories']);
  });
});

describe('fetchAdminCategories: GET /api/admin/categories', () => {
  it('목록을 서버 순서 그대로 돌려주고 쿠키를 싣는다', async () => {
    const body = [category(2), category(1)];
    http.respondWith(() => jsonResponse(200, body));
    const { fetchAdminCategories } = await loadApi();

    await expect(fetchAdminCategories()).resolves.toEqual(body);

    const [call] = http.calls;
    expect(call!.method).toBe('GET');
    expect(call!.path).toBe(CATEGORIES_PATH);
    expect(call!.credentials).toBe('include');
  });

  it('실패는 CategoryApiError(status·code)로 던진다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    const { fetchAdminCategories, CategoryApiError } = await loadApi();

    const failure = await fetchAdminCategories().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(CategoryApiError);
    expect(failure).toMatchObject({ status: 500, code: 'INTERNAL_ERROR', isSignedOut: false });
  });
});

describe('createCategory: POST /api/admin/categories', () => {
  it('이름·활성만 보내면 slug 없이 본문을 보내고 CSRF 헤더를 싣는다', async () => {
    http.respondWith(() => jsonResponse(201, category(7, '새 분류')));
    const { createCategory } = await loadApi();

    const created = await createCategory({ name: '새 분류', isActive: true });

    expect(created).toEqual(category(7, '새 분류'));
    const [call] = http.calls;
    expect(call!.method).toBe('POST');
    expect(call!.path).toBe(CATEGORIES_PATH);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
    expect(JSON.parse(call!.body!)).toEqual({ name: '새 분류', isActive: true });
  });

  it('slug와 비활성도 그대로 보낸다', async () => {
    http.respondWith(() => jsonResponse(201, category(8)));
    const { createCategory } = await loadApi();

    await createCategory({ name: '값', slug: 'my-slug', isActive: false });

    expect(JSON.parse(http.calls[0]!.body!)).toEqual({
      name: '값',
      slug: 'my-slug',
      isActive: false,
    });
  });

  it.each(['CATEGORY_NAME_TAKEN', 'CATEGORY_SLUG_TAKEN'])(
    '409 %s는 상태·코드를 담은 CategoryApiError다',
    async (code) => {
      http.respondWith(() => errorResponse(409, code));
      const { createCategory, CategoryApiError } = await loadApi();

      const failure = await createCategory({ name: 'x', isActive: true }).catch(
        (error: unknown) => error,
      );

      expect(failure).toBeInstanceOf(CategoryApiError);
      expect(failure).toMatchObject({ status: 409, code });
    },
  );

  it('400 VALIDATION_FAILED도 CategoryApiError다', async () => {
    http.respondWith(() => errorResponse(400, 'VALIDATION_FAILED'));
    const { createCategory } = await loadApi();

    const failure = await createCategory({ name: 'x', isActive: true }).catch(
      (error: unknown) => error,
    );

    expect(failure).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
  });
});

describe('updateCategory: PATCH /api/admin/categories/{id}', () => {
  it('보낸 필드만 본문에 싣는다(이름만 보내면 slug·isActive는 없다)', async () => {
    http.respondWith(() => jsonResponse(200, category(3, '바뀜')));
    const { updateCategory } = await loadApi();

    await updateCategory(3, { name: '바뀜' });

    const [call] = http.calls;
    expect(call!.method).toBe('PATCH');
    expect(call!.path).toBe(`${CATEGORIES_PATH}/3`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(JSON.parse(call!.body!)).toEqual({ name: '바뀜' });
  });

  it('isActive: false도 보낸다(false를 버리지 않는다)', async () => {
    http.respondWith(() => jsonResponse(200, category(3)));
    const { updateCategory } = await loadApi();

    await updateCategory(3, { isActive: false });

    expect(JSON.parse(http.calls[0]!.body!)).toEqual({ isActive: false });
  });

  it('404 CATEGORY_NOT_FOUND는 CategoryApiError다', async () => {
    http.respondWith(() => errorResponse(404, 'CATEGORY_NOT_FOUND'));
    const { updateCategory } = await loadApi();

    const failure = await updateCategory(9, { name: 'x' }).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 404, code: 'CATEGORY_NOT_FOUND' });
  });

  it('409 이름·slug 중복 코드를 그대로 담는다', async () => {
    http.respondWith(() => errorResponse(409, 'CATEGORY_NAME_TAKEN'));
    const { updateCategory } = await loadApi();

    const failure = await updateCategory(3, { name: 'x' }).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 409, code: 'CATEGORY_NAME_TAKEN' });
  });
});

describe('reorderCategories: PATCH /api/admin/categories/order', () => {
  it('ids를 본문으로 보내고 응답 목록을 돌려준다', async () => {
    const body = [category(2), category(1)];
    http.respondWith(() => jsonResponse(200, body));
    const { reorderCategories } = await loadApi();

    await expect(reorderCategories([2, 1])).resolves.toEqual(body);

    const [call] = http.calls;
    expect(call!.method).toBe('PATCH');
    expect(call!.path).toBe(`${CATEGORIES_PATH}/order`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(JSON.parse(call!.body!)).toEqual({ ids: [2, 1] });
  });

  it('409 CATEGORY_ORDER_OUTDATED는 본문의 categories를 담는다', async () => {
    const current = [category(1), category(2), category(3)];
    http.respondWith((call) =>
      jsonResponse(409, {
        statusCode: 409,
        code: 'CATEGORY_ORDER_OUTDATED',
        message: 'CATEGORY_ORDER_OUTDATED',
        path: call.path,
        timestamp: new Date(0).toISOString(),
        categories: current,
      }),
    );
    const { reorderCategories, CategoryApiError } = await loadApi();

    const failure = await reorderCategories([2, 1]).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(CategoryApiError);
    expect(failure).toMatchObject({
      status: 409,
      code: 'CATEGORY_ORDER_OUTDATED',
      categories: current,
    });
  });
});

describe('deleteCategory: DELETE /api/admin/categories/{id}', () => {
  it('옵션이 없으면 쿼리 없이 보내고 204면 값 없이 끝난다', async () => {
    http.respondWith(() => emptyResponse(204));
    const { deleteCategory } = await loadApi();

    await expect(deleteCategory(4)).resolves.toBeUndefined();

    const [call] = http.calls;
    expect(call!.method).toBe('DELETE');
    expect(call!.path).toBe(`${CATEGORIES_PATH}/4`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
  });

  it('UNSET이면 postAction=UNSET만 보낸다', async () => {
    http.respondWith(() => emptyResponse(204));
    const { deleteCategory } = await loadApi();

    await deleteCategory(4, { postAction: 'UNSET' });

    const query = queryOf(http.calls[0]!);
    expect(query.get('postAction')).toBe('UNSET');
    expect(query.has('targetCategoryId')).toBe(false);
    expect(query.has('expectedPostCount')).toBe(false);
  });

  it('MOVE이면 postAction=MOVE&targetCategoryId를 보낸다', async () => {
    http.respondWith(() => emptyResponse(204));
    const { deleteCategory } = await loadApi();

    await deleteCategory(4, { postAction: 'MOVE', targetCategoryId: 9 });

    const query = queryOf(http.calls[0]!);
    expect(query.get('postAction')).toBe('MOVE');
    expect(query.get('targetCategoryId')).toBe('9');
    expect(query.has('expectedPostCount')).toBe(false);
  });

  it('DELETE_POSTS이면 postAction=DELETE_POSTS&expectedPostCount를 보낸다(0도 보낸다)', async () => {
    http.respondWith(() => emptyResponse(204));
    const { deleteCategory } = await loadApi();

    await deleteCategory(4, { postAction: 'DELETE_POSTS', expectedPostCount: 0 });

    const query = queryOf(http.calls[0]!);
    expect(query.get('postAction')).toBe('DELETE_POSTS');
    expect(query.get('expectedPostCount')).toBe('0');
    expect(query.has('targetCategoryId')).toBe(false);
  });

  it.each(['CATEGORY_HAS_POSTS', 'CATEGORY_POSTS_CHANGED'])(
    '409 %s는 본문의 postCount·draftOnlyCount를 counts로 담는다',
    async (code) => {
      http.respondWith((call) =>
        jsonResponse(409, {
          statusCode: 409,
          code,
          message: code,
          path: call.path,
          timestamp: new Date(0).toISOString(),
          postCount: 5,
          draftOnlyCount: 2,
        }),
      );
      const { deleteCategory, CategoryApiError } = await loadApi();

      const failure = await deleteCategory(4).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(CategoryApiError);
      expect(failure).toMatchObject({
        status: 409,
        code,
        counts: { postCount: 5, draftOnlyCount: 2 },
      });
    },
  );

  it('404·400은 상태·코드만 담고 counts·categories는 없다', async () => {
    http.respondWith(() => errorResponse(404, 'CATEGORY_NOT_FOUND'));
    const { deleteCategory } = await loadApi();

    const failure = await deleteCategory(4).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 404, code: 'CATEGORY_NOT_FOUND' });
    expect((failure as { counts?: unknown }).counts).toBeUndefined();
    expect((failure as { categories?: unknown }).categories).toBeUndefined();
  });

  it('401 → refresh 실패면 로그인으로 이동하고 isSignedOut인 CategoryApiError를 던진다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { deleteCategory, CategoryApiError } = await loadApi();

    const failure = await deleteCategory(4).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(CategoryApiError);
    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
    expect(http.callsTo(REFRESH_PATH, 'POST')).toHaveLength(1);
    expect(location.visits.some((visit) => visit.startsWith('/admin/login'))).toBe(true);
  });
});

describe('CategoryApiError.isSignedOut', () => {
  it('401일 때만 true다', async () => {
    const { CategoryApiError } = await loadApi();

    expect(new CategoryApiError(401).isSignedOut).toBe(true);
    expect(new CategoryApiError(403).isSignedOut).toBe(false);
    expect(new CategoryApiError(500).isSignedOut).toBe(false);
  });
});

describe('post-api의 fetchAdminCategories (규약 15, 동작 불변)', () => {
  it('같은 요청을 보내고 같은 목록을 돌려준다', async () => {
    const body = [category(1), category(2)];
    http.respondWith(() => jsonResponse(200, body));
    const path = '../../admin-posts/lib/post-api';
    const postApi = (await import(/* @vite-ignore */ path)) as {
      fetchAdminCategories(): Promise<unknown[]>;
    };

    await expect(postApi.fetchAdminCategories()).resolves.toEqual(body);

    expect(http.calls[0]!.path).toBe(CATEGORIES_PATH);
  });
});
