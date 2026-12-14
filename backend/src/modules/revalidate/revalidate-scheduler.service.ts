import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';
import {
  CLEANUP_INTERVAL_MS,
  SCHEDULED_PUBLISH_INTERVAL_MS,
  WORKER_INTERVAL_MS,
} from './revalidate.constants';
import { RevalidateJobs } from './revalidate-jobs';
import { RevalidateOutbox } from './revalidate-outbox.service';

// 개발·운영에서 작업자(5초)·예약 발행(1분)·정리(1시간)를 주기 실행하고, 새 이벤트 신호에 바로 처리한다.
// NODE_ENV=test에서는 아무것도 시작하지 않는다. 테스트가 runOnce를 직접 불러 결과를 결정적으로 만든다(M3-04 규약 9).
@Injectable()
export class RevalidateScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RevalidateScheduler.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly outbox: RevalidateOutbox,
    private readonly jobs: RevalidateJobs,
  ) {}

  onModuleInit(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.outbox.onCommitted(() => this.runSafely('작업자(신호)', () => this.jobs.worker.runOnce()));
    this.every(WORKER_INTERVAL_MS, '작업자', () => this.jobs.worker.runOnce());
    this.every(SCHEDULED_PUBLISH_INTERVAL_MS, '예약 발행', () =>
      this.jobs.scheduledPublish.runOnce(),
    );
    this.every(CLEANUP_INTERVAL_MS, '정리', () => this.jobs.cleanup.runOnce());
  }

  onModuleDestroy(): void {
    this.outbox.onCommitted(null);
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
  }

  private every(intervalMs: number, name: string, job: () => Promise<unknown>): void {
    const timer = setInterval(() => this.runSafely(name, job), intervalMs);
    // 타이머만 남아 프로세스 종료를 막지 않게 한다.
    timer.unref();
    this.timers.push(timer);
  }

  // 주기 작업의 오류가 처리되지 않은 reject로 프로세스를 끄지 않게 한다. 다음 주기에 다시 시도한다.
  private runSafely(name: string, job: () => Promise<unknown>): void {
    job().catch((error: unknown) => {
      const reason = error instanceof Error ? error.name : 'unknown';
      this.logger.error(`캐시 갱신 ${name} 실행 실패: ${reason}`);
    });
  }
}
