import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { CACHE_CONTROL_PRIVATE_NO_STORE } from '../../common/http/cache-control';
import type { AppEnv } from '../../config/env.validation';

// 기능 스위치(개요 D18). 꺼져 있으면 없는 경로와 같은 404를 낸다. 다른 가드보다 먼저 붙인다.
// 모듈을 아예 싣지 않는 대신 가드로 막는 이유: API 문서(openapi.json)는 스위치와 관계없이 같아야 한다.
@Injectable()
export class ReactionsEnabledGuard implements CanActivate {
  private readonly enabled: boolean;

  constructor(config: ConfigService<AppEnv, true>) {
    this.enabled = config.get('FEATURE_REACTIONS', { infer: true });
  }

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    // Nest가 없는 경로에 쓰는 문구와 같게 한다.
    if (!this.enabled) throw new NotFoundException(`Cannot ${request.method} ${request.url}`);

    // 방문자마다 다른 응답이라 캐시하지 않는다(백엔드 §5.7-①). 여기서 붙이면 403·404·429도 같은 값이다.
    http.getResponse<Response>().setHeader('Cache-Control', CACHE_CONTROL_PRIVATE_NO_STORE);
    return true;
  }
}
