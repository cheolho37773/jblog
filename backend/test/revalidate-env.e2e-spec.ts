import { createApp } from '../src/bootstrap';
import { validateEnv } from '../src/config/env.validation';
import { discardLogs } from './fixtures/auth-http';
import { withAuthEnv } from './fixtures/auth-env';
import { buildUnreachableDatabaseUrl } from './fixtures/database-url';
import { TEST_INTERNAL_KEY } from './fixtures/internal-key';
import {
  DUMMY_REVALIDATE_VALUE,
  MIN_REVALIDATE_VALUE_LENGTH,
  REVALIDATE_ENV_NAMES,
} from './fixtures/revalidate-env';

// M3-04 환경변수(규약 8)와 테스트 환경의 타이머(규약 9). DB 없이 닫힌 포트로 앱을 만든다.

const APP_TIMEOUT_MS = 20_000;
const WORKER_INTERVAL_MS = 5_000;
const SCHEDULE_INTERVAL_MS = 60_000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const PERIODIC_INTERVALS_MS = [WORKER_INTERVAL_MS, SCHEDULE_INTERVAL_MS, CLEANUP_INTERVAL_MS];

function envFor(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return withAuthEnv({
    NODE_ENV: 'test',
    API_PORT: '4000',
    DATABASE_URL: buildUnreachableDatabaseUrl(),
    INTERNAL_API_KEY: TEST_INTERNAL_KEY,
    ...overrides,
  });
}

function without(name: string): Record<string, unknown> {
  const env = envFor();
  delete env[name];
  return env;
}

describe('캐시 갱신 환경변수 (M3-04 규약 8)', () => {
  const create = (env: Record<string, unknown>) =>
    createApp(env, { logStream: discardLogs() }).then((app) => app.close());

  it.each(REVALIDATE_ENV_NAMES)(
    '%s 가 없으면 앱 생성이 reject 되고 메시지에 이름이 있다',
    async (name) => {
      await expect(create(without(name))).rejects.toThrow(name);
    },
    APP_TIMEOUT_MS,
  );

  it.each(REVALIDATE_ENV_NAMES)(
    '%s 가 빈 문자열이면 앱 생성이 reject 된다',
    async (name) => {
      await expect(create(envFor({ [name]: '' }))).rejects.toThrow(name);
    },
    APP_TIMEOUT_MS,
  );

  it('WEB_REVALIDATE_URL 이 URL 형식이 아니면 거부한다', () => {
    expect(() => validateEnv(envFor({ WEB_REVALIDATE_URL: 'not a url' }))).toThrow(
      'WEB_REVALIDATE_URL',
    );
  });

  it(`REVALIDATE_SECRET 은 ${MIN_REVALIDATE_VALUE_LENGTH}자는 통과하고 ${MIN_REVALIDATE_VALUE_LENGTH - 1}자는 거부하며 메시지에 값이 없다`, () => {
    const exact = 'a'.repeat(MIN_REVALIDATE_VALUE_LENGTH);
    const short = 'leak-check-rv-'.padEnd(MIN_REVALIDATE_VALUE_LENGTH - 1, 'x');

    expect(() => validateEnv(envFor({ REVALIDATE_SECRET: exact }))).not.toThrow();
    let message = '';
    try {
      validateEnv(envFor({ REVALIDATE_SECRET: short }));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('REVALIDATE_SECRET');
    expect(message).not.toContain(short);
  });

  it('필수 변수 누락 오류 메시지에 다른 변수의 비밀값이 없다', async () => {
    const creation = create(without('WEB_REVALIDATE_URL'));

    await expect(creation).rejects.not.toThrow(DUMMY_REVALIDATE_VALUE);
  });
});

describe('NODE_ENV=test 에서 주기 실행이 돌지 않는다 (M3-04 규약 9)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it(
    '작업자(5초)·예약 발행(1분)·정리(1시간) 타이머를 만들지 않는다',
    async () => {
      const intervals = jest.spyOn(global, 'setInterval');
      const timeouts = jest.spyOn(global, 'setTimeout');

      const app = await createApp(envFor(), { logStream: discardLogs() });
      await app.init();
      const created = [...intervals.mock.calls, ...timeouts.mock.calls]
        .map(([, delay]) => delay as number | undefined)
        .filter((delay) => delay !== undefined && PERIODIC_INTERVALS_MS.includes(delay));
      await app.close();

      expect(created).toEqual([]);
    },
    APP_TIMEOUT_MS,
  );
});
