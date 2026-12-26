'use client';

import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import {
  TECH_STACK_QUERY_KEY,
  TechStackApiError,
  createTechStack,
  deleteTechStack,
  updateTechStack,
  type AdminTechStack,
  type TechStackCreateInput,
  type TechStackPatch,
} from './tech-stack-api';
import { MESSAGES } from './tech-stack-messages';

const HTTP_NOT_FOUND = 404;

type Notifier = {
  status: (text: string) => void;
  alert: (text: string) => void;
  clear: () => void;
};

/** 화면의 창 상태를 건드리는 쪽(창은 화면이 갖고 있다). */
type DialogControl = {
  /** 지금 열린 창을 기억하고, 나중에 "그 창이 아직 열려 있는가"를 답하는 함수를 돌려준다. */
  trackOpen: () => () => boolean;
  close: () => void;
};

const isNotFound = (error: unknown) =>
  error instanceof TechStackApiError && error.status === HTTP_NOT_FOUND;

const isSignedOut = (error: unknown) => error instanceof TechStackApiError && error.isSignedOut;

type CachedList = AdminTechStack[] | undefined;

/**
 * 변경 성공 응답을 목록 캐시에 먼저 반영한다. 뒤따르는 목록 재조회(GET)가 늦어도 표가 낡은 값을 보이지 않아,
 * 같은 행을 다시 누르거나(스위치) 삭제한 행을 또 지우거나(404) 새 행을 모른 채 순서를 옮기는(409) 일이 없다.
 * 캐시에 목록이 없으면 아무것도 하지 않는다.
 */
function updateCachedList(
  queryClient: QueryClient,
  change: (list: AdminTechStack[]) => AdminTechStack[],
) {
  queryClient.setQueryData<CachedList>(TECH_STACK_QUERY_KEY, (list) => list && change(list));
}

/**
 * 진행 중인 id를 모은다. 하나의 mutation을 행들이 공유하면 다른 행을 누를 때 앞 행의 진행 상태가 사라진다.
 * ref는 같은 틱의 재클릭을 막고, state는 화면 잠금을 그린다.
 */
function useBusyIds() {
  const busyRef = useRef(new Set<number>());
  const [busyIds, setBusyIds] = useState<ReadonlySet<number>>(new Set());

  function mark(id: number, busy: boolean) {
    if (busy) busyRef.current.add(id);
    else busyRef.current.delete(id);
    setBusyIds(new Set(busyRef.current));
  }

  return { isBusy: (id: number) => busyRef.current.has(id), busyIds, mark };
}

/** Home 노출 스위치·생성·편집·삭제. 결과는 표 위 안내로 알리고, 성공하면 목록을 다시 불러온다. */
export function useTechStackCommands(notify: Notifier, dialog: DialogControl) {
  const queryClient = useQueryClient();
  const toggling = useBusyIds();
  const deleting = useBusyIds();

  const replaceCachedRow = (updated: AdminTechStack) =>
    updateCachedList(queryClient, (list) =>
      list.map((item) => (item.id === updated.id ? updated : item)),
    );

  const refreshList = () => queryClient.invalidateQueries({ queryKey: TECH_STACK_QUERY_KEY });

  /** 확인 없이 바로 바꾼다. 요청 중에는 그 행의 스위치만 잠근다. */
  async function setShowOnHome(techStack: AdminTechStack) {
    notify.clear();
    if (toggling.isBusy(techStack.id)) return;
    const next = !techStack.showOnHome;
    toggling.mark(techStack.id, true);
    try {
      const updated = await updateTechStack(techStack.id, { showOnHome: next });
      replaceCachedRow(updated);
      notify.status(next ? MESSAGES.shownOnHome : MESSAGES.hiddenFromHome);
      void refreshList();
    } catch (error) {
      if (isSignedOut(error)) return;
      if (isNotFound(error)) {
        notify.alert(MESSAGES.gone);
        void refreshList();
        return;
      }
      notify.alert(MESSAGES.homeToggleFailed);
    } finally {
      toggling.mark(techStack.id, false);
    }
  }

  // 생성·편집 창이 쓴다: 성공이면 닫고 안내하며, 이미 지워진 기술(404)도 닫는다. 그 밖의 실패는 창이 보이도록 던진다.
  async function create(input: TechStackCreateInput) {
    notify.clear();
    const isStillOpen = dialog.trackOpen();
    const created = await createTechStack(input);
    // 서버도 새 기술을 끝 순서에 넣는다. 이미 있으면(재조회가 먼저 온 경우) 더하지 않는다.
    updateCachedList(queryClient, (list) =>
      list.some((item) => item.id === created.id) ? list : [...list, created],
    );
    if (isStillOpen()) dialog.close();
    notify.status(MESSAGES.created);
    void refreshList();
  }

  async function update(techStack: AdminTechStack, patch: TechStackPatch) {
    notify.clear();
    const isStillOpen = dialog.trackOpen();
    try {
      replaceCachedRow(await updateTechStack(techStack.id, patch));
      notify.status(MESSAGES.saved);
    } catch (error) {
      if (!isNotFound(error)) throw error;
      notify.alert(MESSAGES.gone);
    }
    if (isStillOpen()) dialog.close();
    void refreshList();
  }

  /** 응답 전 반복 확인으로 같은 DELETE가 여러 번 가지 않게 막는다(확인 버튼도 잠근다). */
  async function remove(techStack: AdminTechStack) {
    notify.clear();
    if (deleting.isBusy(techStack.id)) return;
    const isStillOpen = dialog.trackOpen();
    deleting.mark(techStack.id, true);
    try {
      await deleteTechStack(techStack.id);
      updateCachedList(queryClient, (list) => list.filter((item) => item.id !== techStack.id));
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
      deleting.mark(techStack.id, false);
    }
  }

  return {
    togglingIds: toggling.busyIds,
    deletingIds: deleting.busyIds,
    setShowOnHome,
    create,
    update,
    remove,
  };
}
