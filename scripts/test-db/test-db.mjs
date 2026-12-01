// 테스트 DB 공통 처리 (M3-F). 통합 테스트(backend/test/setup-integration.ts)와 풀스택 E2E(scripts/e2e/fullstack.sh)가 함께 쓴다.
//
// 두 실행은 같은 로컬 DB 컨테이너 안의 테스트 전용 DB를 쓰므로 한 번에 하나만 돌아야 한다.
// 순서: 주소 확인 -> 안전장치 -> 공용 잠금 -> 초기화(public 스키마 재생성 + migrate deploy).
//
// 사용법 (주소·비밀번호는 어떤 오류 메시지에도 넣지 않는다):
//   node scripts/test-db/test-db.mjs prepare --owner-pid <PID>   잠금 획득 + 초기화. 실패하면 잠금을 도로 놓는다
//   node scripts/test-db/test-db.mjs url                        확인된 주소만 stdout에 한 줄 출력(실행 스크립트가 변수로 받아 쓴다)
//   node scripts/test-db/test-db.mjs release --owner-pid <PID>  잠금 해제(소유 PID가 같을 때만)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const BACKEND_DIR = resolve(REPO_ROOT, 'backend');
const BACKEND_ENV_FILE = resolve(BACKEND_DIR, '.env');
export const LOCK_DIR = resolve(REPO_ROOT, '.test-db-lock');
const LOCK_PID_FILE = resolve(LOCK_DIR, 'pid');

export const URL_KEY = 'TEST_DATABASE_URL';
const TEST_DB_NAME_SUFFIX = '_test';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const ALLOWED_SCHEMA = 'public';
const REDACTED = '[redacted]';

// 비정상 입력은 이 오류로만 알린다. 메시지에는 주소·비밀번호를 넣지 않는다.
export class TestDbError extends Error {}

const SETUP_GUIDE = [
  `${URL_KEY}가 없다. 로컬 DB 컨테이너(jblog-db-1) 안에 테스트 전용 DB를 만들고 backend/.env에 한 줄을 추가한다.`,
  '  1) docker exec jblog-db-1 createdb -U <POSTGRES_USER> jblog_test',
  `  2) backend/.env: ${URL_KEY}=postgresql://\${POSTGRES_USER}:\${POSTGRES_PASSWORD}@localhost:5432/jblog_test?schema=public`,
  '  (<...>는 infra/.env와 같은 실제 값으로 바꾼다. CI는 같은 이름의 환경변수를 쓴다)',
].join('\n');

// .env 전체를 해석하지 않고 해당 키의 한 줄만 꺼낸다. 다른 키의 값은 어디에도 보관·전달하지 않는다.
function readKeyFromEnvFile(envFilePath, key) {
  if (!existsSync(envFilePath)) return undefined;
  const linePattern = new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=(.*)$`);
  for (const line of readFileSync(envFilePath, 'utf8').split(/\r?\n/)) {
    const matched = linePattern.exec(line);
    if (matched) return stripQuotes(matched[1].trim());
  }
  return undefined;
}

function stripQuotes(value) {
  const quoted = /^(['"])(.*)\1$/.exec(value);
  return quoted ? quoted[2] : value;
}

/** 셸 환경변수(CI) 우선, 없으면 backend/.env의 한 줄. 둘 다 없으면 안내와 함께 실패한다. */
export function resolveTestDatabaseUrl({ env = process.env, envFilePath = BACKEND_ENV_FILE } = {}) {
  const fromShell = env[URL_KEY];
  const value = fromShell ? fromShell : readKeyFromEnvFile(envFilePath, URL_KEY);
  if (!value) throw new TestDbError(SETUP_GUIDE);
  return value;
}

function parseUrl(databaseUrl) {
  try {
    return new URL(databaseUrl);
  } catch {
    throw new TestDbError(`${URL_KEY}를 URL로 해석할 수 없다 (postgresql 주소 형식이어야 한다)`);
  }
}

// pg-connection-string은 쿼리의 host·hostaddr 등을 실제 접속 정보로 쓴다. 호스트 검사를 우회하지 못하게
// 쿼리 매개변수는 schema=public 하나만 허용하고 나머지는 이름만 알리며 거부한다(값은 비밀일 수 있어 출력하지 않는다).
function assertOnlyAllowedQueryParams(parsed) {
  for (const [name, value] of parsed.searchParams) {
    if (name !== 'schema') {
      throw new TestDbError(
        `테스트 DB 주소의 쿼리 매개변수는 schema=${ALLOWED_SCHEMA}만 허용한다 (허용되지 않는 매개변수: '${name}')`,
      );
    }
    if (value !== ALLOWED_SCHEMA) {
      throw new TestDbError(`테스트 DB 스키마는 '${ALLOWED_SCHEMA}'만 쓴다`);
    }
  }
}

/**
 * 개발 DB를 실수로 비우지 않기 위한 안전장치. 아무것도 바꾸기 전에 호출한다.
 * DB 이름이 _test로 끝나야 하고, 호스트는 루프백이어야 하며, 스키마는 public뿐이다.
 */
export function assertSafeTestDatabase(databaseUrl) {
  const parsed = parseUrl(databaseUrl);
  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new TestDbError(`${URL_KEY}는 postgresql:// 주소여야 한다`);
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!databaseName.endsWith(TEST_DB_NAME_SUFFIX)) {
    throw new TestDbError(
      `테스트 DB 이름은 '${TEST_DB_NAME_SUFFIX}'로 끝나야 한다 (현재 DB 이름: '${databaseName}'). 개발 DB를 지우지 않기 위해 중단한다`,
    );
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new TestDbError(
      `테스트 DB 호스트는 루프백(localhost·127.0.0.1·::1)이어야 한다 (현재 호스트: '${parsed.hostname}')`,
    );
  }
  assertOnlyAllowedQueryParams(parsed);
}

