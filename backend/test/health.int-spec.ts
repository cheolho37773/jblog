import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { createLogCollector } from './fixtures/auth-http';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
} from './support/integration-db';

// 실제 DB에 붙은 헬스체크 (M0-06 규약 8, 백엔드 §6). DB 불가 503은 test/health.e2e-spec.ts.
const HEALTH_PATH = '/api/health';
const HEALTH_LIVE_PATH = '/api/health/live';

const REDACTED = '[가림]';

// 실패 메시지에 접속 정보가 섞이지 않게 가린다. 인증 실패·DB 없음 같은 pg 오류 로그는
// 사용자명·DB 이름·호스트를 URL 형태가 아니라 따로 적기 때문에 구성요소를 각각 가린다.
function redactConnectionInfo(text: string, databaseUrl: string): string {
  const url = new URL(databaseUrl);
  const secrets = [
    databaseUrl,
    url.host,
    url.hostname,
    decodeURIComponent(url.password),
    decodeURIComponent(url.username),
    decodeURIComponent(url.pathname.replace(/^\//, '')),
  ];
  // 긴 값부터 치환해야 "호스트:포트"가 호스트만 가려져 포트가 남는 일이 없다.
  const longestFirst = secrets.filter(Boolean).sort((a, b) => b.length - a.length);
  return longestFirst.reduce((masked, secret) => masked.split(secret).join(REDACTED), text);
}

describe('실패 메시지 가림', () => {
  it('호스트·포트·사용자명·비밀번호·DB 이름을 가리고 원인 문구는 남긴다', () => {
    const url = new URL('postgresql://placeholder.invalid/jblog_dummy_db');
    url.username = 'jblog_dummy_user';
    url.password = 'dummy-pass-123';
    url.host = 'db.example.test:6543';
    const log = [
      'timeout exceeded when trying to connect',
      'host db.example.test',
      'endpoint db.example.test:6543',
      'user jblog_dummy_user',
      'password dummy-pass-123',
      'database "jblog_dummy_db" does not exist',
      `url ${url.href}`,
    ].join('\n');

    const masked = redactConnectionInfo(log, url.href);

    for (const leaked of [
      'jblog_dummy_user',
      'dummy-pass-123',
      'db.example.test',
      '6543',
      'jblog_dummy_db',
    ]) {
      expect(masked).not.toContain(leaked);
    }
    expect(masked).toContain('timeout exceeded');
  });
});

describe('GET /api/health (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;
  let readLogs: () => string;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    // 로그를 버리지 않고 모아 두어, 200이 아닐 때 원인(Terminus 오류 등)을 실패 메시지에 보인다.
    const logs = createLogCollector();
    readLogs = logs.output;
    app = await createApp(createAuthIntegrationEnv(db.databaseUrl), { logStream: logs.stream });
    await app.init();
    // 왜: 앱은 첫 쿼리에서 DB 연결을 연다. 첫 요청이 연결을 열면서 Terminus pingCheck 기본 1초를
    // CI 부하에서 넘겨 503이 나던 간헐 실패(MD1-07b)가 있었다. 이 시험이 보려는 것은 "DB에 연결되면 200"이므로
    // 연결을 미리 맺어 둔다. /api/health를 미리 불러 버리는 방식은 503을 숨길 수 있어 쓰지 않는다.
    await app.get(PrismaService).$queryRaw`SELECT 1`;
  });

  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  // 200이 아닐 때만 의미 있는 값: 응답 본문과 수집 로그(접속 정보는 가림).
  function describeFailure(body: string): string {
    return redactConnectionInfo(`본문: ${body}\n로그: ${readLogs()}`, db.databaseUrl);
  }

  it('DB 에 연결되면 200 이다', async () => {
    const response = await request(app.getHttpServer()).get(HEALTH_PATH);

    if (response.status !== 200) {
      throw new Error(
        `Expected 200, Received ${response.status}\n${describeFailure(response.text)}`,
      );
    }
  });

  it('200 응답에도 접속 정보를 넣지 않는다', async () => {
    const response = await request(app.getHttpServer()).get(HEALTH_PATH);
    const databaseUrl = new URL(db.databaseUrl);

    expect(response.text.includes(db.databaseUrl)).toBe(false);
    expect(response.text.includes(decodeURIComponent(databaseUrl.password))).toBe(false);
    expect(response.text.includes(databaseUrl.host)).toBe(false);
  });

  it('인증 없이 호출할 수 있다', async () => {
    const response = await request(app.getHttpServer()).get(HEALTH_PATH);

    expect([401, 403]).not.toContain(response.status);
  });

  it('live 는 DB 가 있어도 200 이고 본문은 { status: ok } 이다', async () => {
    const response = await request(app.getHttpServer()).get(HEALTH_LIVE_PATH);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });
});
