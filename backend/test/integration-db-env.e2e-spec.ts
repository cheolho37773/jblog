// M3-F Codex r1 [높음]: 통합 테스트 지원 코드가 띄우는 Prisma CLI 자식 프로세스의 환경 (개요 §6-b, M3-F 규약 2).
// 자식 환경에 JBLOG_SKIP_ENV_FILE=1 이 없으면 prisma.config.ts 가 backend/.env 전체를 읽는다.
// DB 없이 확인한다: child_process.execFile 을 가로채 받은 env 만 기록하고, 읽는 주소는 더미로 바꾼다.
// 실제 backend/.env 는 열지 않는다.
import type { ExecFileOptions } from 'node:child_process';

// 접속 URL 리터럴을 소스에 두지 않도록 조각으로 조립한다.
const DUMMY_DATABASE_URL = [
  'postgresql:/',
  '/tester:dummy-pw-9f3a',
  '@localhost:5432/jblog_test',
].join('');

const recordedEnvs: Array<Record<string, string | undefined>> = [];

jest.mock('node:child_process', () => ({
  // execFile(file, args, options, callback)
  execFile: (...callArgs: unknown[]) => {
    const options = callArgs[2] as ExecFileOptions;
    const callback = callArgs[3] as (
      error: null,
      result: { stdout: string; stderr: string },
    ) => void;
    recordedEnvs.push({ ...(options.env as Record<string, string | undefined>) });
    callback(null, { stdout: '', stderr: '' });
  },
}));

jest.mock('./setup-integration-database', () => ({
  readIntegrationDatabaseUrl: () =>
    ['postgresql:/', '/tester:dummy-pw-9f3a', '@localhost:5432/jblog_test'].join(''),
}));

import { prepareIntegrationDatabase } from './support/integration-db';

describe('통합 테스트 지원 코드의 Prisma 자식 프로세스 환경', () => {
  beforeEach(() => {
    recordedEnvs.length = 0;
  });

  it('prepareIntegrationDatabase 의 migrate deploy 자식은 JBLOG_SKIP_ENV_FILE=1 을 받아 .env 전체를 읽지 않는다', async () => {
    const db = await prepareIntegrationDatabase();
    await db.prisma.$disconnect();

    expect(recordedEnvs).toHaveLength(1);
    expect(recordedEnvs[0]?.JBLOG_SKIP_ENV_FILE).toBe('1');
  });

  it('자식 환경에는 DATABASE_URL 과 Prisma 비활성 플래그·건너뛰기 플래그뿐이고 다른 키는 없다', async () => {
    const db = await prepareIntegrationDatabase();
    await db.prisma.$disconnect();

    const keys = Object.keys(recordedEnvs[0] ?? {})
      .filter((key) => !key.startsWith('__CF'))
      .sort();
    expect(keys).toEqual([
      'CHECKPOINT_DISABLE',
      'DATABASE_URL',
      'JBLOG_SKIP_ENV_FILE',
      'PRISMA_HIDE_UPDATE_MESSAGE',
    ]);
    expect(recordedEnvs[0]?.DATABASE_URL).toBe(DUMMY_DATABASE_URL);
  });
});
