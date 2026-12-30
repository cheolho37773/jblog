import { Check } from 'lucide-react';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { MESSAGES } from '../lib/profile-messages';

/** 화면 제목 h1. 불러오는 중·실패 화면은 이것만 그린다. */
export function ProfileTitle() {
  return <h1 className="text-admin-title text-strong">프로필</h1>;
}

/** 제목 줄 (지시서 M4-U8b 규약 1): 제목·안내 왼쪽, 저장 오른쪽. 좁은 폭에서도 줄을 바꾸지 않고 안내 글자가 줄을 바꾼다. */
export function ProfileHeader({ busy, saving }: { busy: boolean; saving: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <ProfileTitle />
        <p className="text-b5 text-muted">{MESSAGES.pageGuide}</p>
      </div>
      <AdminButton
        type="submit"
        variant="primary"
        icon={Check}
        className="shrink-0"
        disabled={busy}
      >
        {saving ? '저장 중…' : '저장'}
      </AdminButton>
    </div>
  );
}
