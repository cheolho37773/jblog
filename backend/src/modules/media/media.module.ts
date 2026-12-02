import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';
import { LocalStorageService } from './local-storage.service';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import { MediaUsageService } from './media-usage.service';
import { STORAGE_SERVICE } from './storage.service';

@Module({
  controllers: [MediaController],
  providers: [
    MediaService,
    MediaUsageService,
    {
      // 저장소 구현은 이 토큰으로만 주입한다. S3로 바꿀 때 여기만 고친다(§5.5).
      provide: STORAGE_SERVICE,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) =>
        new LocalStorageService(
          config.getOrThrow('UPLOAD_DIR', { infer: true }),
          config.getOrThrow('PUBLIC_UPLOAD_BASE_URL', { infer: true }),
        ),
    },
  ],
  // 글 저장 경로가 사용처를 기록할 때 쓴다.
  exports: [MediaUsageService],
})
export class MediaModule {}
