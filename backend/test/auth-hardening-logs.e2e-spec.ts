import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { withAuthEnv } from './fixtures/auth-env';
import {
  createLogCollector,
  FORWARDED_FOR_HEADER,
  nextClientIp,
  requireCookie,
  STATE_COOKIE,
  waitForLog,
} from './fixtures/auth-http';
import { buildUnreachableDatabaseUrl } from './fixtures/database-url';
import { TEST_INTERNAL_KEY } from './fixtures/internal-key';

// M3-02 ③ 독립 검증: 로그인 시작 응답의 Location(state 포함)이 로그에 남지 않는다(판정 2). DB 없음.
// 같은 테스트 파일에서 다른 앱을 먼저 만들면 뒤 앱의 수집 스트림에 로그가 오지 않았다(nestjs-pino 로거 공유로 보임).
// 그래서 로그를 수집하는 앱만 따로 이 파일에 둔다.

const APP_TIMEOUT_MS = 20_000;
const REDACTED = '[Redacted]';

type NodeEnvironment = 'development' | 'test' | 'production';

function envFor(nodeEnv: NodeEnvironment): Record<string, unknown> {
  return withAuthEnv({
    NODE_ENV: nodeEnv,
    API_PORT: '4000',
    DATABASE_URL: buildUnreachableDatabaseUrl(),
    INTERNAL_API_KEY: TEST_INTERNAL_KEY,
  });
}

describe('로그인 시작 로그 (③, 판정 2)', () => {
  let app: INestApplication;
  const logs = createLogCollector();

  beforeAll(async () => {
    app = await createApp(envFor('test'), { logStream: logs.stream });
    await app.init();
  }, APP_TIMEOUT_MS);

  afterAll(async () => {
    await app?.close();
  });

  it('시작 요청 로그에 Location(authorize URL)·state·Set-Cookie 값이 없고 [Redacted] 로 가려진다', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/auth/github')
      .set(FORWARDED_FOR_HEADER, nextClientIp('192.0.2'));
    const state = requireCookie(response, STATE_COOKIE).value;

    const output = await waitForLog(logs.output, '"statusCode":302');
    const line = output.split('\n').find((entry) => entry.includes('"statusCode":302')) ?? '';
    expect(line).toContain('/api/auth/github');
    expect(line).toContain(REDACTED);
    expect(output).not.toContain(state);
    expect(output).not.toContain('github.com/login/oauth/authorize');
  });
});
