import { Injectable } from '@nestjs/common';
import { addDays, seoulDate } from '../../common/time/seoul-date';
import { PrismaService } from '../../prisma/prisma.service';

// 중복 판정에는 오늘 기록만 필요하다. 자정 무렵의 요청이 겹칠 수 있어 어제까지 남기고 그 전을 지운다(백엔드 §5.2).
// 통계는 post_daily_views에서 계산하므로 영향을 받지 않는다.
@Injectable()
export class ViewLogCleanup {
  constructor(private readonly prisma: PrismaService) {}

  async runOnce(now: Date = new Date()): Promise<{ deleted: number }> {
    const yesterday = addDays(seoulDate(now), -1);
    const deleted = await this.prisma.$executeRaw`
      DELETE FROM post_view_logs WHERE viewed_on < ${yesterday}::date`;
    return { deleted };
  }
}
