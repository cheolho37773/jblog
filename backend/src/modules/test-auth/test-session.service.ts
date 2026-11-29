import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';
import { PrismaService } from '../../prisma/prisma.service';
import type { SessionTokens } from '../auth/auth-cookies';
import { SessionService } from '../auth/session.service';

// 테스트 세션 User의 login. 실제 GitHub 계정이 아니라는 것이 이름에서 드러나게 한다.
const TEST_LOGIN_PREFIX = 'test-session-';

// 허용 목록을 확인하지 않는다: 테스트가 허용 목록 밖 계정의 토큰으로 401을 시험해야 하기 때문이다(M3-02 규약 12).
@Injectable()
export class TestSessionService {
  private readonly adminGithubId: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.adminGithubId = config.get('ADMIN_GITHUB_ID', { infer: true });
  }

  /** githubId가 없으면 허용 목록의 관리자로 세션을 만든다. User가 없으면 만든다. */
  create(githubIdText: string | undefined): Promise<SessionTokens> {
    const githubId = BigInt(githubIdText ?? this.adminGithubId);
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.upsert({
        where: { githubId },
        create: { githubId, githubLogin: `${TEST_LOGIN_PREFIX}${githubId}` },
        update: {},
        select: { id: true, tokenVersion: true },
      });
      return this.sessions.issue(tx, user);
    });
  }
}
