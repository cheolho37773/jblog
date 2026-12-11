import type { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';
import { LocalStorageService } from './local-storage.service';
import type { StorageService } from './storage.service';

// MEDIA_STORAGE에 맞는 저장소를 만든다(백엔드 §5.5). MEDIA_STORAGE=s3는 MD1-05에서 구현하며,
// 그때까지는 부팅 전 환경변수 검증(validateEnv)이 막아 여기에는 local만 온다.
export function createStorageService(config: ConfigService<AppEnv, true>): StorageService {
  return new LocalStorageService(
    config.getOrThrow('UPLOAD_DIR', { infer: true }),
    config.getOrThrow('PUBLIC_UPLOAD_BASE_URL', { infer: true }),
  );
}
