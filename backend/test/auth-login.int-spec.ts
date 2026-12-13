import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { OTHER_GITHUB_ID, TEST_ADMIN_GITHUB_ID } from './fixtures/auth-env';
import {
  ACCESS_COOKIE,
  ACCESS_LIFETIME_SECONDS,
  appOptionsWith,
  CACHE_CONTROL_PRIVATE_NO_STORE,
  cookieHeader,
  cookieLifetimeSeconds,
  createLogCollector,
  decodeJwt,
  FakeGithubOAuthClient,
  type FakeGithubUser,
  findCookie,
  FORWARDED_FOR_HEADER,
  isClearingCookie,
  LIFETIME_TOLERANCE_SECONDS,
  LOGIN_FAILED_LOCATION,
  LOGIN_NOT_ALLOWED_LOCATION,
  LOGIN_SUCCESS_LOCATION,
  nextClientIp,
  REFRESH_COOKIE,
  REFRESH_LIFETIME_SECONDS,
  REFRESH_RANDOM_BYTES,
  requireCookie,
  sha256Encodings,
  sha256Hex,
  STATE_COOKIE,
  waitForLog,
} from './fixtures/auth-http';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import { expectErrorShape } from './fixtures/error-body';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-02 GitHub 로그인 콜백 (지시서 동작 규약 5·6·7·9·10, 접근 통제 04 §1.3·§1.5).
// GitHub 통신은 가짜 GithubOAuthClient 로 바꾼다(규약 8). 실제 GitHub 에 요청하지 않는다.
//
// 가정(지시서에 없어 정한 것):
//  - 성공·실패 redirect 의 Location 은 상대 경로(/admin, /admin/login?error=...)다.
//  - jb_rt 는 32바이트 랜덤을 base64url 로 적은 값이고, RefreshToken.tokenHash 는 그 원문의 SHA-256 을
//    hex·base64·base64url 중 하나로 적은 값이다.
//  - LoginAudit(ERROR) 의 githubId·githubLogin 은 GitHub 사용자를 받기 전이면 null 이다.
//  - jb_at 의 수명은 exp-iat(iat 가 없으면 exp-지금)로 본다.

const USER_AGENT = 'jblog-auth-test-agent/1.0';
const ADMIN_USER: FakeGithubUser = {
  id: TEST_ADMIN_GITHUB_ID,
  login: 'jblog-admin',
  avatarUrl: 'https://avatars.example.com/u/1',
};
const STRANGER: FakeGithubUser = { id: OTHER_GITHUB_ID, login: 'stranger', avatarUrl: null };
const LOGIN_LIMIT_PER_MINUTE = 10;
const MS_PER_SECOND = 1000;

