import { createHash, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';

export const INTERNAL_KEY_HEADER = 'X-Internal-Key';

// 해시하면 길이가 항상 같아져, 길이가 다른 값도 timingSafeEqual(길이가 같아야 함)로 안전하게 비교한다.
function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

// 프론트 서버 전용 /internal/* 키 대조(백엔드 §5.6). @InternalOnly 라우트에서 글로벌 AuthGuard가 부른다.
@Injectable()
export class InternalKeyVerifier {
  private readonly expectedKeyHash: Buffer;

  constructor(config: ConfigService<AppEnv, true>) {
    this.expectedKeyHash = sha256(config.get('INTERNAL_API_KEY', { infer: true }));
  }

  isValid(provided: string | undefined): boolean {
    if (provided === undefined || provided === '') return false;
    return timingSafeEqual(sha256(provided), this.expectedKeyHash);
  }
}
