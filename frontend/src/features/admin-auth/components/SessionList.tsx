import { KeyRound } from 'lucide-react';
import { useId } from 'react';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { StatusTag } from '@/components/admin/ui/StatusTag';
import { formatDateTime } from '@/lib/format-date-time';
import type { SecurityOverview } from '../lib/admin-queries';

type Session = SecurityOverview['sessions'][number];

type SessionListProps = {
  sessions: Session[];
  /** 현재가 아닌 세션의 "폐기"를 눌렀을 때. 현재 세션은 폐기 대신 로그아웃을 쓴다. */
  onRevoke: (sessionId: string) => void;
};

const KEY_ICON_SIZE = 20;

// 지금 세션은 info, 다른 세션은 neutral 색으로 구분한다.
const SQUARE_CLASS = 'flex size-11 shrink-0 items-center justify-center rounded-admin-control';
const CURRENT_SQUARE = 'bg-status-info-bg text-status-info-text';
const OTHER_SQUARE = 'bg-status-neutral-bg text-status-neutral-text';

function SessionRow({ session, onRevoke }: { session: Session; onRevoke: (id: string) => void }) {
  const loginId = useId();
  return (
    // 줄 사이에만 선을 긋는다(마지막 줄 아래는 없음).
    <li className="border-admin-line flex items-center gap-3 border-b py-3 last:border-b-0">
      <span className={`${SQUARE_CLASS} ${session.current ? CURRENT_SQUARE : OTHER_SQUARE}`}>
        <KeyRound size={KEY_ICON_SIZE} aria-hidden="true" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span id={loginId} className="text-b5-medium text-strong break-keep">
          {`${formatDateTime(session.createdAt)} 로그인`}
        </span>
        <span className="text-b5 text-muted break-keep">{`${formatDateTime(session.expiresAt)} 만료`}</span>
      </div>
      {session.current ? (
        <StatusTag tone="info">현재 세션</StatusTag>
      ) : (
        // 같은 이름의 버튼이 여럿이라, 어느 세션인지 로그인 시각으로 설명한다.
        <AdminButton
          variant="danger"
          className="shrink-0 whitespace-nowrap"
          aria-describedby={loginId}
          onClick={() => onRevoke(session.id)}
        >
          폐기
        </AdminButton>
      )}
    </li>
  );
}

export function SessionList({ sessions, onRevoke }: SessionListProps) {
  if (sessions.length === 0) {
    return <p className="text-b5 text-muted">활성 세션이 없습니다.</p>;
  }

  return (
    <ul className="flex flex-col">
      {sessions.map((session) => (
        <SessionRow key={session.id} session={session} onRevoke={onRevoke} />
      ))}
    </ul>
  );
}
