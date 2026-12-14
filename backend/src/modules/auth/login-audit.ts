import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { SessionTokens } from './auth-cookies';
import type { LoginAuditResult } from './dto/auth.dto';
import { SessionService } from './session.service';

/** 로그인 시도를 보낸 쪽. IP 원문은 저장하지 않고 해시만 남긴다(접근 통제 04 §1.5). */
export interface LoginClient {
  ip: string;
  userAgent: string | null;
}

/** GitHub 사용자를 받은 뒤의 시도(SUCCESS·DENIED)에만 있다. state 오류·통신 실패(ERROR)에는 없다. */
export interface LoginIdentity {
  githubId: string;
  githubLogin: string;
}

export function hashClientIp(ip: string): string {
  return createHash('sha256').update(ip).digest('hex');
}

// 모든 로그인 시도를 LoginAudit에 남긴다(백엔드 §5.6 로그인 실패/거부). 보안 화면(M3-03)이 읽는다.
async function recordLoginAttempt(
  db: Prisma.TransactionClient,
  result: LoginAuditResult,
  attempt: { client: LoginClient; identity?: LoginIdentity },
): Promise<void> {
  const { client, identity } = attempt;
  await db.loginAudit.create({
    data: {
      result,
      githubId: identity ? BigInt(identity.githubId) : null,
      githubLogin: identity?.githubLogin ?? null,
      ipHash: hashClientIp(client.ip),
      userAgent: client.userAgent,
    },
  });
}

// 로그인 결과(성공·거부·실패)를 DB에 남긴다. GitHub 통신(GithubLoginService)과 저장을 나눈다.
@Injectable()
export class LoginRecorder {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
  ) {}

  /** state 오류·GitHub 통신 실패. GitHub 사용자를 아직 모르므로 ID 없이 남긴다. */
  recordFailure(client: LoginClient): Promise<void> {
    return recordLoginAttempt(this.prisma, 'ERROR', { client });
  }

  /** 허용 목록 밖 계정. 계정은 만들지 않고 시도한 ID만 남긴다. */
  recordDenied(client: LoginClient, identity: LoginIdentity): Promise<void> {
    return recordLoginAttempt(this.prisma, 'DENIED', { client, identity });
  }

  // 계정 갱신·세션 발급·성공 기록을 한 트랜잭션으로 묶어, 세션만 있고 기록이 없는 상태를 만들지 않는다.
  signIn(
    client: LoginClient,
    identity: LoginIdentity & { avatarUrl: string | null },
  ): Promise<SessionTokens> {
    const githubId = BigInt(identity.githubId);
    const profile = { githubLogin: identity.githubLogin, avatarUrl: identity.avatarUrl };
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const user = await tx.user.upsert({
        where: { githubId },
        create: { githubId, ...profile, lastLoginAt: now },
        update: { ...profile, lastLoginAt: now },
        select: { id: true, tokenVersion: true },
      });
      const session = await this.sessions.issue(tx, user);
      await recordLoginAttempt(tx, 'SUCCESS', { client, identity });
      return session;
    });
  }
}
