import { Injectable } from '@nestjs/common';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RevalidateOutbox } from '../revalidate/revalidate-outbox.service';
import { conflictWithLatest, loadDetailOrThrow } from './admin-post-conflicts';
import { slugReserved, validationFailed } from './admin-post-errors';
import { runInTransaction, type Scope, type Tx } from './admin-post-transaction';
import type { AdminPostDetailDto } from './dto/admin-post-response.dto';
import type {
  ChangeScheduleDto,
  ChangeSlugDto,
  SetFeaturedDto,
} from './dto/admin-post-requests.dto';
import { lockFeaturedSlot, REASON_FEATURED_CHANGED, releaseOtherFeatured } from './featured-lock';
import { type LockedPost, lockPostRow } from './post-row-lock';
import { isSlugReserved, replaceCurrentSlug, suggestSlugs } from './post-slugs';

const REASON_SLUG_CHANGED = 'slug_changed';
const REASON_SCHEDULE_CHANGED = 'schedule_changed';

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

// 공개본을 바로 바꾸는 세 동작(§4.4, §5.1 "공개본 즉시 반영"). 작업본은 건드리지 않는다.
// 공통 순서: 글 행 잠금 → 상태 409 → expectedVersion 409 → (같은 값이면 끝) → 변경 + 이벤트.
@Injectable()
export class PostInstantActionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
  ) {}

  async setFeatured(id: number, dto: SetFeaturedDto): Promise<AdminPostDetailDto> {
    return this.transact(async (scope) => {
      const { tx, record } = scope;
      // 잠금 순서: Featured(advisory) → 글 행. 글 행을 잡은 뒤에는 advisory 잠금을 부르지 않는다.
      if (dto.isFeatured) await lockFeaturedSlot(tx);
      const post = await this.lockPublished(tx, id, dto.expectedVersion);
      const current = await tx.post.findUniqueOrThrow({
        where: { id },
        select: { isFeatured: true },
      });
      if (current.isFeatured === dto.isFeatured) return loadDetailOrThrow(tx, id);
      await this.bumpVersion(tx, post, { isFeatured: dto.isFeatured });
      if (dto.isFeatured) await releaseOtherFeatured(scope, id);
      await record({ tags: ['posts'], reason: REASON_FEATURED_CHANGED });
      return loadDetailOrThrow(tx, id);
    });
  }

  async changeSlug(id: number, dto: ChangeSlugDto): Promise<AdminPostDetailDto> {
    try {
      return await this.transact((scope) => this.changeSlugInTransaction(scope, id, dto));
    } catch (error) {
      // 같은 slug로 동시에 바꾸면 PK 충돌로 한쪽만 성공한다. 진 쪽은 예약된 slug로 본다.
      if (isUniqueViolation(error)) throw slugReserved(await suggestSlugs(this.prisma, dto.slug));
      throw error;
    }
  }

  async changeSchedule(id: number, dto: ChangeScheduleDto): Promise<AdminPostDetailDto> {
    const requested = new Date(dto.publishedAt);
    assertFuture(requested);
    return this.transact(async ({ tx, record }) => {
      const post = await lockPostRow(tx, id);
      // 잠금을 기다리는 사이 시간이 흘렀을 수 있어 잠금 뒤 시각으로 다시 판정한다.
      const now = new Date();
      assertFuture(requested, now);
      if (!isScheduled(post, now)) {
        throw await conflictWithLatest(tx, id, ERROR_CODES.POST_NOT_SCHEDULED);
      }
      await this.assertVersion(tx, post, dto.expectedVersion);
      if (post.publishedAt?.getTime() === requested.getTime()) return loadDetailOrThrow(tx, id);
      await this.bumpVersion(tx, post, { publishedAt: requested });
      await record({ tags: ['posts', `post:${post.slug}`], reason: REASON_SCHEDULE_CHANGED });
      return loadDetailOrThrow(tx, id);
    });
  }

  private async changeSlugInTransaction(
    { tx, record }: Scope,
    id: number,
    dto: ChangeSlugDto,
  ): Promise<AdminPostDetailDto> {
    const post = await this.lockPublished(tx, id, dto.expectedVersion);
    if (post.slug === dto.slug) return loadDetailOrThrow(tx, id);
    // 자기 글의 이전 slug로 되돌리는 것도 예약된 slug라 거절한다(영구 예약).
    if (await isSlugReserved(tx, dto.slug)) {
      throw slugReserved(await suggestSlugs(tx, dto.slug));
    }
    await this.bumpVersion(tx, post, { slug: dto.slug });
    await replaceCurrentSlug(tx, post, dto.slug);
    await record({
      tags: ['posts', `post:${post.slug}`, `post:${dto.slug}`],
      reason: REASON_SLUG_CHANGED,
    });
    return loadDetailOrThrow(tx, id);
  }

  // 글 행을 잠그고 공개 중(예약 포함)인지, 버전이 맞는지 판정한다.
  private async lockPublished(tx: Tx, id: number, expectedVersion: number): Promise<LockedPost> {
    const post = await lockPostRow(tx, id);
    if (post.status === 'DRAFT') {
      throw await conflictWithLatest(tx, id, ERROR_CODES.POST_NOT_PUBLISHED);
    }
    await this.assertVersion(tx, post, expectedVersion);
    return post;
  }

  private async assertVersion(tx: Tx, post: LockedPost, expectedVersion: number): Promise<void> {
    if (post.version === expectedVersion) return;
    throw await conflictWithLatest(tx, post.id, ERROR_CODES.VERSION_CONFLICT);
  }

  // 글 행 잠금 아래라 version 조건이 어긋날 일은 없지만, 어긋나면 덮어쓰지 않고 409로 끝낸다.
  private async bumpVersion(
    tx: Tx,
    post: LockedPost,
    changes: Prisma.PostUncheckedUpdateManyInput,
  ): Promise<void> {
    const changed = await tx.post.updateMany({
      where: { id: post.id, version: post.version },
      data: { ...changes, version: { increment: 1 } },
    });
    if (changed.count === 0) {
      throw await conflictWithLatest(tx, post.id, ERROR_CODES.VERSION_CONFLICT);
    }
  }

  private transact<T>(work: (scope: Scope) => Promise<T>): Promise<T> {
    return runInTransaction(this.prisma, this.outbox, work);
  }
}

function isScheduled(post: LockedPost, now: Date): boolean {
  return post.status === 'PUBLISHED' && post.publishedAt !== null && post.publishedAt > now;
}

function assertFuture(publishedAt: Date, now: Date = new Date()): void {
  if (publishedAt <= now) throw validationFailed('publishedAt must be in the future');
}
