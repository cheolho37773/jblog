'use client';

import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button } from '@/components/ui/Button';
import {
  CATEGORY_QUERY_KEY,
  CategoryApiError,
  createCategory,
  deleteCategory,
  fetchAdminCategories,
  reorderCategories,
  updateCategory,
  type AdminCategory,
  type CategoryPostCounts,
  type DeleteCategoryOptions,
} from '../lib/category-api';
import { swapOrder } from '../lib/category-form';
import {
  DEACTIVATE_TITLE,
  DELETE_CONFIRM_TITLE,
  deactivateDescription,
  deleteConfirmDescription,
  MESSAGES,
} from '../lib/category-messages';
import { CategoryDeleteDialog } from './CategoryDeleteDialog';
import { CategoryFormDialog, type CategorySaveRequest } from './CategoryFormDialog';
import { CategoryTable, orderButtonKey, type OrderDirection } from './CategoryTable';

const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const ORDER_OUTDATED_CODE = 'CATEGORY_ORDER_OUTDATED';
const HAS_POSTS_CODE = 'CATEGORY_HAS_POSTS';
// 삭제하면 글 수·글 목록의 카테고리 열이 바뀐다(지시서 규약 14).
const POST_LIST_QUERY_KEY = ['admin', 'posts'] as const;

/** 지금 열려 있는 창. 한 번에 하나만 연다. */
type OpenDialog =
  | { type: 'create' }
  | { type: 'edit'; category: AdminCategory }
  | { type: 'deactivate'; category: AdminCategory }
  | { type: 'deleteConfirm'; category: AdminCategory }
  | { type: 'deletePicker'; category: AdminCategory; counts: CategoryPostCounts };

type Notice = { kind: 'status' | 'alert'; text: string };

const hasReferences = ({ postCount, draftOnlyCount }: CategoryPostCounts) =>
  postCount > 0 || draftOnlyCount > 0;

const isApiError = (error: unknown, status: number): error is CategoryApiError =>
  error instanceof CategoryApiError && error.status === status;

/** 순서를 옮긴 뒤 포커스를 둘 버튼. 옮긴 방향 버튼이 끝에 닿아 비활성이면 반대 방향이다. */
function focusTargetAfterMove(
  categories: AdminCategory[],
  moved: { id: number; direction: OrderDirection },
): string | null {
  const index = categories.findIndex((category) => category.id === moved.id);
  if (index < 0) return null;
  const atEdge = moved.direction === 'up' ? index === 0 : index === categories.length - 1;
  const direction: OrderDirection = atEdge
    ? moved.direction === 'up'
      ? 'down'
      : 'up'
    : moved.direction;
  return orderButtonKey(moved.id, direction);
}

/** 편집 창이 열려 있을 때의 대상. 편집이 아닌 창에서는 저장 요청이 오지 않는다. */
function editingCategory(dialog: OpenDialog | null): AdminCategory {
  if (dialog?.type !== 'edit') throw new Error('편집 중인 카테고리가 없습니다');
  return dialog.category;
}

type DialogHostProps = {
  dialog: OpenDialog | null;
  categories: AdminCategory[];
  /** 참조 없는 삭제 요청 중이면 확인창의 확인 버튼을 잠근다. */
  confirmingDelete: boolean;
  onSave: (request: CategorySaveRequest) => Promise<void>;
  onConfirmDeactivate: (category: AdminCategory) => void;
  onConfirmDelete: (category: AdminCategory) => void;
  onDelete: (category: AdminCategory, options: DeleteCategoryOptions) => Promise<void>;
  onClose: () => void;
};

