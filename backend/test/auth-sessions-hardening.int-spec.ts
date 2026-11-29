import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { DUMMY_JWT_ACCESS, OTHER_GITHUB_ID, TEST_ADMIN_GITHUB_ID } from './fixtures/auth-env';
import {
  appOptionsWith,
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
  LOGOUT_PATH,
  logoutCall,
  ME_PATH,
  refreshCall,
  SECURITY_PATH,
  sessionFrom,
  withAccess,
} from './fixtures/auth-session';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-03 ③ 독립 검증 (실제 PostgreSQL).
//  - 오케스트레이터 판정(① 뒤) 1·2 고정: logout?all 의 폐기·만료 jb_rt, 허용 목록 밖 refresh 의 토큰 폐기
//  - 구현을 읽고 찾은 경계: sid 와 sub 의 소유 관계, 회전 전 jb_at 의 current, all 쿼리 값,
//    전체 폐기(logout?all)와 동시에 진행된 회전

const OK = 200;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const MS_PER_SECOND = 1000;

interface SessionBody {
  id: string;
  current: boolean;
}

describe('M3-03 ③ 세션 경계 보강 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  let allowlistChangedApp: INestApplication;

  async function startApp(adminGithubId: string): Promise<INestApplication> {
    const github = new FakeGithubOAuthClient({ id: adminGithubId, login: 'x', avatarUrl: null });
    const started = await createApp(
      { ...createAuthIntegrationEnv(db.databaseUrl), ADMIN_GITHUB_ID: adminGithubId },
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

  function getSecurity(access: string): request.Test {
    return withAccess(request(app.getHttpServer()).get(SECURITY_PATH), access);
  }

  function resignWith(access: string, changes: Record<string, unknown>): string {
    const { header, payload } = decodeJwt(access);
    return signHs256({ ...payload, ...changes }, DUMMY_JWT_ACCESS, header);
  }

  describe('판정 1: logout?all=true 에 폐기·만료된 jb_rt → 쿠키만 지운다', () => {
    async function expectOnlyCookiesCleared(staleRefresh: string, keeperRefresh: string) {
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);

      const response = await logoutCall(app, staleRefresh, { all: true });

      expect(response.status).toBe(NO_CONTENT);
      expectAuthCookiesCleared(response);
      expect(await activeTokenIds(admin.id)).toEqual([(await tokenRow(keeperRefresh)).id]);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(admin.tokenVersion);
    }

    it('로그아웃으로 폐기된 jb_rt', async () => {
      const stale = await createTestSession(app);
      const keeper = await createTestSession(app);
      await logoutCall(app, stale.refresh);

      await expectOnlyCookiesCleared(stale.refresh, keeper.refresh);
    });

    it('회전으로 대체된 jb_rt (유예 10초 이내여도)', async () => {
      const stale = await createTestSession(app);
      const rotated = await refreshCall(app, stale.refresh);
      expect(rotated.status).toBe(NO_CONTENT);

      await expectOnlyCookiesCleared(stale.refresh, sessionFrom(rotated).refresh);
    });

    it('만료된 jb_rt', async () => {
      const stale = await createTestSession(app);
      const keeper = await createTestSession(app);
      await db.prisma.refreshToken.update({
        where: { id: (await tokenRow(stale.refresh)).id },
        data: { expiresAt: new Date(Date.now() - MS_PER_SECOND) },
      });

      await expectOnlyCookiesCleared(stale.refresh, keeper.refresh);
    });
  });

  describe('판정 2: 허용 목록 밖 refresh(401) → 그 토큰을 폐기, 새 행 없음', () => {
    it('ADMIN_GITHUB_ID 가 바뀐 뒤 refresh: revokedAt 설정·replacedById 없음·행 1개·tv 불변', async () => {
      const session = await createTestSession(app);
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);

      const response = await refreshCall(allowlistChangedApp, session.refresh);

      expect(response.status).toBe(UNAUTHORIZED);
      expectAuthCookiesCleared(response);
      const row = await tokenRow(session.refresh);
      expect(row.revokedAt).not.toBeNull();
      expect(row.replacedById).toBeNull();
      expect(await db.prisma.refreshToken.count()).toBe(1);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(admin.tokenVersion);
    });

    it('허용 목록 밖 User 의 토큰: 폐기되고, 같은 토큰을 다시 보내도 401(409·탈취 처리 없음)', async () => {
      const outsider = await createTestSession(app, OTHER_GITHUB_ID);
      const before = await userByGithubId(OTHER_GITHUB_ID);

      expect((await refreshCall(app, outsider.refresh)).status).toBe(UNAUTHORIZED);
      const row = await tokenRow(outsider.refresh);
      expect(row.revokedAt).not.toBeNull();
      expect(row.replacedById).toBeNull();

      expect((await refreshCall(app, outsider.refresh)).status).toBe(UNAUTHORIZED);
      expect(await db.prisma.refreshToken.count()).toBe(1);
      expect((await userByGithubId(OTHER_GITHUB_ID)).tokenVersion).toBe(before.tokenVersion);
    });

    it('허용 목록이 원래대로 돌아와도 폐기된 토큰으로는 refresh 할 수 없다', async () => {
      const session = await createTestSession(app);
      await refreshCall(allowlistChangedApp, session.refresh);

      expect((await refreshCall(app, session.refresh)).status).toBe(UNAUTHORIZED);
    });
  });

  describe('sid 와 sub 의 관계 (sid 는 "지금 세션" 표시에만 쓰인다)', () => {
    it('sid 가 다른 사용자의 세션 ID 여도 그 세션은 목록에 나오지 않고 current 도 없다', async () => {
      const admin = await createTestSession(app);
      const outsider = await createTestSession(app, OTHER_GITHUB_ID);
      const outsiderSessionId = (await tokenRow(outsider.refresh)).id;
      const forged = resignWith(admin.access, { sid: outsiderSessionId });

      const response = await getSecurity(forged);

      expect(response.status).toBe(OK);
      const sessions = response.body.sessions as SessionBody[];
      expect(sessions.map((s) => s.id)).toEqual([(await tokenRow(admin.refresh)).id]);
      expect(sessions.some((s) => s.current)).toBe(false);
    });

    it('sid 가 다른 사용자의 세션이어도 세션 삭제는 그 세션을 지우지 못한다(404)', async () => {
      const admin = await createTestSession(app);
      const outsider = await createTestSession(app, OTHER_GITHUB_ID);
      const outsiderSessionId = (await tokenRow(outsider.refresh)).id;
      const forged = resignWith(admin.access, { sid: outsiderSessionId });

      const response = await withAccess(
        request(app.getHttpServer()).delete(`/api/admin/security/sessions/${outsiderSessionId}`),
        forged,
      ).set('X-Requested-With', 'jblog');

      expect(response.status).toBe(404);
      expect((await tokenRow(outsider.refresh)).revokedAt).toBeNull();
    });

    it('sid 가 없는 세션(UUID 형식)을 가리켜도 me 는 200 이다 (가정 4: 세션 활성 여부는 보지 않는다)', async () => {
      const admin = await createTestSession(app);

      const response = await withAccess(
        request(app.getHttpServer()).get(ME_PATH),
        resignWith(admin.access, { sid: randomUUID() }),
      );

      expect(response.status).toBe(OK);
    });

    it('회전 전 jb_at(이전 sid)으로 보안 화면을 보면 새 세션은 나오지만 current 는 없다', async () => {
      const original = await createTestSession(app);
      const rotated = await refreshCall(app, original.refresh);
      const next = sessionFrom(rotated);

      const response = await getSecurity(original.access);

      expect(response.status).toBe(OK);
      const sessions = response.body.sessions as SessionBody[];
      expect(sessions.map((s) => [s.id, s.current])).toEqual([
        [(await tokenRow(next.refresh)).id, false],
      ]);
    });
  });

  describe('logout 의 all 쿼리 값', () => {
    it('?all=false 는 일반 로그아웃이다 (그 토큰만 폐기, tv 불변)', async () => {
      const current = await createTestSession(app);
      const keeper = await createTestSession(app);
      const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);

      const response = await request(app.getHttpServer())
        .post(`${LOGOUT_PATH}?all=false`)
        .set('X-Requested-With', 'jblog')
        .set('Cookie', `jb_rt=${current.refresh}`);

      expect(response.status).toBe(NO_CONTENT);
      expect(await activeTokenIds(admin.id)).toEqual([(await tokenRow(keeper.refresh)).id]);
      expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(admin.tokenVersion);
    });

    it('?all=yes 처럼 boolean 이 아니면 400 이고 아무 세션도 폐기하지 않는다', async () => {
      const current = await createTestSession(app);

      const response = await request(app.getHttpServer())
        .post(`${LOGOUT_PATH}?all=yes`)
        .set('X-Requested-With', 'jblog')
        .set('Cookie', `jb_rt=${current.refresh}`);

      expect(response.status).toBe(BAD_REQUEST);
      expect((await tokenRow(current.refresh)).revokedAt).toBeNull();
    });
  });

  describe('전체 폐기와 동시에 진행된 회전 (규약 4·7 "활성 refresh 전부 폐기")', () => {
    // 경합 창(회전 트랜잭션의 UPDATE 와 COMMIT 사이)은 몇 ms 라 그냥 동시에 보내면 거의 안 겹친다(300회 시도해도 재현 안 됨).
    // 테스트 DB 에만 RefreshToken INSERT 를 늦추는 트리거를 잠시 걸어 창을 넓힌다. 구현 코드는 그대로다.
    const SLOW_INSERT_SECONDS = 0.5;
    const LOGOUT_DELAY_MS = 150;

    async function installSlowInsertTrigger(): Promise<void> {
      await db.prisma.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION test_slow_refresh_insert() RETURNS trigger AS $$
        BEGIN PERFORM pg_sleep(${SLOW_INSERT_SECONDS}); RETURN NEW; END;
        $$ LANGUAGE plpgsql`);
      await db.prisma.$executeRawUnsafe(`
        CREATE TRIGGER test_slow_refresh_insert BEFORE INSERT ON "RefreshToken"
        FOR EACH ROW EXECUTE FUNCTION test_slow_refresh_insert()`);
    }

    async function dropSlowInsertTrigger(): Promise<void> {
      await db.prisma.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS test_slow_refresh_insert ON "RefreshToken"',
      );
      await db.prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS test_slow_refresh_insert()');
    }

    afterEach(dropSlowInsertTrigger);

    // ③ 발견 1 재현: 전체 폐기의 UPDATE 는 시작 시점 스냅샷이라 아직 커밋되지 않은 회전의 새 행을 보지 못한다.
    // 새 jb_rt 가 살아남아 다음 refresh 로 새 tv 의 jb_at 을 받는다(모든 기기 로그아웃이 뚫림). 탈취 감지도 같은
    // revokeAllSessions 를 쓴다. 판정 전까지 지금 동작을 it.failing 으로 고정한다 — 고치면 it 로 바꾼다.
    it.failing(
      '다른 기기의 회전이 커밋되기 전에 logout?all 이 오면, 끝난 뒤에도 활성 세션이 남지 않아야 한다',
      async () => {
        const current = await createTestSession(app);
        const otherDevice = await createTestSession(app);
        const admin = await userByGithubId(TEST_ADMIN_GITHUB_ID);
        await installSlowInsertTrigger();

        const refreshing = refreshCall(app, otherDevice.refresh).then((response) => response);
        await new Promise((resolve) => setTimeout(resolve, LOGOUT_DELAY_MS));
        const logout = await logoutCall(app, current.refresh, { all: true });
        const rotated = await refreshing;

        expect(logout.status).toBe(NO_CONTENT);
        expect((await userByGithubId(TEST_ADMIN_GITHUB_ID)).tokenVersion).toBe(
          admin.tokenVersion + 1,
        );
        // 회전이 먼저(204)였다면 그 새 토큰도 "활성 refresh 전부"에 들어가 폐기돼야 한다.
        expect(await activeTokenIds(admin.id)).toEqual([]);
        if (rotated.status === NO_CONTENT) {
          expect((await refreshCall(app, sessionFrom(rotated).refresh)).status).toBe(UNAUTHORIZED);
        }
      },
    );
  });
});
