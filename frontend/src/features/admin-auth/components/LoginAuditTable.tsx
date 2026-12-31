import { StatusTag } from '@/components/admin/ui/StatusTag';
import {
  ADMIN_CELL,
  ADMIN_HEAD_CELL,
  ADMIN_TABLE,
  ADMIN_TABLE_BODY,
  ADMIN_TABLE_WRAPPER,
} from '@/components/admin/ui/admin-table';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format-date-time';
import type { SecurityOverview } from '../lib/admin-queries';

type LoginAudit = SecurityOverview['loginAudits'][number];
type LoginResult = LoginAudit['result'];

const EMPTY_VALUE = '-';

// 거부·오류는 눈에 띄게 danger 계열로 보인다 (지시서 M3-10 규약 11).
const RESULT_TAGS: Record<LoginResult, { label: string; tone: 'success' | 'danger' }> = {
  SUCCESS: { label: '성공', tone: 'success' },
  DENIED: { label: '거부', tone: 'danger' },
  ERROR: { label: '오류', tone: 'danger' },
};

const HEAD_CELL = `${ADMIN_HEAD_CELL} border-admin-line border-b`;

function ResultTag({ result }: { result: LoginResult }) {
  const { label, tone } = RESULT_TAGS[result];
  return <StatusTag tone={tone}>{label}</StatusTag>;
}

export function LoginAuditTable({ audits }: { audits: LoginAudit[] }) {
  if (audits.length === 0) {
    return <p className="text-b5 text-muted">로그인 기록이 없습니다.</p>;
  }

  return (
    // 좁은 화면에서는 표만 가로로 스크롤한다(User-Agent가 길다).
    // 가로 스크롤 영역은 키보드로 스크롤할 수 있게 포커스를 받고 이름을 가진다(axe scrollable-region-focusable).
    <div role="region" aria-label="로그인 기록" tabIndex={0} className={ADMIN_TABLE_WRAPPER}>
      <table className={ADMIN_TABLE}>
        <thead>
          <tr>
            <th scope="col" className={HEAD_CELL}>
              시각
            </th>
            <th scope="col" className={HEAD_CELL}>
              결과
            </th>
            <th scope="col" className={HEAD_CELL}>
              GitHub 로그인
            </th>
            <th scope="col" className={HEAD_CELL}>
              User-Agent
            </th>
          </tr>
        </thead>
        <tbody className={ADMIN_TABLE_BODY}>
          {audits.map((audit) => (
            <tr key={audit.id}>
              <td className={`${ADMIN_CELL} whitespace-nowrap`}>
                {formatDateTime(audit.createdAt)}
              </td>
              <td className={ADMIN_CELL}>
                <ResultTag result={audit.result} />
              </td>
              <td className={ADMIN_CELL}>
                <span className="text-strong">{audit.githubLogin ?? EMPTY_VALUE}</span>
              </td>
              <td className={cn(ADMIN_CELL, 'text-muted break-all')}>
                {audit.userAgent ?? EMPTY_VALUE}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
