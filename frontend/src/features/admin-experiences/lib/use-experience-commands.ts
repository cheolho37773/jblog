'use client';

import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useBusyIds } from '@/components/admin/use-busy-ids';
import type { NoticeControls } from '@/components/admin/use-notice';
import {
  EXPERIENCE_QUERY_KEY,
  ExperienceApiError,
  createExperience,
  deleteExperience,
  updateExperience,
  type AdminExperience,
  type ExperienceCreateInput,
  type ExperiencePatch,
} from './experience-api';
import { MESSAGES } from './experience-messages';

const HTTP_NOT_FOUND = 404;

/** 화면의 창 상태를 건드리는 쪽(창은 화면이 갖고 있다). */
type DialogControl = {
  /** 지금 열린 창을 기억하고, 나중에 "그 창이 아직 열려 있는가"를 답하는 함수를 돌려준다. */
  trackOpen: () => () => boolean;
  close: () => void;
};

const isNotFound = (error: unknown) =>
  error instanceof ExperienceApiError && error.status === HTTP_NOT_FOUND;

const isSignedOut = (error: unknown) => error instanceof ExperienceApiError && error.isSignedOut;

/**
 * 변경 성공 응답을 목록 캐시에 먼저 반영한다. 뒤따르는 목록 재조회(GET)가 늦어도 표가 낡은 값을 보이지 않아,
 * 지운 줄을 또 지우거나(404) 새 줄을 모른 채 순서를 옮기는(409) 일이 없다. 캐시에 목록이 없으면 아무것도 하지 않는다.
 */
function updateCachedList(
  queryClient: QueryClient,
  change: (list: AdminExperience[]) => AdminExperience[],
) {
  queryClient.setQueryData<AdminExperience[] | undefined>(
    EXPERIENCE_QUERY_KEY,
    (list) => list && change(list),
  );
}

/** 생성·편집·삭제. 결과는 표 위 안내로 알리고, 성공하면 목록을 다시 불러온다. */
export function useExperienceCommands(notify: NoticeControls, dialog: DialogControl) {
  const queryClient = useQueryClient();
  const deleting = useBusyIds();

  const refreshList = () => queryClient.invalidateQueries({ queryKey: EXPERIENCE_QUERY_KEY });

  // 생성·편집 창이 쓴다: 성공이면 닫고 안내하며, 이미 지워진 경력(404)도 닫는다. 그 밖의 실패는 창이 보이도록 던진다.
  async function create(input: ExperienceCreateInput) {
    notify.clear();
    const isStillOpen = dialog.trackOpen();
    const created = await createExperience(input);
    // 서버도 새 경력을 끝 순서에 넣는다. 이미 있으면(재조회가 먼저 온 경우) 더하지 않는다.
    updateCachedList(queryClient, (list) =>
      list.some((item) => item.id === created.id) ? list : [...list, created],
    );
    if (isStillOpen()) dialog.close();
    notify.status(MESSAGES.created);
    void refreshList();
  }

  async function update(experience: AdminExperience, patch: ExperiencePatch) {
    notify.clear();
    const isStillOpen = dialog.trackOpen();
    try {
      const updated = await updateExperience(experience.id, patch);
      updateCachedList(queryClient, (list) =>
        list.map((item) => (item.id === updated.id ? updated : item)),
      );
      notify.status(MESSAGES.saved);
    } catch (error) {
      if (!isNotFound(error)) throw error;
      notify.alert(MESSAGES.gone);
    }
    if (isStillOpen()) dialog.close();
    void refreshList();
  }

  /** 응답 전 반복 확인으로 같은 DELETE가 여러 번 가지 않게 막는다(확인 버튼도 잠근다). */
  async function remove(experience: AdminExperience) {
    notify.clear();
    if (deleting.isBusy(experience.id)) return;
    const isStillOpen = dialog.trackOpen();
    deleting.mark(experience.id, true);
    try {
      await deleteExperience(experience.id);
      updateCachedList(queryClient, (list) => list.filter((item) => item.id !== experience.id));
      if (isStillOpen()) dialog.close();
      notify.status(MESSAGES.deleted);
      void refreshList();
    } catch (error) {
      if (isSignedOut(error)) return;
      if (isStillOpen()) dialog.close();
      if (isNotFound(error)) {
        notify.alert(MESSAGES.gone);
        void refreshList();
        return;
      }
      notify.alert(MESSAGES.deleteFailed);
    } finally {
      deleting.mark(experience.id, false);
    }
  }

  return { deletingIds: deleting.busyIds, create, update, remove };
}
