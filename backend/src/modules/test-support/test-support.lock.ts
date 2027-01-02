import { setTimeout as sleep } from 'node:timers/promises';

// 초기화(TRUNCATE)는 모든 테이블을 차례로 배타 잠금한다. 그사이 이미 한 테이블을 읽은 요청이 초기화가 잠근 테이블을
// 읽으려 하면 서로를 기다리고, PostgreSQL은 1초(deadlock_timeout 기본값) 뒤 둘 중 하나를 실패시킨다(40P01, Issue #130).
// 초기화가 그보다 일찍 포기하고 잠금을 모두 놓으면 상대 요청이 먼저 끝나므로, 어느 쪽도 실패하지 않는다.
export const TABLE_LOCK_TIMEOUT_MS = 200;

const RETRY_DELAY_MS = 50;
// 앱 트랜잭션의 제한 시간(Prisma 기본 5초)만큼은 기다려 준다: 20 × (200 + 50)ms.
const MAX_RESET_ATTEMPTS = 20;

// PostgreSQL 오류 코드: 55P03 lock_not_available(잠금 대기 시간 초과), 40P01 deadlock_detected.
const LOCK_CONFLICT_CODES: readonly unknown[] = ['55P03', '40P01'];

interface RawQueryError {
  meta?: { driverAdapterError?: { cause?: { originalCode?: unknown } } };
}

function isLockConflict(error: unknown): boolean {
  const cause = (error as RawQueryError | null)?.meta?.driverAdapterError?.cause;
  return LOCK_CONFLICT_CODES.includes(cause?.originalCode);
}

// 잠금 충돌일 때만 다시 한다. 횟수를 다 쓰면 마지막 오류를 그대로 던져 원인이 서버 로그에 남게 한다.
export async function retryOnLockConflict(work: () => Promise<void>): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (attempt >= MAX_RESET_ATTEMPTS || !isLockConflict(error)) throw error;
    }
    await sleep(RETRY_DELAY_MS);
  }
}
