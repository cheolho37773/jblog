'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useBusyIds } from '@/components/admin/use-busy-ids';
import type { NoticeControls } from '@/components/admin/use-notice';
import { ProjectApiError, deleteProject, type AdminProjectListItem } from './project-api';
import { refreshProjectList, removeFromProjectList } from './project-list-cache';
import { LIST_MESSAGES } from './project-messages';

const HTTP_NOT_FOUND = 404;

/** 화면의 확인창을 건드리는 쪽(창은 화면이 갖고 있다). */
type DialogControl = {
  /** 지금 열린 창을 기억하고, 나중에 "그 창이 아직 열려 있는가"를 답하는 함수를 돌려준다. */
  trackOpen: () => () => boolean;
  close: () => void;
};

/** 삭제. 결과는 표 위 안내로 알린다. 이미 지워진 프로젝트(404)면 목록을 다시 불러온다. */
export function useProjectDelete(notify: NoticeControls, dialog: DialogControl) {
  const queryClient = useQueryClient();
  const deleting = useBusyIds();

  function showFailure(error: unknown) {
    const gone = error instanceof ProjectApiError && error.status === HTTP_NOT_FOUND;
    notify.alert(gone ? LIST_MESSAGES.gone : LIST_MESSAGES.deleteFailed);
    if (gone) void refreshProjectList(queryClient);
  }

  /** 응답 전 반복 확인으로 같은 DELETE가 여러 번 가지 않게 막는다(확인 버튼도 잠근다). */
  async function remove(project: AdminProjectListItem) {
    notify.clear();
    if (deleting.isBusy(project.id)) return;
    const isStillOpen = dialog.trackOpen();
    deleting.mark(project.id, true);
    try {
      await deleteProject(project.id);
      removeFromProjectList(queryClient, project.id);
      if (isStillOpen()) dialog.close();
      notify.status(LIST_MESSAGES.deleted);
      void refreshProjectList(queryClient);
    } catch (error) {
      if (error instanceof ProjectApiError && error.isSignedOut) return;
      if (isStillOpen()) dialog.close();
      showFailure(error);
    } finally {
      deleting.mark(project.id, false);
    }
  }

  return { deletingIds: deleting.busyIds, remove };
}
