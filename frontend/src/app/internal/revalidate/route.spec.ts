import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M3-09 ① 선작성: POST /internal/revalidate (캐시 갱신 수신) 계약.
 * 구현 전이라 동적 import 한다. next/cache와 env는 모의하고 호출 인자·응답을 확인한다 (지시서 규약 2~2-c).
 */

const revalidateTagMock = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ revalidateTag: revalidateTagMock }));
vi.mock('server-only', () => ({}));

// 명백한 더미 비밀값(32자 이상). 실제 값이 아니다.
const SHARED_DUMMY = 'dummy-revalidate-shared-0123456789';
vi.mock('@/lib/env', () => ({ env: { server: { REVALIDATE_SECRET: SHARED_DUMMY } } }));

const AUTH_HEADER_NAME = 'x-revalidate-secret';
const URL_DUMMY = 'http://web.dummy.invalid/internal/revalidate';
const MAX_TAGS = 50;
const MAX_TAG_LENGTH = 200;

type RouteModule = { POST?: (request: Request) => Promise<Response>; GET?: unknown };

async function loadRoute(): Promise<RouteModule> {
  const path = './route';
  return (await import(/* @vite-ignore */ path)) as RouteModule;
}

function postRequest(body: unknown, headers: Record<string, string> = {}): Request {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request(URL_DUMMY, { method: 'POST', headers, body: raw });
}

const authorized = { [AUTH_HEADER_NAME]: SHARED_DUMMY };

async function call(request: Request): Promise<Response> {
  const { POST } = await loadRoute();
  if (!POST) throw new Error('POST 핸들러가 없다');
  return POST(request);
}

const tagsOf = (count: number) => Array.from({ length: count }, (_, i) => `tag-${i}`);

let consoleSpies: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => {}),
  );
});

describe('POST /internal/revalidate: 인증', () => {
  it('헤더가 없으면 401 UNAUTHORIZED 이고 만료하지 않는다', async () => {
    const response = await call(postRequest({ tags: ['posts'] }));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'UNAUTHORIZED' });
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it.each([
    ['틀린 값(같은 길이)', SHARED_DUMMY.replace(/.$/, 'X')],
    ['짧은 값', 'short'],
    ['긴 값', `${SHARED_DUMMY}-extra-suffix`],
    ['빈 값', ''],
  ])(
    '%s 이면 401 이고 만료하지 않으며 응답·로그에 받은 값과 비밀값이 없다',
    async (_name, given) => {
      const response = await call(postRequest({ tags: ['posts'] }, { [AUTH_HEADER_NAME]: given }));
      const text = await response.text();

      expect(response.status).toBe(401);
      expect(JSON.parse(text)).toEqual({ error: 'UNAUTHORIZED' });
      expect(revalidateTagMock).not.toHaveBeenCalled();
      expect(text).not.toContain(SHARED_DUMMY);
      const logged = JSON.stringify(consoleSpies.flatMap((spy) => spy.mock.calls));
      expect(logged).not.toContain(SHARED_DUMMY);
      if (given) expect(logged).not.toContain(given);
    },
  );

  it('인증에 실패하면 본문을 읽지 않는다(본문을 읽기 전에 검사한다)', async () => {
    const request = postRequest({ tags: ['posts'] }, { [AUTH_HEADER_NAME]: 'wrong-dummy-value' });

    await call(request);

    expect(request.bodyUsed).toBe(false);
  });

  it('인증이 틀리면 본문이 잘못돼도 400이 아니라 401 이다', async () => {
    const response = await call(postRequest('not json'));

    expect(response.status).toBe(401);
  });

  it('401 응답은 Cache-Control: no-store 이다', async () => {
    const response = await call(postRequest({ tags: ['posts'] }));

    expect(response.headers.get('cache-control')).toContain('no-store');
  });
});

