import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import {
  pathOf,
  READ_ONLY_ADMIN_ROUTES,
  REFRESH_AUTH_ROUTES,
  type RouteCall,
  STATE_CHANGING_ADMIN_ROUTES,
  statusAfterGuard,
} from './fixtures/admin-routes';
import { DUMMY_JWT_ACCESS, OTHER_GITHUB_ID, TEST_ADMIN_GITHUB_ID } from './fixtures/auth-env';
import {
  ACCESS_COOKIE,
  ACCESS_LIFETIME_SECONDS,
  appOptionsWith,
  CACHE_CONTROL_PRIVATE_NO_STORE,
  cookieHeader,
  cookieLifetimeSeconds,
  CSRF_HEADER,
  CSRF_VALUE,
  decodeJwt,
  discardLogs,
  FakeGithubOAuthClient,
  FORWARDED_FOR_HEADER,
  LIFETIME_TOLERANCE_SECONDS,
  nextClientIp,
  nowInSeconds,
  REFRESH_COOKIE,
  REFRESH_LIFETIME_SECONDS,
  requireCookie,
  sha256Encodings,
  signHs256,
  tamperPayload,
  tamperSignature,
  unsignedJwt,
} from './fixtures/auth-http';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import { expectErrorShape } from './fixtures/error-body';
import { INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY } from './fixtures/internal-key';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-02 글로벌 AuthGuard·CSRF·TestAuthModule (지시서 동작 규약 2·3·4·7·10·12, 백엔드 §5.6 경로별 인증·CSRF 표).
// 유효한 jb_at 은 TestAuthModule(POST /api/test-auth/session)로 받는다. 만료·변조 토큰은 그 토큰을 바탕으로
// 테스트가 HS256 으로 다시 서명해 만든다(같은 더미 JWT_ACCESS_SECRET).
//
// 가정(지시서에 없어 정한 것):
//  - jb_at 검증은 표준 HS256 JWT 검증(서명·exp)이다. iss·aud 같은 추가 클레임은 요구하지 않는다.
//    (대조군: 발급된 토큰의 header·payload 를 그대로 다시 서명하면 통과해야 한다.)
//  - TestAuthModule 은 @Public 이라 CSRF 헤더를 요구하지 않는다. 테스트는 헤더를 붙여 보내 어느 쪽이든 통과한다.
//  - TestAuthModule 은 허용 목록을 확인하지 않고 요청한 githubId 로 세션을 만든다(규약 12). 그래서
//    "허용 목록 밖 User 의 토큰" 을 만들 수 있다.

const BAD_REQUEST = 400;
const OK = 200;
const NO_CONTENT = 204;
const TEST_AUTH_SESSION_PATH = '/api/test-auth/session';
const ONE_HOUR_SECONDS = 3600;
const WRONG_SIGNING_VALUE = 'wrong-signing-value-not-the-test-one-xyz';

interface Session {
  access: string;
  refresh: string;
}

