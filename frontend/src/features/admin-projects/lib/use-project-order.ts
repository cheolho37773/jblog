'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { OrderDirection } from '@/components/admin/OrderButtons';
import type { NoticeControls } from '@/components/admin/use-notice';
import { useOrderFocus } from '@/components/admin/use-order-focus';
import { swapOrder } from '@/lib/ordering/swap-order';
import {
  PROJECT_LIST_QUERY_KEY,
  ProjectApiError,
  reorderProjects,
  type AdminProjectListItem,
} from './project-api';
import { refreshProjectList } from './project-list-cache';
import { LIST_MESSAGES } from './project-messages';

const HTTP_CONFLICT = 409;
const ORDER_OUTDATED_CODE = 'PROJECT_ORDER_OUTDATED';

function isOrderOutdated(
  error: unknown,
): error is ProjectApiError & { items: AdminProjectListItem[] } {
  return (
    error instanceof ProjectApiError &&
    error.status === HTTP_CONFLICT &&
    error.code === ORDER_OUTDATED_CODE &&
    error.items !== undefined
  );
}

/**
 * 위·아래 이동. 보낼 때마다 화면이 본 전체 목록의 새 순서(ids)를 보낸다. 요청 중에는 모든 순서 버튼이 잠긴다.
 * 409(그사이 목록이 바뀜)면 응답으로 온 지금 목록으로 표를 바꾸고 다시 시도하라고 알린다.
 */
export function useProjectOrder(
  projects: AdminProjectListItem[] | undefined,
  notify: NoticeControls,
) {
  const queryClient = useQueryClient();
  const ids = useMemo(() => projects?.map((project) => project.id), [projects]);
  const cachedList = () => queryClient.getQueryData<AdminProjectListItem[]>(PROJECT_LIST_QUERY_KEY);
  /**
   * 순서 응답은 요청을 보낼 때의 목록(sentWith)이 캐시에 그대로일 때만 캐시에 쓴다. 응답이 늦는 사이 편집·삭제·재조회로
   * 캐시가 바뀌었다면 응답은 낡은 목록이라 쓰면 끝난 변경을 되돌린다. 비교는 참조로 한다: react-query는 내용이 같은
   * 재조회에서 기존 참조를 유지하므로(structuralSharing) 내용이 바뀐 경우에만 참조가 달라진다. 어느 쪽이든 다시 불러온다.
   */
  const applyIfUnchanged = (
    sentWith: AdminProjectListItem[] | undefined,
    next: AdminProjectListItem[],
  ) => {
    if (cachedList() === sentWith) queryClient.setQueryData(PROJECT_LIST_QUERY_KEY, next);
    // 재조회를 기다리느라 순서 버튼을 잠그지 않도록 promise는 돌려주지 않는다.
    void refreshProjectList(queryClient);
  };
  const reorder = useMutation({
    mutationFn: reorderProjects,
    onMutate: cachedList,
    onSuccess: (next, _ids, sentWith) => applyIfUnchanged(sentWith, next),
    onError: (error, _ids, sentWith) => {
      if (error instanceof ProjectApiError && error.isSignedOut) return;
      if (isOrderOutdated(error)) {
        applyIfUnchanged(sentWith, error.items);
        notify.alert(LIST_MESSAGES.orderOutdated);
        return;
      }
      notify.alert(LIST_MESSAGES.orderFailed);
    },
  });

  const { containerRef, remember, forget } = useOrderFocus({ ids, pending: reorder.isPending });

  function move(project: AdminProjectListItem, direction: OrderDirection) {
    notify.clear();
    const current = ids ?? [];
    remember({ id: project.id, direction });
    // 실패하면 옮길 포커스를 잊는다(목록이 그대로라 옮길 곳이 없다). 409는 표가 바뀌므로 같은 행 버튼에 포커스를 남긴다.
    reorder.mutate(swapOrder(current, current.indexOf(project.id), direction), {
      onError: (error) => {
        if (!isOrderOutdated(error)) forget();
      },
    });
  }

  return { containerRef, locked: reorder.isPending, move };
}
