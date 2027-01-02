import { Controller, Get, type INestApplication, Module, Post } from '@nestjs/common';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import request from 'supertest';
import { createApiDocument, createApp } from '../src/bootstrap';
import {
  ADMIN_JWT_ROUTES,
  pathOf,
  REFRESH_AUTH_ROUTES,
  type RouteCall,
  STATE_CHANGING_ADMIN_ROUTES,
} from './fixtures/admin-routes';
import {
  AUTH_ENV_NAMES,
  DUMMY_AUTH_VALUES,
  DUMMY_GITHUB_CALLBACK_URL,
  DUMMY_GITHUB_CLIENT_ID,
  MIN_JWT_SIGNING_LENGTH,
  TEST_ADMIN_GITHUB_ID,
  withAuthEnv,
} from './fixtures/auth-env';
import {
  ACCESS_COOKIE,
  appOptionsWith,
  CACHE_CONTROL_PRIVATE_NO_STORE,
  cookieHeader,
  cookieLifetimeSeconds,
  CSRF_HEADER,
  CSRF_VALUE,
  discardLogs,
  FakeGithubOAuthClient,
  FORWARDED_FOR_HEADER,
  LIFETIME_TOLERANCE_SECONDS,
  MIN_STATE_BYTES,
  nextClientIp,
  requireCookie,
  STATE_COOKIE,
  STATE_LIFETIME_SECONDS,
} from './fixtures/auth-http';
import { type AuthMethodDecorators, loadAuthMethodDecorators } from './fixtures/auth-method';
import { expectAuthCookiesCleared } from './fixtures/auth-session';
import { buildUnreachableDatabaseUrl } from './fixtures/database-url';
import { expectErrorShape } from './fixtures/error-body';
import { INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY } from './fixtures/internal-key';

// M3-02 인증 경계 중 DB 없이 확인할 수 있는 것 (지시서 docs/work/M3/tasks/M3-02.md 동작 규약 1~5·9~12).
// DB 가 필요한 것(로그인 성공·LoginAudit·RefreshToken·tv 불일치·유효 jb_at 통과)은 auth-*.int-spec.ts 가 맡는다.
//
// 가정(지시서에 없어 정한 것):
//  - 401 은 쿠키가 없거나 JWT 형식이 아니면 DB 를 보지 않고 바로 나온다(규약 2의 검사 순서).
//  - 부팅 검사는 createApp 또는 app.init() 어느 쪽에서 실패해도 된다.
//  - 레이트 리밋 키는 요청 IP(req.ip, trust proxy 1)다. 테스트마다 X-Forwarded-For 로 다른 IP 를 쓴다.

const APP_TIMEOUT_MS = 20_000;
const API_PORT = '4000';
const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_SCOPE = 'read:user';
const LOGIN_LIMIT_PER_MINUTE = 10;
const TOO_MANY_REQUESTS = 429;
const NO_CONTENT = 204;
const TEST_AUTH_SESSION_PATH = '/api/test-auth/session';
// 형식은 JWT 지만 서명이 엉터리인 쿠키 값. DB 조회 전에 거부돼야 한다.
const GARBAGE_ACCESS = 'not-a-jwt-value';

type NodeEnvironment = 'development' | 'test' | 'production';

function envFor(nodeEnv: NodeEnvironment): Record<string, unknown> {
  return withAuthEnv({
    NODE_ENV: nodeEnv,
    API_PORT,
    DATABASE_URL: buildUnreachableDatabaseUrl(),
    INTERNAL_API_KEY: TEST_INTERNAL_KEY,
  });
}

async function startApp(nodeEnv: NodeEnvironment): Promise<INestApplication> {
  const fake = new FakeGithubOAuthClient({ id: TEST_ADMIN_GITHUB_ID, login: 'x', avatarUrl: null });
  const app = await createApp(envFor(nodeEnv), appOptionsWith(fake, discardLogs()));
  await app.init();
  return app;
}

