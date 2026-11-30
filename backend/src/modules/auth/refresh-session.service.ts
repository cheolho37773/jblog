import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation';
import { PrismaService } from '../../prisma/prisma.service';
import { isAllowlistedGithubId } from './admin-allowlist';
import type { SessionTokens } from './auth-cookies';
import { hashRefreshToken, type SessionOwner, SessionService } from './session.service';
import { lockUserSessions, SESSION_CHANGE_TRANSACTION_OPTIONS } from './user-session-lock';

// 회전된 토큰이 이 시간 안에 다시 오면 동시 갱신(다른 탭·응답 유실)으로 보고 409를 준다(백엔드 §5.6 동시 갱신 유예).
// 넘으면 이미 쓰인 토큰을 누군가 다시 쓰는 것이므로 탈취로 본다.
export const REFRESH_GRACE_MS = 10_000;

/** refresh 결과. 응답 쿠키 처리(발급·없음·삭제)가 결과마다 달라 컨트롤러가 이 값으로 응답을 고른다. */
export type RefreshOutcome =
  | { kind: 'rotated'; tokens: SessionTokens }
  /** 409 REFRESH_IN_PROGRESS: 다른 요청이 방금 회전했다. 세션은 그대로다. */
  | { kind: 'inProgress' }
  /** 401: 사유는 밖으로 내지 않는다. */
  | { kind: 'rejected' };

const REJECTED: RefreshOutcome = { kind: 'rejected' };
const IN_PROGRESS: RefreshOutcome = { kind: 'inProgress' };

interface StoredRefreshToken {
  expiresAt: Date;
  revokedAt: Date | null;
  replacedById: string | null;
  user: SessionOwner & { githubId: bigint };
}

const STORED_TOKEN_SELECT = {
  expiresAt: true,
  revokedAt: true,
  replacedById: true,
  user: { select: { id: true, tokenVersion: true, githubId: true } },
} as const;

