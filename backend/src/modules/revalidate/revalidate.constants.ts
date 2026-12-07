const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

// 주기 실행 간격 (백엔드 §5.7-③, M3-04 규약 2·5·6)
export const WORKER_INTERVAL_MS = 5 * MS_PER_SECOND;
export const SCHEDULED_PUBLISH_INTERVAL_MS = MS_PER_MINUTE;
export const CLEANUP_INTERVAL_MS = MS_PER_HOUR;

// 한 번에 가져오는 이벤트 수와 시도 한도
export const WORKER_BATCH_LIMIT = 20;
export const MAX_ATTEMPTS = 5;
// n번째 실패 뒤 다음 시도까지 기다리는 시간. 5번째 실패는 FAILED라 간격이 없다.
export const BACKOFF_MS = [
  5 * MS_PER_SECOND,
  30 * MS_PER_SECOND,
  2 * MS_PER_MINUTE,
  10 * MS_PER_MINUTE,
];

// 한 번의 재검증 요청에 담는 태그 수 한도. 프론트 수신 API(frontend/src/app/internal/revalidate/route.ts의
// MAX_TAGS)가 이보다 많으면 400으로 거부하므로 두 값은 같아야 한다. 프론트·백엔드는 코드를 공유하지 않아(D25)
// 상수를 import하지 않고 양쪽에 같은 값을 둔다.
export const REVALIDATE_MAX_TAGS_PER_REQUEST = 50;

export const LAST_ERROR_MAX_LENGTH = 500;
// 처리 끝난 이벤트를 남겨 두는 기간
export const DONE_RETENTION_MS = 7 * MS_PER_DAY;

// 예약 발행 cron의 진행 지점 키와, 첫 실행 때 되짚어 볼 구간
export const SCHEDULED_PUBLISH_JOB_KEY = 'scheduled_publish';
export const SCHEDULED_PUBLISH_FIRST_LOOKBACK_MS = MS_PER_MINUTE;

// web에 재검증 요청 1번을 보낼 때 기다리는 최대 시간
export const REVALIDATE_SEND_TIMEOUT_MS = 5 * MS_PER_SECOND;

// 작업자가 잠금을 쥔 채 web에 전송하므로(요청마다 최대 5초) Prisma 기본 트랜잭션 제한(5초)보다 길게 둔다.
export const WORKER_TRANSACTION_OPTIONS = {
  maxWait: 5 * MS_PER_SECOND,
  timeout: 20 * MS_PER_SECOND,
} as const;

// 전송 외에 트랜잭션 안에서 쓰는 시간(이벤트 조회·잠금, DONE·실패 기록)을 위해 남겨 두는 몫.
// 전송이 모두 제한 시간까지 걸려도 결과를 저장할 시간이 남아야 한다(M3-17 Codex r2).
const WORKER_TRANSACTION_SAFETY_MARGIN_MS = 5 * MS_PER_SECOND;

// 한 배치에서 보내는 재검증 요청 수 상한. 요청이 모두 제한 시간까지 걸려도 트랜잭션 제한을 넘지 않게
// ⌊(트랜잭션 제한 − 여유) ÷ 요청 1번 제한⌋으로 정한다. 지금 값은 3이다.
export const WORKER_MAX_SENDS_PER_BATCH = Math.floor(
  (WORKER_TRANSACTION_OPTIONS.timeout - WORKER_TRANSACTION_SAFETY_MARGIN_MS) /
    REVALIDATE_SEND_TIMEOUT_MS,
);

export const REASON_SCHEDULE_DUE = 'schedule_due';
export const REASON_REVALIDATE_ALL = 'revalidate_all';
// 전체 갱신이 무효화하는 태그 (백엔드 §5.7-②)
export const ALL_CACHE_TAGS = ['posts', 'projects', 'tech-stacks', 'profile', 'experiences'];
