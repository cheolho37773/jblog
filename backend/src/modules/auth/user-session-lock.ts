import type { Prisma } from '../../generated/prisma/client';

const MS_PER_SECOND = 1000;

/**
 * 세션 변경 트랜잭션 제한. Prisma 기본 timeout(5초)은 User 잠금을 기다리는 시간까지 포함해,
 * 앞 트랜잭션이 느리면 기다리던 정상 요청이 500으로 끝날 수 있다. 잠금을 쥐는 구간은 UPDATE 몇 개뿐이라
 * 짧으므로, 줄이 조금 길어져도 끝까지 기다릴 수 있게 15초를 둔다. maxWait는 연결 풀에서 연결을 얻는 대기다.
 */
export const SESSION_CHANGE_TRANSACTION_OPTIONS = {
  maxWait: 5 * MS_PER_SECOND,
  timeout: 15 * MS_PER_SECOND,
} as const;

/**
 * 같은 사용자의 세션 변경(회전·전체 폐기·세션 폐기)을 직렬화한다(백엔드 §5.8, M3-03 판정 ③ 뒤).
 * READ COMMITTED에서는 전체 폐기의 UPDATE가 아직 커밋 안 된 다른 기기 회전의 새 행을 보지 못해
 * 새 refresh가 살아남을 수 있다. 트랜잭션 처음에 User 행을 잠그면 뒤에 온 쪽이 앞 트랜잭션의 커밋을 기다린 뒤
 * 그 결과를 보고 판정한다. 잠금 순서는 항상 User → RefreshToken이라 교착이 생기지 않는다.
 */
export async function lockUserSessions(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId}::uuid FOR UPDATE`;
}
