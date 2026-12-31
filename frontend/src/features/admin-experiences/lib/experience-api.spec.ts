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
 * M4-09 ① 선작성: 관리자 경력 API (지시서 "계약 기준"·"테스트 대상 인터페이스" experience-api.ts).
 * - 모두 adminApi + CSRF 헤더 + 쿠키(credentials include). 실패는 ExperienceApiError(status·code·items·isSignedOut).
 * - 순서 409 EXPERIENCE_ORDER_OUTDATED의 최신 목록은 본문 `items`다.
 * - PATCH는 보낸 필드만 싣고 endedOn·logoUrl은 null로 비운다.
 */

const http = installHttpMock();

const LIST = '/api/admin/experiences';

const experience = (id: number, company = `회사${id}`) => ({
  id,
  company,
  role: '직함',
  startedOn: '2020-01-01',
  endedOn: null,
  description: '설명',
  logoUrl: null,
  sortOrder: id,
});

interface ExperienceApiModule {
  EXPERIENCE_QUERY_KEY: readonly string[];
  ExperienceApiError: new (
    status: number,
    code?: string,
    items?: unknown[],
  ) => Error & { status: number; code?: string; items?: unknown[]; isSignedOut: boolean };
  fetchAdminExperiences(): Promise<unknown[]>;
  createExperience(input: Record<string, unknown>): Promise<unknown>;
  updateExperience(id: number, patch: Record<string, unknown>): Promise<unknown>;
  reorderExperiences(ids: number[]): Promise<unknown[]>;
  deleteExperience(id: number): Promise<void>;
}

async function loadApi(): Promise<ExperienceApiModule> {
  const path = './experience-api';
  return (await import(/* @vite-ignore */ path)) as ExperienceApiModule;
}

let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  location = mockLocation('/admin/experiences');
});

afterEach(() => location.restore());

describe('EXPERIENCE_QUERY_KEY (규약 15)', () => {
  it('["admin","experiences"]다', async () => {
    const api = await loadApi();

    expect(api.EXPERIENCE_QUERY_KEY).toEqual(['admin', 'experiences']);
  });
});

describe('fetchAdminExperiences: GET /api/admin/experiences', () => {
  it('목록을 서버 순서 그대로 돌려주고 쿠키를 싣는다', async () => {
    const body = [experience(2), experience(1)];
    http.respondWith(() => jsonResponse(200, body));
    const { fetchAdminExperiences } = await loadApi();

    await expect(fetchAdminExperiences()).resolves.toEqual(body);

    const [call] = http.calls;
    expect(call!.method).toBe('GET');
    expect(call!.path).toBe(LIST);
    expect(call!.credentials).toBe('include');
  });

  it('실패는 ExperienceApiError(status·code)로 던진다', async () => {
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));
    const { fetchAdminExperiences, ExperienceApiError } = await loadApi();

    const failure = await fetchAdminExperiences().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ExperienceApiError);
    expect(failure).toMatchObject({ status: 500, code: 'INTERNAL_ERROR', isSignedOut: false });
  });

  it('401이면 isSignedOut이 true다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { fetchAdminExperiences } = await loadApi();

    const failure = await fetchAdminExperiences().catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
  });
});

describe('createExperience: POST /api/admin/experiences', () => {
  it('받은 입력을 그대로 본문으로 보내고 CSRF 헤더·쿠키를 싣는다', async () => {
    http.respondWith(() => jsonResponse(201, experience(7, '새 회사')));
    const { createExperience } = await loadApi();
    const input = {
      company: '새 회사',
      role: '직함',
      startedOn: '2024-01-01',
      description: '설명',
      endedOn: '2024-06-30',
      logoUrl: '/uploads/2026/12/a.png',
    };

    await expect(createExperience(input)).resolves.toEqual(experience(7, '새 회사'));

    const [call] = http.calls;
    expect(call!.method).toBe('POST');
    expect(call!.path).toBe(LIST);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
    expect(JSON.parse(call!.body!)).toEqual(input);
  });

  it('endedOn·logoUrl이 없으면 본문에도 없다', async () => {
    http.respondWith(() => jsonResponse(201, experience(8)));
    const { createExperience } = await loadApi();

    await createExperience({ company: 'a', role: 'b', startedOn: '2024-01-01', description: 'c' });

    expect(JSON.parse(http.calls[0]!.body!)).toEqual({
      company: 'a',
      role: 'b',
      startedOn: '2024-01-01',
      description: 'c',
    });
  });

  it('400은 ExperienceApiError다', async () => {
    http.respondWith(() => errorResponse(400, 'VALIDATION_FAILED'));
    const { createExperience, ExperienceApiError } = await loadApi();

    const failure = await createExperience({}).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ExperienceApiError);
    expect(failure).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
  });
});

