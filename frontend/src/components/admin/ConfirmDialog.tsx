'use client';

import { useId, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { useFocusReturn } from '@/components/admin/useFocusReturn';

type ConfirmDialogProps = {
  title: string;
  description: string;
  onConfirm: () => void;
  /** 확인 요청이 진행 중일 때 확인 버튼을 잠근다(중복 요청 방지). */
  confirmDisabled?: boolean;
  /** 취소 버튼·Esc 모두 여기로 온다. */
  onCancel: () => void;
  /** 설명 아래에 넣을 입력(예: 발행 시각 선택). */
  children?: ReactNode;
};

/**
 * 되돌릴 수 없는 동작(세션 폐기·글 발행·삭제 등) 전에 묻는 모달 확인창. 관리자 기능 여럿이 함께 쓴다.
 * 열려 있을 때만 그린다(한 번에 하나). 네이티브 <dialog>.showModal이 바깥을 inert로 만들고
 * 첫 버튼(취소)으로 포커스를 옮기며 Esc로 닫힌다. 닫힌 뒤에는 연 요소로 포커스가 돌아온다.
 */
export function ConfirmDialog({
  title,
  description,
  onConfirm,
  confirmDisabled,
  onCancel,
  children,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  // 확인창이 사라지면 연 버튼으로 포커스를 돌려준다. 모달이 닫히면 브라우저가 포커스를 body에 두어
  // 키보드 사용자가 목록·편집 화면 위치를 잃기 때문이다. 연 버튼이 이미 사라졌으면 옮기지 않는다.
  useFocusReturn(dialogRef, true);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={onCancel}
      className="bg-surface text-body border-border shadow-md backdrop:bg-overlay m-auto w-full max-w-sm rounded-lg border p-6"
    >
      <h2 id={titleId} className="text-h4 text-strong">
        {title}
      </h2>
      <p id={descriptionId} className="text-b5 text-body mt-2">
        {description}
      </p>
      {children}
      <div className="mt-6 flex justify-end gap-2">
        {/* 취소를 먼저 두어 실수로 Enter를 눌러도 되돌릴 수 없는 동작이 실행되지 않게 한다. */}
        <Button variant="outline" className="px-4 py-2" onClick={onCancel}>
          취소
        </Button>
        <Button
          variant="primary"
          className="px-4 py-2"
          disabled={confirmDisabled}
          onClick={onConfirm}
        >
          확인
        </Button>
      </div>
    </dialog>
  );
}
