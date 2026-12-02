// 파일 저장소 추상화(백엔드 §5.5). 지금은 서버 디스크(LocalStorageService)이고,
// 나중에 S3 같은 저장소로 바꿀 때 이 주입 토큰의 구현만 바꾼다.
export interface StorageService {
  /** relativePath는 서비스가 만든 값만 받는다(.. · 절대 경로는 거부). 필요한 하위 폴더를 만든다. */
  put(relativePath: string, buffer: Buffer): Promise<void>;
  delete(relativePath: string): Promise<void>;
  publicUrl(relativePath: string): string;
}

export const STORAGE_SERVICE = Symbol('STORAGE_SERVICE');
