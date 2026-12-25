import type { INestApplication } from '@nestjs/common';
import { Writable } from 'node:stream';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { withAuthEnv } from './fixtures/auth-env';
import { buildUnreachableDatabaseUrl } from './fixtures/database-url';
import { TEST_INTERNAL_KEY } from './fixtures/internal-key';

// M4-01 독립 검증(③): 공개 쿼리 처리. DB 없이 핸들러 앞의 검증·헤더만 본다.
// 계약 3절: ?home·?featured 는 "true" 외의 값이면 필터 없음, ?tech 는 형식에 맞지 않아도 빈 배열 → 형식 오류로 400 을 내면 안 된다.

const APP_TIMEOUT_MS = 20_000;
const NOT_IMPLEMENTED = 501;

const UNREACHABLE_DB_ENV = withAuthEnv({
  NODE_ENV: 'test',
  API_PORT: '4000',
  DATABASE_URL: buildUnreachableDatabaseUrl(),
  INTERNAL_API_KEY: TEST_INTERNAL_KEY,
});

function discardLogs(): Writable {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
}

describe('포트폴리오 공개 쿼리 (DB 없음)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp(UNREACHABLE_DB_ENV, { logStream: discardLogs() });
    await app.init();
  }, APP_TIMEOUT_MS);
  afterAll(async () => {
    await app?.close();
  });

  it.each([
    '/api/tech-stacks?home=false',
    '/api/tech-stacks?home=',
    '/api/tech-stacks?home=TRUE',
    '/api/projects?featured=1',
    '/api/tech-stacks?home=a&home=b',
    '/api/tech-stacks?home=true&home=true',
    '/api/projects?featured=true&featured=false',
    '/api/projects?tech=a&tech=b',
    '/api/projects?tech=',
    '/api/projects?tech=Not_A_Slug!!',
    `/api/projects?tech=${'a'.repeat(500)}`,
  ])('GET %s 는 쿼리 형식 오류로 400 이 되지 않고 핸들러(501)까지 간다', async (url) => {
    const response = await request(app.getHttpServer()).get(url);

    expect({ url: url.slice(0, 60), status: response.status }).toEqual({
      url: url.slice(0, 60),
      status: NOT_IMPLEMENTED,
    });
    expect(response.body.code).toBe('NOT_IMPLEMENTED');
  });
});
