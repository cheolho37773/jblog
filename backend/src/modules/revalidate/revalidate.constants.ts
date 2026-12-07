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

// 작업자가 잠금을 쥔 채 web에 전송하므로(최대 5초) Prisma 기본 트랜잭션 제한(5초)보다 길게 둔다.
export const WORKER_TRANSACTION_OPTIONS = {
  maxWait: 5 * MS_PER_SECOND,
  timeout: 20 * MS_PER_SECOND,
} as const;

export const REASON_SCHEDULE_DUE = 'schedule_due';
export const REASON_REVALIDATE_ALL = 'revalidate_all';
// 전체 갱신이 무효화하는 태그 (백엔드 §5.7-②)
export const ALL_CACHE_TAGS = ['posts', 'projects', 'tech-stacks', 'profile', 'experiences'];
