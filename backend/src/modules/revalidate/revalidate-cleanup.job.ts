import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { DONE_RETENTION_MS } from './revalidate.constants';

// 처리가 끝난 지 7일 지난 이벤트를 지운다(M3-04 규약 5). FAILED·PENDING은 사람이 확인해야 해서 남긴다.
@Injectable()
export class RevalidateCleanup {
  constructor(private readonly prisma: PrismaService) {}

  async runOnce(now: Date = new Date()): Promise<{ deleted: number }> {
    const cutoff = new Date(now.getTime() - DONE_RETENTION_MS);
    const { count } = await this.prisma.revalidateEvent.deleteMany({
      where: { status: 'DONE', processedAt: { lt: cutoff } },
    });
    return { deleted: count };
  }
}