function send(app: INestApplication, [method, url, body]: RouteCall): request.Test {
  const call = request(app.getHttpServer())[method](url);
  return body ? call.send(body) : call;
}

function expectUnauthorized(response: request.Response, url: string): void {
  expect({ url, status: response.status }).toEqual({ url, status: 401 });
  expectErrorShape(response.body, { statusCode: 401, code: 'UNAUTHORIZED', path: pathOf(url) });
}

describe('M3-02 인증 경계 (DB 없음, NODE_ENV=test)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await startApp('test');
  }, APP_TIMEOUT_MS);

  afterAll(async () => {
    await app?.close();
  });

  describe('OAuth 시작 GET /api/auth/github (규약 5, @OAuthFlow)', () => {
    const startLogin = () =>
      request(app.getHttpServer())
        .get('/api/auth/github')
        .set(FORWARDED_FOR_HEADER, nextClientIp('192.0.2'));

    it('302 로 GitHub authorize 에 client_id·redirect_uri·scope=read:user·state 를 붙여 보낸다', async () => {
      const response = await startLogin();

      expect(response.status).toBe(302);
      const location = new URL(response.headers.location as string);
      expect(`${location.origin}${location.pathname}`).toBe(GITHUB_AUTHORIZE_URL);
      expect(location.searchParams.get('client_id')).toBe(DUMMY_GITHUB_CLIENT_ID);
      expect(location.searchParams.get('redirect_uri')).toBe(DUMMY_GITHUB_CALLBACK_URL);
      expect(location.searchParams.get('scope')).toBe(GITHUB_SCOPE);
      expect(location.searchParams.get('state')).toBeTruthy();
    });

    it('state 쿠키 jb_oauth_state 는 httpOnly·Secure·SameSite=Lax·Path=/api/auth·5분이고 값이 URL 의 state 와 같다', async () => {
      const response = await startLogin();

      const cookie = requireCookie(response, STATE_COOKIE);
      const state = new URL(response.headers.location as string).searchParams.get('state');
      expect(cookie.value).toBe(state);
      expect(cookie.attributes.has('httponly')).toBe(true);
      expect(cookie.attributes.has('secure')).toBe(true);
      expect(cookie.attributes.get('samesite')?.toLowerCase()).toBe('lax');
      expect(cookie.attributes.get('path')).toBe('/api/auth');
      const lifetime = cookieLifetimeSeconds(cookie);
      expect(lifetime).toBeDefined();
      expect(Math.abs((lifetime ?? 0) - STATE_LIFETIME_SECONDS)).toBeLessThanOrEqual(
        LIFETIME_TOLERANCE_SECONDS,
      );
    });

    it('state 는 32바이트 이상의 랜덤 값이고 요청마다 다르다', async () => {
      const states = await Promise.all(
        [1, 2, 3].map(async () => requireCookie(await startLogin(), STATE_COOKIE).value),
      );

      // 32바이트를 가장 짧게 적는 흔한 인코딩(base64url)이 43자다. hex 면 64자다.
      const minEncodedLength = Math.ceil((MIN_STATE_BYTES * 4) / 3);
      for (const state of states) expect(state.length).toBeGreaterThanOrEqual(minEncodedLength);
      expect(new Set(states).size).toBe(states.length);
    });

    it('인증·CSRF 헤더 없이 GET 으로 시작할 수 있고 응답은 Cache-Control: private, no-store 다', async () => {
      const response = await startLogin();

      expect(response.status).toBe(302);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
    });
  });

  describe('로그인 시작 횟수 제한 (규약 9)', () => {
    it(`같은 IP 의 ${LOGIN_LIMIT_PER_MINUTE + 1}번째 요청은 429 TOO_MANY_REQUESTS 이고 다른 IP 는 영향받지 않는다`, async () => {
      const limitedIp = nextClientIp('203.0.113');
      const startFrom = (ip: string) =>
        request(app.getHttpServer()).get('/api/auth/github').set(FORWARDED_FOR_HEADER, ip);

      for (let attempt = 1; attempt <= LOGIN_LIMIT_PER_MINUTE; attempt += 1) {
        expect({ attempt, status: (await startFrom(limitedIp)).status }).toEqual({
          attempt,
          status: 302,
        });
      }
      const limited = await startFrom(limitedIp);
      const otherIp = await startFrom(nextClientIp('203.0.113'));

      expect(limited.status).toBe(TOO_MANY_REQUESTS);
      expectErrorShape(limited.body, {
        statusCode: TOO_MANY_REQUESTS,
        code: 'TOO_MANY_REQUESTS',
        path: '/api/auth/github',
      });
      expect(limited.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
      expect(otherIp.status).toBe(302);
    });
  });

  describe('관리자 JWT(기본 방식): 자격 없음 → 401 (규약 2·3·10)', () => {
    it.each(ADMIN_JWT_ROUTES)('%s %s 는 쿠키 없이 401 UNAUTHORIZED 다', async (...call) => {
      const response = await send(app, call).set(CSRF_HEADER, CSRF_VALUE);

      expectUnauthorized(response, call[1]);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
    });

    it.each(STATE_CHANGING_ADMIN_ROUTES)(
      '%s %s 는 쿠키·CSRF 헤더가 모두 없으면 403 이 아니라 401 이다 (인증이 CSRF 보다 먼저)',
      async (...call) => {
        expectUnauthorized(await send(app, call), call[1]);
      },
    );

    // M5-07: 위 목록은 손으로 적는다. 관리자 API를 새로 만들고 목록에 빠뜨리면 401 시험 없이 지나가므로 계약과 대조한다.
    it('API 문서의 모든 /api/admin 경로가 401 시험 목록에 있다', () => {
      const operations = Object.entries(createApiDocument(app).paths)
        .filter(([path]) => path.startsWith('/api/admin/'))
        .flatMap(([path, item]) => Object.keys(item).map((method) => `${method} ${path}`));
      // 경로 변수({id})는 한 칸의 아무 값과 맞춘다. /order 같은 고정 경로가 /{id}의 시험으로 세어지지 않게 정확히 같은 경로를 먼저 찾는다.
      const operationOf = (route: string) =>
        operations.find((operation) => operation === route) ??
        operations.find((operation) =>
          new RegExp(`^${operation.replace(/\{[^}]+\}/g, '[^/]+')}$`).test(route),
        );
      const tested = new Set(
        ADMIN_JWT_ROUTES.map(([method, url]) => operationOf(`${method} ${pathOf(url)}`)),
      );

      expect(operations.length).toBeGreaterThan(0);
      expect(operations.filter((operation) => !tested.has(operation))).toEqual([]);
    });

    it('POST /api/admin/media (multipart) 도 쿠키 없이 401 이다', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/admin/media')
        .set(CSRF_HEADER, CSRF_VALUE)
        .field('kind', 'image')
        .attach('file', Buffer.from('dummy'), { filename: 'a.png', contentType: 'image/png' });

      expectUnauthorized(response, '/api/admin/media');
    });

    it('JWT 형식이 아닌 jb_at 쿠키는 401 이다', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', cookieHeader({ [ACCESS_COOKIE]: GARBAGE_ACCESS }));

      expectUnauthorized(response, '/api/auth/me');
    });

    it('다른 방식의 자격: /api/admin 에 올바른 X-Internal-Key 를 보내도 401 이다', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/admin/posts')
        .set(INTERNAL_KEY_HEADER_NAME, TEST_INTERNAL_KEY);

      expectUnauthorized(response, '/api/admin/posts');
    });

    it('계약에 없는 관리자 경로는 여전히 404 다', async () => {
      const response = await request(app.getHttpServer()).get('/api/admin/nothing');

      expect(response.status).toBe(404);
    });
  });

  describe('@RefreshAuth: refresh·logout 은 CSRF 만 검사한다 (규약 2·4)', () => {
    it.each(REFRESH_AUTH_ROUTES)(
      '%s %s 에 X-Requested-With 가 없으면 403 CSRF_REQUIRED',
      async (...call) => {
        const response = await send(app, call);

        expect(response.status).toBe(403);
        expectErrorShape(response.body, {
          statusCode: 403,
          code: 'CSRF_REQUIRED',
          path: pathOf(call[1]),
        });
        expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
      },
    );

    it.each(REFRESH_AUTH_ROUTES)(
      '%s %s 에 X-Requested-With 값이 jblog 가 아니면 403 CSRF_REQUIRED',
      async (...call) => {
        const response = await send(app, call).set(CSRF_HEADER, 'XMLHttpRequest');

        expect(response.status).toBe(403);
        expect(response.body.code).toBe('CSRF_REQUIRED');
      },
    );

    // M3-03 규약 3·4: 가드를 통과한 뒤 핸들러가 jb_rt 쿠키를 판정한다. 쿠키가 없으면 DB 에 묻지 않고 끝난다
    // (이 파일의 앱은 DB 에 닿지 않는다): refresh 는 401, logout 은 쿠키만 지우고 204.
    it('POST /api/auth/refresh 에 올바른 CSRF 헤더가 있고 jb_rt 가 없으면 401 이고 인증 쿠키를 지운다', async () => {
      const response = await send(app, ['post', '/api/auth/refresh', undefined]).set(
        CSRF_HEADER,
        CSRF_VALUE,
      );

      expectUnauthorized(response, '/api/auth/refresh');
      expectAuthCookiesCleared(response);
    });

    it.each(REFRESH_AUTH_ROUTES.filter(([, url]) => url.startsWith('/api/auth/logout')))(
      '%s %s 에 올바른 CSRF 헤더가 있고 jb_rt 가 없으면 204 이고 인증 쿠키를 지운다',
      async (...call) => {
        const response = await send(app, call).set(CSRF_HEADER, CSRF_VALUE);

        expect(response.status).toBe(NO_CONTENT);
        expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
        expectAuthCookiesCleared(response);
      },
    );
  });

  describe('@InternalOnly: /internal 은 X-Internal-Key 만 본다 (규약 2·3)', () => {
    it('다른 방식의 자격: /internal 에 jb_at 쿠키만 보내면 401 이다', async () => {
      const response = await request(app.getHttpServer())
        .get('/internal/posts/some-slug')
        .set('Cookie', cookieHeader({ [ACCESS_COOKIE]: GARBAGE_ACCESS }));

      expectUnauthorized(response, '/internal/posts/some-slug');
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PRIVATE_NO_STORE);
    });

    it('키가 틀리면 401 이다', async () => {
      const response = await request(app.getHttpServer())
        .get('/internal/posts/some-slug')
        .set(INTERNAL_KEY_HEADER_NAME, `${TEST_INTERNAL_KEY}-wrong`);

      expectUnauthorized(response, '/internal/posts/some-slug');
    });
  });

  describe('@Public: 공개 경로는 자격을 요구하지 않는다 (규약 3)', () => {
    it.each([
      '/api/health',
      '/api/health/live',
      '/api/posts',
      '/api/categories',
      '/api/tags',
      '/api/search?q=a',
    ])(
      'GET %s 는 자격 없이 401·403 이 아니다 (DB 가 없어 5xx 여도 가드는 통과)',
      async (url) => {
        const response = await request(app.getHttpServer()).get(url);

        expect({ url, status: response.status }).not.toEqual({ url, status: 401 });
        expect({ url, status: response.status }).not.toEqual({ url, status: 403 });
      },
      APP_TIMEOUT_MS,
    );

    it(
      'GET /api/health/live 는 DB 가 없어도 자격 없이 200 이다 (MD1-02)',
      async () => {
        const response = await request(app.getHttpServer()).get('/api/health/live');

        expect(response.status).toBe(200);
      },
      APP_TIMEOUT_MS,
    );

    it(
      'MD1-04: GET /uploads/{key} 는 자격 없이 접근된다 (없는 파일이면 401·403 이 아니라 404 MEDIA_NOT_FOUND)',
      async () => {
        const key = '2026/12/00000000-0000-4000-8000-000000000000.webp';

        const response = await request(app.getHttpServer()).get(`/uploads/${key}`);

        expect(response.status).toBe(404);
        expect(response.body.code).toBe('MEDIA_NOT_FOUND');
      },
      APP_TIMEOUT_MS,
    );

    it('/api/docs(문서)는 자격 없이 200 이다', async () => {
      const response = await request(app.getHttpServer()).get('/api/docs');

      expect(response.status).toBe(200);
    });
  });
});

