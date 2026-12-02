import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
import type { StorageService } from './storage.service';

// 경로 구분자는 플랫폼과 관계없이 '/'와 '\\' 둘 다 나눠서 본다: '..\\x' 같은 윈도 식 이동도 막는다.
const PATH_SEPARATORS = /[\\/]/;
const PARENT_SEGMENT = '..';
const NUL_CHARACTER = '\0';

// 업로드 폴더(UPLOAD_DIR) 아래 디스크에 파일을 둔다. 서비스가 만든 상대 경로만 받으며,
// 폴더 밖을 가리키는 경로는 쓰기·삭제 전에 거부한다.
export class LocalStorageService implements StorageService {
  private readonly rootDir: string;

  // publicBaseUrl은 publicUrl()에만 쓴다(단위 테스트처럼 URL이 필요 없으면 생략).
  constructor(
    uploadDir: string,
    private readonly publicBaseUrl: string = '',
  ) {
    this.rootDir = resolve(uploadDir);
  }

  async put(relativePath: string, buffer: Buffer): Promise<void> {
    const target = this.resolveInside(relativePath);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, buffer);
  }

  async delete(relativePath: string): Promise<void> {
    // 이미 없는 파일은 지워진 것과 같으므로 오류로 보지 않는다.
    await rm(this.resolveInside(relativePath), { force: true });
  }

  publicUrl(relativePath: string): string {
    return `${this.publicBaseUrl}/${relativePath}`;
  }

  private resolveInside(relativePath: string): string {
    if (!isSafeRelativePath(relativePath)) {
      throw new Error('Invalid storage path');
    }
    const target = resolve(this.rootDir, relativePath);
    // 위 검사를 통과해도 최종 경로가 업로드 폴더 아래인지 한 번 더 확인한다.
    if (!target.startsWith(this.rootDir + sep)) throw new Error('Invalid storage path');
    return target;
  }
}

function isSafeRelativePath(relativePath: string): boolean {
  if (relativePath === '' || relativePath.includes(NUL_CHARACTER)) return false;
  if (isAbsolute(relativePath) || relativePath.startsWith('/') || relativePath.startsWith('\\')) {
    return false;
  }
  return !relativePath.split(PATH_SEPARATORS).includes(PARENT_SEGMENT);
}
