import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { OTHER_GITHUB_ID, TEST_ADMIN_GITHUB_ID } from './fixtures/auth-env';
import {
  ACCESS_COOKIE,
  ACCESS_LIFETIME_SECONDS,
  appOptionsWith,
  CACHE_CONTROL_PRIVATE_NO_STORE,
  cookieLifetimeSeconds,
  createLogCollector,
  decodeJwt,
  discardLogs,
  FakeGithubOAuthClient,
  LIFETIME_TOLERANCE_SECONDS,
  REFRESH_COOKIE,
  REFRESH_LIFETIME_SECONDS,
  requireCookie,
  sha256Encodings,
  waitForLog,
} from './fixtures/auth-http';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import {
  createTestSession,
  expectAuthCookiesCleared,
  expectNoAuthCookies,
  type IssuedSession,
  LOGOUT_PATH,
  logoutCall,
  ME_PATH,
  REFRESH_PATH,
  refreshCall,
  SESSIONS_PATH,
  sessionFrom,
  withAccess,
} from './fixtures/auth-session';
import { expectErrorShape } from './fixtures/error-body';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-03 refresh 원자적 회전·10초 유예·재사용 감지 (지시서 동작 규약 1·2·3·7·8, 백엔드 §5.6·§5.8).
// 로그인은 TestAuthModule 로 만들고, DB(RefreshToken·User.tokenVersion) 상태를 직접 확인한다.
//
// 10초 경계는 시계를 주입하지 않고 RefreshToken.revokedAt 을 DB 에서 직접 과거로 옮겨 만든다(실제로 기다리지 않음).
// 구현이 revokedAt 을 DB now() 로 쓰든 앱 시계로 쓰든 통하도록, 경계(10초)에서 양쪽으로 5초씩 떨어진 값만 쓴다
// (컨테이너 VM 과 호스트 시계 차이 허용). 정확히 10초인 순간이 409 인지 401 인지는 시험하지 않는다.

