import type { Prisma } from '../../generated/prisma/client';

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