// ---------- 부팅 검사 (규약 1) ----------

// 규약 1을 어기는(또는 지키는) 테스트 전용 컨트롤러를 데코레이터 모듈에서 만든다.
// 데코레이터가 실행 시 로드되므로 클래스도 함수 안에서 정의한다.
type ModuleClass = new () => object;

const VIOLATION = {
  twoOnHandler: '한 핸들러에 서로 다른 방식 둘(@Public + @InternalOnly)',
  classPublicMethodRefresh: '컨트롤러 @Public 과 메서드 @RefreshAuth 가 다름',
  classInternalMethodOAuth: '컨트롤러 @InternalOnly 와 메서드 @OAuthFlow 가 다름',
  sameTwice: '한 핸들러에 같은 방식 두 번(@Public @Public)',
  classSameTwice: '한 컨트롤러에 같은 방식 두 번(@Public @Public)',
  classTwoDifferent: '한 컨트롤러에 서로 다른 방식 둘(@Public + @InternalOnly)',
} as const;
const VALID = {
  publicClass: '컨트롤러에만 @Public',
  oneEach: '핸들러마다 방식 하나 또는 기본(관리자 JWT)',
  // 판정 3(① 뒤): 컨트롤러와 메서드에 같은 방식이면 결과가 한 방식이므로 허용한다.
  sameOnClassAndMethod: '컨트롤러 @Public + 메서드 @Public (같은 방식)',
} as const;

