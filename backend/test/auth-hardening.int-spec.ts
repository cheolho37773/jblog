import { Controller, Get, type INestApplication, Module, Post } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { DUMMY_JWT_ACCESS, TEST_ADMIN_GITHUB_ID } from './fixtures/auth-env';
import {
  ACCESS_COOKIE,
  appOptionsWith,
  cookieHeader,
  CSRF_VALUE,
  decodeJwt,
  discardLogs,
  FakeGithubOAuthClient,
  type HmacAlgorithm,
  nowInSeconds,
  requireCookie,
  signHmac,
} from './fixtures/auth-http';
import { createAuthIntegrationEnv } from './fixtures/auth-integration-env';
import {
  closeIntegrationDatabase,
  type IntegrationDatabase,
  prepareIntegrationDatabase,
  resetDatabase,
} from './support/integration-db';

// M3-02 ③ 독립 검증 (실제 PostgreSQL): ① 테스트가 직접 겨누지 않은 경계.
//  - 데코레이터 없는 새 라우트: 유효한 관리자 jb_at 이면 열리고, 상태 변경에는 CSRF 를 요구한다(기본 = 관리자 JWT)
//  - JWT 알고리즘 고정: 같은 서명 값이라도 HS256 이 아닌 HMAC(HS384·HS512)은 거부
//  - 페이로드 모양: tv 가 정수가 아니면 거부
//  - CSRF 우회 시도: 헤더 이름 대소문자는 HTTP 규칙대로 무관, 값 중복·메서드 덮어쓰기 헤더로는 통과 못 함

const NOT_IMPLEMENTED = 501;
const TEST_AUTH_SESSION_PATH = '/api/test-auth/session';
const LOWERCASE_CSRF_HEADER = 'x-requested-with';
const ONE_HOUR_SECONDS = 3600;

@Controller('undecorated-probe')
class UndecoratedController {
  @Get()
  read(): { reached: boolean } {
    return { reached: true };
  }

  @Post()
  write(): { reached: boolean } {
    return { reached: true };
  }
}

@Module({ controllers: [UndecoratedController] })
class UndecoratedModule {}

