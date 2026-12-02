import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { formatDateTime } from '../lib/format-date-time';
import type { SecurityOverview } from '../lib/admin-queries';

type Session = SecurityOverview['sessions'][number];

type SessionListProps = {
  sessions: Session[];
  /** 현재가 아닌 세션의 "폐기"를 눌렀을 때. 현재 세션은 폐기 대신 로그아웃을 쓴다. */
  onRevoke: (sessionId: string) => void;
};

export function SessionList({ sessions, onRevoke }: SessionListProps) {
  if (sessions.length === 0) {
    return <p className="text-b5 text-muted">활성 세션이 없습니다.</p>;
  }

  return (
    <ul className="border-border divide-border flex flex-col divide-y rounded-lg border">
      {sessions.map((session) => (
        <li
          key={session.id}
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <dl className="text-b5 text-body grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted">생성</dt>
            <dd>{formatDateTime(session.createdAt)}</dd>
            <dt className="text-muted">만료</dt>
            <dd>{formatDateTime(session.expiresAt)}</dd>
          </dl>
          {session.current ? (
            <Badge variant="soft">현재 세션</Badge>
          ) : (
            <Button variant="outline" className="px-3 py-2" onClick={() => onRevoke(session.id)}>
              폐기
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