/** 열려 있는 창 하나를 그린다(없으면 아무것도 그리지 않는다). */
function OpenDialogHost({ dialog, categories, confirmingDelete, ...handlers }: DialogHostProps) {
  const { onClose } = handlers;
  switch (dialog?.type) {
    case 'create':
      return <CategoryFormDialog onSave={handlers.onSave} onClose={onClose} />;
    case 'edit':
      return (
        <CategoryFormDialog category={dialog.category} onSave={handlers.onSave} onClose={onClose} />
      );
    case 'deactivate':
      return (
        <ConfirmDialog
          title={DEACTIVATE_TITLE}
          description={deactivateDescription(dialog.category.postCount)}
          onConfirm={() => handlers.onConfirmDeactivate(dialog.category)}
          onCancel={onClose}
        />
      );
    case 'deleteConfirm':
      return (
        <ConfirmDialog
          title={DELETE_CONFIRM_TITLE}
          description={deleteConfirmDescription(dialog.category.name)}
          confirmDisabled={confirmingDelete}
          onConfirm={() => handlers.onConfirmDelete(dialog.category)}
          onCancel={onClose}
        />
      );
    case 'deletePicker':
      return (
        <CategoryDeleteDialog
          category={dialog.category}
          counts={dialog.counts}
          categories={categories}
          onDelete={(options) => handlers.onDelete(dialog.category, options)}
          onClose={onClose}
        />
      );
    default:
      return null;
  }
}

function Notices({ notice }: { notice: Notice | null }) {
  return (
    <>
      {/* 안내 영역은 내용이 생기기 전에도 있어야 보조기기가 변화를 알린다. */}
      <p aria-live="polite" className="text-b5 text-muted empty:hidden">
        {notice?.kind === 'status' ? notice.text : ''}
      </p>
      {notice?.kind === 'alert' && (
        <p role="alert" className="text-b5 text-danger">
          {notice.text}
        </p>
      )}
    </>
  );
}

function ListBody({
  list,
  tableProps,
}: {
  list: UseQueryResult<AdminCategory[]>;
  tableProps: Omit<Parameters<typeof CategoryTable>[0], 'categories'>;
}) {
  if (list.isPending) {
    return (
      <p role="status" aria-live="polite" className="text-b4 text-muted">
        {MESSAGES.loading}
      </p>
    );
  }
  if (list.isError) {
    if (list.error instanceof CategoryApiError && list.error.isSignedOut) return null;
    return (
      <p role="alert" className="text-b4 text-danger">
        {MESSAGES.loadFailed}
      </p>
    );
  }
  if (list.data.length === 0) return <p className="text-b4 text-muted">{MESSAGES.empty}</p>;
  return <CategoryTable categories={list.data} {...tableProps} />;
}

/**
 * 관리자 카테고리 화면 (지시서 M3-18, 프론트 §7.2). 목록은 전체를 한 번에 보이고, 생성·편집·활성·순서·삭제를 맡는다.
 * 요청 결과는 표 위 안내(`Notices`) 하나로 알리며, 다음 동작을 시작할 때 지운다(규약 13).
 */
