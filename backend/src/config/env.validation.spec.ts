import { validateEnv } from './env.validation';

// 명백한 더미 접속 URL. 닫힌 포트(1)를 가리키며 사용자·비밀번호가 없다.
const DUMMY_DATABASE_URL = 'postgresql://127.0.0.1:1/jblog_dummy_db';
// 비밀이 아닌 더미 키. INTERNAL_API_KEY는 16자 이상이어야 한다(M2-04 규약 1).
const DUMMY_INTERNAL_KEY = 'test-internal-key-not-secret';
const MIN_INTERNAL_KEY_LENGTH = 16;
// 인증 환경변수(M3-02 규약 11)의 더미 값. 비밀이 아니다. 이름에 SECRET·KEY 를 쓰지 않는다(커밋 훅 오탐).
const MIN_JWT_SIGNING_LENGTH = 32;
const DUMMY_JWT_ACCESS = 'unit-dummy-jwt-access-signing-value-0001';
const DUMMY_JWT_REFRESH = 'unit-dummy-jwt-refresh-signing-value-0002';
const DUMMY_GITHUB_CLIENT_PASS = 'unit-dummy-github-client-pass';
const DUMMY_CALLBACK_URL = 'http://localhost:3000/api/auth/github/callback';
const DUMMY_ADMIN_GITHUB_ID = '12345678';
const AUTH_ENV = {
  JWT_ACCESS_SECRET: DUMMY_JWT_ACCESS,
  JWT_REFRESH_SECRET: DUMMY_JWT_REFRESH,
  GITHUB_CLIENT_ID: 'unit-dummy-client-id',
  GITHUB_CLIENT_SECRET: DUMMY_GITHUB_CLIENT_PASS,
  GITHUB_CALLBACK_URL: DUMMY_CALLBACK_URL,
  ADMIN_GITHUB_ID: DUMMY_ADMIN_GITHUB_ID,
};
const AUTH_ENV_NAMES = Object.keys(AUTH_ENV);
// 캐시 갱신 환경변수(M3-04 규약 8). 비밀이 아닌 더미 값이다.
const MIN_REVALIDATE_VALUE_LENGTH = 32;
const DUMMY_REVALIDATE_VALUE = 'unit-dummy-revalidate-shared-value-0003';
const REVALIDATE_ENV = {
  WEB_REVALIDATE_URL: 'http://localhost:3000/internal/revalidate',
  REVALIDATE_SECRET: DUMMY_REVALIDATE_VALUE,
};
const REVALIDATE_ENV_NAMES = Object.keys(REVALIDATE_ENV);
// 미디어 업로드 환경변수(M3-08 규약 1). 필수이고 기본값이 없다. 비밀이 아닌 더미 값이다.
const UPLOAD_ENV = {
  UPLOAD_DIR: '/tmp/jblog-unit-dummy-uploads',
  PUBLIC_UPLOAD_BASE_URL: '/uploads',
};
const UPLOAD_ENV_NAMES = Object.keys(UPLOAD_ENV);
const VALID_ENV = {
  NODE_ENV: 'development',
  API_PORT: '4000',
  DATABASE_URL: DUMMY_DATABASE_URL,
  INTERNAL_API_KEY: DUMMY_INTERNAL_KEY,
  ...AUTH_ENV,
  ...REVALIDATE_ENV,
  ...UPLOAD_ENV,
};

// 값이 에러 메시지로 새지 않는지 확인하기 위해 눈에 띄는 더미 값을 쓴다.
const LEAK_CHECK_VALUE = 'leak-check-9f3a';

function envWithout(name: string): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...VALID_ENV };
  delete copy[name];
  return copy;
}

