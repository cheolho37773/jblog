// 캐시 갱신 outbox 테스트(M3-04) 공용 도구: 가짜 전송, 서비스 꺼내기, 이벤트 행 만들기.
// 구현 모듈은 아직 없을 수 있어 require 로 늦게 불러온다(tsc 가 깨지지 않게, M3-02 와 같은 방식).
import type { INestApplication } from '@nestjs/common';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { createApp } from '../../src/bootstrap';
import { createAuthIntegrationEnv } from './auth-integration-env';
import { discardLogs } from './auth-http';

export const MS_PER_SECOND = 1000;
export const MS_PER_MINUTE = 60 * MS_PER_SECOND;
export const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;
/** 규약 2: 실패 시 다음 시도까지의 간격(1~4번째 실패). 5번째 실패는 FAILED. */
export const BACKOFF_MS = [
  5 * MS_PER_SECOND,
  30 * MS_PER_SECOND,
  2 * MS_PER_MINUTE,
  10 * MS_PER_MINUTE,
];
export const MAX_ATTEMPTS = 5;
export const BATCH_LIMIT = 20;
export const ALL_TAGS = ['posts', 'projects', 'tech-stacks', 'profile', 'experiences'];

/** 지시서의 RevalidateTransport: 2xx 가 아니면 throw. 호출한 태그 배열을 모두 기록한다. */
export class FakeRevalidateTransport {
  readonly calls: string[][] = [];
  failure: Error | null = null;
  /** 전송 한 번에 걸리는 시간. 동시 실행이 겹치게 만들 때 쓴다. */
  delayMs = 0;

  async send(tags: string[]): Promise<void> {
    this.calls.push([...tags]);
    if (this.delayMs > 0) await sleep(this.delayMs);
    if (this.failure) throw this.failure;
  }

  /** 모든 호출에 나온 태그를 한 줄로 편다(중복 전송 검사용). */
  sentTags(): string[] {
    return this.calls.flat();
  }

  reset(): void {
    this.calls.length = 0;
    this.failure = null;
    this.delayMs = 0;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

export interface OutboxService {
  record(tx: unknown, input: { tags: string[]; reason: string }): Promise<void>;
  notifyCommitted(): void;
}
export interface WorkerService {
  runOnce(now?: Date): Promise<{ processed: number }>;
}
export interface ScheduledPublishService {
  runOnce(now?: Date): Promise<{ created: number }>;
}
export interface CleanupService {
  runOnce(now?: Date): Promise<{ deleted: number }>;
}

export interface RevalidateServices {
  outbox: OutboxService;
  worker: WorkerService;
  scheduledPublish: ScheduledPublishService;
  cleanup: CleanupService;
}

/** 앱 컨테이너에서 서비스를 꺼낸다. 클래스가 없으면 require 가 던져 테스트가 "구현 없음"으로 실패한다. */
export function loadServices(app: INestApplication): RevalidateServices {
  /* eslint-disable @typescript-eslint/no-require-imports -- 아직 없는 모듈을 늦게 불러온다 */
  const { RevalidateOutbox } = require('../../src/modules/revalidate/revalidate-outbox.service');
  const { RevalidateWorker } = require('../../src/modules/revalidate/revalidate-worker.service');
  const { ScheduledPublishJob } = require('../../src/modules/revalidate/scheduled-publish.job');
  const { RevalidateCleanup } = require('../../src/modules/revalidate/revalidate-cleanup.job');
  return {
    outbox: app.get(RevalidateOutbox),
    worker: app.get(RevalidateWorker),
    scheduledPublish: app.get(ScheduledPublishJob),
    cleanup: app.get(RevalidateCleanup),
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

/** 가짜 전송을 주입한 앱(init 까지). env 는 통합 DB + 인증·캐시 갱신 더미 값이고 NODE_ENV=test 다. */
export async function createRevalidateApp(
  databaseUrl: string,
  transport: FakeRevalidateTransport | undefined,
  options: { logStream?: NodeJS.WritableStream; env?: Record<string, unknown> } = {},
): Promise<INestApplication> {
  // 필드가 아직 CreateAppOptions 타입에 없으므로 변수로 넘겨 초과 속성 검사를 피한다.
  const appOptions = {
    logStream: options.logStream ?? discardLogs(),
    ...(transport ? { revalidateTransport: transport } : {}),
  };
  const app = await createApp(
    { ...createAuthIntegrationEnv(databaseUrl), ...options.env },
    appOptions,
  );
  await app.init();
  return app;
}

export interface EventSeed {
  tags?: string[];
  reason?: string;
  status?: 'PENDING' | 'DONE' | 'FAILED';
  attempts?: number;
  nextAttemptAt?: Date;
  lastError?: string | null;
  processedAt?: Date | null;
}

/** 이벤트 행을 DB에 직접 넣는다. 호출 순서대로 id 가 커진다. */
export async function seedEvent(prisma: PrismaClient, seed: EventSeed = {}): Promise<string> {
  const saved = await prisma.revalidateEvent.create({
    data: {
      tags: seed.tags ?? ['posts'],
      reason: seed.reason ?? 'seed',
      status: seed.status ?? 'PENDING',
      attempts: seed.attempts ?? 0,
      nextAttemptAt: seed.nextAttemptAt ?? new Date(Date.now() - MS_PER_SECOND),
      lastError: seed.lastError ?? null,
      processedAt: seed.processedAt ?? null,
    },
    select: { id: true },
  });
  return saved.id.toString();
}

export function eventById(prisma: PrismaClient, id: string) {
  return prisma.revalidateEvent.findUniqueOrThrow({ where: { id: BigInt(id) } });
}
