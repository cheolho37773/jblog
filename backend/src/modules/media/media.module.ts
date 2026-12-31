import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';
import { createStorageService } from './storage.factory';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import { MediaUsageService } from './media-usage.service';
import { UploadsController } from './uploads.controller';
import { STORAGE_SERVICE } from './storage.service';

@Module({
  controllers: [MediaController, UploadsController],
  providers: [
    MediaService,
    MediaUsageService,
    {
      // 저장소 구현은 이 토큰으로만 주입한다. 종류는 MEDIA_STORAGE가 정한다(§5.5).
      provide: STORAGE_SERVICE,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => createStorageService(config),
    },
  ],
  // 글·프로필·경력 저장 경로가 사용처를 기록할 때 쓴다.
  exports: [MediaUsageService],
})
export class MediaModule {}
