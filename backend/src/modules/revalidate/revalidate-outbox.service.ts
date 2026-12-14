import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { splitTagsIntoRequests } from './revalidate-tag-chunks';

export interface RevalidateRecord {
  tags: string[];
  reason: string;
}

type CommittedListener = () => void;

// 콘텐츠 변경과 같은 트랜잭션에서 캐시 갱신 이벤트를 남긴다(백엔드 §5.7-②, M3-04 규약 1).
// 글·프로젝트 서비스(M3-05~)가 이 서비스를 쓴다.
@Injectable()
export class RevalidateOutbox {
  private listener: CommittedListener | null = null;

  /**
   * 호출자의 트랜잭션 클라이언트로만 넣는다. 그래야 롤백되면 이벤트도 사라진다.
   * 태그가 요청 1번의 한도를 넘으면 같은 reason의 이벤트 여러 건으로 나눠 저장한다.
   * 작업자가 배치마다 요청 수에 상한을 두므로, 이벤트 1건은 요청 1번에 보낼 수 있어야 한다(M3-17 Codex r2).
   */
  async record(tx: Prisma.TransactionClient, { tags, reason }: RevalidateRecord): Promise<void> {
    if (tags.length === 0) throw new Error('캐시 갱신 이벤트에는 태그가 하나 이상 필요합니다');
    await tx.revalidateEvent.createMany({
      data: splitTagsIntoRequests(tags).map((chunk) => ({ tags: chunk, reason })),
    });
  }

  /** 트랜잭션이 커밋된 뒤 부른다. 작업자가 5초 주기를 기다리지 않고 바로 처리하게 한다. 실패해도 주기 처리가 맡는다. */
  notifyCommitted(): void {
    try {
      this.listener?.();
    } catch {
      // 신호는 최선 노력이다. 주기 처리가 결국 처리한다.
    }
  }

  /** 작업자 실행기가 신호를 받으려고 등록한다. 테스트 환경에서는 등록하지 않아 신호가 아무 일도 일으키지 않는다. */
  onCommitted(listener: CommittedListener | null): void {
    this.listener = listener;
  }
}
