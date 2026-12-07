'use client';

import { useId, useRef, useState } from 'react';
import { useFocusReturn } from '@/components/admin/useFocusReturn';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  CategoryApiError,
  type AdminCategory,
  type CategoryPostCounts,
  type CategoryPostAction,
  type DeleteCategoryOptions,
} from '../lib/category-api';
import { MESSAGES, withInactiveMark } from '../lib/category-messages';

const HTTP_BAD_REQUEST = 400;
const HTTP_CONFLICT = 409;
const POSTS_CHANGED_CODE = 'CATEGORY_POSTS_CHANGED';
const NO_TARGET = '';

const POST_ACTIONS: ReadonlyArray<{ action: CategoryPostAction; label: string }> = [
  { action: 'UNSET', label: '카테고리 없음으로' },
  { action: 'MOVE', label: '다른 카테고리로 이동' },
  { action: 'DELETE_POSTS', label: '글까지 삭제' },
];

type CategoryDeleteDialogProps = {
  category: AdminCategory;
  /** 창을 연 때 서버·목록이 알려 준 글 수. */
  counts: CategoryPostCounts;
  /** 이동 대상 후보(삭제 대상 포함 전체 목록). */
  categories: AdminCategory[];
  /** 성공(또는 화면이 닫기로 한 실패)이면 resolve, 그 밖의 실패는 throw해 이 창 안에서 안내한다. */
  onDelete: (options: DeleteCategoryOptions) => Promise<void>;
  onClose: () => void;
};

function DescriptionText({ name, counts }: { name: string; counts: CategoryPostCounts }) {
  return (
    <p className="text-b5 text-body">
      {`"${name}"에 글 ${counts.postCount}개가 있습니다.`}
      {counts.draftOnlyCount > 0 &&
        ` 작업본에서만 이 카테고리를 고른 글 ${counts.draftOnlyCount}개는 작업본의 카테고리가 비워집니다.`}
    </p>
  );
}

type OptionsInput = {
  action: CategoryPostAction | null;
  targetId: number | null;
  nameMatches: boolean;
  postCount: number;
};

/** 선택한 글 처리와 입력값에서 서버에 보낼 옵션을 만든다. 아직 실행할 수 없으면 null. */
function optionsOf({
  action,
  targetId,
  nameMatches,
  postCount,
}: OptionsInput): DeleteCategoryOptions | null {
  if (action === 'UNSET') return { postAction: 'UNSET' };
  if (action === 'MOVE' && targetId !== null) {
    return { postAction: 'MOVE', targetCategoryId: targetId };
  }
  if (action === 'DELETE_POSTS' && nameMatches) {
    return { postAction: 'DELETE_POSTS', expectedPostCount: postCount };
  }
  return null;
}

/**
 * 글이 있는 카테고리를 지울 때 글 처리를 고르는 모달 (지시서 M3-18 규약 11·12).
 * 기본 선택이 없고, 고르기 전에는 삭제할 수 없다. 글까지 지우는 선택은 카테고리 이름을 그대로 입력해야 한다.
 */
export function CategoryDeleteDialog({
  category,
  counts: initialCounts,
  categories,
  onDelete,
  onClose,
}: CategoryDeleteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const warningId = useId();
  const [counts, setCounts] = useState(initialCounts);
  const [action, setAction] = useState<CategoryPostAction | null>(null);
  const [target, setTarget] = useState(NO_TARGET);
  const [typedName, setTypedName] = useState('');
  const [alert, setAlert] = useState('');
  const [deleting, setDeleting] = useState(false);

  useFocusReturn(dialogRef, true);

  const moveTargets = categories.filter((other) => other.id !== category.id);
  // 목록이 다시 불러와져 고른 대상이 사라졌으면 고르지 않은 것으로 본다.
  const targetId = moveTargets.find((other) => String(other.id) === target)?.id ?? null;
  const options = optionsOf({
    action,
    targetId,
    nameMatches: typedName === category.name,
    postCount: counts.postCount,
  });

  async function handleDelete() {
    if (!options || deleting) return;
    setDeleting(true);
    setAlert('');
    try {
      await onDelete(options);
    } catch (error) {
      handleFailure(error);
    } finally {
      setDeleting(false);
    }
  }

  function handleFailure(error: unknown) {
    if (!(error instanceof CategoryApiError)) {
      setAlert(MESSAGES.deleteFailed);
      return;
    }
    if (error.isSignedOut) return;
    if (error.status === HTTP_CONFLICT && error.code === POSTS_CHANGED_CODE && error.counts) {
      // 바뀐 수를 보고 다시 판단하도록 입력한 이름만 비운다(선택한 처리는 유지).
      setCounts(error.counts);
      setTypedName('');
      setAlert(MESSAGES.postsChanged);
      return;
    }
    setAlert(error.status === HTTP_BAD_REQUEST ? MESSAGES.deleteBadTarget : MESSAGES.deleteFailed);
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="bg-surface text-body border-border shadow-md backdrop:bg-overlay m-auto w-full max-w-md rounded-lg border p-6"
    >
      <div className="flex flex-col gap-4">
        <h2 id={titleId} className="text-h4 text-strong">
          카테고리 삭제
        </h2>
        <DescriptionText name={category.name} counts={counts} />
        <fieldset className="flex flex-col gap-1">
          <legend className="text-b5-medium text-strong mb-1">글 처리</legend>
          {POST_ACTIONS.map((item) => (
            <label key={item.action} className="text-b5 text-body flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name="postAction"
                checked={action === item.action}
                onChange={() => setAction(item.action)}
              />
              {item.label}
            </label>
          ))}
        </fieldset>
        {action === 'MOVE' && (
          <div className="flex flex-col gap-2">
            <label htmlFor={`${titleId}-target`} className="text-b5-medium text-strong">
              옮길 카테고리
            </label>
            <select
              id={`${titleId}-target`}
              value={targetId === null ? NO_TARGET : target}
              onChange={(event) => setTarget(event.target.value)}
              className="text-b4 bg-input-bg text-body border-border-strong w-full rounded-md border px-3 py-2"
            >
              <option value={NO_TARGET}>선택하세요</option>
              {moveTargets.map((other) => (
                <option key={other.id} value={other.id}>
                  {withInactiveMark(other)}
                </option>
              ))}
            </select>
          </div>
        )}
        {action === 'DELETE_POSTS' && (
          <>
            {/* 경고는 입력 앞에서 읽히면 되므로 role="alert"로 끼어들지 않는다. */}
            <p id={warningId} className="text-b5 text-danger">
              {`글 ${counts.postCount}개가 함께 삭제됩니다. 되돌릴 수 없습니다.`}
            </p>
            <Input
              label="확인을 위해 카테고리 이름을 입력하세요"
              value={typedName}
              aria-describedby={warningId}
              onChange={(event) => setTypedName(event.target.value)}
            />
          </>
        )}
        {alert && (
          <p role="alert" className="text-b5 text-danger">
            {alert}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" className="px-4 py-2" onClick={onClose}>
            취소
          </Button>
          <Button
            variant="primary"
            className="px-4 py-2"
            disabled={!options || deleting}
            onClick={() => void handleDelete()}
          >
            삭제
          </Button>
        </div>
      </div>
    </dialog>
  );
}
