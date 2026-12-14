import { describe, expect, it } from 'vitest';
import { PUBLIC_ENV_KEYS, findSecretLikePublicKeys, parseBuildEnv, parseEnv } from './env.schema';

// 명백한 더미 URL. 비밀값이 아니다.
const API_URL = 'http://api.dummy.invalid:4000';
const SITE_URL = 'http://site.dummy.invalid:3000';
const NOT_A_URL = 'not-a-url-dummy';
// 명백한 더미 값. 비밀이 아니다 (최소 길이 16자 이상).
const INTERNAL_KEY = 'dummy-internal-key-not-secret';
const SHORT_INTERNAL_KEY = 'short-dummy-15ch'.slice(0, 15);

// 명백한 더미 값. 비밀이 아니다 (최소 길이 32자, 백엔드 MIN_REVALIDATE_SECRET_LENGTH와 같다).
const REVALIDATE_DUMMY_VALUE = 'dummy-revalidate-shared-0123456789';
const REVALIDATE_MIN_LENGTH = 32;

// 명백한 더미 값. 비밀이 아니다 (최소 길이 32자, 백엔드 MIN_JWT_SIGNING_LENGTH와 같다, M3-10 규약 1).
const JWT_ACCESS_ENV_NAME = 'JWT_ACCESS_SECRET';
const JWT_ACCESS_DUMMY_VALUE = 'dummy-jwt-access-shared-0123456789';
const JWT_ACCESS_MIN_LENGTH = 32;

const validRaw = {
  API_INTERNAL_URL: API_URL,
  NEXT_PUBLIC_SITE_URL: SITE_URL,
  INTERNAL_API_KEY: INTERNAL_KEY,
  REVALIDATE_SECRET: REVALIDATE_DUMMY_VALUE,
  [JWT_ACCESS_ENV_NAME]: JWT_ACCESS_DUMMY_VALUE,
};

function parseErrorMessage(raw: Record<string, unknown>): string {
  try {
    parseEnv(raw);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('parseEnv가 오류를 던지지 않았다');
}

describe('parseEnv', () => {
  it('올바른 값이면 서버 값과 공개 값을 나눠 돌려준다', () => {
    const parsed = parseEnv(validRaw);

    expect(parsed.server.API_INTERNAL_URL).toBe(API_URL);
    expect(parsed.public.NEXT_PUBLIC_SITE_URL).toBe(SITE_URL);
  });

  it('공개 값 객체에는 NEXT_PUBLIC_ 키만 담긴다', () => {
    const parsed = parseEnv({ ...validRaw, UNRELATED_DUMMY: 'x' });

    const keys = Object.keys(parsed.public);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((key) => key.startsWith('NEXT_PUBLIC_'))).toBe(true);
    expect(Object.keys(parsed.server)).not.toContain('NEXT_PUBLIC_SITE_URL');
  });

  it.each(['API_INTERNAL_URL', 'NEXT_PUBLIC_SITE_URL'])(
    '%s가 없으면 변수 이름을 담은 오류로 실패한다',
    (name) => {
      const raw: Record<string, unknown> = { ...validRaw };
      delete raw[name];

      expect(parseErrorMessage(raw)).toContain(name);
    },
  );

  it.each(['API_INTERNAL_URL', 'NEXT_PUBLIC_SITE_URL'])(
    '%s가 URL이 아니면 변수 이름만 담고 값은 담지 않은 오류로 실패한다',
    (name) => {
      const message = parseErrorMessage({ ...validRaw, [name]: NOT_A_URL });

      expect(message).toContain(name);
      expect(message).not.toContain(NOT_A_URL);
    },
  );

  it('두 변수가 모두 잘못되면 오류에 두 이름이 모두 담긴다', () => {
    const message = parseErrorMessage({});

    expect(message).toContain('API_INTERNAL_URL');
    expect(message).toContain('NEXT_PUBLIC_SITE_URL');
  });

  it('빈 문자열은 기본값 없이 거부한다', () => {
    expect(parseErrorMessage({ ...validRaw, API_INTERNAL_URL: '' })).toContain('API_INTERNAL_URL');
  });
});

