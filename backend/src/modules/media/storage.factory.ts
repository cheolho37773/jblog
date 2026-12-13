import type { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';
import { LocalStorageService } from './local-storage.service';
import { S3StorageService } from './s3-storage.service';
import type { StorageService } from './storage.service';

// MEDIA_STORAGE에 맞는 저장소를 만든다(백엔드 §5.5).
// 설정 누락은 부팅 전 환경변수 검증(validateEnv)이 막는다: 여기서 예외를 던지면 Nest가 프로세스를 abort한다(MD1-04).
export function createStorageService(config: ConfigService<AppEnv, true>): StorageService {
  const publicBaseUrl = config.getOrThrow('PUBLIC_UPLOAD_BASE_URL', { infer: true });
  if (config.getOrThrow('MEDIA_STORAGE', { infer: true }) === 's3') {
    return createS3Storage(config, publicBaseUrl);
  }
  return new LocalStorageService(config.getOrThrow('UPLOAD_DIR', { infer: true }), publicBaseUrl);
}

function createS3Storage(
  config: ConfigService<AppEnv, true>,
  publicBaseUrl: string,
): S3StorageService {
  return new S3StorageService({
    endpoint: config.getOrThrow('S3_ENDPOINT', { infer: true }),
    region: config.getOrThrow('S3_REGION', { infer: true }),
    bucket: config.getOrThrow('S3_BUCKET', { infer: true }),
    publicBaseUrl,
    readWriteCredentials: {
      accessKeyId: config.getOrThrow('S3_RW_ACCESS_KEY_ID', { infer: true }),
      secretAccessKey: config.getOrThrow('S3_RW_SECRET_ACCESS_KEY', { infer: true }),
    },
    readOnlyCredentials: {
      accessKeyId: config.getOrThrow('S3_RO_ACCESS_KEY_ID', { infer: true }),
      secretAccessKey: config.getOrThrow('S3_RO_SECRET_ACCESS_KEY', { infer: true }),
    },
  });
}