const OK = 200;
const NO_CONTENT = 204;
const UNAUTHORIZED = 401;
const CONFLICT = 409;
const MS_PER_SECOND = 1000;
const WITHIN_GRACE_SECONDS = 5;
const BEYOND_GRACE_SECONDS = 15;
// 새 RefreshToken.expiresAt(7일 뒤) 비교 허용 오차. DB 시계와 테스트 시계의 차이를 넉넉히 둔다.
const EXPIRES_TOLERANCE_MS = 60 * MS_PER_SECOND;
const PARALLEL_REFRESH_COUNT = 5;
const REFRESH_RANDOM_BYTES = 32;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('refresh 회전·유예·재사용 감지 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  // ADMIN_GITHUB_ID 를 다른 값으로 바꿔 재시작한 것과 같은 앱(허용 목록 재확인). DB 는 같다.
  let allowlistChangedApp: INestApplication;
  // 로그 수집은 파일당 첫 앱에서만 된다(M3-02 ③ 발견 2). 그래서 주 앱이 수집기를 쓴다.
  const logs = createLogCollector();

  async function startApp(adminGithubId: string, logStream: NodeJS.WritableStream) {
    const github = new FakeGithubOAuthClient({ id: adminGithubId, login: 'x', avatarUrl: null });
    const started = await createApp(
      { ...createAuthIntegrationEnv(db.databaseUrl), ADMIN_GITHUB_ID: adminGithubId },
      appOptionsWith(github, logStream),
    );
    await started.init();
    return started;
  }

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    app = await startApp(TEST_ADMIN_GITHUB_ID, logs.stream);
    allowlistChangedApp = await startApp(OTHER_GITHUB_ID, discardLogs());
  });

  afterAll(async () => {
    await app?.close();
    await allowlistChangedApp?.close();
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
    });
    return rows.map((row) => row.id);
  }

  /** 회전·폐기 시각을 과거로 옮긴다(10초 유예 경계 시험). */
  async function backdateRevocation(refresh: string, seconds: number): Promise<void> {
    const row = await tokenRow(refresh);
    await db.prisma.refreshToken.update({
      where: { id: row.id },
      data: { revokedAt: new Date(Date.now() - seconds * MS_PER_SECOND) },
    });
  }

  function getMe(access: string, target = app): request.Test {
    return withAccess(request(target.getHttpServer()).get(ME_PATH), access);
  }

  async function rotate(refresh: string): Promise<IssuedSession> {
    const response = await refreshCall(app, refresh);
    expect(response.status).toBe(NO_CONTENT);
    return sessionFrom(response);
  }

  function expectUnauthorizedRefresh(response: request.Response): void {
    expect(response.status).toBe(UNAUTHORIZED);
    expectErrorShape(response.body, {
      statusCode: UNAUTHORIZED,
      code: 'UNAUTHORIZED',
      path: REFRESH_PATH,
    });
    expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
    expectAuthCookiesCleared(response);
  }

  function expectRefreshInProgress(response: request.Response): void {
    expect(response.status).toBe(CONFLICT);
    expectErrorShape(response.body, {
      statusCode: CONFLICT,
      code: 'REFRESH_IN_PROGRESS',
      path: REFRESH_PATH,
    });
    expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
    expectNoAuthCookies(response);
  }

  // ---------- 성공: 회전 ----------

  describe('회전 성공 (규약 2)', () => {
    it('204 와 새 jb_at(sub·tv·새 sid)·새 jb_rt 를 발급하고, 이전 토큰에 revokedAt·replacedById 를 남긴다', async () => {
      const original = await createTestSession(app);
      const user = await userByGithubId(TEST_ADMIN_GITHUB_ID);
      const before = await tokenRow(original.refresh);

      const response = await refreshCall(app, original.refresh);

      expect(response.status).toBe(NO_CONTENT);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
      const next = sessionFrom(response);
      expect(next.refresh).not.toBe(original.refresh);
      expect(Buffer.from(next.refresh, 'base64url')).toHaveLength(REFRESH_RANDOM_BYTES);

      const created = await tokenRow(next.refresh);
      expect(created.userId).toBe(user.id);
      expect(created.revokedAt).toBeNull();
      expect(created.replacedById).toBeNull();
      expect(
        Math.abs(
          created.expiresAt.getTime() - Date.now() - REFRESH_LIFETIME_SECONDS * MS_PER_SECOND,
        ),
      ).toBeLessThanOrEqual(EXPIRES_TOLERANCE_MS);

      const rotated = await db.prisma.refreshToken.findUniqueOrThrow({ where: { id: before.id } });
      expect(rotated.revokedAt).not.toBeNull();
      expect(rotated.replacedById).toBe(created.id);

      const { header, payload } = decodeJwt(next.access);
      expect(header.alg).toBe('HS256');
      expect(payload).toMatchObject({ sub: user.id, tv: user.tokenVersion, sid: created.id });
      expect(payload.sid).not.toBe(before.id);
    });

    it('새 jb_at·jb_rt 쿠키 속성은 로그인 때와 같다 (Lax·Path=/·15분 / Strict·Path=/api/auth·7일)', async () => {
      const original = await createTestSession(app);

      const response = await refreshCall(app, original.refresh);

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
    });

    it('새 토큰으로 다시 회전할 수 있고, 회전 사슬이 replacedById 로 이어진다', async () => {
      const first = await createTestSession(app);
      const second = await rotate(first.refresh);

      const third = await rotate(second.refresh);

      const [row1, row2, row3] = await Promise.all(
        [first, second, third].map((session) => tokenRow(session.refresh)),
      );
      expect(row1?.replacedById).toBe(row2?.id);
      expect(row2?.replacedById).toBe(row3?.id);
      expect(row3?.revokedAt).toBeNull();
      expect(decodeJwt(third.access).payload.sid).toBe(row3?.id);
    });

    it('새 jb_at 으로 관리자 요청이 통과하고, 회전은 tokenVersion 을 바꾸지 않는다', async () => {
      const original = await createTestSession(app);
      const before = await userByGithubId(TEST_ADMIN_GITHUB_ID);

      const next = await rotate(original.refresh);

      expect((await getMe(next.access)).status).toBe(OK);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(before.tokenVersion);
    });

    it('refresh 는 jb_at 없이 jb_rt 만으로 된다 (만료된 access 를 보지 않는다)', async () => {
      const original = await createTestSession(app);

      const response = await refreshCall(app, original.refresh);

      expect(response.status).toBe(NO_CONTENT);
      expect(decodeJwt(sessionFrom(response).access).payload.sid).toMatch(UUID_PATTERN);
    });
  });

  // ---------- 거부: §5.8 동시 refresh·유예 ----------

  describe('§5.8 같은 refresh 토큰 동시 요청·유예 (규약 2·3)', () => {
    it('같은 토큰으로 2개를 동시에 보내면 회전은 1회, 다른 1개는 409 REFRESH_IN_PROGRESS 이고 세션은 유지된다', async () => {
      const original = await createTestSession(app);
      const user = await userByGithubId(TEST_ADMIN_GITHUB_ID);

      const responses = await Promise.all([
        refreshCall(app, original.refresh),
        refreshCall(app, original.refresh),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([NO_CONTENT, CONFLICT]);
      const winner = responses.find((response) => response.status === NO_CONTENT);
      const loser = responses.find((response) => response.status === CONFLICT);
      if (!winner || !loser) throw new Error('204·409 응답이 하나씩 있어야 한다');
      expectRefreshInProgress(loser);

      // 회전 1회: 행은 원래 것 + 새 것 2개, 원래 것은 새 것으로 대체됨, 활성은 새 것 하나.
      const next = sessionFrom(winner);
      const created = await tokenRow(next.refresh);
      expect(await db.prisma.refreshToken.count({ where: { userId: user.id } })).toBe(2);
      expect((await tokenRow(original.refresh)).replacedById).toBe(created.id);
      expect(await activeTokenIds(user.id)).toEqual([created.id]);

      // 세션 유지: 전체 폐기·tv 증가 없음, 원래 jb_at·새 토큰 모두 계속 쓸 수 있다.
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(user.tokenVersion);
      expect((await getMe(original.access)).status).toBe(OK);
      expect((await refreshCall(app, next.refresh)).status).toBe(NO_CONTENT);
    });

    it(`같은 토큰으로 ${PARALLEL_REFRESH_COUNT}개를 동시에 보내도 회전은 정확히 1회다`, async () => {
      const original = await createTestSession(app);
      const user = await userByGithubId(TEST_ADMIN_GITHUB_ID);

      const responses = await Promise.all(
        Array.from({ length: PARALLEL_REFRESH_COUNT }, () => refreshCall(app, original.refresh)),
      );

      const statuses = responses.map((response) => response.status);
      expect(statuses.filter((status) => status === NO_CONTENT)).toHaveLength(1);
      expect(statuses.filter((status) => status === CONFLICT)).toHaveLength(
        PARALLEL_REFRESH_COUNT - 1,
      );
      expect(await db.prisma.refreshToken.count({ where: { userId: user.id } })).toBe(2);
      expect(await activeTokenIds(user.id)).toHaveLength(1);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(user.tokenVersion);
    });

    it('응답 유실 후 같은 토큰으로 곧바로 재시도하면 409 이고, 먼저 받은 새 토큰으로 세션이 이어진다', async () => {
      const original = await createTestSession(app);
      const user = await userByGithubId(TEST_ADMIN_GITHUB_ID);
      // 서버는 회전했지만 클라이언트가 응답을 못 받았다고 본다. 새 쿠키는 다른 탭이 받아 둔 것으로 쓴다.
      const lost = await rotate(original.refresh);

      const retry = await refreshCall(app, original.refresh);

      expectRefreshInProgress(retry);
      expect(await activeTokenIds(user.id)).toEqual([(await tokenRow(lost.refresh)).id]);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(user.tokenVersion);
      expect((await getMe(lost.access)).status).toBe(OK);
      expect((await refreshCall(app, lost.refresh)).status).toBe(NO_CONTENT);
    });

    it(`회전 후 ${WITHIN_GRACE_SECONDS}초 지난 토큰 재사용(10초 이내)은 409 이고 세션이 유지된다`, async () => {
      const original = await createTestSession(app);
      const user = await userByGithubId(TEST_ADMIN_GITHUB_ID);
      const next = await rotate(original.refresh);
      await backdateRevocation(original.refresh, WITHIN_GRACE_SECONDS);

      expectRefreshInProgress(await refreshCall(app, original.refresh));

      expect(await activeTokenIds(user.id)).toHaveLength(1);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(user.tokenVersion);
      expect((await getMe(next.access)).status).toBe(OK);
    });

    it('409 는 새 토큰을 만들지 않는다 (RefreshToken 행 수 불변)', async () => {
      const original = await createTestSession(app);
      await rotate(original.refresh);
      const rowsBefore = await db.prisma.refreshToken.count();

      await refreshCall(app, original.refresh);

      expect(await db.prisma.refreshToken.count()).toBe(rowsBefore);
    });
  });

  describe('§5.8 10초가 지난 회전 토큰 재사용 = 탈취 (규약 3·7)', () => {
    async function prepareTheft() {
      const stolen = await createTestSession(app);
      const rotated = await rotate(stolen.refresh);
      // 같은 관리자의 다른 기기 세션과, 다른 사용자의 세션.
      const otherDevice = await createTestSession(app);
      const otherUser = await createTestSession(app, OTHER_GITHUB_ID);
      await backdateRevocation(stolen.refresh, BEYOND_GRACE_SECONDS);
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);
      const other = await userByGithubId(OTHER_GITHUB_ID);
      return { stolen, rotated, otherDevice, otherUser, admin, other };
    }

    it('401 과 쿠키 삭제, 그 사용자의 활성 refresh 전부 폐기, tokenVersion+1', async () => {
      const { stolen, admin } = await prepareTheft();
      expect(await activeTokenIds(admin.id)).toHaveLength(2);

      expectUnauthorizedRefresh(await refreshCall(app, stolen.refresh));

      expect(await activeTokenIds(admin.id)).toEqual([]);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(
        admin.tokenVersion + 1,
      );
    });

    it('이전에 발급된 jb_at(원래·회전 후·다른 기기) 이 모두 즉시 401 이 된다', async () => {
      const { stolen, rotated, otherDevice } = await prepareTheft();

      await refreshCall(app, stolen.refresh);

      for (const access of [stolen.access, rotated.access, otherDevice.access]) {
        expect((await getMe(access)).status).toBe(UNAUTHORIZED);
      }
    });

    it('폐기된 세션들의 jb_rt 로는 더 이상 refresh 할 수 없고, 추가 tokenVersion 증가는 없다', async () => {
      const { stolen, rotated, otherDevice, admin } = await prepareTheft();
      await refreshCall(app, stolen.refresh);

      expectUnauthorizedRefresh(await refreshCall(app, rotated.refresh));
      expectUnauthorizedRefresh(await refreshCall(app, otherDevice.refresh));

      // 전체 폐기로 폐기된 토큰(replacedById 없음)의 재사용은 그 요청만 401 이다.
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(
        admin.tokenVersion + 1,
      );
    });

    it('다른 사용자의 세션·tokenVersion 은 건드리지 않는다', async () => {
      const { stolen, other } = await prepareTheft();

      await refreshCall(app, stolen.refresh);

      expect(await activeTokenIds(other.id)).toHaveLength(1);
      expect((await userByGithubId(OTHER_GITHUB_ID)).tokenVersion).toBe(other.tokenVersion);
    });

    it('회전 사슬 중간 토큰(A→B→C 의 B)을 10초 뒤 재사용해도 전체 폐기된다', async () => {
      const first = await createTestSession(app);
      const second = await rotate(first.refresh);
      const third = await rotate(second.refresh);
      await backdateRevocation(second.refresh, BEYOND_GRACE_SECONDS);
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);

      expectUnauthorizedRefresh(await refreshCall(app, second.refresh));

      expect(await activeTokenIds(admin.id)).toEqual([]);
      expect((await getMe(third.access)).status).toBe(UNAUTHORIZED);
    });
  });

  // ---------- 거부: 회전 아닌 폐기·자격 없음 ----------

  describe('회전이 아닌 폐기(replacedById 없음)의 재사용 → 그 요청만 401 (규약 3·4·6)', () => {
    it('로그아웃한 토큰을 곧바로 다시 쓰면 409 가 아니라 401 이고, 다른 세션·tokenVersion 은 그대로다', async () => {
      const loggedOut = await createTestSession(app);
      const otherDevice = await createTestSession(app);
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);
      expect((await logoutCall(app, loggedOut.refresh)).status).toBe(NO_CONTENT);

      expectUnauthorizedRefresh(await refreshCall(app, loggedOut.refresh));

      expect(await activeTokenIds(admin.id)).toEqual([(await tokenRow(otherDevice.refresh)).id]);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(admin.tokenVersion);
      expect((await getMe(otherDevice.access)).status).toBe(OK);
      expect((await refreshCall(app, otherDevice.refresh)).status).toBe(NO_CONTENT);
    });

    it('로그아웃 후 10초가 지난 재사용도 401 만 내고 전체 폐기하지 않는다', async () => {
      const loggedOut = await createTestSession(app);
      const otherDevice = await createTestSession(app);
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);
      await logoutCall(app, loggedOut.refresh);
      await backdateRevocation(loggedOut.refresh, BEYOND_GRACE_SECONDS);

      expectUnauthorizedRefresh(await refreshCall(app, loggedOut.refresh));

      expect(await activeTokenIds(admin.id)).toEqual([(await tokenRow(otherDevice.refresh)).id]);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(admin.tokenVersion);
    });

    it('보안 화면에서 폐기한 세션의 토큰은 401 이고, 폐기한 쪽 세션·tokenVersion 은 그대로다', async () => {
      const keeper = await createTestSession(app);
      const revoked = await createTestSession(app);
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);
      const revokedId = (await tokenRow(revoked.refresh)).id;
      const deletion = await withAccess(
        request(app.getHttpServer()).delete(`${SESSIONS_PATH}/${revokedId}`),
        keeper.access,
      ).set('X-Requested-With', 'jblog');
      expect(deletion.status).toBe(NO_CONTENT);

      expectUnauthorizedRefresh(await refreshCall(app, revoked.refresh));

      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(admin.tokenVersion);
      expect((await refreshCall(app, keeper.refresh)).status).toBe(NO_CONTENT);
    });

    it('모든 기기 로그아웃으로 폐기된 토큰의 재사용은 401 이고 tokenVersion 은 한 번만 오른다', async () => {
      const session = await createTestSession(app);
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);
      await logoutCall(app, session.refresh, { all: true });

      expectUnauthorizedRefresh(await refreshCall(app, session.refresh));

      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(
        admin.tokenVersion + 1,
      );
    });
  });

  describe('자격 없음·만료·허용 목록 밖 → 401 (규약 2·3·8)', () => {
    it('jb_rt 쿠키가 없으면 401 이고 쿠키를 지운다', async () => {
      expectUnauthorizedRefresh(await refreshCall(app));
    });

    it('모르는 토큰이면 401 이고 DB 는 그대로다', async () => {
      await createTestSession(app);
      const rowsBefore = await db.prisma.refreshToken.findMany({ orderBy: { id: 'asc' } });

      expectUnauthorizedRefresh(
        await refreshCall(app, randomBytes(REFRESH_RANDOM_BYTES).toString('base64url')),
      );

      expect(await db.prisma.refreshToken.findMany({ orderBy: { id: 'asc' } })).toEqual(rowsBefore);
    });

    it('만료된 토큰(expiresAt 이 과거)이면 401 이고 새 토큰을 만들지 않으며 tokenVersion 도 그대로다', async () => {
      const session = await createTestSession(app);
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);
      const row = await tokenRow(session.refresh);
      await db.prisma.refreshToken.update({
        where: { id: row.id },
        data: { expiresAt: new Date(Date.now() - MS_PER_SECOND) },
      });

      expectUnauthorizedRefresh(await refreshCall(app, session.refresh));

      expect(await db.prisma.refreshToken.count()).toBe(1);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(admin.tokenVersion);
    });

    it('ADMIN_GITHUB_ID 가 바뀌면(허용 목록 밖) refresh 는 401 이고 새 토큰을 만들지 않는다', async () => {
      const session = await createTestSession(app);

      const response = await refreshCall(allowlistChangedApp, session.refresh);

      expectUnauthorizedRefresh(response);
      expect(await db.prisma.refreshToken.count()).toBe(1);
    });

    it('허용 목록 밖 User(githubId ≠ ADMIN_GITHUB_ID)의 토큰으로 refresh 하면 401 이다', async () => {
      const outsider = await createTestSession(app, OTHER_GITHUB_ID);

      expectUnauthorizedRefresh(await refreshCall(app, outsider.refresh));

      expect(await db.prisma.refreshToken.count()).toBe(1);
    });

    it('401 메시지는 사유(쿠키 없음·모르는 토큰·만료·폐기·허용 목록 밖·탈취)와 관계없이 같다', async () => {
      const expired = await createTestSession(app);
      await db.prisma.refreshToken.update({
        where: { id: (await tokenRow(expired.refresh)).id },
        data: { expiresAt: new Date(Date.now() - MS_PER_SECOND) },
      });
      const loggedOut = await createTestSession(app);
      await logoutCall(app, loggedOut.refresh);
      const outsider = await createTestSession(app, OTHER_GITHUB_ID);
      const stolen = await createTestSession(app);
      await rotate(stolen.refresh);
      await backdateRevocation(stolen.refresh, BEYOND_GRACE_SECONDS);

      const responses = [
        await refreshCall(app),
        await refreshCall(app, randomBytes(REFRESH_RANDOM_BYTES).toString('base64url')),
        await refreshCall(app, expired.refresh),
        await refreshCall(app, loggedOut.refresh),
        await refreshCall(app, outsider.refresh),
        await refreshCall(app, stolen.refresh),
      ];

      expect(responses.map((response) => response.status)).toEqual(
        responses.map(() => UNAUTHORIZED),
      );
      expect(new Set(responses.map((response) => response.body.message)).size).toBe(1);
    });

    it('CSRF 헤더가 없으면 403 이고 토큰은 회전되지 않는다', async () => {
      const session = await createTestSession(app);

      const response = await request(app.getHttpServer())
        .post(REFRESH_PATH)
        .set('Cookie', `${REFRESH_COOKIE}=${session.refresh}`);

      expect(response.status).toBe(403);
      expect(response.body.code).toBe('CSRF_REQUIRED');
      expect((await tokenRow(session.refresh)).revokedAt).toBeNull();
    });
  });

  describe('로그 (규약 8)', () => {
    it('refresh·logout 요청 로그에 jb_at·jb_rt 값이 남지 않는다', async () => {
      const original = await createTestSession(app);
      const next = await rotate(original.refresh);
      await refreshCall(app, original.refresh);
      await logoutCall(app, next.refresh);

      const output = await waitForLog(logs.output, LOGOUT_PATH);

      expect(output).toContain(REFRESH_PATH);
      const leaked = [original.access, original.refresh, next.access, next.refresh].filter(
        (value) => output.includes(value),
      );
      expect(leaked).toEqual([]);
    });
  });
});
