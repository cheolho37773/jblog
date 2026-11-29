import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { DUMMY_JWT_ACCESS, OTHER_GITHUB_ID, TEST_ADMIN_GITHUB_ID } from './fixtures/auth-env';
import {
  appOptionsWith,
  CACHE_CONTROL_PRIVATE_NO_STORE,
  CSRF_HEADER,
  CSRF_VALUE,
  decodeJwt,
  discardLogs,
  FakeGithubOAuthClient,
  sha256Encodings,
  signHs256,
} from './fixtures/auth-http';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import {
  createTestSession,
  expectAuthCookiesCleared,
  type IssuedSession,
  LOGOUT_PATH,
  logoutCall,
  ME_PATH,
  refreshCall,
  SECURITY_PATH,
  SESSIONS_PATH,
  sessionFrom,
  sidOf,
  withAccess,
} from './fixtures/auth-session';
import { expectErrorShape } from './fixtures/error-body';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-03 세션 식별(sid)·me·로그아웃·보안 화면 (지시서 동작 규약 1·4·5·6·7·8, 접근 통제 04 §1.3·§1.5).
// 로그인은 TestAuthModule 로 만든다. 같은 관리자로 여러 번 로그인하면 활성 세션(RefreshToken 행)이 여럿 생긴다.

const OK = 200;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const RECENT_LOGIN_LIMIT = 20;
const SEEDED_LOGIN_AUDITS = 25;
const ME_KEYS = ['avatarUrl', 'githubLogin', 'id'];
const LOGIN_AUDIT_KEYS = ['createdAt', 'githubLogin', 'id', 'result', 'userAgent'];
const SESSION_KEYS = ['createdAt', 'current', 'expiresAt', 'id'];
const ISO_8601_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const DUMMY_IP_HASH = 'a'.repeat(64);
const DUMMY_AVATAR_URL = 'https://avatars.example.test/u/1';