describe('글로벌 AuthGuard·CSRF (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  // 허용 목록에서 관리자 ID 를 뺀 뒤 재시작한 것과 같은 앱(접근 통제 04 §1.2-4). DB 는 같다.
  let allowlistChangedApp: INestApplication;

  async function startApp(adminGithubId: string): Promise<INestApplication> {
    const github = new FakeGithubOAuthClient({ id: adminGithubId, login: 'x', avatarUrl: null });
    const started = await createApp(
      {
        ...createAuthIntegrationEnv(db.databaseUrl),
        INTERNAL_API_KEY: TEST_INTERNAL_KEY,
        ADMIN_GITHUB_ID: adminGithubId,
      },
      appOptionsWith(github, discardLogs()),
    );
    await started.init();
    return started;
  }

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    app = await startApp(TEST_ADMIN_GITHUB_ID);
    allowlistChangedApp = await startApp(OTHER_GITHUB_ID);
  });

  afterAll(async () => {
    await app?.close();
    await allowlistChangedApp?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    await resetDatabase(db.prisma);
  });

  async function createSession(githubId?: string): Promise<Session> {
    const response = await request(app.getHttpServer())
      .post(TEST_AUTH_SESSION_PATH)
      .set(CSRF_HEADER, CSRF_VALUE)
      .send(githubId === undefined ? {} : { githubId });
    expect(response.status).toBe(NO_CONTENT);
    return {
      access: requireCookie(response, ACCESS_COOKIE).value,
      refresh: requireCookie(response, REFRESH_COOKIE).value,
    };
  }

  function send(target: INestApplication, [method, url, body]: RouteCall): request.Test {
    const call = request(target.getHttpServer())[method](url);
    return body ? call.send(body) : call;
  }

  function withAccess(call: request.Test, access: string): request.Test {
    return call.set('Cookie', cookieHeader({ [ACCESS_COOKIE]: access }));
  }

  function getMe(access: string, target = app): request.Test {
    return withAccess(request(target.getHttpServer()).get('/api/auth/me'), access);
  }

  function expectUnauthorized(response: request.Response, url: string): void {
    expect({ url, status: response.status }).toEqual({ url, status: 401 });
    expectErrorShape(response.body, { statusCode: 401, code: 'UNAUTHORIZED', path: pathOf(url) });
    expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
  }

  describe('TestAuthModule POST /api/test-auth/session (규약 12, NODE_ENV=test)', () => {
    it('본문이 비면 ADMIN_GITHUB_ID 로 User 를 만들고 204 와 규약 7 쿠키를 발급한다', async () => {
      const response = await request(app.getHttpServer())
        .post(TEST_AUTH_SESSION_PATH)
        .set(CSRF_HEADER, CSRF_VALUE)
        .send({});

      expect(response.status).toBe(NO_CONTENT);
      const access = requireCookie(response, ACCESS_COOKIE);
      const refresh = requireCookie(response, REFRESH_COOKIE);
      expect(access.attributes.has('httponly')).toBe(true);
      expect(access.attributes.has('secure')).toBe(true);
      expect(access.attributes.get('samesite')?.toLowerCase()).toBe('lax');
      expect(access.attributes.get('path')).toBe('/');
      expect(
        Math.abs((cookieLifetimeSeconds(access) ?? 0) - ACCESS_LIFETIME_SECONDS),
      ).toBeLessThanOrEqual(LIFETIME_TOLERANCE_SECONDS);
      expect(refresh.attributes.has('httponly')).toBe(true);
      expect(refresh.attributes.has('secure')).toBe(true);
      expect(refresh.attributes.get('samesite')?.toLowerCase()).toBe('strict');
      expect(refresh.attributes.get('path')).toBe('/api/auth');
      expect(
        Math.abs((cookieLifetimeSeconds(refresh) ?? 0) - REFRESH_LIFETIME_SECONDS),
      ).toBeLessThanOrEqual(LIFETIME_TOLERANCE_SECONDS);

      const user = await db.prisma.user.findUniqueOrThrow({
        where: { githubId: BigInt(TEST_ADMIN_GITHUB_ID) },
      });
      expect(decodeJwt(access.value).payload).toMatchObject({
        sub: user.id,
        tv: user.tokenVersion,
      });
      const tokens = await db.prisma.refreshToken.findMany({ where: { userId: user.id } });
      expect(tokens).toHaveLength(1);
      expect(sha256Encodings(refresh.value)).toContain(tokens[0]?.tokenHash);
    });

    it('githubId 를 주면 그 ID 로 User 를 만든다', async () => {
      await createSession(OTHER_GITHUB_ID);

      const users = await db.prisma.user.findMany();
      expect(users.map((user) => user.githubId)).toEqual([BigInt(OTHER_GITHUB_ID)]);
    });

    it('같은 ID 로 두 번 부르면 User 는 1개다(upsert)', async () => {
      await createSession();
      await createSession();

      expect(await db.prisma.user.count()).toBe(1);
    });
  });

  describe('유효한 jb_at → 관리자 JWT 경로 통과 (규약 2)', () => {
    it.each(READ_ONLY_ADMIN_ROUTES)(
      '%s %s 는 가드를 통과해 핸들러에 닿는다(구현된 경로는 실제 응답, 아직이면 501) (CSRF 헤더 불필요)',
      async (...call) => {
        const { access } = await createSession();

        const response = await withAccess(send(app, call), access);

        expect({ url: call[1], status: response.status }).toEqual({
          url: call[1],
          status: statusAfterGuard(call),
        });
        expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
      },
    );

    it.each(STATE_CHANGING_ADMIN_ROUTES)(
      '%s %s 는 CSRF 헤더가 있으면 가드를 통과해 핸들러에 닿는다(구현된 경로는 실제 응답, 아직이면 501)',
      async (...call) => {
        const { access } = await createSession();

        const response = await withAccess(send(app, call), access).set(CSRF_HEADER, CSRF_VALUE);

        expect({ url: call[1], status: response.status }).toEqual({
          url: call[1],
          status: statusAfterGuard(call),
        });
        expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
      },
    );

    it('POST /api/admin/media (multipart) 도 jb_at·CSRF 헤더가 있으면 가드를 통과해 핸들러에 닿는다(내용이 이미지가 아니라 400 MEDIA_INVALID)', async () => {
      const { access } = await createSession();

      const response = await request(app.getHttpServer())
        .post('/api/admin/media')
        .set('Cookie', cookieHeader({ [ACCESS_COOKIE]: access }))
        .set(CSRF_HEADER, CSRF_VALUE)
        .field('kind', 'image')
        .attach('file', Buffer.from('dummy'), { filename: 'a.png', contentType: 'image/png' });

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('MEDIA_INVALID');
    });

    it('대조군: 발급된 jb_at 의 header·payload 를 같은 서명 값으로 다시 서명해도 통과한다', async () => {
      const { access } = await createSession();
      const { header, payload } = decodeJwt(access);

      const response = await getMe(signHs256(payload, DUMMY_JWT_ACCESS, header));

      expect(response.status).toBe(OK);
    });
  });

  describe('CSRF: 상태 변경 관리자 요청 (규약 4)', () => {
    it.each(STATE_CHANGING_ADMIN_ROUTES)(
      '%s %s 에 유효한 jb_at 이 있어도 X-Requested-With 가 없으면 403 CSRF_REQUIRED',
      async (...call) => {
        const { access } = await createSession();

        const response = await withAccess(send(app, call), access);

        expect({ url: call[1], status: response.status }).toEqual({ url: call[1], status: 403 });
        expectErrorShape(response.body, {
          statusCode: 403,
          code: 'CSRF_REQUIRED',
          path: pathOf(call[1]),
        });
        expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
      },
    );

    it.each(['XMLHttpRequest', 'JBLOG', ''])(
      'X-Requested-With 값이 %j 면 403 CSRF_REQUIRED',
      async (value) => {
        const { access } = await createSession();

        const response = await withAccess(
          request(app.getHttpServer()).post('/api/admin/revalidate/all'),
          access,
        ).set(CSRF_HEADER, value);

        expect(response.status).toBe(403);
        expect(response.body.code).toBe('CSRF_REQUIRED');
      },
    );

    it('인증 실패가 CSRF 보다 먼저다: 변조된 jb_at + CSRF 헤더 없음 → 401', async () => {
      const { access } = await createSession();

      const response = await withAccess(
        request(app.getHttpServer()).post('/api/admin/revalidate/all'),
        tamperSignature(access),
      );

      expectUnauthorized(response, '/api/admin/revalidate/all');
    });
  });

  describe('거부: 관리자 JWT 가 유효하지 않다 → 401 (규약 2)', () => {
    it('서명이 변조된 jb_at', async () => {
      const { access } = await createSession();

      expectUnauthorized(await getMe(tamperSignature(access)), '/api/auth/me');
    });

    it('페이로드(sub)를 바꾸고 원래 서명을 붙인 jb_at', async () => {
      const { access } = await createSession(OTHER_GITHUB_ID);
      const admin = await createSession();
      const adminId = decodeJwt(admin.access).payload.sub;

      expectUnauthorized(await getMe(tamperPayload(access, { sub: adminId })), '/api/auth/me');
    });

    it('다른 서명 값으로 서명한 jb_at', async () => {
      const { access } = await createSession();
      const { header, payload } = decodeJwt(access);

      const forged = signHs256(payload, WRONG_SIGNING_VALUE, header);

      expectUnauthorized(await getMe(forged), '/api/auth/me');
    });

    it('alg=none(서명 없음) jb_at', async () => {
      const { access } = await createSession();

      expectUnauthorized(await getMe(unsignedJwt(decodeJwt(access).payload)), '/api/auth/me');
    });

    it('만료된 jb_at (exp 가 과거)', async () => {
      const { access } = await createSession();
      const { header, payload } = decodeJwt(access);
      const past = nowInSeconds() - ONE_HOUR_SECONDS;

      const expired = signHs256(
        { ...payload, iat: past - ACCESS_LIFETIME_SECONDS, exp: past },
        DUMMY_JWT_ACCESS,
        header,
      );

      expectUnauthorized(await getMe(expired), '/api/auth/me');
    });

    it('sub 의 User 가 없는 jb_at (올바르게 서명됨)', async () => {
      const { access } = await createSession();
      const { header, payload } = decodeJwt(access);

      const orphan = signHs256({ ...payload, sub: randomUUID() }, DUMMY_JWT_ACCESS, header);

      expectUnauthorized(await getMe(orphan), '/api/auth/me');
    });

    it('User 가 삭제되면 그 User 의 jb_at 은 401 이다', async () => {
      const { access } = await createSession();
      await db.prisma.user.deleteMany();

      expectUnauthorized(await getMe(access), '/api/auth/me');
    });

    it('tokenVersion 이 올라가면(모든 기기 로그아웃) 기존 jb_at 은 즉시 401 이다', async () => {
      const { access } = await createSession();
      expect((await getMe(access)).status).toBe(OK);

      await db.prisma.user.updateMany({ data: { tokenVersion: { increment: 1 } } });

      expectUnauthorized(await getMe(access), '/api/auth/me');
    });

    it('허용 목록 밖 User(githubId ≠ ADMIN_GITHUB_ID) 의 jb_at 은 401 이다', async () => {
      const { access } = await createSession(OTHER_GITHUB_ID);

      expectUnauthorized(await getMe(access), '/api/auth/me');
    });

    it('ADMIN_GITHUB_ID 를 바꿔 재시작하면 기존 관리자의 jb_at 은 401 이다 (매 요청 허용 목록 재확인)', async () => {
      const { access } = await createSession();
      expect((await getMe(access)).status).toBe(OK);

      expectUnauthorized(await getMe(access, allowlistChangedApp), '/api/auth/me');
    });

    it('jb_at 을 Authorization: Bearer 로 보내면 401 이다 (쿠키만 받는다)', async () => {
      const { access } = await createSession();

      const response = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${access}`);

      expectUnauthorized(response, '/api/auth/me');
    });

    it('401 메시지는 거부 사유와 관계없이 같다 (사유를 응답에 담지 않는다)', async () => {
      const { access } = await createSession();
      const other = await createSession(OTHER_GITHUB_ID);
      const { header, payload } = decodeJwt(access);
      const past = nowInSeconds() - ONE_HOUR_SECONDS;
      const candidates = [
        request(app.getHttpServer()).get('/api/auth/me'),
        getMe(tamperSignature(access)),
        getMe(signHs256({ ...payload, exp: past }, DUMMY_JWT_ACCESS, header)),
        getMe(other.access),
      ];

      const messages = (await Promise.all(candidates)).map((response) => response.body.message);

      expect(new Set(messages).size).toBe(1);
    });
  });

  describe('§5.6 경로별 인증·CSRF 표: 올바른 자격 → 통과, 다른 방식의 자격 → 401', () => {
    it('@Public GET /api/posts: 자격 없이 200, 엉터리 jb_at 이 있어도 200 (JWT 를 보지 않는다)', async () => {
      const plain = await request(app.getHttpServer()).get('/api/posts');
      const withGarbage = await request(app.getHttpServer())
        .get('/api/posts')
        .set('Cookie', cookieHeader({ [ACCESS_COOKIE]: 'garbage' }));

      expect(plain.status).toBe(200);
      expect(withGarbage.status).toBe(200);
    });

    it('@Public GET /api/health: 자격 없이 200', async () => {
      expect((await request(app.getHttpServer()).get('/api/health')).status).toBe(200);
    });

    it('@Public GET /api/health/live: 자격 없이 200', async () => {
      expect((await request(app.getHttpServer()).get('/api/health/live')).status).toBe(200);
    });

    it('@OAuthFlow GET /api/auth/github: 자격 없이 302', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/auth/github')
        .set(FORWARDED_FOR_HEADER, nextClientIp('192.0.2'));

      expect(response.status).toBe(302);
    });

    it.each(REFRESH_AUTH_ROUTES)(
      '@RefreshAuth %s %s: jb_rt + CSRF 헤더 → 가드 통과(204, M3-03 규약 2·4)',
      async (...call) => {
        const { refresh } = await createSession();

        const response = await send(app, call)
          .set('Cookie', cookieHeader({ [REFRESH_COOKIE]: refresh }))
          .set(CSRF_HEADER, CSRF_VALUE);

        expect(response.status).toBe(NO_CONTENT);
      },
    );

    it('@RefreshAuth 는 만료된 access JWT 를 보지 않는다: 만료 jb_at + jb_rt + CSRF → 401 이 아니다', async () => {
      const { access, refresh } = await createSession();
      const { header, payload } = decodeJwt(access);
      const expired = signHs256(
        { ...payload, exp: nowInSeconds() - ONE_HOUR_SECONDS },
        DUMMY_JWT_ACCESS,
        header,
      );

      const response = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', cookieHeader({ [ACCESS_COOKIE]: expired, [REFRESH_COOKIE]: refresh }))
        .set(CSRF_HEADER, CSRF_VALUE);

      expect(response.status).toBe(NO_CONTENT);
    });

    it('관리자 JWT GET /api/auth/me: 유효 jb_at → 통과(200)', async () => {
      const { access } = await createSession();

      expect((await getMe(access)).status).toBe(OK);
    });

    it('@InternalOnly /internal/posts/{slug}: 올바른 키 → 가드 통과(없는 글이라 404)', async () => {
      const response = await request(app.getHttpServer())
        .get('/internal/posts/no-such-post')
        .set(INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY);

      expect(response.status).toBe(404);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
    });

    it('@InternalOnly 는 JWT 를 보지 않는다: 올바른 키 + 엉터리 jb_at → 404(통과)', async () => {
      const response = await request(app.getHttpServer())
        .get('/internal/posts/no-such-post')
        .set(INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY)
        .set('Cookie', cookieHeader({ [ACCESS_COOKIE]: 'garbage' }));

      expect(response.status).toBe(404);
    });

    it('다른 방식의 자격: /internal 에 유효한 관리자 jb_at 만 보내면 401', async () => {
      const { access } = await createSession();

      const response = await withAccess(
        request(app.getHttpServer()).get('/internal/posts/no-such-post'),
        access,
      );

      expectUnauthorized(response, '/internal/posts/no-such-post');
    });

    it('다른 방식의 자격: /api/admin 에 X-Internal-Key 만 보내면 401', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/admin/posts')
        .set(INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY);

      expectUnauthorized(response, '/api/admin/posts');
    });

    it('다른 방식의 자격: /api/auth/me 에 jb_rt 만 보내면 401', async () => {
      const { refresh } = await createSession();

      const response = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', cookieHeader({ [REFRESH_COOKIE]: refresh }));

      expectUnauthorized(response, '/api/auth/me');
    });

    it('회귀: 공개 조회 GET /api/posts 의 Cache-Control 은 그대로 public 이다', async () => {
      const response = await request(app.getHttpServer()).get('/api/posts');

      expect(response.headers['cache-control']).toMatch(/^public/);
    });
  });
});
