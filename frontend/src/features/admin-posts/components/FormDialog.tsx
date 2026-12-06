'use client';

import { useEffect, useId, useRef, type FormEvent, type ReactNode } from 'react';
import { useFocusReturn } from '@/components/admin/useFocusReturn';
import { Button } from '@/components/ui/Button';

// 입력을 받아 확정하는 관리자 글 확인창의 틀 (지시서 M3-12b2 규약 5·6·7·10). 주소 변경·예약 시각 변경·작업본 처리 선택이 쓴다.
// 열릴 때 첫 입력(주소·예약 시각·첫 라디오)에 포커스를 두고, 닫히면 연 버튼으로 돌려준다(useFocusReturn).
// 열려 있을 때만 그린다. 네이티브 <dialog>.showModal이 바깥을 inert로 만들고, Esc는 [취소]와 같다.

/** 확인창 안 입력 상자 모양(관리자 폼 입력과 같은 토큰). */
export const DIALOG_INPUT_CLASS =
  'text-b4 bg-input-bg text-body placeholder:text-input-placeholder border-border-strong w-full rounded-md border px-3 py-2';

type FormDialogProps = {
  title: string;
  description: string;
  submitLabel: string;
  /** 확정할 수 없으면 true. 막는 이유는 children 안의 문구로 화면에 보인다(규약 10). */
  submitDisabled: boolean;
  onSubmit(): void;
  /** [취소]·Esc. */
  onCancel(): void;
  children: ReactNode;
};

export function FormDialog({
  title,
  description,
  submitLabel,
  submitDisabled,
  onSubmit,
  onCancel,
  children,
}: FormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useFocusReturn(dialogRef, true);

  // 첫 버튼([취소])이 아니라 첫 입력에 포커스를 둔다: 확인창을 연 목적이 그 값을 고르는 것이다.
  useEffect(() => {
    dialogRef.current?.querySelector('input')?.focus();
  }, []);

  // 입력 상자에서 Enter를 눌러도 [확정]과 같다(확정 버튼이 비활성이면 브라우저가 제출하지 않는다).
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!submitDisabled) onSubmit();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={onCancel}
      className="bg-surface text-body border-border shadow-md backdrop:bg-overlay m-auto w-full max-w-md rounded-lg border p-6"
    >
      <form onSubmit={submit}>
        <h2 id={titleId} className="text-h4 text-strong">
          {title}
        </h2>
        <p id={descriptionId} className="text-b5 text-body mt-2">
          {description}
        </p>
        {children}
        <div className="mt-6 flex justify-end gap-2">
          {/* 취소를 먼저 두어 실수로 확정하지 않게 한다(ConfirmDialog와 같은 순서). */}
          <Button variant="outline" className="px-4 py-2" onClick={onCancel}>
            취소
          </Button>
          <Button type="submit" variant="primary" className="px-4 py-2" disabled={submitDisabled}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
