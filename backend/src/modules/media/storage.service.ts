import type { Readable } from 'node:stream';

// 조회한 객체. 본문은 전부 메모리에 올리지 않고 스트림으로 넘긴다.
export interface StoredObject {
  stream: Readable;
  size: number;
}

// 파일 저장소 추상화(백엔드 §5.5). 지금은 서버 디스크(LocalStorageService)이고,
// 나중에 S3 같은 저장소로 바꿀 때 이 주입 토큰의 구현만 바꾼다.
export interface StorageService {
  /** relativePath는 서비스가 만든 값만 받는다(.. · 절대 경로는 거부). 필요한 하위 폴더를 만든다. contentType은 S3처럼 저장소가 메타데이터로 쓰는 구현이 받는다. */
  put(relativePath: string, buffer: Buffer, contentType: string): Promise<void>;
  /** 없으면 null. 없음이 아닌 실패(권한·I/O 등)는 예외로 던진다. */
  get(relativePath: string): Promise<StoredObject | null>;
  delete(relativePath: string): Promise<void>;
  publicUrl(relativePath: string): string;
}

export const STORAGE_SERVICE = Symbol('STORAGE_SERVICE');
