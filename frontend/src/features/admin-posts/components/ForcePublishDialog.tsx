'use client';

import { useEffect, useId, useRef } from 'react';
import { useFocusReturn } from '@/components/admin/useFocusReturn';
import { Button } from '@/components/ui/Button';
import type { ForceAction } from '../hooks/use-conflict-resolution';
import type { EditorFields } from '../lib/editor-fields';
import { ConflictCompare } from './ConflictCompare';

// 강제 확인창 (지시서 M3-12b1 규약 9·10, M3-12b2 규약 8, 프론트 §7.3 DRAFT_BASE_OUTDATED).
// 작업본을 만든 뒤 공개본이 바뀌었을 때, 최신 공개본 → 내 작업본 비교를 보여 주고 [그래도 발행](수정사항 발행) 또는
// [그래도 비공개](작업본을 합치는 비공개) / [취소]를 고르게 한다. 열려 있을 때만 그린다. Esc는 [취소]와 같다.

const TITLE = '공개본이 바뀌었습니다';
const COPY: Record<ForceAction, { description: string; confirmLabel: string }> = {
  publish: {
    description:
      '작업본을 만든 뒤 공개된 글이 바뀌었습니다. 발행하면 아래 공개본이 내 작업본으로 바뀝니다.',
    confirmLabel: '그래도 발행',
  },
  unpublish: {
    description:
      '작업본을 만든 뒤 공개된 글이 바뀌었습니다. 비공개로 바꾸면 아래 공개본 대신 내 작업본이 초안 본문이 됩니다.',
    confirmLabel: '그래도 비공개',
  },
};
const RETRIED_NOTICE = '그사이 공개본이 또 바뀌었습니다. 다시 확인해 주세요.';
const COMPARE_LABELS = { server: '최신 공개본', mine: '내 작업본' };

type ForcePublishDialogProps = {
  /** 최신 공개본(409 latest.post) 필드. */
  server: EditorFields;
  /** 내 작업본 필드. */
  mine: EditorFields;
  /** [그래도 …] 뒤 공개본이 또 바뀌어 다시 확인을 받는 중이면 true. */
  retried: boolean;
  /** 확정하면 다시 보낼 동작. 기본은 수정사항 발행. */
  action?: ForceAction;
  /** [그래도 발행]·[그래도 비공개]. */
  onForcePublish(): void;
  /** [취소]·Esc. */
  onCancel(): void;
};

export function ForcePublishDialog({
  server,
  mine,
  retried,
  action = 'publish',
  onForcePublish,
  onCancel,
}: ForcePublishDialogProps) {
  const copy = COPY[action];
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useFocusReturn(dialogRef, true);

  // 열리면 첫 버튼([그래도 발행]·[그래도 비공개])에 포커스를 둔다(규약 10). 비교 영역이 먼저 포커스를 받지 않게 직접 옮긴다.
  useEffect(() => {
    dialogRef.current?.querySelector('button')?.focus();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={onCancel}
      className="bg-surface text-body border-border shadow-md backdrop:bg-overlay m-auto w-full max-w-2xl rounded-lg border p-6"
    >
      <h2 id={titleId} className="text-h4 text-strong">
        {TITLE}
      </h2>
      <p id={descriptionId} className="text-b5 text-body mt-2">
        {copy.description}
      </p>
      {retried && (
        <p role="alert" className="text-b5-medium text-danger mt-2">
          {RETRIED_NOTICE}
        </p>
      )}
      <ConflictCompare server={server} mine={mine} labels={COMPARE_LABELS} />
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button variant="primary" className="px-4 py-2" onClick={onForcePublish}>
          {copy.confirmLabel}
        </Button>
        <Button variant="outline" className="px-4 py-2" onClick={onCancel}>
          취소
        </Button>
      </div>
    </dialog>
  );
}