describe('GitHub 로그인 콜백 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  const logs = createLogCollector();
  const github = new FakeGithubOAuthClient(ADMIN_USER);

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    app = await createApp(
      createAuthIntegrationEnv(db.databaseUrl),
      appOptionsWith(github, logs.stream),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    await resetDatabase(db.prisma);
    github.reset(ADMIN_USER);
  });

  // 로그인 시작으로 state 쿠키를 받는다. 같은 IP 로 콜백을 부른다.
  async function startLogin(ip: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .get('/api/auth/github')
      .set(FORWARDED_FOR_HEADER, ip);
    return requireCookie(response, STATE_COOKIE).value;
  }

  interface CallbackInput {
    ip: string;
    code: string;
    queryState: string;
    stateCookie: string | null;
  }

  function callback({ ip, code, queryState, stateCookie }: CallbackInput): request.Test {
    const call = request(app.getHttpServer())
      .get('/api/auth/github/callback')
      .query({ code, state: queryState })
      .set(FORWARDED_FOR_HEADER, ip)
      .set('User-Agent', USER_AGENT);
    return stateCookie === null
      ? call
      : call.set('Cookie', cookieHeader({ [STATE_COOKIE]: stateCookie }));
  }

  // 정상 순서: 시작 → 같은 state 로 콜백.
  async function loginAs(user: FakeGithubUser, ip = nextClientIp()) {
    github.reset(user);
    const state = await startLogin(ip);
    const code = `code-${randomUUID()}`;
    const response = await callback({ ip, code, queryState: state, stateCookie: state });
    return { response, ip, state, code };
  }

  async function auditRows() {
    return db.prisma.loginAudit.findMany({ orderBy: { id: 'asc' } });
  }

  function expectNoSessionCookies(response: request.Response): void {
    expect(findCookie(response, ACCESS_COOKIE)).toBeUndefined();
    expect(findCookie(response, REFRESH_COOKIE)).toBeUndefined();
  }

  describe('허용된 ID 로그인 성공 (규약 6·7)', () => {
    it('302 /admin 으로 보내고 응답은 Cache-Control: private, no-store 다', async () => {
      const { response } = await loginAs(ADMIN_USER);

      expect(response.status).toBe(302);
      expect(response.headers.location).toBe(LOGIN_SUCCESS_LOCATION);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
    });

    it('jb_at 쿠키: httpOnly·Secure·SameSite=Lax·Path=/·15분', async () => {
      const { response } = await loginAs(ADMIN_USER);

      const access = requireCookie(response, ACCESS_COOKIE);
      expect(access.attributes.has('httponly')).toBe(true);
      expect(access.attributes.has('secure')).toBe(true);
      expect(access.attributes.get('samesite')?.toLowerCase()).toBe('lax');
      expect(access.attributes.get('path')).toBe('/');
      expect(
        Math.abs((cookieLifetimeSeconds(access) ?? 0) - ACCESS_LIFETIME_SECONDS),
      ).toBeLessThanOrEqual(LIFETIME_TOLERANCE_SECONDS);
    });

    it('jb_at 은 HS256 JWT 이고 sub=User.id, tv=User.tokenVersion, sid=RefreshToken.id, 수명 15분이다', async () => {
      const { response } = await loginAs(ADMIN_USER);

      const { header, payload } = decodeJwt(requireCookie(response, ACCESS_COOKIE).value);
      const user = await db.prisma.user.findUniqueOrThrow({
        where: { githubId: BigInt(TEST_ADMIN_GITHUB_ID) },
      });
      // M3-03 규약 1: 로그인 때 발급하는 jb_at 에도 현재 세션(RefreshToken.id)을 sid 로 싣는다.
      const session = await db.prisma.refreshToken.findFirstOrThrow({ where: { userId: user.id } });
      expect(header.alg).toBe('HS256');
      expect(payload.sub).toBe(user.id);
      expect(payload.tv).toBe(user.tokenVersion);
      expect(payload.sid).toBe(session.id);
      const issuedAt =
        typeof payload.iat === 'number' ? payload.iat : Math.floor(Date.now() / MS_PER_SECOND);
      expect(
        Math.abs(Number(payload.exp) - issuedAt - ACCESS_LIFETIME_SECONDS),
      ).toBeLessThanOrEqual(LIFETIME_TOLERANCE_SECONDS);
    });

    it('jb_rt 쿠키: httpOnly·Secure·SameSite=Strict·Path=/api/auth·7일, 값은 256bit 랜덤(base64url)', async () => {
      const { response } = await loginAs(ADMIN_USER);

      const refresh = requireCookie(response, REFRESH_COOKIE);
      expect(refresh.attributes.has('httponly')).toBe(true);
      expect(refresh.attributes.has('secure')).toBe(true);
      expect(refresh.attributes.get('samesite')?.toLowerCase()).toBe('strict');
      expect(refresh.attributes.get('path')).toBe('/api/auth');
      expect(
        Math.abs((cookieLifetimeSeconds(refresh) ?? 0) - REFRESH_LIFETIME_SECONDS),
      ).toBeLessThanOrEqual(LIFETIME_TOLERANCE_SECONDS);
      expect(refresh.value).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(Buffer.from(refresh.value, 'base64url')).toHaveLength(REFRESH_RANDOM_BYTES);
    });

    it('state 쿠키 jb_oauth_state 를 지운다', async () => {
      const { response } = await loginAs(ADMIN_USER);

      const cleared = requireCookie(response, STATE_COOKIE);
      expect(isClearingCookie(cleared)).toBe(true);
      expect(cleared.attributes.get('path')).toBe('/api/auth');
    });

    it('User 를 githubId·githubLogin·avatarUrl·lastLoginAt 으로 만든다', async () => {
      const before = Date.now();
      await loginAs(ADMIN_USER);

      const users = await db.prisma.user.findMany();
      expect(users).toHaveLength(1);
      const [user] = users;
      expect(user?.githubId).toBe(BigInt(TEST_ADMIN_GITHUB_ID));
      expect(user?.githubLogin).toBe(ADMIN_USER.login);
      expect(user?.avatarUrl).toBe(ADMIN_USER.avatarUrl);
      expect(user?.lastLoginAt?.getTime()).toBeGreaterThanOrEqual(before - MS_PER_SECOND);
    });

    it('다시 로그인하면 같은 User 를 갱신한다(upsert): login·avatar 변경 반영, 행은 1개, id 유지', async () => {
      await loginAs(ADMIN_USER);
      const first = await db.prisma.user.findFirstOrThrow();

      const renamed = { ...ADMIN_USER, login: 'jblog-admin-renamed', avatarUrl: null };
      await loginAs(renamed);

      const users = await db.prisma.user.findMany();
      expect(users).toHaveLength(1);
      expect(users[0]?.id).toBe(first.id);
      expect(users[0]?.githubLogin).toBe(renamed.login);
      expect(users[0]?.avatarUrl).toBeNull();
      expect(users[0]?.lastLoginAt?.getTime()).toBeGreaterThanOrEqual(
        first.lastLoginAt?.getTime() ?? 0,
      );
    });

    it('RefreshToken 행에 jb_rt 원문이 아니라 SHA-256 해시만 저장하고 만료는 7일 뒤다', async () => {
      const { response } = await loginAs(ADMIN_USER);

      const raw = requireCookie(response, REFRESH_COOKIE).value;
      const user = await db.prisma.user.findFirstOrThrow();
      const tokens = await db.prisma.refreshToken.findMany();
      expect(tokens).toHaveLength(1);
      const [token] = tokens;
      expect(token?.userId).toBe(user.id);
      expect(token?.tokenHash).not.toBe(raw);
      expect(sha256Encodings(raw)).toContain(token?.tokenHash);
      expect(token?.revokedAt).toBeNull();
      const lifetimeSeconds = ((token?.expiresAt.getTime() ?? 0) - Date.now()) / MS_PER_SECOND;
      expect(Math.abs(lifetimeSeconds - REFRESH_LIFETIME_SECONDS)).toBeLessThanOrEqual(
        LIFETIME_TOLERANCE_SECONDS,
      );
    });

    it('LoginAudit(SUCCESS) 에 githubId·githubLogin·IP 의 SHA-256 hex·User-Agent 를 남긴다', async () => {
      const { ip } = await loginAs(ADMIN_USER);

      const rows = await auditRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        result: 'SUCCESS',
        githubId: BigInt(TEST_ADMIN_GITHUB_ID),
        githubLogin: ADMIN_USER.login,
        ipHash: sha256Hex(ip),
        userAgent: USER_AGENT,
      });
    });

    it('code 로 GitHub 토큰을 교환하고 그 토큰으로 사용자를 조회한다', async () => {
      const { code } = await loginAs(ADMIN_USER);

      expect(github.exchangedCodes).toEqual([code]);
      expect(github.fetchedWith).toEqual([FakeGithubOAuthClient.ISSUED_GITHUB_ACCESS]);
    });

    it('GitHub access token 은 DB 어디에도 저장하지 않는다', async () => {
      await loginAs(ADMIN_USER);

      const stored = JSON.stringify(
        [
          await db.prisma.user.findMany(),
          await db.prisma.refreshToken.findMany(),
          await auditRows(),
        ],
        (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value),
      );
      expect(stored.includes(FakeGithubOAuthClient.ISSUED_GITHUB_ACCESS)).toBe(false);
    });
  });

  describe('허용되지 않은 ID (규약 6)', () => {
    it('302 /admin/login?error=not_allowed, User·RefreshToken 을 만들지 않고 세션 쿠키도 없다', async () => {
      const { response } = await loginAs(STRANGER);

      expect(response.status).toBe(302);
      expect(response.headers.location).toBe(LOGIN_NOT_ALLOWED_LOCATION);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
      expectNoSessionCookies(response);
      expect(await db.prisma.user.count()).toBe(0);
      expect(await db.prisma.refreshToken.count()).toBe(0);
    });

    it('LoginAudit(DENIED) 에 시도한 githubId·githubLogin·IP 해시를 남긴다', async () => {
      const { ip } = await loginAs(STRANGER);

      const rows = await auditRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        result: 'DENIED',
        githubId: BigInt(OTHER_GITHUB_ID),
        githubLogin: STRANGER.login,
        ipHash: sha256Hex(ip),
        userAgent: USER_AGENT,
      });
    });

    it('이미 관리자 User 가 있어도 다른 ID 는 계정을 만들지 않는다', async () => {
      await loginAs(ADMIN_USER);

      await loginAs(STRANGER);

      const users = await db.prisma.user.findMany();
      expect(users.map((user) => user.githubId)).toEqual([BigInt(TEST_ADMIN_GITHUB_ID)]);
    });
  });

  describe('state 없음·불일치 (규약 6)', () => {
    async function expectFailedWithoutExchange(response: request.Response, ip: string) {
      expect(response.status).toBe(302);
      expect(response.headers.location).toBe(LOGIN_FAILED_LOCATION);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
      expectNoSessionCookies(response);
      // state 를 확인하기 전에는 GitHub 와 통신하지 않는다.
      expect(github.exchangedCodes).toEqual([]);
      expect(await db.prisma.user.count()).toBe(0);
      const rows = await auditRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        result: 'ERROR',
        githubId: null,
        ipHash: sha256Hex(ip),
        userAgent: USER_AGENT,
      });
    }

    it('state 쿠키가 없으면 ?error=failed 이고 LoginAudit(ERROR) 를 남긴다', async () => {
      const ip = nextClientIp();
      const state = await startLogin(ip);

      const response = await callback({ ip, code: 'code-a', queryState: state, stateCookie: null });

      await expectFailedWithoutExchange(response, ip);
    });

    it('쿼리 state 가 쿠키와 다르면 ?error=failed 이고 LoginAudit(ERROR) 를 남긴다', async () => {
      const ip = nextClientIp();
      const state = await startLogin(ip);

      const response = await callback({
        ip,
        code: 'code-b',
        queryState: `${state}x`,
        stateCookie: state,
      });

      await expectFailedWithoutExchange(response, ip);
    });

    it('다른 로그인 시작에서 받은 state 쿠키로는 통과하지 못한다', async () => {
      const ip = nextClientIp();
      const firstState = await startLogin(ip);
      const secondState = await startLogin(ip);

      const response = await callback({
        ip,
        code: 'code-c',
        queryState: secondState,
        stateCookie: firstState,
      });

      await expectFailedWithoutExchange(response, ip);
    });
    // 판정 1(① 뒤): code·state 가 없거나 GitHub 가 error 쿼리로 돌려보내도 400 이 아니라 규약 6의 실패와 같다.
    function rawCallback(ip: string, query: Record<string, string>, stateCookie: string | null) {
      const call = request(app.getHttpServer())
        .get('/api/auth/github/callback')
        .query(query)
        .set(FORWARDED_FOR_HEADER, ip)
        .set('User-Agent', USER_AGENT);
      return stateCookie === null
        ? call
        : call.set('Cookie', cookieHeader({ [STATE_COOKIE]: stateCookie }));
    }

    it('code 쿼리가 없으면 400 이 아니라 ?error=failed 이고 LoginAudit(ERROR) 를 남긴다', async () => {
      const ip = nextClientIp();
      const state = await startLogin(ip);

      const response = await rawCallback(ip, { state }, state);

      await expectFailedWithoutExchange(response, ip);
    });

    it('state 쿼리가 없으면(쿠키는 있음) 400 이 아니라 ?error=failed 이고 LoginAudit(ERROR) 를 남긴다', async () => {
      const ip = nextClientIp();
      const state = await startLogin(ip);

      const response = await rawCallback(ip, { code: 'code-f' }, state);

      await expectFailedWithoutExchange(response, ip);
    });

    it('code·state 쿼리가 모두 없으면 400 이 아니라 ?error=failed 이고 LoginAudit(ERROR) 를 남긴다', async () => {
      const ip = nextClientIp();
      const state = await startLogin(ip);

      const response = await rawCallback(ip, {}, state);

      await expectFailedWithoutExchange(response, ip);
    });

    it('사용자 취소 ?error=access_denied&state=…(code 없음) 는 ?error=failed 이고 LoginAudit(ERROR) 를 남긴다', async () => {
      const ip = nextClientIp();
      const state = await startLogin(ip);

      const response = await rawCallback(ip, { error: 'access_denied', state }, state);

      await expectFailedWithoutExchange(response, ip);
    });
  });

  describe('GitHub 통신 실패 (규약 6)', () => {
    it.each(['exchange', 'fetch'] as const)(
      '%s 단계가 실패하면 ?error=failed, LoginAudit(ERROR), User·세션 쿠키 없음',
      async (failAt) => {
        const ip = nextClientIp();
        const state = await startLogin(ip);
        github.failAt = failAt;

        const response = await callback({
          ip,
          code: 'code-d',
          queryState: state,
          stateCookie: state,
        });

        expect(response.status).toBe(302);
        expect(response.headers.location).toBe(LOGIN_FAILED_LOCATION);
        expectNoSessionCookies(response);
        expect(await db.prisma.user.count()).toBe(0);
        expect(await db.prisma.refreshToken.count()).toBe(0);
        const rows = await auditRows();
        expect(rows.map((row) => row.result)).toEqual(['ERROR']);
        expect(rows[0]?.ipHash).toBe(sha256Hex(ip));
      },
    );
  });

  describe('프록시가 붙인 X-Forwarded-For (trust proxy 1, 백엔드 §5.2)', () => {
    // NGINX proxy_add_x_forwarded_for 처럼 클라이언트가 보낸 값 오른쪽에 실제 IP 가 붙은 형태.
    const FORGED_PREFIX = '203.0.113.9, 198.51.100.77';

    it('위조한 앞부분을 무시하고 오른쪽 끝 실제 IP 의 해시를 로그인 기록(SUCCESS)에 남긴다', async () => {
      const realIp = nextClientIp();

      await loginAs(ADMIN_USER, `${FORGED_PREFIX}, ${realIp}`);

      const rows = await auditRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.result).toBe('SUCCESS');
      expect(rows[0]?.ipHash).toBe(sha256Hex(realIp));
      expect(rows[0]?.ipHash).not.toBe(sha256Hex('203.0.113.9'));
      expect(rows[0]?.ipHash).not.toBe(sha256Hex('198.51.100.77'));
    });

    it('허용되지 않은 ID(DENIED)도 위조한 앞부분이 아니라 실제 IP 의 해시를 남긴다', async () => {
      const realIp = nextClientIp();

      await loginAs(STRANGER, `${FORGED_PREFIX}, ${realIp}`);

      const rows = await auditRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.result).toBe('DENIED');
      expect(rows[0]?.ipHash).toBe(sha256Hex(realIp));
    });
  });

  describe('콜백 횟수 제한 (규약 9)', () => {
    it(`같은 IP 의 ${LOGIN_LIMIT_PER_MINUTE + 1}번째 콜백은 429 TOO_MANY_REQUESTS 다`, async () => {
      const ip = nextClientIp('203.0.113');
      const hit = () =>
        request(app.getHttpServer())
          .get('/api/auth/github/callback')
          .query({ code: 'code-e', state: 'no-such-state' })
          .set(FORWARDED_FOR_HEADER, ip);

      for (let attempt = 1; attempt <= LOGIN_LIMIT_PER_MINUTE; attempt += 1) {
        expect({ attempt, status: (await hit()).status }).toEqual({ attempt, status: 302 });
      }
      const limited = await hit();

      expect(limited.status).toBe(429);
      expectErrorShape(limited.body, {
        statusCode: 429,
        code: 'TOO_MANY_REQUESTS',
        path: '/api/auth/github/callback',
      });
    });
  });

  describe('로그 (규약 10)', () => {
    it('시작·콜백 어느 로그에도 code·state 값이 없고, jb_at·jb_rt·GitHub access token 값도 없다', async () => {
      const { response, state, code } = await loginAs(ADMIN_USER);
      const access = requireCookie(response, ACCESS_COOKIE).value;
      const refresh = requireCookie(response, REFRESH_COOKIE).value;

      // 요청 로그가 실제로 기록됐는지 먼저 확인한다(로그가 비어 우연히 통과하는 것 방지).
      const output = await waitForLog(logs.output, '/api/auth/github/callback');
      const lines = output.split('\n');
      expect(lines.some((line) => line.includes('/api/auth/github/callback'))).toBe(true);
      // 시작 요청(/api/auth/github, 쿼리 없음) 로그 줄도 있어야 한다. 그 응답 Location 에 state 가 있다.
      expect(lines.some((line) => /\/api\/auth\/github(?!\/)/.test(line))).toBe(true);
      // 판정 2(① 뒤): state 는 시작 응답 Location 을 포함해 어느 로그에도 남지 않는다.
      const leaks = [
        { name: 'code', found: output.includes(code) },
        { name: 'state', found: output.includes(state) },
        { name: 'jb_at', found: output.includes(access) },
        { name: 'jb_rt', found: output.includes(refresh) },
        {
          name: 'github access',
          found: output.includes(FakeGithubOAuthClient.ISSUED_GITHUB_ACCESS),
        },
      ];
      expect(leaks.filter((leak) => leak.found).map((leak) => leak.name)).toEqual([]);
    });

    it('로그인 시작만 해도 발급한 state 값이 로그에 남지 않는다 (응답 Location 포함)', async () => {
      const ip = nextClientIp();
      const before = logs.output().length;

      const state = await startLogin(ip);

      const output = await waitForLog(() => logs.output().slice(before), '/api/auth/github');
      expect(output).toContain('/api/auth/github');
      expect(output.includes(state)).toBe(false);
    });
  });
});
