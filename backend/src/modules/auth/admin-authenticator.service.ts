import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
import type { AppEnv } from '../../config/env.validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessTokenService } from './access-token.service';
import { isAllowlistedGithubId } from './admin-allowlist';
import type { AuthenticatedAdmin } from './authenticated-admin';

// 관리자 JWT 방식의 검증 (백엔드 §5.6, M3-02 규약 2). 순서: 서명·만료 → User 존재 → tv → 허용 목록.
// 매 요청 DB를 보는 이유: "모든 기기 로그아웃"(tv 증가)과 허용 목록 변경이 남은 15분을 기다리지 않고 바로 적용돼야 한다.
@Injectable()
export class AdminAuthenticator {
  private readonly adminGithubId: string;

  constructor(
    private readonly accessTokens: AccessTokenService,
    private readonly prisma: PrismaService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.adminGithubId = config.get('ADMIN_GITHUB_ID', { infer: true });
  }

  /** 통과하면 관리자, 아니면 null. 어느 단계에서 실패했는지는 돌려주지 않는다. */
  async authenticate(accessToken: string | undefined): Promise<AuthenticatedAdmin | null> {
    if (!accessToken) return null;
    const claims = await this.accessTokens.verify(accessToken);
    // sub는 우리가 서명한 값이지만, uuid 열에 형식이 다른 값을 넣으면 DB 오류(500)가 나므로 먼저 거른다.
    if (!claims || !isUUID(claims.sub)) return null;

    const user = await this.prisma.user.findUnique({
      where: { id: claims.sub },
      // me 응답에 쓸 프로필도 여기서 함께 읽어 핸들러가 User를 다시 조회하지 않게 한다(M3-03 규약 5).
      select: { id: true, tokenVersion: true, githubId: true, githubLogin: true, avatarUrl: true },
    });
    if (!user || user.tokenVersion !== claims.tv) return null;
    // 허용 목록 재확인: ADMIN_GITHUB_ID에서 빠진 계정은 토큰이 유효해도 막는다(접근 통제 04 §1.2-4).
    if (!isAllowlistedGithubId(user.githubId, this.adminGithubId)) return null;
    // sid는 세션이 아직 활성인지 여기서 보지 않는다. 즉시 차단은 tv로 한다(M3-03 가정 4).
    return {
      id: user.id,
      githubLogin: user.githubLogin,
      avatarUrl: user.avatarUrl,
      sessionId: claims.sid,
    };
  }
}
