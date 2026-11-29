import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { AccessTokenService } from './access-token.service';
import { REFRESH_LIFETIME_MS, type SessionTokens } from './auth-cookies';

// refresh 토큰 원문 길이: 256bit 랜덤(백엔드 §5.6).
const REFRESH_TOKEN_BYTES = 32;

/** DB에 저장하는 refresh 토큰 표현. 원문은 쿠키에만 있고 DB에는 SHA-256 hex만 남긴다. M3-03 회전도 이 함수로 찾는다. */
export function hashRefreshToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export interface SessionOwner {
  id: string;
  tokenVersion: number;
}

// 로그인 성공·테스트 세션이 같은 방식으로 세션(jb_at + jb_rt)을 만든다.
// 호출 측 트랜잭션 안에서 RefreshToken 행을 만들 수 있도록 DB 클라이언트를 받는다.
@Injectable()
export class SessionService {
  constructor(private readonly accessTokens: AccessTokenService) {}

  async issue(db: Prisma.TransactionClient, owner: SessionOwner): Promise<SessionTokens> {
    const refresh = randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
    await db.refreshToken.create({
      data: {
        userId: owner.id,
        tokenHash: hashRefreshToken(refresh),
        expiresAt: new Date(Date.now() + REFRESH_LIFETIME_MS),
      },
    });
    return { access: await this.accessTokens.sign(owner), refresh };
  }
}
