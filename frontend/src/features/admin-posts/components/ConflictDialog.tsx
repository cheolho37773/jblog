'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { useFocusReturn } from '@/components/admin/useFocusReturn';
import { Button } from '@/components/ui/Button';
import type { EditorFields } from '../lib/editor-fields';
import type { ConflictCode } from '../lib/post-api';
import { ConflictCompare } from './ConflictCompare';

// 에디터 저장 충돌 확인창 (지시서 M3-12b1 규약 3~8·10, 프론트 §7.3 "충돌 처리").
// 서버 버전과 내 버전을 비교해 보여 주고 [서버 버전 불러오기] / [내 버전 적용](확인 단계) / [나중에] 중 하나를 고르게 한다.
// 열려 있을 때만 그린다. 네이티브 <dialog>.showModal이 바깥을 inert로 만들고, Esc는 [나중에]와 같다.

type DialogConflictCode = Exclude<ConflictCode, 'DRAFT_BASE_OUTDATED'>;

const COPY: Record<DialogConflictCode, { title: string; description: string }> = {
  VERSION_CONFLICT: {
    title: '다른 곳에서 먼저 저장했습니다',
    description: '이 글이 다른 탭이나 기기에서 저장되었습니다. 어느 내용을 쓸지 고르세요.',
  },
  DRAFT_REPLACED: {
    title: '작업본이 새로 만들어졌습니다',
    description:
      '다른 곳에서 작업본이 폐기되고 새로 만들어졌습니다. 내 편집 내용은 이 브라우저에 보관했습니다.',
  },
  DRAFT_EXISTS: {
    title: '이미 작업본이 있습니다',
    description: '다른 곳에서 이 글의 작업본을 먼저 만들었습니다.',
  },
  POST_CHANGED: {
    title: '공개본이 바뀌었습니다',
    description:
      '편집을 시작한 뒤 공개된 글이 바뀌었습니다. 최신 공개본에 내 변경을 다시 적용할지 고르세요.',
  },
};

const COMPARE_LABELS = { server: '서버 버전', mine: '내 버전' };
const APPLY_CONFIRM = {
  title: '내 버전으로 덮어쓸까요?',
  description: '서버의 변경 내용이 내 버전으로 바뀝니다.',
};

type ConflictDialogProps = {
  code: DialogConflictCode;
  server: EditorFields;
  mine: EditorFields;
  /** 작업본 폐기 중 충돌이면 false: 폐기하려던 것이므로 내 버전을 다시 저장하지 않는다(규약 8). */
  allowApplyMine: boolean;
  onLoadServer(): void;
  /** 확인 단계에서 [확인]했을 때만 부른다. */
  onApplyMine(): void;
  /** [나중에]·Esc. */
  onLater(): void;
};

/**
 * [내 버전 적용]의 확인 단계를 연다·닫는다. 취소하면 충돌 확인창의 [내 버전 적용]으로 포커스를 돌린다
 * (확인 단계가 DOM에서 빠지면 포커스가 문서 밖으로 나가기 때문이다).
 */
function useApplyConfirm(applyButtonId: string) {
  const [isConfirming, setConfirming] = useState(false);
  const returnFocusRef = useRef(false);

  useEffect(() => {
    if (isConfirming || !returnFocusRef.current) return;
    returnFocusRef.current = false;
    document.getElementById(applyButtonId)?.focus();
  }, [applyButtonId, isConfirming]);

  return {
    isConfirming,
    ask: () => setConfirming(true),
    cancel: () => {
      returnFocusRef.current = true;
      setConfirming(false);
    },
    done: () => setConfirming(false),
  };
}

export function ConflictDialog({
  code,
  server,
  mine,
  allowApplyMine,
  onLoadServer,
  onApplyMine,
  onLater,
}: ConflictDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const applyButtonId = useId();
  const confirm = useApplyConfirm(applyButtonId);
  const copy = COPY[code];
  useFocusReturn(dialogRef, true);

  // 열리면 첫 버튼(서버 버전 불러오기)에 포커스를 둔다(규약 10). 비교 영역이 먼저 포커스를 받지 않게 직접 옮긴다.
  useEffect(() => {
    dialogRef.current?.querySelector('button')?.focus();
  }, []);

  return (
    <>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onClose={onLater}
        className="bg-surface text-body border-border shadow-md backdrop:bg-overlay m-auto w-full max-w-2xl rounded-lg border p-6"
      >
        <h2 id={titleId} className="text-h4 text-strong">
          {copy.title}
        </h2>
        <p id={descriptionId} className="text-b5 text-body mt-2">
          {copy.description}
        </p>
        <ConflictCompare server={server} mine={mine} labels={COMPARE_LABELS} />
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="primary" className="px-4 py-2" onClick={onLoadServer}>
            서버 버전 불러오기
          </Button>
          {allowApplyMine && (
            <Button
              id={applyButtonId}
              variant="outline"
              className="px-4 py-2"
              onClick={confirm.ask}
            >
              내 버전 적용
            </Button>
          )}
          <Button variant="outline" className="px-4 py-2" onClick={onLater}>
            나중에
          </Button>
        </div>
      </dialog>
      {/* 확인 단계는 충돌 확인창 밖(형제)에 둔다. 안에 두면 확인 단계가 닫힐 때의 close 이벤트가
          React 트리를 따라 충돌 확인창의 onClose([나중에])까지 전해진다. */}
      {confirm.isConfirming && (
        <ConfirmDialog
          title={APPLY_CONFIRM.title}
          description={APPLY_CONFIRM.description}
          onCancel={confirm.cancel}
          onConfirm={() => {
            confirm.done();
            onApplyMine();
          }}
        />
      )}
    </>
  );
}
