import { Injectable } from '@nestjs/common';
import { IpThrottlerGuard } from '../../common/http/ip-throttler.guard';

// 로그인 시작·콜백 시도 제한: 10회/분/IP (백엔드 §4.3, M3-02 규약 9).
export const LOGIN_THROTTLE = { name: 'login', limit: 10, ttl: 60_000 } as const;

// 제한 값은 AuthModule의 ThrottlerModule 설정(LOGIN_THROTTLE)에서 받는다.
@Injectable()
export class LoginThrottlerGuard extends IpThrottlerGuard {}