export function CategoryManager() {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  // 창을 열 때마다 새 번호를 붙인다. 요청은 시작한 창의 번호를 기억해 두고, 응답이 왔을 때 그 창이 아직 열려 있을 때만
  // 창 상태를 바꾼다. 요청 중에도 취소·Esc로 닫을 수 있어서, 앞 요청의 응답이 그 사이 연 다른 창을 닫거나 바꾸면 안 된다.
  const openDialogId = useRef<number | null>(null);
  const lastDialogId = useRef(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<{ id: number; direction: OrderDirection } | null>(null);

  const list = useQuery({ queryKey: CATEGORY_QUERY_KEY, queryFn: fetchAdminCategories });
  const categories = list.data ?? [];

  function showDialog(next: OpenDialog | null) {
    openDialogId.current = next ? ++lastDialogId.current : null;
    setDialog(next);
  }

  /** 지금 열린 창을 기억하고, 나중에 "그 창이 아직 열려 있는가"를 답하는 함수를 돌려준다. */
  function trackOpenDialog(): () => boolean {
    const startedIn = openDialogId.current;
    return () => startedIn !== null && openDialogId.current === startedIn;
  }

  const refreshCategories = () => queryClient.invalidateQueries({ queryKey: CATEGORY_QUERY_KEY });
  const status = (text: string) => setNotice({ kind: 'status', text });
  const alert = (text: string) => setNotice({ kind: 'alert', text });
  const clearNotice = () => setNotice(null);

  const reorder = useMutation({
    mutationFn: reorderCategories,
    onSuccess: (next) => queryClient.setQueryData(CATEGORY_QUERY_KEY, next),
    onError: (error) => {
      pendingFocus.current = null;
      if (error instanceof CategoryApiError && error.isSignedOut) return;
      if (
        isApiError(error, HTTP_CONFLICT) &&
        error.code === ORDER_OUTDATED_CODE &&
        error.categories
      ) {
        queryClient.setQueryData(CATEGORY_QUERY_KEY, error.categories);
        alert(MESSAGES.orderOutdated);
        return;
      }
      alert(MESSAGES.orderFailed);
    },
  });

  // 행마다 자기 요청이 끝나야 풀리도록 진행 중인 id를 모은다. 하나의 useMutation을 행들이 공유하면
  // 다른 행을 누를 때 앞 행의 진행 상태가 사라진다. ref는 같은 틱의 재클릭을 막고, state는 화면 잠금을 그린다.
  const togglingRef = useRef(new Set<number>());
  const [togglingIds, setTogglingIds] = useState<ReadonlySet<number>>(new Set());

  function markToggling(id: number, on: boolean) {
    if (on) togglingRef.current.add(id);
    else togglingRef.current.delete(id);
    setTogglingIds(new Set(togglingRef.current));
  }

  async function setActive(category: AdminCategory, isActive: boolean) {
    if (togglingRef.current.has(category.id)) return;
    markToggling(category.id, true);
    try {
      await updateCategory(category.id, { isActive });
      status(isActive ? MESSAGES.turnedOn : MESSAGES.turnedOff);
      void refreshCategories();
    } catch (error) {
      if (error instanceof CategoryApiError && error.isSignedOut) return;
      if (isApiError(error, HTTP_NOT_FOUND)) {
        alert(MESSAGES.gone);
        void refreshCategories();
        return;
      }
      alert(MESSAGES.toggleFailed);
    } finally {
      markToggling(category.id, false);
    }
  }

  // 순서 요청이 끝나 버튼이 다시 켜진 뒤에야 포커스를 옮길 수 있다(꺼진 버튼은 포커스를 받지 못한다).
  useEffect(() => {
    const moved = pendingFocus.current;
    if (!moved || reorder.isPending || !list.data) return;
    pendingFocus.current = null;
    const key = focusTargetAfterMove(list.data, moved);
    tableRef.current?.querySelector<HTMLElement>(`[data-order-button="${key}"]`)?.focus();
  }, [list.data, reorder.isPending]);

  function moveCategory(category: AdminCategory, direction: OrderDirection) {
    clearNotice();
    const index = categories.findIndex((item) => item.id === category.id);
    const ids = swapOrder(
      categories.map((item) => item.id),
      index,
      direction,
    );
    pendingFocus.current = { id: category.id, direction };
    reorder.mutate(ids);
  }

  function toggleActive(category: AdminCategory) {
    clearNotice();
    const turningOff = category.isActive;
    if (turningOff && category.postCount > 0) {
      showDialog({ type: 'deactivate', category });
      return;
    }
    void setActive(category, !category.isActive);
  }

  function confirmDeactivate(category: AdminCategory) {
    showDialog(null);
    void setActive(category, false);
  }

  function startDelete(category: AdminCategory) {
    clearNotice();
    showDialog(
      hasReferences(category)
        ? { type: 'deletePicker', category, counts: category }
        : { type: 'deleteConfirm', category },
    );
  }

  // 생성·편집 창이 쓴다: 성공이면 닫고 안내하며, 이미 지워진 카테고리(404)도 닫는다. 그 밖의 실패는 창이 보이도록 던진다.
  async function create(input: { name: string; slug?: string; isActive: boolean }) {
    clearNotice();
    const isStillOpen = trackOpenDialog();
    await createCategory(input);
    if (isStillOpen()) showDialog(null);
    status(MESSAGES.created);
    void refreshCategories();
  }

  async function update(category: AdminCategory, patch: Parameters<typeof updateCategory>[1]) {
    clearNotice();
    const isStillOpen = trackOpenDialog();
    try {
      await updateCategory(category.id, patch);
      status(MESSAGES.saved);
    } catch (error) {
      if (!isApiError(error, HTTP_NOT_FOUND)) throw error;
      alert(MESSAGES.gone);
    }
    if (isStillOpen()) showDialog(null);
    void refreshCategories();
  }

  // 글 처리 선택 창이 쓴다. 이미 지워졌으면(404) 닫고, 옮길 카테고리가 사라졌으면(400) 목록만 다시 불러온다.
  async function remove(category: AdminCategory, options?: DeleteCategoryOptions) {
    clearNotice();
    const isStillOpen = trackOpenDialog();
    try {
      await deleteCategory(category.id, options);
    } catch (error) {
      if (isApiError(error, HTTP_NOT_FOUND)) {
        if (isStillOpen()) showDialog(null);
        alert(MESSAGES.gone);
        void refreshCategories();
        return;
      }
      if (isApiError(error, HTTP_BAD_REQUEST)) void refreshCategories();
      throw error;
    }
    if (isStillOpen()) showDialog(null);
    status(MESSAGES.deleted);
    void queryClient.invalidateQueries({ queryKey: CATEGORY_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: POST_LIST_QUERY_KEY });
  }

  function saveCategory(request: CategorySaveRequest) {
    if (request.type === 'create') return create(request.input);
    return update(editingCategory(dialog), request.change);
  }

  // 응답 전 반복 확인으로 같은 DELETE가 여러 번 가지 않게 ref로 막고, 확인 버튼도 잠근다(글 처리 선택 창과 같은 방식).
  const deletingRef = useRef(false);
  const [deleting, setDeleting] = useState(false);

  async function confirmDeleteWithoutReferences(category: AdminCategory) {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    const isStillOpen = trackOpenDialog();
    try {
      await remove(category);
    } catch (error) {
      if (error instanceof CategoryApiError && error.isSignedOut) return;
      const counts =
        isApiError(error, HTTP_CONFLICT) && error.code === HAS_POSTS_CODE && error.counts;
      if (counts) {
        // 확인하는 사이 참조가 생겼다: 서버가 알려 준 수로 글 처리 선택 창을 연다(확인창이 아직 열려 있을 때만).
        if (isStillOpen()) showDialog({ type: 'deletePicker', category, counts });
        return;
      }
      if (isStillOpen()) showDialog(null);
      alert(MESSAGES.deleteFailed);
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 text-strong">카테고리</h1>
        <Button
          variant="primary"
          className="px-4 py-2"
          onClick={() => {
            clearNotice();
            showDialog({ type: 'create' });
          }}
        >
          새 카테고리
        </Button>
      </div>

      <Notices notice={notice} />

      <div ref={tableRef}>
        <ListBody
          list={list}
          tableProps={{
            orderLocked: reorder.isPending,
            isToggling: (category) => togglingIds.has(category.id),
            onMove: moveCategory,
            onToggleActive: toggleActive,
            onEdit: (category) => {
              clearNotice();
              showDialog({ type: 'edit', category });
            },
            onDelete: startDelete,
          }}
        />
      </div>

      <OpenDialogHost
        dialog={dialog}
        categories={categories}
        confirmingDelete={deleting}
        onSave={saveCategory}
        onConfirmDeactivate={confirmDeactivate}
        onConfirmDelete={(category) => void confirmDeleteWithoutReferences(category)}
        onDelete={remove}
        onClose={() => showDialog(null)}
      />
    </section>
  );
}