describe('parseEnv: INTERNAL_API_KEY (M2-E 동작 규약 5)', () => {
  it('서버 값에만 담기고 공개 값에는 들어가지 않는다', () => {
    const parsed = parseEnv(validRaw);

    expect(parsed.server.INTERNAL_API_KEY).toBe(INTERNAL_KEY);
    expect(Object.keys(parsed.public)).not.toContain('INTERNAL_API_KEY');
    expect(JSON.stringify(parsed.public)).not.toContain(INTERNAL_KEY);
  });

  it('INTERNAL_API_KEY가 없으면 이름만 담은 오류로 실패한다', () => {
    const raw: Record<string, unknown> = { ...validRaw };
    delete raw.INTERNAL_API_KEY;

    expect(parseErrorMessage(raw)).toContain('INTERNAL_API_KEY');
  });

  it('빈 문자열이면 실패한다', () => {
    expect(parseErrorMessage({ ...validRaw, INTERNAL_API_KEY: '' })).toContain('INTERNAL_API_KEY');
  });

  it('16자 미만이면 이름만 담고 값은 담지 않은 오류로 실패한다', () => {
    expect(SHORT_INTERNAL_KEY).toHaveLength(15);

    const message = parseErrorMessage({ ...validRaw, INTERNAL_API_KEY: SHORT_INTERNAL_KEY });

    expect(message).toContain('INTERNAL_API_KEY');
    expect(message).not.toContain(SHORT_INTERNAL_KEY);
  });

  it('16자이면 통과한다', () => {
    const sixteen = 'k'.repeat(16);

    expect(parseEnv({ ...validRaw, INTERNAL_API_KEY: sixteen }).server.INTERNAL_API_KEY).toBe(
      sixteen,
    );
  });

  it('INTERNAL_API_KEY 이름은 공개 변수 목록에 없다(findSecretLikePublicKeys 검사 유지)', () => {
    expect(PUBLIC_ENV_KEYS).not.toContain('INTERNAL_API_KEY');
    expect(findSecretLikePublicKeys(['NEXT_PUBLIC_INTERNAL_API_KEY'])).toEqual([
      'NEXT_PUBLIC_INTERNAL_API_KEY',
    ]);
  });
});

describe('parseEnv: REVALIDATE_SECRET (M3-09 동작 규약 1)', () => {
  it('서버 값에만 담기고 공개 값에는 들어가지 않는다', () => {
    const parsed = parseEnv(validRaw);

    expect((parsed.server as Record<string, unknown>).REVALIDATE_SECRET).toBe(
      REVALIDATE_DUMMY_VALUE,
    );
    expect(Object.keys(parsed.public)).not.toContain('REVALIDATE_SECRET');
    expect(JSON.stringify(parsed.public)).not.toContain(REVALIDATE_DUMMY_VALUE);
  });

  it('없으면 이름만 담은 오류로 실패한다', () => {
    const raw: Record<string, unknown> = { ...validRaw };
    delete raw.REVALIDATE_SECRET;

    expect(parseErrorMessage(raw)).toContain('REVALIDATE_SECRET');
  });

  it('빈 문자열이면 실패한다', () => {
    expect(parseErrorMessage({ ...validRaw, REVALIDATE_SECRET: '' })).toContain(
      'REVALIDATE_SECRET',
    );
  });

  it('31자이면 이름만 담고 값은 담지 않은 오류로 실패한다', () => {
    const thirtyOne = 'v'.repeat(REVALIDATE_MIN_LENGTH - 1);

    const message = parseErrorMessage({ ...validRaw, REVALIDATE_SECRET: thirtyOne });

    expect(message).toContain('REVALIDATE_SECRET');
    expect(message).not.toContain(thirtyOne);
  });

  it('32자이면 통과한다', () => {
    const thirtyTwo = 'v'.repeat(REVALIDATE_MIN_LENGTH);

    const { server } = parseEnv({ ...validRaw, REVALIDATE_SECRET: thirtyTwo });
    expect((server as Record<string, unknown>).REVALIDATE_SECRET).toBe(thirtyTwo);
  });

  it('이름은 공개 변수 목록에 없다', () => {
    expect(PUBLIC_ENV_KEYS).not.toContain('REVALIDATE_SECRET');
  });
});

