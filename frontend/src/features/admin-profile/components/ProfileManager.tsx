'use client';

import { useQuery } from '@tanstack/react-query';
import {
  ADMIN_PROFILE_QUERY_KEY,
  AdminProfileApiError,
  fetchAdminProfile,
  type AdminProfile,
} from '../lib/profile-api';
import { MESSAGES } from '../lib/profile-messages';
import { ProfileEditor } from './ProfileEditor';

type ProfileQuery = ReturnType<typeof useQuery<AdminProfile | null>>;

/**
 * 불러온 프로필이 있을 때만 폼을 그린다. 불러오는 중·실패일 때 빈 폼을 보이면 저장이 기존 내용을 덮어쓰기 때문이다(규약 2).
 * 다시 불러오다 실패해도 이미 받은 데이터가 있으면 폼은 그대로 둔다(규약 4).
 */
function Body({ profile }: { profile: ProfileQuery }) {
  if (profile.data !== undefined) return <ProfileEditor initial={profile.data} />;
  if (profile.isError) {
    // 401이면 adminApi가 로그인으로 보내는 중이라 안내하지 않는다.
    if (profile.error instanceof AdminProfileApiError && profile.error.isSignedOut) return null;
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
  const profile = useQuery({ queryKey: ADMIN_PROFILE_QUERY_KEY, queryFn: fetchAdminProfile });
  return (
    <section className="flex max-w-2xl flex-col gap-6">
      <h1 className="text-h1 text-strong">프로필</h1>
      <Body profile={profile} />
    </section>
  );
}
