import { Injectable } from '@nestjs/common';
import { IpThrottlerGuard } from '../../common/http/ip-throttler.guard';

// 조회 기록 제한: 30회/분/IP (백엔드 §5.2).
const VIEW_THROTTLE = { name: 'views', limit: 30, ttl: 60_000 };

// ThrottlerModule 설정에 더하면 로그인 제한 가드에도 함께 적용되므로, 이 가드가 쓸 값만 여기서 바꾼다.
@Injectable()
export class ViewThrottlerGuard extends IpThrottlerGuard {
  override async onModuleInit(): Promise<void> {
    await super.onModuleInit();
    this.throttlers = [VIEW_THROTTLE];
  }
}