interface SessionBody {
  id: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

describe('세션 식별·me·로그아웃·보안 화면 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    const github = new FakeGithubOAuthClient({
      id: TEST_ADMIN_GITHUB_ID,
      login: 'x',
      avatarUrl: null,
    });
    app = await createApp(
      createAuthIntegrationEnv(db.databaseUrl),
      appOptionsWith(github, discardLogs()),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    await resetDatabase(db.prisma);
  });

  // ---------- 도우미 ----------

  function tokenRow(refresh: string) {
    return db.prisma.refreshToken.findFirstOrThrow({
      where: { tokenHash: { in: sha256Encodings(refresh) } },
    });
  }

  function userByGithubId(githubId: string) {
    return db.prisma.user.findUniqueOrThrow({ where: { githubId: BigInt(githubId) } });
  }

  async function activeTokenIds(userId: string): Promise<string[]> {
    const rows = await db.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((row) => row.id);
  }

  function getMe(access: string): request.Test {
    return withAccess(request(app.getHttpServer()).get(ME_PATH), access);
  }

  function getSecurity(access: string): request.Test {
    return withAccess(request(app.getHttpServer()).get(SECURITY_PATH), access);
  }

  function deleteSession(access: string, id: string): request.Test {
    return withAccess(request(app.getHttpServer()).delete(`${SESSIONS_PATH}/${id}`), access).set(
      CSRF_HEADER,
      CSRF_VALUE,
    );
  }

  /** 세션 생성 시각을 지정한다(목록 정렬 확인용). 같은 밀리초에 만들어져 순서가 흔들리지 않게 한다. */
  async function setCreatedAt(refresh: string, createdAt: Date): Promise<string> {
    const row = await tokenRow(refresh);
    await db.prisma.refreshToken.update({ where: { id: row.id }, data: { createdAt } });
    return row.id;
  }

  function resignWithout(access: string, claim: string): string {
    const { header, payload } = decodeJwt(access);
    const rest: Record<string, unknown> = { ...payload };
    delete rest[claim];
    return signHs256(rest, DUMMY_JWT_ACCESS, header);
  }

  function resignWith(access: string, changes: Record<string, unknown>): string {
    const { header, payload } = decodeJwt(access);
    return signHs256({ ...payload, ...changes }, DUMMY_JWT_ACCESS, header);
  }

  function expectUnauthorized(response: request.Response, path: string): void {
    expect(response.status).toBe(UNAUTHORIZED);
    expectErrorShape(response.body, { statusCode: UNAUTHORIZED, code: 'UNAUTHORIZED', path });
  }

  // ---------- 규약 1: sid ----------

  describe('jb_at 의 sid = 현재 RefreshToken.id (규약 1)', () => {
    it('테스트 로그인으로 받은 jb_at 의 sid 는 같이 받은 jb_rt 의 RefreshToken.id 다', async () => {
      const session = await createTestSession(app);

      expect(sidOf(session.access)).toBe((await tokenRow(session.refresh)).id);
    });

    it('로그인할 때마다 다른 sid 를 받는다', async () => {
      const first = await createTestSession(app);
      const second = await createTestSession(app);

      expect(sidOf(first.access)).not.toBe(sidOf(second.access));
    });

    it.each([ME_PATH, SECURITY_PATH])(
      'sid 가 없는 jb_at(올바르게 서명됨)으로 GET %s 는 401 이다',
      async (path) => {
        const session = await createTestSession(app);
        const withoutSid = resignWithout(session.access, 'sid');

        const response = await withAccess(request(app.getHttpServer()).get(path), withoutSid);

        expectUnauthorized(response, path);
      },
    );

    it.each([
      ['UUID 가 아닌 문자열', 'not-a-uuid'],
      ['빈 문자열', ''],
      ['숫자', 12345],
      ['null', null],
    ])('sid 가 %s 인 jb_at 은 401 이다', async (_label, sid) => {
      const session = await createTestSession(app);

      expectUnauthorized(await getMe(resignWith(session.access, { sid })), ME_PATH);
    });

    it('대조군: 발급된 jb_at 을 그대로 다시 서명하면(sid 포함) 200 이다', async () => {
      const session = await createTestSession(app);

      expect((await getMe(resignWith(session.access, {}))).status).toBe(OK);
    });
  });

  // ---------- 규약 5: me ----------

  describe('GET /api/auth/me (규약 5)', () => {
    it('200 MeDto { id, githubLogin, avatarUrl } 를 돌려준다', async () => {
      const session = await createTestSession(app);
      const user = await db.prisma.user.update({
        where: { githubId: BigInt(TEST_ADMIN_GITHUB_ID) },
        data: { avatarUrl: DUMMY_AVATAR_URL },
      });

      const response = await getMe(session.access);

      expect(response.status).toBe(OK);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
      expect(Object.keys(response.body).sort()).toEqual(ME_KEYS);
      expect(response.body).toEqual({
        id: user.id,
        githubLogin: user.githubLogin,
        avatarUrl: DUMMY_AVATAR_URL,
      });
    });

    it('avatarUrl 이 없으면 null 이다', async () => {
      const session = await createTestSession(app);
      await db.prisma.user.update({
        where: { githubId: BigInt(TEST_ADMIN_GITHUB_ID) },
        data: { avatarUrl: null },
      });

      const response = await getMe(session.access);

      expect(response.status).toBe(OK);
      expect(response.body.avatarUrl).toBeNull();
    });
  });

  // ---------- 규약 4·7: 로그아웃 ----------

  describe('POST /api/auth/logout (규약 4)', () => {
    it('jb_rt 가 가리키는 토큰만 폐기(replacedById 없음)하고 jb_at·jb_rt 를 지운 뒤 204', async () => {
      const current = await createTestSession(app);
      const otherDevice = await createTestSession(app);
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);

      const response = await logoutCall(app, current.refresh);

      expect(response.status).toBe(NO_CONTENT);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
      expectAuthCookiesCleared(response);
      const revoked = await tokenRow(current.refresh);
      expect(revoked.revokedAt).not.toBeNull();
      expect(revoked.replacedById).toBeNull();
      expect(await activeTokenIds(admin.id)).toEqual([(await tokenRow(otherDevice.refresh)).id]);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(admin.tokenVersion);
    });

    it('일반 로그아웃은 tokenVersion 을 올리지 않으므로 다른 기기의 jb_at 은 계속 통과한다', async () => {
      const current = await createTestSession(app);
      const otherDevice = await createTestSession(app);

      await logoutCall(app, current.refresh);

      expect((await getMe(otherDevice.access)).status).toBe(OK);
    });

    it('jb_rt 가 없어도 204 이고 쿠키를 지운다 (DB 변화 없음)', async () => {
      await createTestSession(app);

      const response = await logoutCall(app);

      expect(response.status).toBe(NO_CONTENT);
      expectAuthCookiesCleared(response);
      expect(await db.prisma.refreshToken.count({ where: { revokedAt: null } })).toBe(1);
    });

    it('모르는 jb_rt 여도 204 이고 쿠키를 지운다', async () => {
      await createTestSession(app);

      const response = await logoutCall(app, 'unknown-refresh-value');

      expect(response.status).toBe(NO_CONTENT);
      expectAuthCookiesCleared(response);
      expect(await db.prisma.refreshToken.count({ where: { revokedAt: null } })).toBe(1);
    });

    it('CSRF 헤더가 없으면 403 이고 토큰을 폐기하지 않는다', async () => {
      const session = await createTestSession(app);

      const response = await request(app.getHttpServer())
        .post(LOGOUT_PATH)
        .set('Cookie', `jb_rt=${session.refresh}`);

      expect(response.status).toBe(FORBIDDEN);
      expect(response.body.code).toBe('CSRF_REQUIRED');
      expect((await tokenRow(session.refresh)).revokedAt).toBeNull();
    });
  });

  describe('POST /api/auth/logout?all=true 모든 기기 로그아웃 (규약 4·7)', () => {
    it('그 사용자의 활성 refresh 를 전부 폐기하고 tokenVersion+1, 쿠키 삭제, 204', async () => {
      const current = await createTestSession(app);
      await createTestSession(app);
      await createTestSession(app);
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);

      const response = await logoutCall(app, current.refresh, { all: true });

      expect(response.status).toBe(NO_CONTENT);
      expectAuthCookiesCleared(response);
      expect(await activeTokenIds(admin.id)).toEqual([]);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(
        admin.tokenVersion + 1,
      );
    });

    it('직후 이미 발급된 jb_at 으로 /api/admin 요청은 401 이다 (즉시 차단)', async () => {
      const current = await createTestSession(app);
      const otherDevice = await createTestSession(app);

      await logoutCall(app, current.refresh, { all: true });

      for (const access of [current.access, otherDevice.access]) {
        expectUnauthorized(await getSecurity(access), SECURITY_PATH);
      }
    });

    it('다른 기기 세션의 jb_rt 로도 더 이상 refresh 할 수 없다', async () => {
      const current = await createTestSession(app);
      const otherDevice = await createTestSession(app);

      await logoutCall(app, current.refresh, { all: true });

      expect((await refreshCall(app, otherDevice.refresh)).status).toBe(UNAUTHORIZED);
    });

    it('다른 사용자의 세션·tokenVersion 은 건드리지 않는다', async () => {
      const current = await createTestSession(app);
      await createTestSession(app, OTHER_GITHUB_ID);
      const other = await userByGithubId(OTHER_GITHUB_ID);

      await logoutCall(app, current.refresh, { all: true });

      expect(await activeTokenIds(other.id)).toHaveLength(1);
      expect((await userByGithubId(OTHER_GITHUB_ID)).tokenVersion).toBe(other.tokenVersion);
    });

    it('jb_rt 로 사용자를 식별할 수 없으면(쿠키 없음·모르는 값) 쿠키만 지우고 204, 아무 세션도 폐기하지 않는다', async () => {
      await createTestSession(app);
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);

      for (const refresh of [undefined, 'unknown-refresh-value']) {
        const response = await logoutCall(app, refresh, { all: true });
        expect(response.status).toBe(NO_CONTENT);
        expectAuthCookiesCleared(response);
      }

      expect(await activeTokenIds(admin.id)).toHaveLength(1);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(admin.tokenVersion);
    });
  });

  // ---------- 규약 6: 보안 화면 ----------

  describe('GET /api/admin/security (규약 6)', () => {
    async function seedLoginAudits(count: number): Promise<Date[]> {
      const base = Date.now() - count * MS_PER_MINUTE;
      const times = Array.from(
        { length: count },
        (_, index) => new Date(base + index * MS_PER_MINUTE),
      );
      // 시각 순서와 삽입 순서를 일부러 어긋나게 넣어, id 순이 아니라 createdAt 순으로 정렬하는지 본다.
      await db.prisma.loginAudit.createMany({
        data: [...times].reverse().map((createdAt, index) => ({
          result: index % 3 === 0 ? 'DENIED' : 'SUCCESS',
          githubId: BigInt(TEST_ADMIN_GITHUB_ID),
          githubLogin: `login-${index}`,
          ipHash: DUMMY_IP_HASH,
          userAgent: index % 2 === 0 ? 'jest-agent' : null,
          createdAt,
        })),
      });
      return times;
    }

    it('200, loginAudits 는 최근 20건(createdAt 내림차순·id 문자열), 계약 필드만 담는다', async () => {
      const session = await createTestSession(app);
      const times = await seedLoginAudits(SEEDED_LOGIN_AUDITS);

      const response = await getSecurity(session.access);

      expect(response.status).toBe(OK);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
      expect(Object.keys(response.body).sort()).toEqual(['loginAudits', 'sessions']);
      const audits = response.body.loginAudits as Record<string, unknown>[];
      expect(audits).toHaveLength(RECENT_LOGIN_LIMIT);
      const newest = times
        .slice(-RECENT_LOGIN_LIMIT)
        .reverse()
        .map((time) => time.toISOString());
      expect(audits.map((audit) => audit.createdAt)).toEqual(newest);
      for (const audit of audits) {
        expect(Object.keys(audit).sort()).toEqual(LOGIN_AUDIT_KEYS);
        expect(typeof audit.id).toBe('string');
        expect(audit.id).toMatch(/^\d+$/);
        expect(['SUCCESS', 'DENIED', 'ERROR']).toContain(audit.result);
      }
    });

    it('loginAudits 가 없으면 빈 배열이다', async () => {
      const session = await createTestSession(app);

      const response = await getSecurity(session.access);

      expect(response.status).toBe(OK);
      expect(response.body.loginAudits).toEqual([]);
    });

    it('sessions 는 그 사용자의 활성 세션만 생성 내림차순으로, current 는 지금 세션 하나만 true 다', async () => {
      const older = await createTestSession(app);
      const newer = await createTestSession(app);
      const olderId = await setCreatedAt(older.refresh, new Date(Date.now() - 2 * MS_PER_MINUTE));
      const newerId = await setCreatedAt(newer.refresh, new Date(Date.now() - MS_PER_MINUTE));

      const fromOlder = await getSecurity(older.access);
      const fromNewer = await getSecurity(newer.access);

      expect([fromOlder.status, fromNewer.status]).toEqual([OK, OK]);
      const sessionsA = fromOlder.body.sessions as SessionBody[];
      expect(sessionsA.map((s) => [s.id, s.current])).toEqual([
        [newerId, false],
        [olderId, true],
      ]);
      const sessionsB = fromNewer.body.sessions as SessionBody[];
      expect(sessionsB.map((s) => [s.id, s.current])).toEqual([
        [newerId, true],
        [olderId, false],
      ]);
      for (const session of sessionsA) {
        expect(Object.keys(session).sort()).toEqual(SESSION_KEYS);
        expect(session.createdAt).toMatch(ISO_8601_UTC);
        expect(session.expiresAt).toMatch(ISO_8601_UTC);
      }
    });

    it('폐기·만료된 세션과 다른 사용자의 세션은 목록에 없다', async () => {
      const current = await createTestSession(app);
      const loggedOut = await createTestSession(app);
      const expired = await createTestSession(app);
      await createTestSession(app, OTHER_GITHUB_ID);
      await logoutCall(app, loggedOut.refresh);
      await db.prisma.refreshToken.update({
        where: { id: (await tokenRow(expired.refresh)).id },
        data: { expiresAt: new Date(Date.now() - MS_PER_SECOND) },
      });

      const response = await getSecurity(current.access);

      expect(response.status).toBe(OK);
      const sessions = response.body.sessions as SessionBody[];
      expect(sessions.map((s) => s.id)).toEqual([(await tokenRow(current.refresh)).id]);
      expect(sessions[0]?.current).toBe(true);
    });

    it('refresh 로 회전한 뒤에는 새 RefreshToken 이 같은 세션을 이어받아 current 다', async () => {
      const original = await createTestSession(app);
      const rotated = await refreshCall(app, original.refresh);
      expect(rotated.status).toBe(NO_CONTENT);
      const nextAccess = sessionFrom(rotated).access;

      const response = await getSecurity(nextAccess);

      expect(response.status).toBe(OK);
      const sessions = response.body.sessions as SessionBody[];
      expect(sessions).toHaveLength(1);
      expect(sessions[0]?.id).toBe(sidOf(nextAccess));
      expect(sessions[0]?.current).toBe(true);
    });
  });

  describe('DELETE /api/admin/security/sessions/{id} (규약 6)', () => {
    async function twoSessions(): Promise<{ current: IssuedSession; other: IssuedSession }> {
      return { current: await createTestSession(app), other: await createTestSession(app) };
    }

    it('그 사용자의 다른 활성 세션을 폐기(replacedById 없이 revokedAt)하고 204, 목록에서 빠진다', async () => {
      const { current, other } = await twoSessions();
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);
      const otherId = (await tokenRow(other.refresh)).id;

      const response = await deleteSession(current.access, otherId);

      expect(response.status).toBe(NO_CONTENT);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
      const revoked = await tokenRow(other.refresh);
      expect(revoked.revokedAt).not.toBeNull();
      expect(revoked.replacedById).toBeNull();
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(admin.tokenVersion);
      const listed = (await getSecurity(current.access)).body.sessions as SessionBody[];
      expect(listed.map((s) => s.id)).toEqual([(await tokenRow(current.refresh)).id]);
    });

    it('현재 세션을 지우면 204 이고, 그 브라우저의 다음 refresh 는 401(전체 폐기 없음)이다', async () => {
      const { current, other } = await twoSessions();
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);
      const currentId = (await tokenRow(current.refresh)).id;

      expect((await deleteSession(current.access, currentId)).status).toBe(NO_CONTENT);

      expect((await refreshCall(app, current.refresh)).status).toBe(UNAUTHORIZED);
      expect(await activeTokenIds(admin.id)).toEqual([(await tokenRow(other.refresh)).id]);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(admin.tokenVersion);
    });

    it('없는 세션 ID 는 404 SESSION_NOT_FOUND', async () => {
      const { current } = await twoSessions();
      const missing = randomUUID();

      const response = await deleteSession(current.access, missing);

      expect(response.status).toBe(NOT_FOUND);
      expectErrorShape(response.body, {
        statusCode: NOT_FOUND,
        code: 'SESSION_NOT_FOUND',
        path: `${SESSIONS_PATH}/${missing}`,
      });
    });

    it('다른 사용자의 세션은 404 이고 폐기하지 않는다', async () => {
      const { current } = await twoSessions();
      const outsider = await createTestSession(app, OTHER_GITHUB_ID);
      const outsiderId = (await tokenRow(outsider.refresh)).id;

      const response = await deleteSession(current.access, outsiderId);

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('SESSION_NOT_FOUND');
      expect((await tokenRow(outsider.refresh)).revokedAt).toBeNull();
    });

    it('이미 폐기된 세션(로그아웃)은 404 이고 revokedAt 을 바꾸지 않는다', async () => {
      const { current, other } = await twoSessions();
      await logoutCall(app, other.refresh);
      const before = await tokenRow(other.refresh);

      const response = await deleteSession(current.access, before.id);

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('SESSION_NOT_FOUND');
      expect((await tokenRow(other.refresh)).revokedAt).toEqual(before.revokedAt);
    });

    it('회전으로 대체된 이전 토큰 ID 는 404 다 (활성 세션이 아님)', async () => {
      const { current, other } = await twoSessions();
      const replacedId = (await tokenRow(other.refresh)).id;
      expect((await refreshCall(app, other.refresh)).status).toBe(NO_CONTENT);

      const response = await deleteSession(current.access, replacedId);

      expect(response.status).toBe(NOT_FOUND);
      expect(response.body.code).toBe('SESSION_NOT_FOUND');
    });

    it('만료된 세션은 404 다', async () => {
      const { current, other } = await twoSessions();
      const expiredId = (await tokenRow(other.refresh)).id;
      await db.prisma.refreshToken.update({
        where: { id: expiredId },
        data: { expiresAt: new Date(Date.now() - MS_PER_SECOND) },
      });

      expect((await deleteSession(current.access, expiredId)).status).toBe(NOT_FOUND);
    });

    it('UUID 형식이 아닌 ID 는 400 VALIDATION_FAILED (계약)', async () => {
      const { current } = await twoSessions();

      const response = await deleteSession(current.access, 'not-a-uuid');

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('CSRF 헤더가 없으면 403 이고 세션을 폐기하지 않는다', async () => {
      const { current, other } = await twoSessions();
      const otherId = (await tokenRow(other.refresh)).id;

      const response = await withAccess(
        request(app.getHttpServer()).delete(`${SESSIONS_PATH}/${otherId}`),
        current.access,
      );

      expect(response.status).toBe(FORBIDDEN);
      expect(response.body.code).toBe('CSRF_REQUIRED');
      expect((await tokenRow(other.refresh)).revokedAt).toBeNull();
    });
  });
});