function violatingModules(d: AuthMethodDecorators): Record<string, ModuleClass> {
  @Controller('boot-check/method-two')
  class TwoMethodsOnHandler {
    @Get()
    @d.Public()
    @d.InternalOnly()
    read(): string {
      return 'x';
    }
  }
  @Module({ controllers: [TwoMethodsOnHandler] })
  class TwoMethodsOnHandlerModule {}

  @Controller('boot-check/class-method')
  @d.Public()
  class ClassAndMethodDiffer {
    @Post()
    @d.RefreshAuth()
    write(): string {
      return 'x';
    }
  }
  @Module({ controllers: [ClassAndMethodDiffer] })
  class ClassAndMethodDifferModule {}

  @Controller('boot-check/class-internal')
  @d.InternalOnly()
  class InternalClassOAuthMethod {
    @Get()
    @d.OAuthFlow()
    read(): string {
      return 'x';
    }
  }
  @Module({ controllers: [InternalClassOAuthMethod] })
  class InternalClassOAuthMethodModule {}

  @Controller('boot-check/same-twice')
  class SameMethodTwice {
    @Get()
    @d.Public()
    @d.Public()
    read(): string {
      return 'x';
    }
  }
  @Module({ controllers: [SameMethodTwice] })
  class SameMethodTwiceModule {}

  @Controller('boot-check/class-same-twice')
  @d.Public()
  @d.Public()
  class ClassSameTwice {
    @Get()
    read(): string {
      return 'x';
    }
  }
  @Module({ controllers: [ClassSameTwice] })
  class ClassSameTwiceModule {}

  @Controller('boot-check/class-two-different')
  @d.Public()
  @d.InternalOnly()
  class ClassTwoDifferent {
    @Get()
    read(): string {
      return 'x';
    }
  }
  @Module({ controllers: [ClassTwoDifferent] })
  class ClassTwoDifferentModule {}

  return {
    [VIOLATION.classSameTwice]: ClassSameTwiceModule,
    [VIOLATION.classTwoDifferent]: ClassTwoDifferentModule,
    [VIOLATION.twoOnHandler]: TwoMethodsOnHandlerModule,
    [VIOLATION.classPublicMethodRefresh]: ClassAndMethodDifferModule,
    [VIOLATION.classInternalMethodOAuth]: InternalClassOAuthMethodModule,
    [VIOLATION.sameTwice]: SameMethodTwiceModule,
  };
}

