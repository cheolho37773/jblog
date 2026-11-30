import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { TEST_ADMIN_GITHUB_ID } from './fixtures/auth-env';
import {
  appOptionsWith,
  CSRF_HEADER,
  CSRF_VALUE,
  discardLogs,
  FakeGithubOAuthClient,
  sha256Encodings,
} from './fixtures/auth-http';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import {
  createTestSession,
  logoutCall,
  refreshCall,
  SESSIONS_PATH,
  withAccess,
} from './fixtures/auth-session';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-03 Codex r1 지적 1: 세션 변경은 User 행 잠금으로 줄을 선다(755b2f7). 잠금을 기다린 요청이 잠금 전에 만든
// 시각으로 기록·판정하면 10초 유예가 대기 시간만큼 줄고, 대기 중 만료된 토큰도 회전된다.
// 테스트는 별도 트랜잭션으로 같은 User 행을 `FOR UPDATE` 로 잡아 다른 세션 변경이 잠금을 쥔 상황을 만든다.
//
// 잠금 시간은 앱 트랜잭션의 기본 제한(Prisma interactive transaction 5초)보다 짧게 둔다.
// 기록 시각 비교는 테스트와 앱이 같은 프로세스 시계를 쓰므로 작은 허용 오차면 된다.

const OK = 200;
const NO_CONTENT = 204;
const UNAUTHORIZED = 401;
const CONFLICT = 409;
const LOCK_HOLD_MS = 3_000;
// 잠금을 쥔 테스트 트랜잭션 자체의 제한. 잠금 유지 시간보다 넉넉하게.
const HOLDER_TRANSACTION_TIMEOUT_MS = LOCK_HOLD_MS + 10_000;
// 잠금 해제 시각과 잠금 뒤 기록 시각의 허용 오차(커밋·왕복 지연).
const RECORD_TOLERANCE_MS = 500;
// 실제 회전 뒤 이만큼 지나 재시도: 10초 이내라 409 여야 한다. 잠금 전 시각으로 기록하면 3초 + 8초 = 11초로 탈취 판정.
const RETRY_AFTER_ROTATION_MS = 8_000;
// 잠금 대기 중에 만료되도록: 요청을 보낸 뒤 1초에 만료, 잠금은 3초에 풀린다.
const EXPIRES_DURING_WAIT_MS = 1_000;
const SLOW_TEST_TIMEOUT_MS = 30_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Codex r1: 잠금 대기 뒤의 시각 (실제 PostgreSQL)', () => {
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

  function tokenRow(refresh: string) {
    return db.prisma.refreshToken.findFirstOrThrow({
      where: { tokenHash: { in: sha256Encodings(refresh) } },
    });
  }

  function adminUser() {
    return db.prisma.user.findUniqueOrThrow({
      where: { githubId: BigInt(TEST_ADMIN_GITHUB_ID) },
    });
  }

  async function activeTokenIds(userId: string): Promise<string[]> {
    const rows = await db.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /**
   * 같은 User 행을 holdMs 동안 잠근다(다른 세션 변경이 진행 중인 상황).
   * locked: 잠금을 얻은 뒤 풀린다. released: 잠금을 놓기 직전 시각(그 직후 커밋).
   */
  function holdUserLock(userId: string, holdMs: number) {
    let markLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      markLocked = resolve;
    });
    const released = db.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId}::uuid FOR UPDATE`;
        markLocked();
        await sleep(holdMs);
        return new Date();
      },
      { timeout: HOLDER_TRANSACTION_TIMEOUT_MS },
    );
    return { locked, released };
  }

  /** 잠금이 걸린 동안 요청을 보내고, 잠금 해제 시각과 응답을 함께 돌려준다. */
  async function sendWhileLocked(userId: string, send: () => request.Test) {
    const lock = holdUserLock(userId, LOCK_HOLD_MS);
    await lock.locked;
    const sentAt = Date.now();
    const pending = send().then((response) => response);
    const releasedAt = await lock.released;
    const response = await pending;
    return { response, releasedAt, waitedMs: Date.now() - sentAt };
  }

  function expectRecordedAfter(recorded: Date | null, releasedAt: Date): void {
    expect(recorded).not.toBeNull();
    const lagMs = (recorded?.getTime() ?? 0) - releasedAt.getTime();
    // 잠금 전 시각으로 기록하면 약 -3000 이다.
    expect(lagMs).toBeGreaterThanOrEqual(-RECORD_TOLERANCE_MS);
  }

  describe('회전 (refresh-session.service tryRotate)', () => {
    it('User 잠금을 기다린 회전은 이전 토큰 revokedAt 을 잠금을 얻은 뒤의 시각으로 기록한다', async () => {
      const session = await createTestSession(app);
      const admin = await adminUser();

      const { response, releasedAt, waitedMs } = await sendWhileLocked(admin.id, () =>
        refreshCall(app, session.refresh),
      );

      expect(response.status).toBe(NO_CONTENT);
      // 회전이 실제로 잠금을 기다렸는지(전제 확인).
      expect(waitedMs).toBeGreaterThanOrEqual(LOCK_HOLD_MS - RECORD_TOLERANCE_MS);
      expectRecordedAfter((await tokenRow(session.refresh)).revokedAt, releasedAt);
    });

    it(
      '잠금 대기 뒤 회전하고 실제 회전 8초 뒤(10초 이내) 이전 토큰을 재시도하면 409 이고, 다른 세션·tokenVersion 이 유지된다',
      async () => {
        const session = await createTestSession(app);
        const otherDevice = await createTestSession(app);
        const admin = await adminUser();

        const { response } = await sendWhileLocked(admin.id, () =>
          refreshCall(app, session.refresh),
        );
        expect(response.status).toBe(NO_CONTENT);
        await sleep(RETRY_AFTER_ROTATION_MS);

        const retry = await refreshCall(app, session.refresh);

        expect(retry.status).toBe(CONFLICT);
        expect(retry.body.code).toBe('REFRESH_IN_PROGRESS');
        expect(await activeTokenIds(admin.id)).toHaveLength(2);
        expect((await tokenRow(otherDevice.refresh)).revokedAt).toBeNull();
        expect((await adminUser()).tokenVersion).toBe(admin.tokenVersion);
      },
      SLOW_TEST_TIMEOUT_MS,
    );

    it('잠금을 기다리는 동안 만료된 토큰은 회전하지 않는다 (401, 새 행 없음)', async () => {
      const session = await createTestSession(app);
      const admin = await adminUser();
      const row = await tokenRow(session.refresh);
      const lock = holdUserLock(admin.id, LOCK_HOLD_MS);
      await lock.locked;
      // 요청 시점에는 살아 있고, 잠금이 풀리기 전에 만료된다.
      await db.prisma.refreshToken.update({
        where: { id: row.id },
        data: { expiresAt: new Date(Date.now() + EXPIRES_DURING_WAIT_MS) },
      });

      const pending = refreshCall(app, session.refresh).then((response) => response);
      await lock.released;
      const response = await pending;

      expect(response.status).toBe(UNAUTHORIZED);
      expect(await db.prisma.refreshToken.count()).toBe(1);
      expect((await adminUser()).tokenVersion).toBe(admin.tokenVersion);
    });
  });

  describe('같은 종류 점검: 잠금 뒤 기록하는 다른 폐기 시각 (r1.response 점검)', () => {
    it('logout?all 이 잠금을 기다리면 폐기 시각은 잠금을 얻은 뒤다', async () => {
      const current = await createTestSession(app);
      const otherDevice = await createTestSession(app);
      const admin = await adminUser();

      const { response, releasedAt } = await sendWhileLocked(admin.id, () =>
        logoutCall(app, current.refresh, { all: true }),
      );

      expect(response.status).toBe(NO_CONTENT);
      expectRecordedAfter((await tokenRow(current.refresh)).revokedAt, releasedAt);
      expectRecordedAfter((await tokenRow(otherDevice.refresh)).revokedAt, releasedAt);
      expect((await adminUser()).tokenVersion).toBe(admin.tokenVersion + 1);
    });

    it('보안 화면 세션 폐기가 잠금을 기다리면 폐기 시각은 잠금을 얻은 뒤다', async () => {
      const current = await createTestSession(app);
      const otherDevice = await createTestSession(app);
      const admin = await adminUser();
      const otherId = (await tokenRow(otherDevice.refresh)).id;

      const { response, releasedAt } = await sendWhileLocked(admin.id, () =>
        withAccess(
          request(app.getHttpServer()).delete(`${SESSIONS_PATH}/${otherId}`),
          current.access,
        ).set(CSRF_HEADER, CSRF_VALUE),
      );

      expect(response.status).toBe(NO_CONTENT);
      expectRecordedAfter((await tokenRow(otherDevice.refresh)).revokedAt, releasedAt);
    });

    it('잠금을 기다리는 동안 만료된 세션은 보안 화면에서 폐기되지 않는다 (404)', async () => {
      const current = await createTestSession(app);
      const otherDevice = await createTestSession(app);
      const admin = await adminUser();
      const otherId = (await tokenRow(otherDevice.refresh)).id;
      const lock = holdUserLock(admin.id, LOCK_HOLD_MS);
      await lock.locked;
      await db.prisma.refreshToken.update({
        where: { id: otherId },
        data: { expiresAt: new Date(Date.now() + EXPIRES_DURING_WAIT_MS) },
      });

      const pending = withAccess(
        request(app.getHttpServer()).delete(`${SESSIONS_PATH}/${otherId}`),
        current.access,
      )
        .set(CSRF_HEADER, CSRF_VALUE)
        .then((response) => response);
      await lock.released;
      const response = await pending;

      expect(response.status).toBe(404);
      expect((await tokenRow(otherDevice.refresh)).revokedAt).toBeNull();
    });

    it('대조군: 잠금이 없을 때 회전 직후 재시도는 409, me 는 200 이다', async () => {
      const session = await createTestSession(app);
      const rotated = await refreshCall(app, session.refresh);
      expect(rotated.status).toBe(NO_CONTENT);

      expect((await refreshCall(app, session.refresh)).status).toBe(CONFLICT);
      expect(
        (await withAccess(request(app.getHttpServer()).get('/api/auth/me'), session.access)).status,
      ).toBe(OK);
    });
  });
});
