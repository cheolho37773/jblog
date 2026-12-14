'use client';

import { useId, useState } from 'react';
import type { UnpublishChoice } from '../lib/unpublish-request';
import { FormDialog } from './FormDialog';

// 작업본이 있는 글의 비공개 확인창 (지시서 M3-12b2 규약 7·9·10, 프론트 §7.3 "비공개 전환"). 에디터와 글 목록이 함께 쓴다.
// 작업본을 본문에 합칠지 버릴지 고르게 한다. 기본 선택은 없고, 고르기 전에는 [비공개로 전환]을 막고 이유를 보인다.

const TITLE = '글을 비공개로 바꿀까요?';
const DEFAULT_DESCRIPTION = '공개 사이트에서 내려가고 초안이 됩니다.';
const GROUP_LABEL = '작업본 처리';
const CHOOSE_HINT = '작업본 처리 방법을 고르면 비공개로 바꿀 수 있습니다.';

const OPTIONS: ReadonlyArray<{ choice: UnpublishChoice; label: string; detail: string }> = [
  {
    choice: 'merge',
    label: '작업본을 본문에 합치고 비공개',
    detail: '작업본 내용이 초안 본문이 됩니다.',
  },
  {
    choice: 'discard',
    label: '작업본을 버리고 비공개',
    detail: '작업본은 사라지고 마지막 공개본 내용이 초안 본문이 됩니다.',
  },
];

type UnpublishDialogProps = {
  onConfirm(choice: UnpublishChoice): void;
  onCancel(): void;
  /** 설명 문구. 글 목록은 글 제목을 넣는다. */
  description?: string;
};

export function UnpublishDialog({
  onConfirm,
  onCancel,
  description = DEFAULT_DESCRIPTION,
}: UnpublishDialogProps) {
  const name = useId();
  const groupLabelId = useId();
  const detailIdPrefix = useId();
  const [choice, setChoice] = useState<UnpublishChoice | null>(null);

  function confirm() {
    if (choice) onConfirm(choice);
  }

  return (
    <FormDialog
      title={TITLE}
      description={description}
      submitLabel="비공개로 전환"
      submitDisabled={choice === null}
      onSubmit={confirm}
      onCancel={onCancel}
    >
      <div role="radiogroup" aria-labelledby={groupLabelId} className="mt-4 flex flex-col gap-3">
        <p id={groupLabelId} className="text-b5-medium text-strong">
          {GROUP_LABEL}
        </p>
        {OPTIONS.map((option) => {
          const detailId = `${detailIdPrefix}-${option.choice}`;
          return (
            <div key={option.choice} className="flex flex-col gap-1">
              <label className="text-b5 text-body flex items-center gap-2">
                <input
                  type="radio"
                  name={name}
                  value={option.choice}
                  checked={choice === option.choice}
                  aria-describedby={detailId}
                  onChange={() => setChoice(option.choice)}
                />
                {option.label}
              </label>
              <p id={detailId} className="text-b5 text-muted pl-6">
                {option.detail}
              </p>
            </div>
          );
        })}
      </div>
      <p aria-live="polite" className="text-b5 text-muted mt-3">
        {choice ? '' : CHOOSE_HINT}
      </p>
    </FormDialog>
  );
}