function validModules(d: AuthMethodDecorators): Record<string, ModuleClass> {
  @Controller('boot-check/ok-class')
  @d.Public()
  class PublicClass {
    @Get()
    read(): string {
      return 'x';
    }
  }
  @Module({ controllers: [PublicClass] })
  class PublicClassModule {}

  @Controller('boot-check/ok-methods')
  class OneMethodEach {
    @Get('a')
    @d.Public()
    readPublic(): string {
      return 'x';
    }

    @Get('b')
    @d.InternalOnly()
    readInternal(): string {
      return 'x';
    }

    // 데코레이터 없음 = 관리자 JWT(기본). 위반이 아니다.
    @Get('c')
    readAdmin(): string {
      return 'x';
    }
  }
  @Module({ controllers: [OneMethodEach] })
  class OneMethodEachModule {}

  @Controller('boot-check/ok-same-both')
  @d.Public()
  class PublicClassPublicMethod {
    @Get()
    @d.Public()
    read(): string {
      return 'x';
    }
  }
  @Module({ controllers: [PublicClassPublicMethod] })
  class PublicClassPublicMethodModule {}

  return {
    [VALID.publicClass]: PublicClassModule,
    [VALID.oneEach]: OneMethodEachModule,
    [VALID.sameOnClassAndMethod]: PublicClassPublicMethodModule,
  };
}