describe('updateExperience: PATCH /api/admin/experiences/{id}', () => {
  it('보낸 필드만 본문에 싣는다', async () => {
    http.respondWith(() => jsonResponse(200, experience(3, '바뀜')));
    const { updateExperience } = await loadApi();

    await updateExperience(3, { company: '바뀜' });

    const [call] = http.calls;
    expect(call!.method).toBe('PATCH');
    expect(call!.path).toBe(`${LIST}/3`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(JSON.parse(call!.body!)).toEqual({ company: '바뀜' });
  });

  it('endedOn: null·logoUrl: null도 버리지 않고 보낸다(비우기)', async () => {
    http.respondWith(() => jsonResponse(200, experience(3)));
    const { updateExperience } = await loadApi();

    await updateExperience(3, { endedOn: null, logoUrl: null });

    expect(JSON.parse(http.calls[0]!.body!)).toEqual({ endedOn: null, logoUrl: null });
  });

  it('404 EXPERIENCE_NOT_FOUND는 ExperienceApiError다', async () => {
    http.respondWith(() => errorResponse(404, 'EXPERIENCE_NOT_FOUND'));
    const { updateExperience } = await loadApi();

    const failure = await updateExperience(9, { role: 'x' }).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 404, code: 'EXPERIENCE_NOT_FOUND' });
  });

  it('400(저장된 값과 합쳐 종료일 < 시작일)도 ExperienceApiError다', async () => {
    http.respondWith(() => errorResponse(400, 'VALIDATION_FAILED'));
    const { updateExperience } = await loadApi();

    const failure = await updateExperience(3, { startedOn: '2030-01-01' }).catch(
      (error: unknown) => error,
    );

    expect(failure).toMatchObject({ status: 400 });
  });
});

describe('reorderExperiences: PATCH /api/admin/experiences/order', () => {
  it('ids를 본문으로 보내고 응답 목록을 돌려준다', async () => {
    const body = [experience(2), experience(1)];
    http.respondWith(() => jsonResponse(200, body));
    const { reorderExperiences } = await loadApi();

    await expect(reorderExperiences([2, 1])).resolves.toEqual(body);

    const [call] = http.calls;
    expect(call!.method).toBe('PATCH');
    expect(call!.path).toBe(`${LIST}/order`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(JSON.parse(call!.body!)).toEqual({ ids: [2, 1] });
  });

  it('409 EXPERIENCE_ORDER_OUTDATED는 본문의 items를 담는다', async () => {
    const current = [experience(1), experience(2), experience(3)];
    http.respondWith((call) =>
      jsonResponse(409, {
        statusCode: 409,
        code: 'EXPERIENCE_ORDER_OUTDATED',
        message: 'EXPERIENCE_ORDER_OUTDATED',
        path: call.path,
        timestamp: new Date(0).toISOString(),
        items: current,
      }),
    );
    const { reorderExperiences, ExperienceApiError } = await loadApi();

    const failure = await reorderExperiences([2, 1]).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ExperienceApiError);
    expect(failure).toMatchObject({
      status: 409,
      code: 'EXPERIENCE_ORDER_OUTDATED',
      items: current,
    });
  });

  it('409여도 본문에 items가 없으면 items는 비어 있다', async () => {
    http.respondWith(() => errorResponse(409, 'EXPERIENCE_ORDER_OUTDATED'));
    const { reorderExperiences } = await loadApi();

    const failure = (await reorderExperiences([2, 1]).catch((error: unknown) => error)) as {
      items?: unknown;
    };

    expect(failure.items).toBeUndefined();
  });
});

describe('deleteExperience: DELETE /api/admin/experiences/{id}', () => {
  it('204면 값 없이 끝나고 CSRF 헤더를 싣는다', async () => {
    http.respondWith(() => emptyResponse(204));
    const { deleteExperience } = await loadApi();

    await expect(deleteExperience(4)).resolves.toBeUndefined();

    const [call] = http.calls;
    expect(call!.method).toBe('DELETE');
    expect(call!.path).toBe(`${LIST}/4`);
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(call!.credentials).toBe('include');
  });

  it('404는 ExperienceApiError(isSignedOut false)다', async () => {
    http.respondWith(() => errorResponse(404, 'EXPERIENCE_NOT_FOUND'));
    const { deleteExperience, ExperienceApiError } = await loadApi();

    const failure = await deleteExperience(4).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ExperienceApiError);
    expect(failure).toMatchObject({
      status: 404,
      code: 'EXPERIENCE_NOT_FOUND',
      isSignedOut: false,
    });
  });

  it('401이면 isSignedOut이다', async () => {
    http.respondWith(() => errorResponse(401, 'UNAUTHORIZED'));
    const { deleteExperience } = await loadApi();

    const failure = await deleteExperience(4).catch((error: unknown) => error);

    expect(failure).toMatchObject({ status: 401, isSignedOut: true });
  });
});
