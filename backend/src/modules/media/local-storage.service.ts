import { type FileHandle, mkdir, open, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
import type { StorageService, StoredObject } from './storage.service';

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

  // 디스크는 파일 형식을 따로 저장하지 않아 contentType을 쓰지 않는다(서빙 때 확장자로 정한다).
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- StorageService 시그니처를 맞추기 위한 인자
  async put(relativePath: string, buffer: Buffer, _contentType: string): Promise<void> {
    const target = this.resolveInside(relativePath);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, buffer);
  }

  async get(relativePath: string): Promise<StoredObject | null> {
    const target = this.resolveInside(relativePath);
    // Codex MD1-04 r1: 파일을 먼저 열어 열기 실패를 호출자(404/503 계약)에게 돌려준다.
    // 크기와 스트림을 같은 핸들에서 얻으므로, 이후 파일이 지워져도 읽던 내용은 끝까지 간다.
    const openedFile = await openOrNull(target);
    if (openedFile === null) return null;
    try {
      const info = await openedFile.stat();
      if (!info.isFile()) {
        await openedFile.close();
        return null;
      }
      // autoClose(기본): 스트림이 끝나거나 오류·destroy 되면 핸들도 닫힌다.
      return { stream: openedFile.createReadStream(), size: info.size };
    } catch (error) {
      await openedFile.close().catch(() => undefined);
      throw error;
    }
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

// 파일이 없는 것(ENOENT)만 null로 보고, 그 밖의 열기 실패(권한 등)는 저장소 장애라 그대로 던진다.
async function openOrNull(target: string): Promise<FileHandle | null> {
  try {
    return await open(target, 'r');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

function isSafeRelativePath(relativePath: string): boolean {
  if (relativePath === '' || relativePath.includes(NUL_CHARACTER)) return false;
  if (isAbsolute(relativePath) || relativePath.startsWith('/') || relativePath.startsWith('\\')) {
    return false;
  }
  return !relativePath.split(PATH_SEPARATORS).includes(PARENT_SEGMENT);
}