describe('POST /internal/revalidate: 본문 검사', () => {
  const longTag = 'a'.repeat(MAX_TAG_LENGTH + 1);
  it.each<[string, unknown]>([
    ['JSON이 아님', 'not json {'],
    ['빈 본문', ''],
    ['tags 없음', {}],
    ['tags 가 빈 배열', { tags: [] }],
    ['tags 가 배열이 아님', { tags: 'posts' }],
    ['tags 가 51개', { tags: tagsOf(MAX_TAGS + 1) }],
    ['문자열이 아닌 태그', { tags: [1] }],
    ['null 태그', { tags: [null] }],
    ['빈 문자열 태그', { tags: [''] }],
    ['201자 태그', { tags: [longTag] }],
    ['공백 포함 태그', { tags: ['po sts'] }],
    ['탭 포함 태그', { tags: ['po\tsts'] }],
    ['줄바꿈 포함 태그', { tags: ['po\nsts'] }],
    ['제어 문자 포함 태그', { tags: ['po\u0001sts'] }],
    ['배열 본문', ['posts']],
    ['유효 태그와 잘못된 태그가 섞임', { tags: ['posts', ''] }],
  ])('%s 이면 400 INVALID_BODY 이고 아무 태그도 만료하지 않는다', async (_name, body) => {
    const response = await call(postRequest(body, authorized));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'INVALID_BODY' });
    expect(revalidateTagMock).not.toHaveBeenCalled();
    expect(response.headers.get('cache-control')).toContain('no-store');
  });
});

describe('POST /internal/revalidate: 만료', () => {
  it('맞는 비밀값이면 태그마다 (tag, { expire: 0 }) 으로 한 번씩 만료하고 200 으로 처리한 태그를 돌려준다', async () => {
    const response = await call(postRequest({ tags: ['posts', 'post:hello'] }, authorized));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ revalidated: ['posts', 'post:hello'] });
    expect(revalidateTagMock).toHaveBeenCalledTimes(2);
    expect(revalidateTagMock).toHaveBeenNthCalledWith(1, 'posts', { expire: 0 });
    expect(revalidateTagMock).toHaveBeenNthCalledWith(2, 'post:hello', { expire: 0 });
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it('같은 태그가 여러 번 오면 한 번만 처리하고 받은 순서를 유지한다', async () => {
    const response = await call(
      postRequest({ tags: ['posts', 'projects', 'posts', 'projects', 'profile'] }, authorized),
    );

    expect(await response.json()).toEqual({ revalidated: ['posts', 'projects', 'profile'] });
    expect(revalidateTagMock.mock.calls).toEqual([
      ['posts', { expire: 0 }],
      ['projects', { expire: 0 }],
      ['profile', { expire: 0 }],
    ]);
  });

  it('모르는 태그도 허용 목록 없이 처리한다', async () => {
    const response = await call(postRequest({ tags: ['unknown-tag-dummy'] }, authorized));

    expect(response.status).toBe(200);
    expect(revalidateTagMock).toHaveBeenCalledWith('unknown-tag-dummy', { expire: 0 });
  });

  it('경계값(태그 50개, 200자 태그)은 통과한다', async () => {
    const response = await call(postRequest({ tags: tagsOf(MAX_TAGS) }, authorized));
    expect(response.status).toBe(200);
    expect(revalidateTagMock).toHaveBeenCalledTimes(MAX_TAGS);

    revalidateTagMock.mockClear();
    const edge = await call(postRequest({ tags: ['a'.repeat(MAX_TAG_LENGTH)] }, authorized));
    expect(edge.status).toBe(200);
    expect(revalidateTagMock).toHaveBeenCalledTimes(1);
  });

  it('성공 응답에도 비밀값을 담지 않고 로그에 남기지 않는다', async () => {
    const response = await call(postRequest({ tags: ['posts'] }, authorized));

    expect(await response.text()).not.toContain(SHARED_DUMMY);
    expect(JSON.stringify(consoleSpies.flatMap((spy) => spy.mock.calls))).not.toContain(
      SHARED_DUMMY,
    );
  });
});

describe('POST /internal/revalidate: 메서드', () => {
  it('POST 만 내보낸다(GET 등은 Next 기본 응답)', async () => {
    const route = await loadRoute();

    expect(route.POST).toBeTypeOf('function');
    expect(route.GET).toBeUndefined();
  });
});
