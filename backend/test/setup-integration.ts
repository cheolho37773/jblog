// 통합 테스트 globalSetup (M3-F): 로컬 DB 컨테이너 안의 테스트 전용 DB를 쓴다. 컨테이너를 만들지 않는다.
// 주소 확인·안전장치·공용 잠금·초기화(public 스키마 재생성 + migrate deploy)는 풀스택 E2E와 함께 쓰는
// scripts/test-db/test-db.mjs가 맡는다. 여기서는 그것을 호출하고, 확인된 주소를 테스트에 넘긴다.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { writeIntegrationDatabaseUrl } from './setup-integration-database';

const TEST_DB_CLI = resolve(__dirname, '../../scripts/test-db/test-db.mjs');

// 잠금의 소유자는 이 Jest 프로세스다. globalSetup과 globalTeardown이 같은 프로세스에서 실행된다.
const OWNER_PID_ARGS = ['--owner-pid', String(process.pid)];

// 실패 사유(안내·안전장치 메시지)는 CLI가 stderr로 알린다. 주소·비밀번호는 거기에 없으므로 그대로 보여 준다.
function runTestDbCli(args: string[]): string {
  return execFileSync(process.execPath, [TEST_DB_CLI, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

export default function prepareIntegrationDatabase(): void {
  runTestDbCli(['prepare', ...OWNER_PID_ARGS]);
  // 안전장치를 통과한 주소만 받는다. 로그에 남기지 않고 소유자 전용 파일로만 넘긴다.
  writeIntegrationDatabaseUrl(runTestDbCli(['url']).trim());
}

export function releaseIntegrationDatabaseLock(): void {
  runTestDbCli(['release', ...OWNER_PID_ARGS]);
}
