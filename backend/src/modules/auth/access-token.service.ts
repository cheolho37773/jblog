import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import type { AppEnv } from '../../config/env.validation';
import { ACCESS_LIFETIME_MS } from './auth-cookies';

// 서명 알고리즘을 하나로 고정한다. 검증할 때도 이 목록만 받아 alg=none·다른 알고리즘 토큰을 거부한다.
const ACCESS_TOKEN_ALGORITHM = 'HS256';
const MS_PER_SECOND = 1000;
const ACCESS_LIFETIME_SECONDS = ACCESS_LIFETIME_MS / MS_PER_SECOND;

/**
 * jb_at 페이로드: sub = User.id, tv = User.tokenVersion (백엔드 §5.6),
 * sid = 이 access를 함께 받은 RefreshToken.id (M3-03 규약 1).
 * jb_rt는 Path=/api/auth라 관리자 API 요청에 실리지 않으므로, "지금 세션"은 sid로만 알 수 있다.
 */
export interface AccessTokenClaims {
  sub: string;
  tv: number;
  sid: string;
}

interface TokenOwner {
  id: string;
  tokenVersion: number;
}

function isAccessTokenClaims(payload: unknown): payload is AccessTokenClaims {
  if (typeof payload !== 'object' || payload === null) return false;
  // jsonwebtoken은 exp가 없으면 만료를 검사하지 않는다. 우리가 발급한 토큰에는 항상 있으므로 없으면 거부한다.
  const { sub, tv, sid, exp } = payload as Record<string, unknown>;
  // sid는 보안 화면이 uuid 열과 비교하므로 형식까지 본다. 형식이 틀린 토큰은 우리가 발급한 것이 아니다.
  return (
    typeof sub === 'string' &&
    Number.isInteger(tv) &&
    typeof sid === 'string' &&
    isUUID(sid) &&
    Number.isFinite(exp)
  );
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

  /** sessionId: 이 access와 함께 발급한 RefreshToken.id(sid 클레임). */
  sign(owner: TokenOwner, sessionId: string): Promise<string> {
    const claims: AccessTokenClaims = { sub: owner.id, tv: owner.tokenVersion, sid: sessionId };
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
