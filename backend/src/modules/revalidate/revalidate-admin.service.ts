import { HttpStatus, Injectable } from '@nestjs/common';
import { ADMIN_DEFAULT_PAGE_SIZE } from '../../common/dto/admin-page-query.dto';
import { AppException } from '../../common/errors/app.exception';
import { ERROR_CODES } from '../../common/errors/error-codes';
import type { RevalidateEvent } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { hasItemsOnPage, resolvePageRequest, skipOf } from '../posts/pagination';
import {
  RevalidateEventDto,
  type RevalidateEventListQueryDto,
  type RevalidateEventListResponseDto,
} from './dto/revalidate.dto';
import { ALL_CACHE_TAGS, REASON_REVALIDATE_ALL } from './revalidate.constants';
import { RevalidateOutbox } from './revalidate-outbox.service';

const MAX_EVENT_ID = 2n ** 63n - 1n;

function toEventDto(event: RevalidateEvent): RevalidateEventDto {
  return {
    id: event.id.toString(),
    tags: event.tags,
    reason: event.reason,
    status: event.status,
    attempts: event.attempts,
    lastError: event.lastError,
    nextAttemptAt: event.nextAttemptAt.toISOString(),
    createdAt: event.createdAt.toISOString(),
    processedAt: event.processedAt?.toISOString() ?? null,
  };
}

// 관리 화면의 캐시 갱신 이벤트 목록·재시도·전체 갱신 (백엔드 §5.7-④).
@Injectable()
export class RevalidateAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
  ) {}

  async list(query: RevalidateEventListQueryDto): Promise<RevalidateEventListResponseDto> {
    const request = resolvePageRequest({
      page: query.page,
      size: query.size ?? ADMIN_DEFAULT_PAGE_SIZE,
    });
    const where = query.status ? { status: query.status } : {};
    const totalItems = await this.prisma.revalidateEvent.count({ where });
    const events = hasItemsOnPage(totalItems, request)
      ? await this.prisma.revalidateEvent.findMany({
          where,
          orderBy: { id: 'desc' },
          skip: skipOf(request),
          take: request.size,
        })
      : [];
    return {
      items: events.map(toEventDto),
      page: request.page,
      size: request.size,
      totalItems,
      totalPages: Math.ceil(totalItems / request.size),
    };
  }

  /** FAILED 이벤트만 처음 상태로 되돌린다. 조건부 UPDATE라 동시에 두 번 눌러도 한 번만 되돌린다. */
  async retry(id: string): Promise<void> {
    const eventId = BigInt(id);
    // BIGINT 범위를 넘는 ID는 DB가 오류를 내므로 없는 이벤트로 본다.
    const { count } =
      eventId > MAX_EVENT_ID
        ? { count: 0 }
        : await this.prisma.revalidateEvent.updateMany({
            where: { id: eventId, status: 'FAILED' },
            data: { status: 'PENDING', attempts: 0, nextAttemptAt: new Date(), lastError: null },
          });
    if (count === 0) {
      throw new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.EVENT_NOT_FOUND, 'Event not found');
    }
    this.outbox.notifyCommitted();
  }

  async revalidateAll(): Promise<void> {
    await this.prisma.$transaction((tx) =>
      this.outbox.record(tx, { tags: ALL_CACHE_TAGS, reason: REASON_REVALIDATE_ALL }),
    );
    this.outbox.notifyCommitted();
  }
}
