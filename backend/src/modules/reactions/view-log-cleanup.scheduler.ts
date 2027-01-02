import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';
import { ViewLogCleanup } from './view-log-cleanup.job';

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

// 지난 중복 판정 기록을 1시간마다 지운다. 기능을 꺼도 남은 기록은 지워야 하므로 스위치와 관계없이 돈다.
// NODE_ENV=test에서는 시작하지 않는다. 테스트가 runOnce를 직접 부른다(캐시 갱신 주기 작업과 같은 방식).
@Injectable()
export class ViewLogCleanupScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ViewLogCleanupScheduler.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly cleanup: ViewLogCleanup,
  ) {}

  onModuleInit(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.timer = setInterval(() => this.runSafely(), CLEANUP_INTERVAL_MS);
    // 타이머만 남아 프로세스 종료를 막지 않게 한다.
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // 오류가 프로세스를 끄지 않게 한다. 다음 주기에 다시 시도한다.
  private runSafely(): void {
    this.cleanup.runOnce().catch((error: unknown) => {
      const reason = error instanceof Error ? error.name : 'unknown';
      this.logger.error(`조회 기록 정리 실패: ${reason}`);
    });
  }
}