async function bootWith(module: ModuleClass | undefined): Promise<void> {
  if (!module) throw new Error('테스트 모듈을 찾지 못했다');
  let app: INestApplication | undefined;
  try {
    app = await createApp(envFor('test'), { imports: [module], logStream: discardLogs() });
    await app.init();
  } finally {
    await app?.close();
  }
}

describe('인증 방식 데코레이터 부팅 검사 (규약 1)', () => {
  // 모듈이 없으면(구현 전) 여기서 실패한다.
  const decorators = (): AuthMethodDecorators => loadAuthMethodDecorators();

  it('데코레이터 모듈이 네 방식(Public·OAuthFlow·RefreshAuth·InternalOnly)을 내보낸다', () => {
    const d = decorators();

    for (const name of ['Public', 'OAuthFlow', 'RefreshAuth', 'InternalOnly'] as const) {
      expect({ name, type: typeof d[name] }).toEqual({ name, type: 'function' });
    }
  });

  it.each(Object.values(VIOLATION))(
    '%s → 앱 시작이 실패한다',
    async (label) => {
      await expect(bootWith(violatingModules(decorators())[label])).rejects.toThrow();
    },
    APP_TIMEOUT_MS,
  );

  it.each(Object.values(VALID))(
    '%s → 앱이 뜬다 (검사가 정상 앱까지 막지 않는다)',
    async (label) => {
      await expect(bootWith(validModules(decorators())[label])).resolves.toBeUndefined();
    },
    APP_TIMEOUT_MS,
  );
});

// ---------- TestAuthModule (규약 12) ----------

describe.each(['production', 'development'] as const)(
  'TestAuthModule 은 NODE_ENV=%s 에 없다 (규약 12)',
  (nodeEnv) => {
    let app: INestApplication;

    beforeAll(async () => {
      app = await startApp(nodeEnv);
    }, APP_TIMEOUT_MS);

    afterAll(async () => {
      await app?.close();
    });

    it(`POST ${TEST_AUTH_SESSION_PATH} 는 404 이고 쿠키를 발급하지 않는다`, async () => {
      const response = await request(app.getHttpServer())
        .post(TEST_AUTH_SESSION_PATH)
        .set(CSRF_HEADER, CSRF_VALUE)
        .send({});

      expect(response.status).toBe(404);
      expect(response.headers['set-cookie']).toBeUndefined();
    });
  },
);

