'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { OrderDirection } from '@/components/admin/OrderButtons';
import { useOrderFocus } from '@/components/admin/use-order-focus';
import { swapOrder } from '@/lib/ordering/swap-order';
import {
  EXPERIENCE_QUERY_KEY,
  ExperienceApiError,
  reorderExperiences,
  type AdminExperience,
} from './experience-api';
import { MESSAGES } from './experience-messages';

const HTTP_CONFLICT = 409;
const ORDER_OUTDATED_CODE = 'EXPERIENCE_ORDER_OUTDATED';

type Notifier = { alert: (text: string) => void; clear: () => void };

function isOrderOutdated(
  error: unknown,
): error is ExperienceApiError & { items: AdminExperience[] } {
  return (
    error instanceof ExperienceApiError &&
    error.status === HTTP_CONFLICT &&
    error.code === ORDER_OUTDATED_CODE &&
    error.items !== undefined
  );
}

/**
 * 위·아래 이동. 보낼 때마다 화면이 본 전체 목록의 새 순서(ids)를 보낸다. 요청 중에는 모든 순서 버튼이 잠긴다.
 * 409(그사이 목록이 바뀜)면 응답으로 온 지금 목록으로 표를 바꾸고 다시 시도하라고 알린다.
 */
export function useExperienceOrder(experiences: AdminExperience[] | undefined, notify: Notifier) {
  const queryClient = useQueryClient();
  const ids = useMemo(() => experiences?.map((experience) => experience.id), [experiences]);
  const reorder = useMutation({
    mutationFn: reorderExperiences,
    onSuccess: (next) => {
      queryClient.setQueryData(EXPERIENCE_QUERY_KEY, next);
      // 서버 순서가 곧 정답이므로 다시 불러와 맞춘다(규약 15). 재조회를 기다리느라 순서 버튼을 잠그지 않도록 promise는 돌려주지 않는다.
      void queryClient.invalidateQueries({ queryKey: EXPERIENCE_QUERY_KEY });
    },
    onError: (error) => {
      if (error instanceof ExperienceApiError && error.isSignedOut) return;
      if (isOrderOutdated(error)) {
        queryClient.setQueryData(EXPERIENCE_QUERY_KEY, error.items);
        notify.alert(MESSAGES.orderOutdated);
        return;
      }
      notify.alert(MESSAGES.orderFailed);
    },
  });

  const { containerRef, remember, forget } = useOrderFocus({ ids, pending: reorder.isPending });

  function move(experience: AdminExperience, direction: OrderDirection) {
    notify.clear();
    const current = ids ?? [];
    remember({ id: experience.id, direction });
    // 실패하면 옮길 포커스를 잊는다(목록이 그대로라 옮길 곳이 없다).
    reorder.mutate(swapOrder(current, current.indexOf(experience.id), direction), {
      onError: forget,
    });
  }

  return { containerRef, locked: reorder.isPending, move };
}
