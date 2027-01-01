import { PanelCard } from '@/components/admin/ui/PanelCard';
import { seoulDaysUntil } from '@/lib/calendar-day';
import { formatDateTime } from '@/lib/format-date-time';
import { upcomingPosts, useDashboardPosts } from '../../lib/dashboard-posts';
import { isSignedOutFailure } from '../../lib/error-messages';
import { CardFailure, CardLoading } from './CardMessage';
import { PostRow } from './PostRow';

const EMPTY_MESSAGE = '예약한 글이 없습니다. 발행할 때 날짜를 정하면 여기에 나옵니다.';

function daysLeftText(publishedAt: string): string {
  const days = seoulDaysUntil(publishedAt, new Date());
  if (days <= 0) return '오늘';
  return days === 1 ? '내일' : `${days}일 뒤`;
}

function ScheduledList() {
  const { data: scheduled, error } = useDashboardPosts('scheduled');
  if (scheduled) {
    const posts = upcomingPosts(scheduled.items);
    if (posts.length === 0) return <p className="text-b5 text-muted">{EMPTY_MESSAGE}</p>;
    return (
      <ul>
        {posts.map((post) => (
          <PostRow
            key={post.id}
            post={post}
            description={formatDateTime(post.publishedAt)}
            aside={
              <span className="text-admin-group text-status-warning-text">
                {daysLeftText(post.publishedAt)}
              </span>
            }
          />
        ))}
      </ul>
    );
  }
  if (error) return <CardFailure signedOut={isSignedOutFailure(error)} />;
  return <CardLoading />;
}

/** 예약한 글을 공개가 빠른 순서로 보인다 (규약 6). */
export function ScheduledCard() {
  return (
    <PanelCard title="예약 글">
      <ScheduledList />
    </PanelCard>
  );
}
