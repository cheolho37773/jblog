import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedAdmin } from './authenticated-admin';
import type { LoginAuditResult, SecurityOverviewDto } from './dto/auth.dto';
import { lockUserSessions, SESSION_CHANGE_TRANSACTION_OPTIONS } from './user-session-lock';

// 보안 화면에 보여 줄 최근 로그인 기록 수(접근 통제 04 §1.5).
const RECENT_LOGIN_LIMIT = 20;

function createSessionNotFoundException(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.SESSION_NOT_FOUND, 'Session not found');
}

// 활성 세션 = 폐기되지 않고 만료되지 않은 RefreshToken 행(M3-03 규약 1).
function activeSessionWhere(userId: string) {
  return { userId, revokedAt: null, expiresAt: { gt: new Date() } };
}

// 보안 화면: 최근 로그인 기록과 활성 세션 목록·폐기 (백엔드 §5.6, 접근 통제 04 §1.5, M3-03 규약 6).
@Injectable()
export class SecurityService {
  constructor(private readonly prisma: PrismaService) {}

  async overview(admin: AuthenticatedAdmin): Promise<SecurityOverviewDto> {
    const [audits, sessions] = await Promise.all([
      // LoginAudit에는 사용자 구분이 없다(거부·실패 시도는 계정이 없다). 전체에서 최근 것을 보여 준다(가정 8).
      this.prisma.loginAudit.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: RECENT_LOGIN_LIMIT,
        select: { id: true, result: true, githubLogin: true, userAgent: true, createdAt: true },
      }),
      this.prisma.refreshToken.findMany({
        where: activeSessionWhere(admin.id),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, createdAt: true, expiresAt: true },
      }),
    ]);
    return {
      loginAudits: audits.map((audit) => ({
        // BigInt는 JSON으로 바로 나가지 않으므로 문자열로 바꾼다(계약).
        id: audit.id.toString(),
        result: audit.result as LoginAuditResult,
        githubLogin: audit.githubLogin,
        userAgent: audit.userAgent,
        createdAt: audit.createdAt.toISOString(),
      })),
      sessions: sessions.map((session) => ({
        id: session.id,
        createdAt: session.createdAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        current: session.id === admin.sessionId,
      })),
    };
  }

  /**
   * 그 사용자의 활성 세션 하나를 폐기한다. 없거나 다른 사용자·이미 폐기·만료면 404.
   * 회전이 아닌 폐기라 replacedById를 비운다. 그 세션의 jb_rt가 다시 오면 그 요청만 401이다(규약 3·6).
   */
  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const count = await this.prisma.$transaction(async (tx) => {
      // 같은 세션의 회전과 줄을 세운다: 회전이 먼저 커밋되면 이 행은 이미 폐기돼 404다(user-session-lock).
      await lockUserSessions(tx, userId);
      // activeSessionWhere·revokedAt의 현재 시각은 잠금을 얻은 뒤 여기서 구해진다(대기 중 만료된 세션은 404).
      const revoked = await tx.refreshToken.updateMany({
        where: { id: sessionId, ...activeSessionWhere(userId) },
        data: { revokedAt: new Date() },
      });
      return revoked.count;
    }, SESSION_CHANGE_TRANSACTION_OPTIONS);
    if (count === 0) throw createSessionNotFoundException();
  }
}
