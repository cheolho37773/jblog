// @vitest-environment node
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_REVALIDATE_EVENTS_PATH,
  ADMIN_REVALIDATE_SEED_PATH,
  createFixtureServer,
} from '../e2e/fixtures/server';
import {
  ADMIN_JWT_ACCESS_DUMMY_FIXTURE,
  accessClaims,
  signAccessJwt,
} from '../e2e/fixtures/admin-auth';

// M3-12b3 ① 선작성: 픽스처 API의 캐시 갱신 실패 이벤트 흉내(e2e/fixtures/server.ts)가 계약·격리 규칙을 지키는지 본다.
// - 이벤트는 jb_at 쿠키의 sid별로 따로 둔다(다른 관리자 E2E 화면에 배너가 뜨지 않게).
// - GET status=FAILED·page·size, POST retry는 CSRF 필요(204 / 404 / 500), 인증 쿠키가 없으면 401.

const KEY = 'unit-test-internal-key-not-secret';
const CSRF = { 'X-Requested-With': 'jblog' };

let server: http.Server;
let base: string;

beforeAll(async () => {
  server = createFixtureServer(KEY);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const cookieOf = (sid: string) =>
  `jb_at=${signAccessJwt(accessClaims({ sid }), ADMIN_JWT_ACCESS_DUMMY_FIXTURE)}`;

async function seed(sid: string, count: number, retry: string[] = []): Promise<string[]> {
  const response = await fetch(`${base}${ADMIN_REVALIDATE_SEED_PATH}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sid, count, retry }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { ids: string[] }).ids;
}

const list = (sid: string, query: string) =>
  fetch(`${base}${ADMIN_REVALIDATE_EVENTS_PATH}?${query}`, { headers: { Cookie: cookieOf(sid) } });

const retry = (sid: string, id: string) =>
  fetch(`${base}${ADMIN_REVALIDATE_EVENTS_PATH}/${id}/retry`, {
    method: 'POST',
    headers: { Cookie: cookieOf(sid), ...CSRF },
  });

describe('픽스처 API: 캐시 갱신 실패 이벤트', () => {
  it('sid별로 격리된다 — 다른 sid의 목록에는 보이지 않고 건수 0이다', async () => {
    await seed('sid-a', 3);

    const mine = await (await list('sid-a', 'status=FAILED&page=1&size=1')).json();
    const other = await (await list('sid-b', 'status=FAILED&page=1&size=1')).json();

    expect(mine).toMatchObject({ totalItems: 3, totalPages: 3, page: 1, size: 1 });
    expect(other).toMatchObject({ totalItems: 0, items: [] });
  });

  it('page·size를 지키고 status가 FAILED가 아니면 빈 목록이다', async () => {
    const ids = await seed('sid-page', 5);

    const second = (await (await list('sid-page', 'status=FAILED&page=2&size=2')).json()) as {
      items: Array<{ id: string; status: string }>;
      totalPages: number;
    };
    const done = (await (await list('sid-page', 'status=DONE&page=1&size=50')).json()) as {
      totalItems: number;
    };

    expect(second.items.map((event) => event.id)).toEqual([ids[2], ids[3]]);
    expect(second.items.every((event) => event.status === 'FAILED')).toBe(true);
    expect(second.totalPages).toBe(3);
    expect(done.totalItems).toBe(0);
  });

  it('retry: ok는 204로 목록에서 빠지고, gone은 404로 빠지고, error는 500으로 남는다', async () => {
    const [okId, goneId, errorId] = await seed('sid-retry', 3, ['ok', 'gone', 'error']);

    expect((await retry('sid-retry', okId!)).status).toBe(204);
    expect((await retry('sid-retry', goneId!)).status).toBe(404);
    expect((await retry('sid-retry', errorId!)).status).toBe(500);
    expect((await retry('sid-retry', okId!)).status).toBe(404);

    const left = (await (await list('sid-retry', 'status=FAILED&page=1&size=50')).json()) as {
      items: Array<{ id: string }>;
    };
    expect(left.items.map((event) => event.id)).toEqual([errorId]);
    const inspected = await fetch(`${base}${ADMIN_REVALIDATE_SEED_PATH}?sid=sid-retry`);
    expect(((await inspected.json()) as { retryCalls: string[] }).retryCalls).toEqual([
      okId,
      goneId,
      errorId,
    ]);
  });

  it('인증 쿠키가 없으면 401, retry에 CSRF 헤더가 없으면 403이다', async () => {
    const [id] = await seed('sid-auth', 1);

    expect((await fetch(`${base}${ADMIN_REVALIDATE_EVENTS_PATH}?status=FAILED`)).status).toBe(401);
    const noCsrf = await fetch(`${base}${ADMIN_REVALIDATE_EVENTS_PATH}/${id}/retry`, {
      method: 'POST',
      headers: { Cookie: cookieOf('sid-auth') },
    });
    expect(noCsrf.status).toBe(403);
  });

  it('DELETE 시험 도구는 그 sid의 이벤트만 지운다', async () => {
    await seed('sid-clean', 2);
    await seed('sid-keep', 2);

    const cleared = await fetch(`${base}${ADMIN_REVALIDATE_SEED_PATH}?sid=sid-clean`, {
      method: 'DELETE',
    });

    expect(cleared.status).toBe(204);
    const gone = (await (await list('sid-clean', 'status=FAILED')).json()) as {
      totalItems: number;
    };
    const kept = (await (await list('sid-keep', 'status=FAILED')).json()) as { totalItems: number };
    expect(gone.totalItems).toBe(0);
    expect(kept.totalItems).toBe(2);
  });
});
