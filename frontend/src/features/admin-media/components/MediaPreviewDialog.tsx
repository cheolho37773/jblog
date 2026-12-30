'use client';

import { ChevronLeft, ChevronRight, Download, Link as LinkIcon, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useFocusReturn } from '@/components/admin/useFocusReturn';
import { AdminIconButton, AdminIconLink } from '@/components/admin/ui/AdminIconButton';
import { trapTabFocus } from '@/components/layout/useModalDialog';
import { useCopyFeedback } from '@/components/protection/copy-to-clipboard';
import type { MediaListItem } from '@/lib/media/media-api';
import { downloadNameOf } from '../lib/download-name';
import { sizeSummary } from '../lib/media-format';

const MESSAGES = {
  imageFailed: '이미지를 불러오지 못했습니다.',
  copied: '주소를 복사했습니다.',
  copyFailed: '주소를 복사하지 못했습니다.',
} as const;

type MediaPreviewDialogProps = {
  /** 크게 볼 이미지들. 지금 쪽의 이미지이며, 열 때 한 번 받은 것만 쓴다(목록이 바뀌어도 그대로). */
  items: MediaListItem[];
  initialId: string;
  onClose: () => void;
};

/**
 * 이미지 하나를 크게 보인다. 그림은 자기 id를 key로 받아, 다른 이미지로 옮기면 불러오기 상태가 새로 시작된다
 * (불러오는 동안 이전 이미지가 새 이름 옆에 남지 않는다). 불러오기 전에는 자리만 차지하고 보이지 않는다.
 */
function PreviewImage({ item }: { item: MediaListItem }) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  if (status === 'failed') {
    return <p className="text-b4 text-muted">{MESSAGES.imageFailed}</p>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 업로드 원본 주소를 그대로 보이는 관리자 미리보기
    <img
      src={item.url}
      alt=""
      onLoad={() => setStatus('loaded')}
      onError={() => setStatus('failed')}
      className={`max-h-full max-w-full object-contain ${status === 'loading' ? 'invisible' : ''}`}
    />
  );
}

/** 이전·다음 버튼. 첫·마지막에서는 비활성이지만 포커스를 잃지 않도록 disabled 대신 aria-disabled를 쓴다. */
function StepButton({
  label,
  icon,
  enabled,
  className,
  onStep,
}: {
  label: string;
  className: string;
  icon: typeof ChevronLeft;
  enabled: boolean;
  onStep: () => void;
}) {
  return (
    <AdminIconButton
      label={label}
      icon={icon}
      // 이미지 칸이 폭을 다 차지해도 버튼이 눌려 44보다 좁아지지 않게 한다.
      className={`shrink-0 ${className}`}
      aria-disabled={!enabled}
      onClick={() => {
        if (enabled) onStep();
      }}
    />
  );
}

function CopyNotice({ status }: { status: 'idle' | 'copied' | 'failed' }) {
  const text = { idle: '', copied: MESSAGES.copied, failed: MESSAGES.copyFailed }[status];
  // 안내 영역은 내용이 생기기 전에도 있어야 보조기기가 변화를 알린다.
  return (
    <p aria-live="polite" className="text-b5 text-muted px-5 empty:hidden">
      {text}
    </p>
  );
}

/**
 * 미디어 이미지 크게 보기 창 (지시서 M4-U8a 규약 14~17). 네이티브 <dialog>.showModal이 바깥을 inert로 만들고 Esc로 닫는다.
 * 주소 복사 결과는 바깥이 inert라 화면 밖 안내를 읽을 수 없으므로 창 안에서 알린다.
 */
export function MediaPreviewDialog({ items, initialId, onClose }: MediaPreviewDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [currentId, setCurrentId] = useState(initialId);
  const copyFeedback = useCopyFeedback();
  useFocusReturn(dialogRef, true);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.addEventListener('keydown', trapTabFocus);
    return () => dialog.removeEventListener('keydown', trapTabFocus);
  }, []);

  const found = items.findIndex((item) => item.id === currentId);
  const index = Math.max(found, 0);
  const item = items[index];
  if (!item) return null;

  const hasPrevious = index > 0;
  const hasNext = index < items.length - 1;
  const moveBy = (step: number) => setCurrentId(items[index + step]?.id ?? currentId);
  const showSteps = items.length > 1;

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'ArrowLeft' && hasPrevious) moveBy(-1);
    if (event.key === 'ArrowRight' && hasNext) moveBy(1);
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      // React는 dialog의 close·cancel 이벤트를 부모 쪽으로도 올린다. 바깥 화면이 받지 않도록 여기서 멈춘다.
      onClose={(event) => {
        event.stopPropagation();
        onClose();
      }}
      onCancel={(event) => event.stopPropagation()}
      onKeyDown={onKeyDown}
      className="bg-surface text-body border-border shadow-md backdrop:bg-overlay m-auto h-[96dvh] max-h-none w-[96vw] max-w-none flex-col rounded-lg border p-0 open:flex tablet:h-[90dvh] tablet:w-[90vw]"
    >
      <div className="flex items-start justify-between gap-3 p-5 pb-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={titleId} className="text-h4 text-strong line-clamp-2 wrap-anywhere">
            {item.originalName}
          </h2>
          <p className="text-b5 text-muted">
            {`${sizeSummary(item)} · `}
            <span className="whitespace-nowrap">{`${index + 1} / ${items.length}`}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <AdminIconLink
            label="다운로드"
            icon={Download}
            href={item.url}
            download={downloadNameOf(item)}
          />
          <AdminIconButton
            label="주소 복사"
            icon={LinkIcon}
            onClick={() => void copyFeedback.copy(item.url)}
          />
          <AdminIconButton label="닫기" icon={X} onClick={onClose} />
        </div>
      </div>
      <CopyNotice status={copyFeedback.status} />
      {/* 768 미만: 이미지가 폭을 다 쓰고 이전·다음은 아래 한 줄. 768 이상: 이미지 양옆. DOM은 이전 → 이미지 → 다음 하나이고 배치만 CSS가 바꾼다. */}
      <div className="grid min-h-0 grow grid-cols-2 grid-rows-[minmax(0,1fr)_auto] gap-1 p-3 tablet:grid-cols-[auto_minmax(0,1fr)_auto] tablet:grid-rows-[minmax(0,1fr)]">
        {showSteps && (
          <StepButton
            label="이전 이미지"
            icon={ChevronLeft}
            enabled={hasPrevious}
            className="row-start-2 justify-self-end tablet:col-start-1 tablet:row-start-1 tablet:justify-self-auto"
            onStep={() => moveBy(-1)}
          />
        )}
        <div className="col-span-2 row-start-1 flex size-full min-h-0 min-w-0 items-center justify-center tablet:col-span-1 tablet:col-start-2">
          <PreviewImage key={item.id} item={item} />
        </div>
        {showSteps && (
          <StepButton
            label="다음 이미지"
            icon={ChevronRight}
            enabled={hasNext}
            className="row-start-2 justify-self-start tablet:col-start-3 tablet:row-start-1 tablet:justify-self-auto"
            onStep={() => moveBy(1)}
          />
        )}
      </div>
    </dialog>
  );
}
