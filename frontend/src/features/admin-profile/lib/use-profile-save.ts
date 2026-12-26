import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState, type RefObject } from 'react';
import {
  ADMIN_PROFILE_QUERY_KEY,
  saveAdminProfile,
  type AdminProfile,
  type ProfileInput,
} from './profile-api';
import type { ProfileFormInput } from './profile-form';
import { MESSAGES, saveErrorMessage } from './profile-messages';
import type { NoticeControls } from './use-notice';

interface ProfileSaveOptions {
  notify: NoticeControls;
  mounted: RefObject<boolean>;
  /** 저장이 성공했을 때, 화면이 아직 열려 있으면 부른다. */
  onSaved: (saved: AdminProfile, submitted: ProfileFormInput) => void;
}

/**
 * 프로필 저장 요청 (지시서 M4-08b 규약 15·16·18). 두 번 눌러도 요청은 하나다.
 * 서버 상태인 쿼리 캐시는 화면을 떠난 뒤에 응답이 와도 맞춘다. 안내·폼 값은 화면이 열려 있을 때만 바꾼다.
 */
export function useProfileSave({ notify, mounted, onSaved }: ProfileSaveOptions) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  // state는 잠금 표시를 그리고, ref는 같은 틱의 중복 누름을 막는다.
  const inFlight = useRef(false);

  const save = useCallback(
    async (input: ProfileInput, submitted: ProfileFormInput) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setSaving(true);
      try {
        const saved = await saveAdminProfile(input);
        queryClient.setQueryData(ADMIN_PROFILE_QUERY_KEY, saved);
        if (!mounted.current) return;
        onSaved(saved, submitted);
        notify.status(MESSAGES.saved);
      } catch (error) {
        const message = saveErrorMessage(error);
        if (mounted.current && message) notify.alert(message);
      } finally {
        inFlight.current = false;
        if (mounted.current) setSaving(false);
      }
    },
    [queryClient, mounted, notify, onSaved],
  );

  return { saving, save };
}
