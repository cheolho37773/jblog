import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// M3-08 규약 2: LocalStorageService(UPLOAD_DIR 아래에만 쓴다). 상대 경로는 서비스가 만든 값만 받는다(.. · 절대 경로 거부).
// 클래스는 backend/src/modules/media/local-storage.service.ts 에 있다고 가정한다(지시서 "테스트 대상 인터페이스").
// 아직 없는 모듈이라 늦게 불러온다: 구현 전에는 "Cannot find module" 로 실패한다.

interface StorageLike {
  put(relativePath: string, buffer: Buffer): Promise<unknown>;
  delete(relativePath: string): Promise<unknown>;
}

function createStorage(uploadDir: string): StorageLike {
  /* eslint-disable-next-line @typescript-eslint/no-require-imports -- 아직 없는 모듈을 늦게 불러온다 */
  const { LocalStorageService } = require('./local-storage.service') as {
    LocalStorageService: new (uploadDir: string) => StorageLike;
  };
  return new LocalStorageService(uploadDir);
}

describe('LocalStorageService (임시 폴더)', () => {
  let sandbox: string;
  let uploadDir: string;
  let outside: string;
  let storage: StorageLike;

  beforeEach(() => {
    sandbox = mkdtempSync(join(tmpdir(), 'jblog-storage-unit-'));
    uploadDir = join(sandbox, 'uploads');
    outside = join(sandbox, 'outside');
    mkdirSync(uploadDir);
    mkdirSync(outside);
    storage = createStorage(uploadDir);
  });
  afterEach(() => {
    rmSync(sandbox, { recursive: true, force: true });
  });

  const bytes = Buffer.from('내용');

  describe('put', () => {
    it('UPLOAD_DIR 아래에 파일을 쓰고 필요한 하위 폴더를 만든다', async () => {
      await storage.put('2026/12/abc.webp', bytes);

      expect(readFileSync(join(uploadDir, '2026', '12', 'abc.webp')).equals(bytes)).toBe(true);
    });

    it('이미 있는 하위 폴더에도 쓴다', async () => {
      await storage.put('docs/a.pdf', bytes);
      await storage.put('docs/b.pdf', bytes);

      expect(existsSync(join(uploadDir, 'docs', 'a.pdf'))).toBe(true);
      expect(existsSync(join(uploadDir, 'docs', 'b.pdf'))).toBe(true);
    });

    it('UPLOAD_DIR 이 아직 없어도(첫 사용) 만들어서 쓴다', async () => {
      const lazyDir = join(sandbox, 'not-yet', 'uploads');

      await createStorage(lazyDir).put('docs/a.pdf', bytes);

      expect(existsSync(join(lazyDir, 'docs', 'a.pdf'))).toBe(true);
    });

    it.each([
      ['부모 폴더 이동', '../outside/evil.txt'],
      ['중간에 ..', '2026/../../outside/evil.txt'],
      ['맨 앞 ..', '..'],
      ['절대 경로', '/etc/jblog-evil.txt'],
      ['빈 경로', ''],
      ['윈도 식 부모 이동', '..\\outside\\evil.txt'],
    ])('%s(%j)는 거부하고 아무것도 쓰지 않는다', async (_name, relativePath) => {
      await expect(storage.put(relativePath, bytes)).rejects.toThrow();

      expect(existsSync(join(outside, 'evil.txt'))).toBe(false);
      expect(existsSync('/etc/jblog-evil.txt')).toBe(false);
    });

    it('절대 경로가 UPLOAD_DIR 안을 가리켜도 거부한다(서비스가 만든 상대 경로만 받는다)', async () => {
      await expect(storage.put(join(uploadDir, 'inside.txt'), bytes)).rejects.toThrow();

      expect(existsSync(join(uploadDir, 'inside.txt'))).toBe(false);
    });
  });

  describe('delete', () => {
    it('저장한 파일을 지운다', async () => {
      await storage.put('2026/12/abc.webp', bytes);

      await storage.delete('2026/12/abc.webp');

      expect(existsSync(join(uploadDir, '2026', '12', 'abc.webp'))).toBe(false);
    });

    it('UPLOAD_DIR 밖의 파일은 지우지 않는다(.. 거부)', async () => {
      const target = join(outside, 'keep.txt');
      writeFileSync(target, 'keep');

      await expect(storage.delete('../outside/keep.txt')).rejects.toThrow();

      expect(existsSync(target)).toBe(true);
    });

    it('절대 경로는 거부하고 파일을 지우지 않는다', async () => {
      const target = join(outside, 'keep.txt');
      writeFileSync(target, 'keep');

      await expect(storage.delete(target)).rejects.toThrow();

      expect(existsSync(target)).toBe(true);
    });
  });
});