function errorMessageOf(raw: Record<string, unknown>): string {
  try {
    validateEnv(raw);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('validateEnv가 던지지 않았다');
}

describe('validateEnv (환경변수 검증)', () => {
  describe('정상 값', () => {
    it.each(['development', 'test', 'production'])(
      'NODE_ENV=%s 와 API_PORT=4000, 더미 DATABASE_URL 은 통과한다',
      (nodeEnv) => {
        expect(() => validateEnv({ ...VALID_ENV, NODE_ENV: nodeEnv })).not.toThrow();
      },
    );

    it.each(['1', '65535'])('API_PORT 경계값 %s 은 통과한다', (port) => {
      expect(() => validateEnv({ ...VALID_ENV, API_PORT: port })).not.toThrow();
    });

    it('숫자로 넘긴 API_PORT 도 통과한다', () => {
      expect(() => validateEnv({ ...VALID_ENV, API_PORT: 4000 })).not.toThrow();
    });

    it('검증 대상이 아닌 다른 변수가 섞여 있어도 통과한다', () => {
      expect(() => validateEnv({ ...VALID_ENV, PATH: '/usr/bin' })).not.toThrow();
    });
  });

  describe('거부', () => {
    it.each(['NODE_ENV', 'API_PORT', 'DATABASE_URL', 'INTERNAL_API_KEY'])(
      '%s 이 없으면 거부하고 메시지에 변수 이름이 있다',
      (name) => {
        expect(errorMessageOf(envWithout(name))).toContain(name);
      },
    );

    it('모두 없으면 메시지에 모든 필수 변수 이름이 있다', () => {
      const message = errorMessageOf({});

      expect(message).toContain('NODE_ENV');
      expect(message).toContain('API_PORT');
      expect(message).toContain('DATABASE_URL');
      expect(message).toContain('INTERNAL_API_KEY');
      for (const name of AUTH_ENV_NAMES) expect(message).toContain(name);
    });

    it.each(['abc', '0', '65536', '-1', '40.5', ''])('API_PORT=%j 는 거부한다', (port) => {
      expect(errorMessageOf({ ...VALID_ENV, API_PORT: port })).toContain('API_PORT');
    });

    it.each(UPLOAD_ENV_NAMES)(
      '%s 이 없으면 거부하고 메시지에 변수 이름이 있다 (M3-08 규약 1)',
      (name) => {
        expect(errorMessageOf(envWithout(name))).toContain(name);
      },
    );

    it.each(UPLOAD_ENV_NAMES)('%s 이 빈 문자열이면 거부한다 (M3-08 규약 1)', (name) => {
      expect(errorMessageOf({ ...VALID_ENV, [name]: '' })).toContain(name);
    });

    it('모두 없으면 메시지에 업로드 변수 이름도 있다', () => {
      const message = errorMessageOf({});

      for (const name of UPLOAD_ENV_NAMES) expect(message).toContain(name);
    });

    it.each([
      ['절대 경로', '/var/lib/jblog/uploads'],
      ['상대 경로', './uploads'],
    ])('UPLOAD_DIR 은 %s 도 통과한다 (M3-08 규약 1)', (_name, dir) => {
      expect(() => validateEnv({ ...VALID_ENV, UPLOAD_DIR: dir })).not.toThrow();
    });

    it.each(['/uploads', '/uploads/', 'https://cdn.example.com/uploads'])(
      'PUBLIC_UPLOAD_BASE_URL=%s 는 통과한다 (끝의 / 는 정규화 대상이라 거부하지 않는다)',
      (base) => {
        expect(() => validateEnv({ ...VALID_ENV, PUBLIC_UPLOAD_BASE_URL: base })).not.toThrow();
      },
    );

    it('NODE_ENV=staging 은 거부한다', () => {
      expect(errorMessageOf({ ...VALID_ENV, NODE_ENV: 'staging' })).toContain('NODE_ENV');
    });

    it('잘못된 값은 에러 메시지에 출력하지 않는다', () => {
      const message = errorMessageOf({
        NODE_ENV: LEAK_CHECK_VALUE,
        API_PORT: LEAK_CHECK_VALUE,
        DATABASE_URL: LEAK_CHECK_VALUE,
      });

      expect(message).not.toContain(LEAK_CHECK_VALUE);
    });

    it('기본값을 채우지 않는다: 빈 객체는 통과하지 못한다', () => {
      expect(() => validateEnv({})).toThrow(Error);
    });
  });

  describe('DATABASE_URL (M0-06)', () => {
    // 사용자·비밀번호는 URL 객체로 붙인다. 소스에 `스킴://이름:값@` 형태를 쓰지 않기 위해서다.
    function urlWithDummyCredentials(base: string): string {
      const url = new URL(base);
      url.username = 'dummy_user_7c1e';
      url.password = LEAK_CHECK_VALUE;
      return url.toString();
    }

    it.each([
      ['postgresql 스킴', 'postgresql://localhost:5432/jblog'],
      ['postgres 스킴(Testcontainers 형식)', 'postgres://127.0.0.1:55432/test'],
      ['쿼리 파라미터 포함', 'postgresql://localhost:5432/jblog?schema=public'],
    ])('%s URL 은 통과한다', (_caseName, databaseUrl) => {
      expect(() => validateEnv({ ...VALID_ENV, DATABASE_URL: databaseUrl })).not.toThrow();
    });

    it('사용자·비밀번호가 들어간 URL 도 통과한다', () => {
      const databaseUrl = urlWithDummyCredentials('postgresql://localhost:5432/jblog');

      expect(() => validateEnv({ ...VALID_ENV, DATABASE_URL: databaseUrl })).not.toThrow();
    });

    it('검증 결과에 DATABASE_URL 을 그대로 싣는다 (기본값으로 바꾸지 않는다)', () => {
      expect(validateEnv(VALID_ENV)).toMatchObject({ DATABASE_URL: DUMMY_DATABASE_URL });
    });

    it.each(['', 'not-a-url', 12345])(
      'DATABASE_URL=%j 는 거부하고 메시지에 변수 이름이 있다',
      (databaseUrl) => {
        expect(errorMessageOf({ ...VALID_ENV, DATABASE_URL: databaseUrl })).toContain(
          'DATABASE_URL',
        );
      },
    );

    it('형식이 틀린 DATABASE_URL 값은 메시지에 출력하지 않는다', () => {
      const message = errorMessageOf({ ...VALID_ENV, DATABASE_URL: LEAK_CHECK_VALUE });

      expect(message).toContain('DATABASE_URL');
      expect(message.includes(LEAK_CHECK_VALUE)).toBe(false);
    });

    it('다른 변수가 틀려 실패해도 올바른 DATABASE_URL 의 비밀번호를 메시지에 넣지 않는다', () => {
      const databaseUrl = urlWithDummyCredentials('postgresql://localhost:5432/jblog');

      const message = errorMessageOf({
        ...VALID_ENV,
        NODE_ENV: 'staging',
        DATABASE_URL: databaseUrl,
      });

      expect(message.includes(LEAK_CHECK_VALUE)).toBe(false);
    });
  });

  describe('INTERNAL_API_KEY (M2-04)', () => {
    const keyOfLength = (length: number): string => 'k'.repeat(length);

    it(`${MIN_INTERNAL_KEY_LENGTH}자 이상이면 통과한다 (경계 ${MIN_INTERNAL_KEY_LENGTH}자, 긴 값)`, () => {
      expect(() =>
        validateEnv({ ...VALID_ENV, INTERNAL_API_KEY: keyOfLength(MIN_INTERNAL_KEY_LENGTH) }),
      ).not.toThrow();
      expect(() => validateEnv({ ...VALID_ENV, INTERNAL_API_KEY: keyOfLength(64) })).not.toThrow();
    });

    it.each([
      ['15자', keyOfLength(MIN_INTERNAL_KEY_LENGTH - 1)],
      ['빈 문자열', ''],
      ['숫자', 1234567890123456],
    ])('INTERNAL_API_KEY가 %s이면 거부하고 메시지에 이름이 있다', (_label, value) => {
      expect(errorMessageOf({ ...VALID_ENV, INTERNAL_API_KEY: value })).toContain(
        'INTERNAL_API_KEY',
      );
    });

    it('거부 메시지에 키 값을 담지 않는다 (15자 값)', () => {
      const shortKey = `${LEAK_CHECK_VALUE}x`.slice(0, MIN_INTERNAL_KEY_LENGTH - 1);

      const message = errorMessageOf({ ...VALID_ENV, INTERNAL_API_KEY: shortKey });

      expect(message).toContain('INTERNAL_API_KEY');
      expect(message.includes(shortKey)).toBe(false);
    });

    it('다른 변수가 틀려 실패해도 올바른 키 값을 메시지에 넣지 않는다', () => {
      const message = errorMessageOf({ ...VALID_ENV, NODE_ENV: 'staging' });

      expect(message.includes(DUMMY_INTERNAL_KEY)).toBe(false);
    });
  });
  describe('인증 환경변수 (M3-02 규약 11)', () => {
    const ofLength = (length: number): string => 'j'.repeat(length);

    it.each(AUTH_ENV_NAMES)('%s 가 없으면 거부하고 메시지에 이름이 있다 (기본값 없음)', (name) => {
      expect(errorMessageOf(envWithout(name))).toContain(name);
    });

    it.each(AUTH_ENV_NAMES)('%s 가 빈 문자열이면 거부한다', (name) => {
      expect(errorMessageOf({ ...VALID_ENV, [name]: '' })).toContain(name);
    });

    it('검증 결과에 인증 값을 그대로 싣는다', () => {
      expect(validateEnv(VALID_ENV)).toMatchObject(AUTH_ENV);
    });

    it.each(['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'])(
      `%s 는 ${MIN_JWT_SIGNING_LENGTH}자부터 통과하고 ${MIN_JWT_SIGNING_LENGTH - 1}자는 거부한다`,
      (name) => {
        expect(() =>
          validateEnv({ ...VALID_ENV, [name]: ofLength(MIN_JWT_SIGNING_LENGTH) }),
        ).not.toThrow();
        expect(
          errorMessageOf({ ...VALID_ENV, [name]: ofLength(MIN_JWT_SIGNING_LENGTH - 1) }),
        ).toContain(name);
      },
    );

    it.each([
      ['http localhost', 'http://localhost:3000/api/auth/github/callback'],
      ['https 운영 도메인', 'https://blog.example.com/api/auth/github/callback'],
    ])('GITHUB_CALLBACK_URL 이 %s URL 이면 통과한다', (_label, url) => {
      expect(() => validateEnv({ ...VALID_ENV, GITHUB_CALLBACK_URL: url })).not.toThrow();
    });

    it.each(['not-a-url', '/api/auth/github/callback'])(
      'GITHUB_CALLBACK_URL=%j 는 거부한다',
      (url) => {
        expect(errorMessageOf({ ...VALID_ENV, GITHUB_CALLBACK_URL: url })).toContain(
          'GITHUB_CALLBACK_URL',
        );
      },
    );

    it.each(['1', '12345678', '987654321012'])(
      'ADMIN_GITHUB_ID=%j (양의 정수 문자열)는 통과한다',
      (id) => {
        expect(() => validateEnv({ ...VALID_ENV, ADMIN_GITHUB_ID: id })).not.toThrow();
      },
    );

    it.each(['0', '-1', '12.5', 'abc', 'octocat', '1e3', ' 123'])(
      'ADMIN_GITHUB_ID=%j 는 거부한다',
      (id) => {
        expect(errorMessageOf({ ...VALID_ENV, ADMIN_GITHUB_ID: id })).toContain('ADMIN_GITHUB_ID');
      },
    );

    it('JWT 서명 값이 짧아 거부돼도 메시지에 그 값을 담지 않는다', () => {
      const shortValue = `${LEAK_CHECK_VALUE}-jwt`.padEnd(MIN_JWT_SIGNING_LENGTH - 1, 'x');

      const message = errorMessageOf({ ...VALID_ENV, JWT_ACCESS_SECRET: shortValue });

      expect(message).toContain('JWT_ACCESS_SECRET');
      expect(message.includes(shortValue)).toBe(false);
    });

    it('다른 변수가 틀려 실패해도 올바른 인증 비밀값을 메시지에 넣지 않는다', () => {
      const message = errorMessageOf({ ...VALID_ENV, NODE_ENV: 'staging' });

      for (const value of [DUMMY_JWT_ACCESS, DUMMY_JWT_REFRESH, DUMMY_GITHUB_CLIENT_PASS]) {
        expect(message.includes(value)).toBe(false);
      }
    });
  });

  describe('캐시 갱신 변수 (M3-04 규약 8)', () => {
    it.each(REVALIDATE_ENV_NAMES)(
      '%s 가 없으면 거부하고 메시지에 이름이 있다 (기본값 없음)',
      (name) => {
        expect(errorMessageOf(envWithout(name))).toContain(name);
      },
    );

    it.each(REVALIDATE_ENV_NAMES)('%s 가 빈 문자열이면 거부한다', (name) => {
      expect(errorMessageOf({ ...VALID_ENV, [name]: '' })).toContain(name);
    });

    it('WEB_REVALIDATE_URL 이 URL 형식이 아니면 거부한다', () => {
      expect(errorMessageOf({ ...VALID_ENV, WEB_REVALIDATE_URL: 'not a url' })).toContain(
        'WEB_REVALIDATE_URL',
      );
    });

    it(`REVALIDATE_SECRET 은 ${MIN_REVALIDATE_VALUE_LENGTH}자는 통과하고 ${MIN_REVALIDATE_VALUE_LENGTH - 1}자는 거부한다`, () => {
      const exact = 'a'.repeat(MIN_REVALIDATE_VALUE_LENGTH);
      const short = 'leak-check-rv-'.padEnd(MIN_REVALIDATE_VALUE_LENGTH - 1, 'x');

      expect(() => validateEnv({ ...VALID_ENV, REVALIDATE_SECRET: exact })).not.toThrow();
      const message = errorMessageOf({ ...VALID_ENV, REVALIDATE_SECRET: short });
      expect(message).toContain('REVALIDATE_SECRET');
      expect(message).not.toContain(short);
    });
  });
});

// M6-01 규약 1·2: 조회수·좋아요 기능 스위치와, 켰을 때만 필요한 해시 값.
describe('validateEnv: FEATURE_REACTIONS·VISITOR_HASH_SALT', () => {
  const MIN_SALT_LENGTH = 32;
  const DUMMY_SALT = 'x'.repeat(MIN_SALT_LENGTH);

  it('없으면 꺼짐이고 VISITOR_HASH_SALT 없이 통과한다', () => {
    expect(validateEnv(VALID_ENV).FEATURE_REACTIONS).toBe(false);
  });

  it('false 면 꺼짐이고 짧은 VISITOR_HASH_SALT 도 막지 않는다', () => {
    const env = validateEnv({
      ...VALID_ENV,
      FEATURE_REACTIONS: 'false',
      VISITOR_HASH_SALT: 'short',
    });

    expect(env.FEATURE_REACTIONS).toBe(false);
  });

  it('true 이고 32자 값이 있으면 켜진다', () => {
    const env = validateEnv({
      ...VALID_ENV,
      FEATURE_REACTIONS: 'true',
      VISITOR_HASH_SALT: DUMMY_SALT,
    });

    expect(env.FEATURE_REACTIONS).toBe(true);
    expect(env.VISITOR_HASH_SALT).toBe(DUMMY_SALT);
  });

  it.each(['', 'TRUE', '1', 'yes', ' true'])('FEATURE_REACTIONS="%s" 는 거부한다', (value) => {
    expect(errorMessageOf({ ...VALID_ENV, FEATURE_REACTIONS: value })).toContain(
      'FEATURE_REACTIONS',
    );
  });

  it('켰는데 VISITOR_HASH_SALT 가 없으면 이름을 알리고 거부한다', () => {
    expect(errorMessageOf({ ...VALID_ENV, FEATURE_REACTIONS: 'true' })).toContain(
      'VISITOR_HASH_SALT',
    );
  });

  it('켰는데 31자면 거부하고 값은 메시지에 없다', () => {
    const tooShort = LEAK_CHECK_VALUE.padEnd(MIN_SALT_LENGTH - 1, 'x');
    const message = errorMessageOf({
      ...VALID_ENV,
      FEATURE_REACTIONS: 'true',
      VISITOR_HASH_SALT: tooShort,
    });

    expect(message).toContain('VISITOR_HASH_SALT');
    expect(message).not.toContain(LEAK_CHECK_VALUE);
  });
});