describe('parseEnv: JWT_ACCESS_SECRET (M3-10 동작 규약 1)', () => {
  const withoutJwt = () => {
    const raw: Record<string, unknown> = { ...validRaw };
    delete raw[JWT_ACCESS_ENV_NAME];
    return raw;
  };

  it('서버 값에만 담기고 공개 값에는 들어가지 않는다', () => {
    const parsed = parseEnv(validRaw);

    expect((parsed.server as Record<string, unknown>)[JWT_ACCESS_ENV_NAME]).toBe(
      JWT_ACCESS_DUMMY_VALUE,
    );
    expect(Object.keys(parsed.public)).not.toContain(JWT_ACCESS_ENV_NAME);
    expect(JSON.stringify(parsed.public)).not.toContain(JWT_ACCESS_DUMMY_VALUE);
  });

  it('없으면 이름만 담은 오류로 실패한다', () => {
    expect(parseErrorMessage(withoutJwt())).toContain(JWT_ACCESS_ENV_NAME);
  });

  it('빈 문자열이면 실패한다', () => {
    expect(parseErrorMessage({ ...validRaw, [JWT_ACCESS_ENV_NAME]: '' })).toContain(
      JWT_ACCESS_ENV_NAME,
    );
  });

  it('31자이면 이름만 담고 값은 담지 않은 오류로 실패한다', () => {
    const thirtyOne = 'j'.repeat(JWT_ACCESS_MIN_LENGTH - 1);

    const message = parseErrorMessage({ ...validRaw, [JWT_ACCESS_ENV_NAME]: thirtyOne });

    expect(message).toContain(JWT_ACCESS_ENV_NAME);
    expect(message).not.toContain(thirtyOne);
  });

  it('32자이면 통과한다', () => {
    const thirtyTwo = 'j'.repeat(JWT_ACCESS_MIN_LENGTH);

    const { server } = parseEnv({ ...validRaw, [JWT_ACCESS_ENV_NAME]: thirtyTwo });
    expect((server as Record<string, unknown>)[JWT_ACCESS_ENV_NAME]).toBe(thirtyTwo);
  });

  it('이름은 공개 변수 목록에 없고, NEXT_PUBLIC_ 으로 두면 비밀값 이름 검사에 걸린다', () => {
    expect(PUBLIC_ENV_KEYS).not.toContain(JWT_ACCESS_ENV_NAME);
    expect(findSecretLikePublicKeys([`NEXT_PUBLIC_${JWT_ACCESS_ENV_NAME}`])).toEqual([
      `NEXT_PUBLIC_${JWT_ACCESS_ENV_NAME}`,
    ]);
  });

  it('빌드 검증(parseBuildEnv)은 없어도 통과하고, 있어도 결과에 담지 않는다', () => {
    const buildRaw = { API_INTERNAL_URL: API_URL, NEXT_PUBLIC_SITE_URL: SITE_URL };

    expect(() => parseBuildEnv(buildRaw)).not.toThrow();
    const parsed = parseBuildEnv({ ...buildRaw, [JWT_ACCESS_ENV_NAME]: JWT_ACCESS_DUMMY_VALUE });
    expect(JSON.stringify(parsed)).not.toContain(JWT_ACCESS_DUMMY_VALUE);
  });
});

describe('parseBuildEnv: 빌드는 INTERNAL_API_KEY 없이 통과한다 (M2-E 동작 규약 4)', () => {
  const buildRaw = { API_INTERNAL_URL: API_URL, NEXT_PUBLIC_SITE_URL: SITE_URL };

  it('INTERNAL_API_KEY 없이 통과한다', () => {
    expect(() => parseBuildEnv(buildRaw)).not.toThrow();
  });

  it('REVALIDATE_SECRET 없이 통과한다', () => {
    expect(() => parseBuildEnv(buildRaw)).not.toThrow();
  });

  it('REVALIDATE_SECRET이 있어도 결과에 담지 않는다', () => {
    const parsed = parseBuildEnv({ ...buildRaw, REVALIDATE_SECRET: REVALIDATE_DUMMY_VALUE });

    expect(JSON.stringify(parsed)).not.toContain(REVALIDATE_DUMMY_VALUE);
  });

  it('INTERNAL_API_KEY가 있어도 통과하고 결과에 담지 않는다', () => {
    const parsed = parseBuildEnv({ ...buildRaw, INTERNAL_API_KEY: INTERNAL_KEY });

    expect(JSON.stringify(parsed)).not.toContain(INTERNAL_KEY);
  });

  it.each(['API_INTERNAL_URL', 'NEXT_PUBLIC_SITE_URL'])(
    '빌드에 필요한 %s가 없으면 이름만 담은 오류로 실패한다',
    (name) => {
      const raw: Record<string, unknown> = { ...buildRaw };
      delete raw[name];

      expect(() => parseBuildEnv(raw)).toThrow(name);
    },
  );

  it('빌드에 필요한 변수가 URL이 아니면 값을 담지 않은 오류로 실패한다', () => {
    let message = '';
    try {
      parseBuildEnv({ ...buildRaw, API_INTERNAL_URL: NOT_A_URL });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('API_INTERNAL_URL');
    expect(message).not.toContain(NOT_A_URL);
  });
});

describe('findSecretLikePublicKeys', () => {
  it.each([
    'NEXT_PUBLIC_JWT_SECRET',
    'NEXT_PUBLIC_API_KEY',
    'NEXT_PUBLIC_DATABASE_URL',
    'NEXT_PUBLIC_ACCESS_TOKEN',
    'NEXT_PUBLIC_ADMIN_PASSWORD',
    'NEXT_PUBLIC_VISITOR_HASH_SALT',
    'NEXT_PUBLIC_JWT_ACCESS_TTL',
  ])('비밀값처럼 보이는 공개 변수 이름 %s를 찾아낸다', (name) => {
    expect(findSecretLikePublicKeys([name])).toEqual([name]);
  });

  it('안전한 이름은 통과시키고 위험한 이름만 골라낸다', () => {
    const safe = 'NEXT_PUBLIC_SITE_URL';
    const risky = 'NEXT_PUBLIC_INTERNAL_API_KEY';

    expect(findSecretLikePublicKeys([safe, risky])).toEqual([risky]);
  });

  it('현재 공개 변수 목록에는 비밀값 같은 이름이 없다', () => {
    expect(PUBLIC_ENV_KEYS).toContain('NEXT_PUBLIC_SITE_URL');
    expect(findSecretLikePublicKeys(PUBLIC_ENV_KEYS)).toEqual([]);
  });
});
