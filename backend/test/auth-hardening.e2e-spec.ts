import { Controller, Get, type INestApplication, Module, Post } from '@nestjs/common';
import { resolve } from 'node:path';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { withAuthEnv } from './fixtures/auth-env';
import {
  ACCESS_COOKIE,
  cookieHeader,
  CSRF_HEADER,
  CSRF_VALUE,
  discardLogs,
  FORWARDED_FOR_HEADER,
} from './fixtures/auth-http';
import { buildUnreachableDatabaseUrl } from './fixtures/database-url';
import { expectErrorShape } from './fixtures/error-body';
import { INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY } from './fixtures/internal-key';

// M3-02 ③ 독립 검증: ① 테스트가 직접 겨누지 않은 보안 경계 (DB 없음).
//  - 데코레이터가 없는 새 라우트는 기본(관리자 JWT)으로 막힌다(기본 차단, 접근 통제 04 §1.2-3)
//  - TestAuthModule 파일은 production·development 앱에서 아예 불러오지 않는다(규약 12, 판정 4)
//  - 401 메시지는 방식(관리자 JWT·내부 키)과 사유에 관계없이 같다(규약 2)

const APP_TIMEOUT_MS = 20_000;
const TEST_AUTH_MODULE_PATH = resolve(__dirname, '../src/modules/test-auth/test-auth.module');

type NodeEnvironment = 'development' | 'test' | 'production';

function envFor(nodeEnv: NodeEnvironment): Record<string, unknown> {
  return withAuthEnv({
    NODE_ENV: nodeEnv,
    API_PORT: '4000',
    DATABASE_URL: buildUnreachableDatabaseUrl(),
    INTERNAL_API_KEY: TEST_INTERNAL_KEY,
  });
}

// 인증 방식 데코레이터를 일부러 붙이지 않은 테스트 전용 컨트롤러. 새 엔드포인트를 깜빡한 상황이다.
@Controller('undecorated-probe')
class UndecoratedController {
  @Get()
  read(): { leaked: boolean } {
    return { leaked: true };
  }

  @Post()
  write(): { leaked: boolean } {
    return { leaked: true };
  }
}

@Module({ controllers: [UndecoratedController] })
class UndecoratedModule {}

describe('기본 차단: 데코레이터가 없는 새 라우트 (③)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp(envFor('test'), {
      imports: [UndecoratedModule],
      logStream: discardLogs(),
    });
    await app.init();
  }, APP_TIMEOUT_MS);

  afterAll(async () => {
    await app?.close();
  });

  it.each(['get', 'post', 'head'] as const)(
    '%s /api/undecorated-probe 는 자격 없이 401 이고 핸들러가 돌지 않는다',
    async (method) => {
      const response = await request(app.getHttpServer())
        [method]('/api/undecorated-probe')
        .set(CSRF_HEADER, CSRF_VALUE);

      expect(response.status).toBe(401);
      expect(JSON.stringify(response.body ?? {})).not.toContain('leaked');
    },
  );

  it('X-Internal-Key 만으로는 열리지 않는다', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/undecorated-probe')
      .set(INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY);

    expect(response.status).toBe(401);
  });

  it('401 메시지는 방식·사유와 관계없이 같다 (관리자 JWT 쿠키 없음·형식 오류, 내부 키 없음·불일치)', async () => {
    const server = app.getHttpServer();
    const responses = await Promise.all([
      request(server).get('/api/undecorated-probe'),
      request(server)
        .get('/api/auth/me')
        .set('Cookie', cookieHeader({ [ACCESS_COOKIE]: 'x.y.z' })),
      request(server).get('/internal/posts/a'),
      request(server).get('/internal/posts/a').set(INTERNAL_KEY_HEADER_NAME, 'wrong-key-value'),
    ]);

    for (const response of responses) {
      expectErrorShape(response.body, {
        statusCode: 401,
        code: 'UNAUTHORIZED',
        path: response.body.path,
      });
    }
    expect(new Set(responses.map((response) => response.body.message)).size).toBe(1);
  });
});

describe('로그인 횟수 제한은 클라이언트가 바꾼 X-Forwarded-For 앞부분으로 피할 수 없다 (③, 규약 9)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp(envFor('test'), { logStream: discardLogs() });
    await app.init();
  }, APP_TIMEOUT_MS);

  afterAll(async () => {
    await app?.close();
  });

  it('프록시가 붙인 마지막 IP 가 같으면 앞쪽 값을 매번 바꿔도 11번째는 429 다', async () => {
    const proxiedClientIp = '203.0.113.250';
    const startWithSpoofedPrefix = (attempt: number) =>
      request(app.getHttpServer())
        .get('/api/auth/github')
        .set(FORWARDED_FOR_HEADER, `10.0.0.${attempt}, ${proxiedClientIp}`);

    const LIMIT = 10;
    for (let attempt = 1; attempt <= LIMIT; attempt += 1) {
      expect((await startWithSpoofedPrefix(attempt)).status).toBe(302);
    }

    expect((await startWithSpoofedPrefix(LIMIT + 1)).status).toBe(429);
  });
});

describe('TestAuthModule 파일은 production·development 에서 불러오지 않는다 (③, 판정 4)', () => {
  // 새 모듈 레지스트리에서 앱을 만들고, test-auth.module 이 require 되는지 가짜 모듈로 기록한다.
  async function loadsTestAuthModule(nodeEnv: NodeEnvironment): Promise<boolean> {
    let loaded = false;
    let app: INestApplication | undefined;
    let creation: Promise<INestApplication> | undefined;
    jest.isolateModules(() => {
      jest.doMock(TEST_AUTH_MODULE_PATH, () => {
        loaded = true;
        return jest.requireActual(TEST_AUTH_MODULE_PATH);
      });
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- 격리된 레지스트리에서 앱 모듈을 새로 불러온다
      const isolated = require('../src/bootstrap') as typeof import('../src/bootstrap');
      creation = isolated.createApp(envFor(nodeEnv), { logStream: discardLogs() });
    });
    try {
      app = await creation;
      await app?.init();
    } finally {
      await app?.close();
      jest.dontMock(TEST_AUTH_MODULE_PATH);
    }
    return loaded;
  }

  it(
    '대조군: NODE_ENV=test 에서는 불러온다 (기록 방식이 동작한다)',
    async () => {
      expect(await loadsTestAuthModule('test')).toBe(true);
    },
    APP_TIMEOUT_MS,
  );

  it.each(['production', 'development'] as const)(
    'NODE_ENV=%s 에서는 test-auth.module 파일을 require 하지 않는다',
    async (nodeEnv) => {
      expect(await loadsTestAuthModule(nodeEnv)).toBe(false);
    },
    APP_TIMEOUT_MS,
  );
});
