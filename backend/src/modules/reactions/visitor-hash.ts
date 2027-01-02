import { createHash } from 'node:crypto';

export interface VisitorHashInput {
  ip: string;
  userAgent: string;
  /** 서버만 아는 값. 없으면 IP 후보를 모두 해시해 원문을 되찾을 수 있다. */
  salt: string;
  /** 한국 날짜(YYYY-MM-DD). 날마다 값이 달라져 며칠에 걸친 방문을 이어 볼 수 없다. */
  date: string;
}

// 값을 그냥 이어 붙이면 IP의 끝과 User-Agent의 시작이 섞여 다른 방문자가 같은 값이 될 수 있다.
const FIELD_SEPARATOR = '\n';

/** 하루 중복 판정에 쓰는 방문자 표시. IP 원문 대신 이 값만 저장한다(백엔드 §5.2). */
export function createVisitorHash({ ip, userAgent, salt, date }: VisitorHashInput): string {
  const source = [ip, userAgent, salt, date].join(FIELD_SEPARATOR);
  return createHash('sha256').update(source).digest('hex');
}