describe('M3-02 ③ 인증 경계 보강 (실제 PostgreSQL)', () => {
  let db: IntegrationDatabase;
  let app: INestApplication;

  beforeAll(async () => {
    db = await prepareIntegrationDatabase();
    const github = new FakeGithubOAuthClient({
      id: TEST_ADMIN_GITHUB_ID,
      login: 'x',
      avatarUrl: null,
    });
    const options = { ...appOptionsWith(github, discardLogs()), imports: [UndecoratedModule] };
    app = await createApp(createAuthIntegrationEnv(db.databaseUrl), options);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    if (db) await closeIntegrationDatabase(db);
  });

  beforeEach(async () => {
    await resetDatabase(db.prisma);
  });

  async function adminAccess(): Promise<string> {
    const response = await request(app.getHttpServer())
      .post(TEST_AUTH_SESSION_PATH)
      .set('X-Requested-With', CSRF_VALUE)
      .send({});
    return requireCookie(response, ACCESS_COOKIE).value;
  }

  const getMe = (access: string) =>
    request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Cookie', cookieHeader({ [ACCESS_COOKIE]: access }));

  const postProbe = (access: string) =>
    request(app.getHttpServer())
      .post('/api/undecorated-probe')
      .set('Cookie', cookieHeader({ [ACCESS_COOKIE]: access }));

  describe('데코레이터 없는 새 라우트 = 관리자 JWT', () => {
    it('유효한 jb_at 이면 GET 핸들러가 돈다', async () => {
      const access = await adminAccess();

      const response = await request(app.getHttpServer())
        .get('/api/undecorated-probe')
        .set('Cookie', cookieHeader({ [ACCESS_COOKIE]: access }));

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ reached: true });
    });

    it('유효한 jb_at 이어도 POST 에 CSRF 헤더가 없으면 403, 있으면 핸들러가 돈다', async () => {
      const access = await adminAccess();

      const withoutHeader = await postProbe(access);
      const withHeader = await postProbe(access).set('X-Requested-With', CSRF_VALUE);

      expect(withoutHeader.status).toBe(403);
      expect(withoutHeader.body.code).toBe('CSRF_REQUIRED');
      expect(withHeader.status).toBe(201);
    });
  });

  describe('JWT 알고리즘 고정·페이로드 모양', () => {
    it('대조군: 발급 토큰 payload 를 HS256 으로 다시 서명하면 통과한다', async () => {
      const { payload } = decodeJwt(await adminAccess());

      expect((await getMe(signHmac(payload, DUMMY_JWT_ACCESS, 'HS256'))).status).toBe(
        NOT_IMPLEMENTED,
      );
    });

    it.each(['HS384', 'HS512'] as HmacAlgorithm[])(
      '같은 서명 값이라도 %s 로 서명한 jb_at 은 401 이다',
      async (algorithm) => {
        const { payload } = decodeJwt(await adminAccess());

        const response = await getMe(signHmac(payload, DUMMY_JWT_ACCESS, algorithm));

        expect(response.status).toBe(401);
      },
    );

    it.each([
      ['문자열', '0'],
      ['소수', 0.5],
      ['없음', undefined],
    ])('tv 가 %s 이면 401 이다', async (_label, tv) => {
      const { payload } = decodeJwt(await adminAccess());

      const response = await getMe(signHmac({ ...payload, tv }, DUMMY_JWT_ACCESS, 'HS256'));

      expect(response.status).toBe(401);
    });

    // ③ 발견(재현): 서명 값이 맞으면 exp 가 없는 jb_at 도 받아들인다(jsonwebtoken 은 exp 가 없으면 만료를 검사하지 않음).
    // 서버는 항상 exp 를 넣어 발급하므로 서명 값이 새지 않는 한 악용할 수 없지만, 새면 영구 토큰이 된다.
    // 규약 2의 "서명·만료"를 엄격히 읽으면 exp 필수가 맞다. 판정 전까지 it.failing 으로 현재 동작을 고정한다:
    // 구현이 exp 를 요구하게 되면 이 테스트가 "예상과 달리 통과"로 실패하므로 그때 it 로 바꾼다.
    it.failing('exp 가 없는 jb_at 은 401 이다 (③ 발견, 판정 대기)', async () => {
      const { payload } = decodeJwt(await adminAccess());
      const withoutExp: Record<string, unknown> = { ...payload };
      delete withoutExp.exp;

      expect((await getMe(signHmac(withoutExp, DUMMY_JWT_ACCESS, 'HS256'))).status).toBe(401);
    });

    it('nbf 가 미래인 jb_at 은 401 이다', async () => {
      const { payload } = decodeJwt(await adminAccess());

      const notYet = signHmac(
        { ...payload, nbf: nowInSeconds() + ONE_HOUR_SECONDS },
        DUMMY_JWT_ACCESS,
        'HS256',
      );

      expect((await getMe(notYet)).status).toBe(401);
    });
  });

  describe('CSRF 우회 시도', () => {
    it('헤더 이름은 대소문자를 가리지 않는다(HTTP 규칙): 소문자 이름 + jblog 는 통과', async () => {
      const access = await adminAccess();

      const response = await postProbe(access).set(LOWERCASE_CSRF_HEADER, CSRF_VALUE);

      expect(response.status).toBe(201);
    });

    it('X-Requested-With 를 두 번 보내면(값이 "jblog, jblog") 403 이다', async () => {
      const access = await adminAccess();

      const response = await postProbe(access).set(
        'X-Requested-With',
        `${CSRF_VALUE}, ${CSRF_VALUE}`,
      );

      expect(response.status).toBe(403);
    });

    it('X-HTTP-Method-Override: GET 으로 POST 를 GET 처럼 보이게 해도 403 이다', async () => {
      const access = await adminAccess();

      const response = await postProbe(access).set('X-HTTP-Method-Override', 'GET');

      expect(response.status).toBe(403);
    });

    it('?_method=GET 쿼리로도 우회되지 않는다', async () => {
      const access = await adminAccess();

      const response = await request(app.getHttpServer())
        .post('/api/undecorated-probe?_method=GET')
        .set('Cookie', cookieHeader({ [ACCESS_COOKIE]: access }));

      expect(response.status).toBe(403);
    });
  });
});
