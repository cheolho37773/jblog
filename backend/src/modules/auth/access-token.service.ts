import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { AppEnv } from '../../config/env.validation';
import { ACCESS_LIFETIME_MS } from './auth-cookies';

// 서명 알고리즘을 하나로 고정한다. 검증할 때도 이 목록만 받아 alg=none·다른 알고리즘 토큰을 거부한다.
const ACCESS_TOKEN_ALGORITHM = 'HS256';
const MS_PER_SECOND = 1000;
const ACCESS_LIFETIME_SECONDS = ACCESS_LIFETIME_MS / MS_PER_SECOND;

/** jb_at 페이로드: sub = User.id, tv = User.tokenVersion (백엔드 §5.6). */
export interface AccessTokenClaims {
  sub: string;
  tv: number;
}

interface TokenOwner {
  id: string;
  tokenVersion: number;
}

function isAccessTokenClaims(payload: unknown): payload is AccessTokenClaims {
  if (typeof payload !== 'object' || payload === null) return false;
  // jsonwebtoken은 exp가 없으면 만료를 검사하지 않는다. 우리가 발급한 토큰에는 항상 있으므로 없으면 거부한다.
  const { sub, tv, exp } = payload as Record<string, unknown>;
  return typeof sub === 'string' && Number.isInteger(tv) && Number.isFinite(exp);
}

// 관리자 access JWT(jb_at) 발급·검증. 서명 값은 ConfigService에서만 읽는다(개요 §6-b).
@Injectable()
export class AccessTokenService {
  private readonly signingValue: string;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.signingValue = config.get('JWT_ACCESS_SECRET', { infer: true });
  }

  sign(owner: TokenOwner): Promise<string> {
    const claims: AccessTokenClaims = { sub: owner.id, tv: owner.tokenVersion };
    return this.jwt.signAsync(claims, {
      secret: this.signingValue,
      algorithm: ACCESS_TOKEN_ALGORITHM,
      expiresIn: ACCESS_LIFETIME_SECONDS,
    });
  }

  /** 서명·만료가 맞고 페이로드 모양이 맞으면 클레임, 아니면 null. 실패 사유는 밖으로 내지 않는다. */
  async verify(token: string): Promise<AccessTokenClaims | null> {
    try {
      const payload: unknown = await this.jwt.verifyAsync(token, {
        secret: this.signingValue,
        algorithms: [ACCESS_TOKEN_ALGORITHM],
      });
      return isAccessTokenClaims(payload) ? payload : null;
    } catch {
      return null;
    }
  }
}
