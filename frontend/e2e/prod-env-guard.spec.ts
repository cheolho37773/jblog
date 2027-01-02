import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { PROD_BUILD, standaloneApp } from './fixtures/build-output';

// 운영 서버의 필수 키 검증 (M2-E 지시서 동작 규약 4, Codex r1 #1).
// prod 프로젝트가 빌드한 standalone 산출물을 키 유무만 달리해 별도 프로세스로 띄운다.
// 빌드는 키 없이 통과해야 하므로(build:verify가 증명) 산출물이 존재한다는 사실로 갈음한다.
// 기동 실패(종료 코드 != 0) 또는 첫 요청 실패 중 하나면 통과이고, 키가 있으면 정상이어야 한다.

const SERVER_JS = path.resolve(standaloneApp(PROD_BUILD), 'server.js');
const GUARD_PORT_NO_KEY = 3102;
const GUARD_PORT_WITH_KEY = 3103;
const KEY_NAME = 'INTERNAL_API_KEY';
// 더미 값이다. 비밀이 아니다. 출력에 새면 안 되는 값임을 확인하려는 표지(canary)다.
const KEY_VALUE = 'guard-test-key-value-not-secret';
// REVALIDATE_SECRET도 런타임 필수다(M3-09 규약 1). 이름 상수는 "비밀 아닌 상수" 규칙에 맞춰 SECRET을 이름에 쓰지 않는다.
const GUARD_PORT_NO_REVALIDATE = 3104;
const REVALIDATE_ENV_NAME = 'REVALIDATE_SECRET';
const GUARD_REVALIDATE_DUMMY = 'guard-dummy-revalidate-0123456789abcdef';
// JWT_ACCESS_SECRET도 런타임 필수다(M3-10 규약 1). 관리자 1차 관문이 jb_at 서명 검증에 쓴다. 이름 상수에 SECRET을 쓰지 않는다.
const GUARD_PORT_NO_JWT_ACCESS = 3105;
const JWT_ACCESS_ENV_NAME = 'JWT_ACCESS_SECRET';
const GUARD_JWT_ACCESS_DUMMY = 'guard-dummy-jwt-access-0123456789abcdef';
const OTHER_VAR_NAME = 'GUARD_TEST_OTHER_VAR';
const OTHER_VAR_CANARY = 'guard-other-secret-value-not-secret';
const READY_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 250;

interface Outcome {
  exitCode: number | null;
  status: number | undefined;
  output: string;
}

// 부모 환경(셸의 키 등)이 새어 들어오지 않게 필요한 값만 명시해 만든다.
function baseEnv(port: number): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'production',
    API_INTERNAL_URL: 'http://localhost:4100',
    NEXT_PUBLIC_SITE_URL: `http://localhost:${port}`,
    PORT: String(port),
    HOSTNAME: '127.0.0.1',
    // 로컬 .env가 이 값을 채우지 않게 항상 명시한다(깨끗한 클론과 개발자 PC의 결과가 같아야 한다).
    [REVALIDATE_ENV_NAME]: GUARD_REVALIDATE_DUMMY,
    [JWT_ACCESS_ENV_NAME]: GUARD_JWT_ACCESS_DUMMY,
    [OTHER_VAR_NAME]: OTHER_VAR_CANARY,
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function firstStatus(port: number): Promise<number | undefined> {
  try {
    return (await fetch(`http://127.0.0.1:${port}/`, { redirect: 'manual' })).status;
  } catch {
    return undefined;
  }
}

async function runServer(env: NodeJS.ProcessEnv, port: number): Promise<Outcome> {
  const child: ChildProcess = spawn(process.execPath, [SERVER_JS], { env, stdio: 'pipe' });
  let output = '';
  let exitCode: number | null = null;
  child.stdout?.on('data', (chunk) => (output += chunk));
  child.stderr?.on('data', (chunk) => (output += chunk));
  child.on('exit', (code) => (exitCode = code ?? 1));

  try {
    const deadline = Date.now() + READY_TIMEOUT_MS;
    while (Date.now() < deadline && exitCode === null) {
      const status = await firstStatus(port);
      if (status !== undefined) return { exitCode, status, output };
      await sleep(POLL_INTERVAL_MS);
    }
    return { exitCode, status: undefined, output };
  } finally {
    child.kill('SIGKILL');
  }
}

