import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { MAX_ATTEMPTS } from '../revalidate/revalidate.constants';
import { RevalidateJobs } from '../revalidate/revalidate-jobs';
import { FAILED_EVENT_DEFAULT_COUNT } from './test-support.dto';
import { retryOnLockConflict, TABLE_LOCK_TIMEOUT_MS } from './test-support.lock';
import { publishedAtFor, SEED_CATEGORIES, SEED_POSTS } from './test-support.seed';

// 마이그레이션 이력 테이블은 비우면 안 된다. 그 밖의 모든 테이블이 비움 대상이다.
const MIGRATION_TABLE = '_prisma_migrations';
const FAILED_EVENT_ERROR = '시험용 캐시 갱신 실패';
const FAILED_EVENT_TAGS = ['posts'];

@Injectable()
export class TestSupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: RevalidateJobs,
  ) {}

  // 테이블 목록을 DB에서 읽어 비운다. 모델이 늘어도 비움 대상을 따로 관리하지 않기 위해서다.
  // 비운 뒤 시드까지 한 트랜잭션이라 중간 상태가 다른 요청에 보이지 않는다.
  // 다른 요청과 서로 기다리게 되면 초기화가 먼저 물러났다가 처음부터 다시 한다(이유는 test-support.lock.ts).
  async reset(now: Date = new Date()): Promise<void> {
    await retryOnLockConflict(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = ${TABLE_LOCK_TIMEOUT_MS}`);
        await this.truncateAll(tx);
        await this.insertSeed(tx, now);
      }),
    );
  }

  // 예약 발행 감지 → outbox 처리 순서로 한 번씩 돌려, 테스트가 이벤트 처리 완료를 결정적으로 기다리게 한다.
  async runJobs(): Promise<{ scheduled: number; processed: number }> {
    const { created } = await this.jobs.scheduledPublish.runOnce();
    const { processed } = await this.jobs.worker.runOnce();
    return { scheduled: created, processed };
  }

  // 작업자가 시도를 모두 쓴 상태로 만들어 두므로 jobs/run 이 건드리지 않고, 관리자 재시도로만 되살아난다.
  async createFailedEvents(count: number = FAILED_EVENT_DEFAULT_COUNT): Promise<{ ids: string[] }> {
    const ids: string[] = [];
    for (let created = 0; created < count; created += 1) {
      const event = await this.prisma.revalidateEvent.create({
        data: {
          tags: FAILED_EVENT_TAGS,
          reason: 'test_support_failed',
          status: 'FAILED',
          attempts: MAX_ATTEMPTS,
          lastError: FAILED_EVENT_ERROR,
        },
      });
      ids.push(event.id.toString());
    }
    return { ids };
  }

  private async truncateAll(tx: Prisma.TransactionClient): Promise<void> {
    const tables = await tx.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = current_schema() AND tablename <> ${MIGRATION_TABLE}`;
    if (tables.length === 0) return;
    const names = tables.map(({ tablename }) => `"${tablename.replaceAll('"', '""')}"`).join(', ');
    await tx.$executeRawUnsafe(`TRUNCATE TABLE ${names} RESTART IDENTITY CASCADE`);
  }

  private async insertSeed(tx: Prisma.TransactionClient, now: Date): Promise<void> {
    const categoryIdBySlug = new Map<string, number>();
    for (const category of SEED_CATEGORIES) {
      const created = await tx.category.create({ data: category });
      categoryIdBySlug.set(category.slug, created.id);
    }
    for (const post of SEED_POSTS) {
      await tx.post.create({
        data: {
          slug: post.slug,
          title: post.title,
          contentMd: post.contentMd,
          status: post.status,
          publishedAt: publishedAtFor(post, now),
          categoryId: categoryIdBySlug.get(post.categorySlug),
          // 현재 slug 행은 글마다 하나(§5.1). 시드도 같은 규칙을 따라야 slug 조회가 동작한다.
          slugs: { create: { slug: post.slug, isCurrent: true } },
        },
      });
    }
  }
}