// refresh 회전·로그아웃 (백엔드 §5.6·§5.8, M3-03 규약 2~4·7).
// 승패와 유예 판정은 모두 DB에 저장된 값(revokedAt·replacedById)으로 한다. 메모리 상태를 두지 않으므로
// 요청이 어느 순서로 와도, 앱이 재시작돼도 결과가 같다.
@Injectable()
export class RefreshSessionService {
  private readonly adminGithubId: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.adminGithubId = config.get('ADMIN_GITHUB_ID', { infer: true });
  }

  async rotate(rawToken: string | undefined): Promise<RefreshOutcome> {
    // 쿠키가 없으면 DB를 보지 않는다.
    if (!rawToken) return REJECTED;
    const tokenHash = hashRefreshToken(rawToken);
    const stored = await this.findByHash(tokenHash);
    if (!stored) return REJECTED;

    // 허용 목록 밖이면 회전하기 전에 그 토큰을 폐기한다(M3-03 판정 2). 회전이 아니므로 replacedById는 비운다.
    if (!isAllowlistedGithubId(stored.user.githubId, this.adminGithubId)) {
      await this.revokeOne(tokenHash);
      return REJECTED;
    }

    // 잠금 전 사전 판정이다. 회전에 쓰는 시각은 잠금을 얻은 뒤 tryRotate가 새로 구한다.
    const now = new Date();
    // 만료된 토큰은 폐기 여부와 관계없이 그 요청만 401이다(탈취 판정·tv 증가 없음).
    if (stored.expiresAt <= now) return REJECTED;
    if (stored.revokedAt !== null) return this.judgeRevokedToken(stored, now);

    const tokens = await this.tryRotate(tokenHash, stored.user);
    if (tokens) return { kind: 'rotated', tokens };

    // 동시에 온 다른 요청이 먼저 회전했다. 이긴 쪽이 남긴 폐기 정보를 다시 읽어 판정한다(§5.8: 진 쪽은 409).
    const latest = await this.findByHash(tokenHash);
    return latest ? this.judgeRevokedToken(latest, new Date()) : REJECTED;
  }

  /**
   * jb_rt가 가리키는 토큰을 폐기한다. 쿠키가 없거나 모르는 값이어도 조용히 끝낸다(규약 4).
   * all이면 그 사용자의 활성 세션 전부와 이미 발급된 jb_at까지 끊는다.
   */
  async logout(rawToken: string | undefined, options: { all: boolean }): Promise<void> {
    if (!rawToken) return;
    const tokenHash = hashRefreshToken(rawToken);
    if (!options.all) {
      await this.revokeOne(tokenHash);
      return;
    }
    // 이미 폐기·만료된 토큰으로는 전체 폐기를 일으키지 못한다(M3-03 판정 1). refresh와 같은 기준이다.
    const active = await this.prisma.refreshToken.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { userId: true },
    });
    if (active) await this.revokeAllSessions(active.userId);
  }

  private findByHash(tokenHash: string): Promise<StoredRefreshToken | null> {
    return this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      select: STORED_TOKEN_SELECT,
    });
  }

  /**
   * 조건부 UPDATE 한 문장으로 회전 승자를 정한다(§5.8). 같은 사용자의 세션 변경은 User 잠금으로 줄을 서므로,
   * 뒤에 온 요청은 앞 요청의 커밋 결과(revokedAt)를 보고 영향 행 0이 된다. 영향 행이 1인 요청은 하나뿐이다.
   * 새 ID를 이전 행에 먼저 적고, 같은 트랜잭션에서 그 ID로 새 행을 만든다. 진 요청은 null.
   */
  private tryRotate(tokenHash: string, owner: SessionOwner): Promise<SessionTokens | null> {
    const nextSessionId = randomUUID();
    return this.prisma.$transaction(async (tx) => {
      await lockUserSessions(tx, owner.id);
      // 회전 시각(revokedAt)과 만료 조건은 잠금을 얻은 뒤에 구한다. 잠금 전 시각을 쓰면 대기한 만큼
      // 10초 유예가 줄어 정상 재시도를 탈취로 보고, 대기 중 만료된 토큰도 회전해 버린다(Codex r1 지적 1).
      const now = new Date();
      const { count } = await tx.refreshToken.updateMany({
        where: { tokenHash, revokedAt: null, expiresAt: { gt: now } },
        data: { revokedAt: now, replacedById: nextSessionId },
      });
      if (count !== 1) return null;
      return this.sessions.issueWithId(tx, owner, nextSessionId);
    }, SESSION_CHANGE_TRANSACTION_OPTIONS);
  }

  // 이미 폐기된 토큰이 다시 왔을 때(규약 3 정리 상자).
  private async judgeRevokedToken(token: StoredRefreshToken, now: Date): Promise<RefreshOutcome> {
    // 로그아웃·세션 폐기·전체 폐기로 폐기된 토큰은 그 요청만 거절한다. 다시 써도 새로 끊을 세션이 없다.
    if (token.revokedAt === null || token.replacedById === null) return REJECTED;
    const sinceRotation = now.getTime() - token.revokedAt.getTime();
    if (sinceRotation <= REFRESH_GRACE_MS) return IN_PROGRESS;
    // 유예가 지난 회전 토큰의 재사용: 원래 주인과 공격자 중 누가 쓰는지 알 수 없으므로 그 사용자의 세션을 모두 끊는다.
    await this.revokeAllSessions(token.user.id);
    return REJECTED;
  }

  // 회전이 아닌 폐기라 replacedById를 비운다. 이 토큰이 다시 와도 탈취 판정을 하지 않게 하기 위해서다.
  private async revokeOne(tokenHash: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * 전체 폐기(로그아웃 all·탈취 감지): 활성 refresh 전부 폐기 + tokenVersion+1을 한 트랜잭션으로 한다(규약 7).
   * tv가 바뀌면 이미 발급된 jb_at도 다음 요청부터 401이다. 폐기되는 행에는 replacedById를 두지 않는다(규약 3).
   */
  private async revokeAllSessions(userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // 잠금을 기다리는 동안 다른 기기의 회전이 커밋되면, 그 새 행까지 아래 UPDATE가 보고 폐기한다.
      // 폐기 시각도 잠금을 얻은 뒤에 구한다.
      await lockUserSessions(tx, userId);
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
      });
    }, SESSION_CHANGE_TRANSACTION_OPTIONS);
  }
}
