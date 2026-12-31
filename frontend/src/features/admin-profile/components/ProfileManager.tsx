'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import {
  ADMIN_PROFILE_QUERY_KEY,
  AdminProfileApiError,
  fetchAdminProfile,
  type AdminProfile,
} from '../lib/profile-api';
import { MESSAGES } from '../lib/profile-messages';
import { ProfileEditor } from './ProfileEditor';
import { ProfileTitle } from './ProfileHeader';

/** 불러오는 중·실패 화면: 제목 h1과 안내만 있고 저장은 없다. */
function Placeholder({ children }: { children: ReactNode }) {
  return (
    <>
      <ProfileTitle />
      {children}
    </>
  );
}

/** 불러온 프로필이 있을 때만 폼을 그린다. 불러오는 중·실패일 때 빈 폼을 보이면 저장이 기존 내용을 덮어쓰기 때문이다(규약 2). */
function Body({ profile }: { profile: UseQueryResult<AdminProfile | null> }) {
  // 받은 데이터가 있으면 이후 재조회가 실패해도 편집기는 그대로 둔다(규약 4). initial은 편집기가 처음 한 번만 쓴다.
  if (profile.data !== undefined) return <ProfileEditor initial={profile.data} />;
  if (profile.isError) {
    // 401이면 adminApi가 로그인으로 보내는 중이라 안내하지 않는다.
    if (profile.error instanceof AdminProfileApiError && profile.error.isSignedOut) {
      return <ProfileTitle />;
    }
    return (
      <Placeholder>
        <p role="alert" className="text-b4 text-danger">
          {MESSAGES.loadFailed}
        </p>
      </Placeholder>
    );
  }
  return (
    <Placeholder>
      <p role="status" aria-live="polite" className="text-b4 text-muted">
        {MESSAGES.loading}
      </p>
    </Placeholder>
  );
}

// 화면을 열 때마다 새 번호를 받는다. 렌더 사이에는 바뀌지 않는다(useState 초기값).
let openCount = 0;

/** 관리자 프로필 화면 (지시서 M4-08b, 프론트 §7.2). 불러오기만 맡고 폼은 ProfileEditor가 그린다. */
export function ProfileManager() {
  const [openId] = useState(() => (openCount += 1));
  // 왜 화면마다 따로 조회하나: 캐시를 공유하면 이전 화면의 옛 값이나 늦게 도착한 응답이 새 화면의 첫 값으로 쓰여
  // 다른 창의 변경을 덮어쓴다. 열 때마다 별도 키·gcTime 0으로 서버에서 새로 받아 그 결과로만 폼을 채운다.
  const profile = useQuery({
    queryKey: [...ADMIN_PROFILE_QUERY_KEY, openId],
    queryFn: fetchAdminProfile,
    gcTime: 0,
  });
  return (
    <section className="flex flex-col gap-6">
      <Body profile={profile} />
    </section>
  );
}
