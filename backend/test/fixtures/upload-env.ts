// 미디어 업로드(M3-08 규약 1) 환경변수의 테스트 값. 비밀이 아니다.
// UPLOAD_DIR 은 테스트 프로세스마다 os.tmpdir 아래에 새로 만들고, 테스트 파일이 끝나면 지운다.
// createApp 이 이 두 변수를 필수로 요구하므로 withAuthEnv·createAuthIntegrationEnv 가 함께 싣는다.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const TEST_PUBLIC_UPLOAD_BASE_URL = '/uploads';

export const TEST_UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'jblog-test-uploads-'));

// 테스트 파일이 끝나면 임시 폴더를 지운다(Jest 전역 afterAll 이 있는 환경에서만).
if (typeof afterAll === 'function') {
  afterAll(() => {
    rmSync(TEST_UPLOAD_DIR, { recursive: true, force: true });
  });
}

export const TEST_UPLOAD_ENV: Record<'UPLOAD_DIR' | 'PUBLIC_UPLOAD_BASE_URL', string> = {
  UPLOAD_DIR: TEST_UPLOAD_DIR,
  PUBLIC_UPLOAD_BASE_URL: TEST_PUBLIC_UPLOAD_BASE_URL,
};

/** 임시 업로드 폴더를 비운 새 상태로 되돌린다(테스트마다 서로 독립이도록). */
export function resetUploadDir(dir: string = TEST_UPLOAD_DIR): void {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
}