test.describe('운영 standalone 서버의 INTERNAL_API_KEY', () => {
  test.beforeAll(() => {
    expect(fs.existsSync(SERVER_JS), `빌드 산출물이 있어야 한다: ${SERVER_JS}`).toBe(true);
  });

  test('키 없이 띄우면 기동 실패(종료 코드 != 0) 또는 첫 요청 실패이고, 출력에는 변수 이름만 있다', async () => {
    // 빈 값을 명시한다: 변수가 없을 때가 아니라 비어 있을 때도 막는지 본다.
    const env = { ...baseEnv(GUARD_PORT_NO_KEY), [KEY_NAME]: '' };
    const outcome = await runServer(env, GUARD_PORT_NO_KEY);

    const startupFailed = outcome.exitCode !== null && outcome.exitCode !== 0;
    const firstRequestFailed = outcome.status !== undefined && outcome.status >= 500;
    expect(
      startupFailed || firstRequestFailed,
      `키 없이도 정상 응답함: exit=${outcome.exitCode} status=${outcome.status}`,
    ).toBe(true);

    expect(outcome.output).toContain(KEY_NAME);
    expect(outcome.output).not.toContain(KEY_VALUE);
    expect(outcome.output).not.toContain(OTHER_VAR_CANARY);
  });

  test('키가 있으면 정상 기동하고 첫 요청이 성공한다', async () => {
    const env = { ...baseEnv(GUARD_PORT_WITH_KEY), [KEY_NAME]: KEY_VALUE };
    const outcome = await runServer(env, GUARD_PORT_WITH_KEY);

    expect(outcome.status).toBe(200);
    expect(outcome.output).not.toContain(KEY_VALUE);
    expect(outcome.output).not.toContain(GUARD_REVALIDATE_DUMMY);
    expect(outcome.output).not.toContain(GUARD_JWT_ACCESS_DUMMY);
    expect(outcome.output).not.toContain(OTHER_VAR_CANARY);
  });

  test('REVALIDATE_SECRET이 빈 값이면 기동 실패 또는 첫 요청 실패이고, 출력에는 변수 이름만 있다', async () => {
    // 빈 값을 명시한다: 로컬 .env가 값을 채우지 못하게 한다. INTERNAL_API_KEY는 정상 값이라 원인이 REVALIDATE_SECRET뿐이다.
    const env = {
      ...baseEnv(GUARD_PORT_NO_REVALIDATE),
      [KEY_NAME]: KEY_VALUE,
      [REVALIDATE_ENV_NAME]: '',
    };
    const outcome = await runServer(env, GUARD_PORT_NO_REVALIDATE);

    const startupFailed = outcome.exitCode !== null && outcome.exitCode !== 0;
    const firstRequestFailed = outcome.status !== undefined && outcome.status >= 500;
    expect(
      startupFailed || firstRequestFailed,
      `REVALIDATE_SECRET 없이도 정상 응답함: exit=${outcome.exitCode} status=${outcome.status}`,
    ).toBe(true);

    expect(outcome.output).toContain(REVALIDATE_ENV_NAME);
    expect(outcome.output).not.toContain(KEY_VALUE);
    expect(outcome.output).not.toContain(GUARD_REVALIDATE_DUMMY);
    expect(outcome.output).not.toContain(OTHER_VAR_CANARY);
  });

  test('JWT_ACCESS_SECRET이 빈 값이면 기동 실패 또는 첫 요청 실패이고, 출력에는 변수 이름만 있다', async () => {
    // 빈 값을 명시한다: 로컬 .env가 값을 채우지 못하게 한다. 나머지 필수 값은 정상이라 원인이 JWT_ACCESS_SECRET뿐이다.
    const env = {
      ...baseEnv(GUARD_PORT_NO_JWT_ACCESS),
      [KEY_NAME]: KEY_VALUE,
      [JWT_ACCESS_ENV_NAME]: '',
    };
    const outcome = await runServer(env, GUARD_PORT_NO_JWT_ACCESS);

    const startupFailed = outcome.exitCode !== null && outcome.exitCode !== 0;
    const firstRequestFailed = outcome.status !== undefined && outcome.status >= 500;
    expect(
      startupFailed || firstRequestFailed,
      `JWT_ACCESS_SECRET 없이도 정상 응답함: exit=${outcome.exitCode} status=${outcome.status}`,
    ).toBe(true);

    expect(outcome.output).toContain(JWT_ACCESS_ENV_NAME);
    expect(outcome.output).not.toContain(KEY_VALUE);
    expect(outcome.output).not.toContain(GUARD_REVALIDATE_DUMMY);
    expect(outcome.output).not.toContain(OTHER_VAR_CANARY);
  });
});
