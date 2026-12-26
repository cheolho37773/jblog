'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  ADMIN_PROFILE_QUERY_KEY,
  AdminProfileApiError,
  fetchAdminProfile,
  type AdminProfile,
} from '../lib/profile-api';
import { MESSAGES } from '../lib/profile-messages';
import { ProfileEditor } from './ProfileEditor';

type ProfileQuery = ReturnType<typeof useQuery<AdminProfile | null>>;

/** 이 화면을 연 뒤 서버에서 받은 첫 결과. 캐시에 남은 옛 값은 쓰지 않는다. */
type FirstLoad =
  | { type: 'loading' }
  | { type: 'failed'; error: unknown }
  | { type: 'loaded'; profile: AdminProfile | null };

/**
 * 폼은 화면을 연 뒤 서버에서 처음 받은 값으로만 채운다(규약 4). 캐시에 남은 옛 값(또는 null)으로 채우면
 * 다른 창의 변경을 덮어쓰게 되므로, 이 화면이 열린 시각 이후에 갱신된 결과만 인정한다.
 * 한 번 열린 편집기는 이후 재조회가 성공하든 실패하든 그대로 둔다.
 */
function useFirstLoad(profile: ProfileQuery): FirstLoad {
  const [openedAt] = useState(() => Date.now());
  const [settled, setSettled] = useState<FirstLoad>({ type: 'loading' });
  if (settled.type === 'loaded') return settled;
  const fresh = profile.dataUpdatedAt >= openedAt && profile.data !== undefined;
  if (fresh) {
    const loaded: FirstLoad = { type: 'loaded', profile: profile.data ?? null };
    setSettled(loaded);
    return loaded;
  }
  if (profile.isError && profile.errorUpdatedAt >= openedAt) {
    return { type: 'failed', error: profile.error };
  }
  return settled;
}

/** 불러온 프로필이 있을 때만 폼을 그린다. 불러오는 중·실패일 때 빈 폼을 보이면 저장이 기존 내용을 덮어쓰기 때문이다(규약 2). */
function Body({ first }: { first: FirstLoad }) {
  if (first.type === 'loaded') return <ProfileEditor initial={first.profile} />;
  if (first.type === 'failed') {
    // 401이면 adminApi가 로그인으로 보내는 중이라 안내하지 않는다.
    if (first.error instanceof AdminProfileApiError && first.error.isSignedOut) return null;
    return (
      <p role="alert" className="text-b4 text-danger">
        {MESSAGES.loadFailed}
      </p>
    );
  }
  return (
    <p role="status" aria-live="polite" className="text-b4 text-muted">
      {MESSAGES.loading}
    </p>
  );
}

/** 관리자 프로필 화면 (지시서 M4-08b, 프론트 §7.2). 불러오기만 맡고 폼은 ProfileEditor가 그린다. */
export function ProfileManager() {
  // always: 전역 staleTime이 바뀌어도 열 때마다 서버에서 새로 받는다.
  const profile = useQuery({
    queryKey: ADMIN_PROFILE_QUERY_KEY,
    queryFn: fetchAdminProfile,
    refetchOnMount: 'always',
  });
  const first = useFirstLoad(profile);
  return (
    <section className="flex max-w-2xl flex-col gap-6">
      <h1 className="text-h1 text-strong">프로필</h1>
      <Body first={first} />
    </section>
  );
}