/** 확인을 통과한 주소. 실행 스크립트가 자식 프로세스 환경에 넘길 때 쓴다. */
export function resolveSafeTestDatabaseUrl(options) {
  const databaseUrl = resolveTestDatabaseUrl(options);
  assertSafeTestDatabase(databaseUrl);
  return databaseUrl;
}

// mkdir은 원자적이라 동시에 시작해도 한 쪽만 성공한다. 남은 잠금은 자동으로 지우지 않는다:
// "PID 확인 -> 삭제"는 원자적이지 않아 동시 시작 때 둘 다 진입할 수 있다 (M3-E Codex r4).
export function acquireLock(ownerPid) {
  try {
    mkdirSync(LOCK_DIR);
  } catch {
    const owner = readLockOwner();
    throw new TestDbError(
      `다른 통합 테스트·풀스택 E2E가 진행 중이거나 잠금이 남아 있다 (${LOCK_DIR}, 소유 PID: ${owner ?? '없음'}). ` +
        `그 PID가 실행 중이 아니면 이전 실행이 강제 종료된 것이니 'rm -rf .test-db-lock' 후 다시 실행한다`,
    );
  }
  writeFileSync(LOCK_PID_FILE, String(ownerPid));
}

function readLockOwner() {
  try {
    return readFileSync(LOCK_PID_FILE, 'utf8').trim();
  } catch {
    return undefined;
  }
}

/** 소유 PID가 같을 때만 지운다. 남의 잠금은 건드리지 않는다. */
export function releaseLock(ownerPid) {
  if (readLockOwner() !== String(ownerPid)) return;
  rmSync(LOCK_DIR, { recursive: true, force: true });
}

// Prisma CLI에는 필요한 값만 넘긴다. 부모 환경을 물려주지 않으므로 .env의 다른 키가 섞이지 않는다.
// JBLOG_SKIP_ENV_FILE=1: Prisma 설정이 backend/.env를 열지 않고 이 DATABASE_URL만 쓴다.
function prismaCliEnv(databaseUrl) {
  return {
    DATABASE_URL: databaseUrl,
    JBLOG_SKIP_ENV_FILE: '1',
    CHECKPOINT_DISABLE: '1',
    PRISMA_HIDE_UPDATE_MESSAGE: '1',
  };
}

function redact(text, databaseUrl) {
  const password = decodeURIComponent(parseUrl(databaseUrl).password);
  const redacted = text.split(databaseUrl).join(REDACTED);
  return password === '' ? redacted : redacted.split(password).join(REDACTED);
}

function runPrisma(args, databaseUrl, stdin) {
  const prismaCli = createRequire(resolve(BACKEND_DIR, 'package.json')).resolve(
    'prisma/build/index.js',
  );
  try {
    execFileSync(process.execPath, [prismaCli, ...args], {
      cwd: BACKEND_DIR,
      env: prismaCliEnv(databaseUrl),
      input: stdin,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (error) {
    const output = `${error.stdout ?? ''}\n${error.stderr ?? ''}`;
    // 원래 오류 객체는 잇지 않는다: 출력 원문(접속 정보 포함)이 들어 있다.
    throw new TestDbError(
      `prisma ${args.slice(0, 2).join(' ')} 실패:\n${redact(output, databaseUrl)}`,
    );
  }
}

// 이전 실행이 중간에 죽어 남긴 데이터·트리거(withFailingInserts)·마이그레이션 이력까지 한 번에 정리한다.
const RESET_SCHEMA_SQL = 'DROP SCHEMA IF EXISTS public CASCADE;\nCREATE SCHEMA public;\n';

export function resetTestDatabase(databaseUrl) {
  runPrisma(['db', 'execute', '--stdin'], databaseUrl, RESET_SCHEMA_SQL);
  runPrisma(['migrate', 'deploy'], databaseUrl);
}

/** 규약 순서: 주소 확인 -> 안전장치 -> 잠금 -> 초기화. 잠금을 얻은 뒤 실패하면 잠금을 놓는다. */
export function prepareTestDatabase(ownerPid, options) {
  const databaseUrl = resolveSafeTestDatabaseUrl(options);
  acquireLock(ownerPid);
  try {
    resetTestDatabase(databaseUrl);
  } catch (error) {
    releaseLock(ownerPid);
    throw error;
  }
}

function readOwnerPid(argv) {
  const index = argv.indexOf('--owner-pid');
  const pid = index === -1 ? undefined : argv[index + 1];
  if (!pid || !/^\d+$/.test(pid)) throw new TestDbError('--owner-pid <PID>가 필요하다');
  return pid;
}

function main(argv) {
  const [command] = argv;
  if (command === 'prepare') return prepareTestDatabase(readOwnerPid(argv));
  if (command === 'release') return releaseLock(readOwnerPid(argv));
  if (command === 'url') return process.stdout.write(`${resolveSafeTestDatabaseUrl()}\n`);
  throw new TestDbError('사용법: test-db.mjs prepare|release --owner-pid <PID> | url');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof TestDbError)) throw error;
    process.stderr.write(`오류: ${error.message}\n`);
    process.exit(1);
  }
}
