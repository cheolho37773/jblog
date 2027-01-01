'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { OrderDirection } from '@/components/admin/OrderButtons';
import { useOrderFocus } from '@/components/admin/use-order-focus';
import { swapOrder } from '@/lib/ordering/swap-order';
import { writeOrderResponse } from '@/lib/ordering/write-order-response';
import {
  TechStackApiError,
  reorderTechStacks,
  techStackQueryKey,
  type AdminTechStack,
  type TechStackScope,
} from './tech-stack-api';
import { MESSAGES } from './tech-stack-messages';

const HTTP_CONFLICT = 409;
const ORDER_OUTDATED_CODE = 'TECH_STACK_ORDER_OUTDATED';

type Notifier = { alert: (text: string) => void; clear: () => void };

function isOrderOutdated(error: unknown): error is TechStackApiError & { items: AdminTechStack[] } {
  return (
    error instanceof TechStackApiError &&
    error.status === HTTP_CONFLICT &&
    error.code === ORDER_OUTDATED_CODE &&
    error.items !== undefined
  );
}

/**
 * 위·아래 이동. 보낼 때마다 화면이 본 전체 목록의 새 순서(ids)를 보낸다. 요청 중에는 모든 순서 버튼이 잠긴다.
 * 409(그사이 목록이 바뀜)면 응답으로 온 지금 목록으로 표를 바꾸고 다시 시도하라고 알린다.
 */
export function useTechStackOrder(
  scope: TechStackScope,
  techStacks: AdminTechStack[] | undefined,
  notify: Notifier,
) {
  const queryClient = useQueryClient();
  const queryKey = techStackQueryKey(scope);
  const ids = useMemo(() => techStacks?.map((techStack) => techStack.id), [techStacks]);
  const reorder = useMutation({
    mutationFn: (orderedIds: number[]) => reorderTechStacks(scope, orderedIds),
    onMutate: () => queryClient.getQueryData<AdminTechStack[]>(queryKey),
    onSuccess: (next, _ids, sentWith) => {
      writeOrderResponse(queryClient, { queryKey, sentWith, next });
      // 서버 순서가 곧 정답이므로 다시 불러와 맞춘다(규약 17). 재조회를 기다리느라 순서 버튼을 잠그지 않도록 promise는 돌려주지 않는다.
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (error, _ids, sentWith) => {
      if (error instanceof TechStackApiError && error.isSignedOut) return;
      if (isOrderOutdated(error)) {
        const written = writeOrderResponse(queryClient, { queryKey, sentWith, next: error.items });
        if (!written) void queryClient.invalidateQueries({ queryKey });
        notify.alert(MESSAGES.orderOutdated);
        return;
      }
      notify.alert(MESSAGES.orderFailed);
    },
  });

  const { containerRef, remember, forget } = useOrderFocus({ ids, pending: reorder.isPending });

  function move(techStack: AdminTechStack, direction: OrderDirection) {
    notify.clear();
    const current = ids ?? [];
    remember({ id: techStack.id, direction });
    // 실패하면 옮길 포커스를 잊는다(목록이 그대로라 옮길 곳이 없다).
    reorder.mutate(swapOrder(current, current.indexOf(techStack.id), direction), {
      onError: forget,
    });
  }

  return { containerRef, locked: reorder.isPending, move };
}
