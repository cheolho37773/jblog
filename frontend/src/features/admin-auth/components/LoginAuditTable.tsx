import { Badge } from '@/components/ui/Badge';
import { formatDateTime } from '@/lib/format-date-time';
import type { SecurityOverview } from '../lib/admin-queries';

type LoginAudit = SecurityOverview['loginAudits'][number];
type LoginResult = LoginAudit['result'];

const EMPTY_VALUE = '-';

// 거부·오류는 눈에 띄게 danger 계열로 보인다 (지시서 M3-10 규약 11).
const RESULT_BADGES: Record<LoginResult, { label: string; className?: string }> = {
  SUCCESS: { label: '성공' },
  DENIED: { label: '거부', className: 'bg-transparent text-danger border-danger border' },
  ERROR: { label: '오류', className: 'bg-transparent text-danger border-danger border' },
};

function ResultBadge({ result }: { result: LoginResult }) {
  const { label, className } = RESULT_BADGES[result];
  return (
    <Badge variant="soft" className={className}>
      {label}
    </Badge>
  );
}

export function LoginAuditTable({ audits }: { audits: LoginAudit[] }) {
  if (audits.length === 0) {
    return <p className="text-b5 text-muted">로그인 기록이 없습니다.</p>;
  }

  return (
    // 좁은 화면에서는 표만 가로로 스크롤한다(User-Agent가 길다).
    // 가로 스크롤 영역은 키보드로 스크롤할 수 있게 포커스를 받고 이름을 가진다(axe scrollable-region-focusable).
    <div
      role="region"
      aria-label="로그인 기록"
      tabIndex={0}
      className="border-border overflow-x-auto rounded-lg border"
    >
      <table className="text-b5 text-body w-full min-w-xl text-left">
        <thead className="bg-bg-subtle text-muted">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">
              시각
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              결과
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              GitHub 로그인
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              User-Agent
            </th>
          </tr>
        </thead>
        <tbody>
          {audits.map((audit) => (
            <tr key={audit.id} className="border-border border-t">
              <td className="px-4 py-3 whitespace-nowrap">{formatDateTime(audit.createdAt)}</td>
              <td className="px-4 py-3">
                <ResultBadge result={audit.result} />
              </td>
              <td className="px-4 py-3">{audit.githubLogin ?? EMPTY_VALUE}</td>
              <td className="text-muted px-4 py-3 break-all">{audit.userAgent ?? EMPTY_VALUE}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