const SOURCE_ROOT = join(__dirname, '..', 'src');
const TEST_AUTH_MODULE_CLASS = /\bclass\s+TestAuthModule\b/;
const SPEC_FILE = /\.(spec|unit\.test)\.ts$/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'generated' ? [] : sourceFiles(path);
    return entry.name.endsWith('.ts') && !SPEC_FILE.test(entry.name) ? [path] : [];
  });
}

// `import ... from '<경로>/test-auth.module'` 처럼 파일 맨 위에서 항상 불러오는 문장.
function staticImportPattern(moduleBaseName: string): RegExp {
  const escaped = moduleBaseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^\\s*(import|export)\\s[^;]*?from\\s+['"][^'"]*/${escaped}['"]`, 'm');
}

describe('TestAuthModule 조건부 import (규약 12, 운영 빌드에 포함하지 않음)', () => {
  it('TestAuthModule 을 정의한 파일을 다른 소스가 정적으로 import 하지 않고, 실행 시(조건부)에만 불러온다', () => {
    const files = sourceFiles(SOURCE_ROOT);
    const declaring = files.filter((file) =>
      TEST_AUTH_MODULE_CLASS.test(readFileSync(file, 'utf8')),
    );
    expect(declaring.map((file) => relative(SOURCE_ROOT, file))).toHaveLength(1);

    const declaringFile = declaring[0] as string;
    const moduleBaseName = basename(declaringFile, '.ts');
    const others = files.filter((file) => file !== declaringFile);
    const staticImporters = others.filter((file) =>
      staticImportPattern(moduleBaseName).test(readFileSync(file, 'utf8')),
    );
    const referencing = others.filter((file) =>
      readFileSync(file, 'utf8').includes(moduleBaseName),
    );

    expect(staticImporters.map((file) => relative(SOURCE_ROOT, file))).toEqual([]);
    expect(referencing.length).toBeGreaterThan(0);
  });
});

// ---------- 환경변수 (규약 11) ----------

describe('createApp 인증 환경변수 검증 (규약 11)', () => {
  const baseEnv = (): Record<string, unknown> => envFor('test');
  const without = (name: string): Record<string, unknown> => {
    const env = baseEnv();
    delete env[name];
    return env;
  };
  const create = (env: Record<string, unknown>) =>
    createApp(env, { logStream: discardLogs() }).then((app) => app.close());

  it.each(AUTH_ENV_NAMES)(
    '%s 가 없으면 앱 생성이 reject 되고 메시지에 이름이 있다',
    async (name) => {
      await expect(create(without(name))).rejects.toThrow(name);
    },
  );

  it.each(AUTH_ENV_NAMES)('%s 가 빈 문자열이면 앱 생성이 reject 된다', async (name) => {
    await expect(create({ ...baseEnv(), [name]: '' })).rejects.toThrow(name);
  });

  it.each(['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'])(
    `%s 가 ${MIN_JWT_SIGNING_LENGTH - 1}자면 reject 되고 메시지에 값이 없다`,
    async (name) => {
      const shortValue = 'leak-check-jwt-'.padEnd(MIN_JWT_SIGNING_LENGTH - 1, 'x');

      const creation = create({ ...baseEnv(), [name]: shortValue });

      await expect(creation).rejects.toThrow(name);
      await expect(creation).rejects.not.toThrow(shortValue);
    },
  );

  it('다른 변수 때문에 실패해도 메시지에 인증 비밀값(JWT·GitHub client secret)을 담지 않는다', async () => {
    const creation = create({ ...baseEnv(), NODE_ENV: 'staging' });

    await expect(creation).rejects.toThrow('NODE_ENV');
    for (const value of Object.values(DUMMY_AUTH_VALUES)) {
      await expect(creation).rejects.not.toThrow(value);
    }
  });
});
