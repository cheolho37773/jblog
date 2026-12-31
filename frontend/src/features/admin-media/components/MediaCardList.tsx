import { Download, FileText, ImageOff, Link as LinkIcon, Trash2 } from 'lucide-react';
import { rowFocusKey } from '@/components/admin/use-row-removed-focus';
import { useState, type ReactNode } from 'react';
import { AdminIconButton, AdminIconLink } from '@/components/admin/ui/AdminIconButton';
import { StatusTag } from '@/components/admin/ui/StatusTag';
import { formatDateTime } from '@/lib/format-date-time';
import type { MediaListItem } from '@/lib/media/media-api';
import { downloadNameOf } from '../lib/download-name';
import { sizeSummary } from '../lib/media-format';

// 카드 한 장의 최소 폭. 폭에 맞춰 열 수가 정해지고, 이보다 좁은 화면은 한 열이다(min(…, 100%)).
const GRID_CLASS = 'grid grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-5';
const PREVIEW_CLASS =
  'bg-bg-subtle text-muted flex aspect-video w-full items-center justify-center';
const PLACEHOLDER_ICON_SIZE = 28;

export type MediaCardHandlers = {
  isDeleting: (item: MediaListItem) => boolean;
  onOpen: (item: MediaListItem) => void;
  onCopy: (item: MediaListItem) => void;
  onDelete: (item: MediaListItem) => void;
};

function BrokenImage() {
  return <ImageOff aria-hidden="true" size={PLACEHOLDER_ICON_SIZE} />;
}

/** 미리보기 칸은 눌러서 상세 창을 여는 버튼이다. 파일 이름이 카드에 있으므로 그림 자체는 장식(alt="")이다. */
function PreviewButton({
  label,
  onOpen,
  children,
}: {
  label: string;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onOpen}
      // 카드가 overflow-hidden이라 바깥 포커스 선이 잘리므로 안쪽으로 그린다.
      className={`${PREVIEW_CLASS} overflow-hidden focus-visible:-outline-offset-2!`}
    >
      {children}
    </button>
  );
}

function ImagePreview({ item, onOpen }: { item: MediaListItem; onOpen: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <PreviewButton label={`${item.originalName} 크게 보기`} onOpen={onOpen}>
      {failed ? (
        <BrokenImage />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- 업로드 원본 주소를 그대로 보이는 관리자 미리보기
        <img
          src={item.url}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      )}
    </PreviewButton>
  );
}

/** 문서는 크게 볼 그림이 없어 PDF 표시 칸이 상세 창(사용처 보기)을 여는 버튼이다. */
function DocumentPreview({ item, onOpen }: { item: MediaListItem; onOpen: () => void }) {
  return (
    <PreviewButton label={`${item.originalName} 상세 보기`} onOpen={onOpen}>
      <span className="flex flex-col items-center gap-1">
        <FileText aria-hidden="true" size={PLACEHOLDER_ICON_SIZE} />
        <span className="text-b5-medium">PDF</span>
      </span>
    </PreviewButton>
  );
}

function UsageTag({ usageCount }: { usageCount: number }) {
  if (usageCount === 0) {
    return (
      <StatusTag tone="neutral" dot={false}>
        미사용
      </StatusTag>
    );
  }
  return (
    <StatusTag tone="info" dot={false}>
      {`사용 ${usageCount}곳`}
    </StatusTag>
  );
}

function MediaCard({
  item,
  isDeleting,
  onOpen,
  onCopy,
  onDelete,
}: MediaCardHandlers & { item: MediaListItem }) {
  const name = item.originalName;
  return (
    <li className="border-admin-line bg-surface flex min-w-0 flex-col overflow-hidden rounded-lg border">
      {item.kind === 'DOCUMENT' ? (
        <DocumentPreview item={item} onOpen={() => onOpen(item)} />
      ) : (
        <ImagePreview item={item} onOpen={() => onOpen(item)} />
      )}
      <div className="flex grow flex-col p-5">
        {/* 같은 줄의 카드 높이가 같아도 작업 줄이 바닥에 맞도록, 위쪽 덩어리가 남는 높이를 차지한다. */}
        <div className="flex grow flex-col gap-1 pb-4">
          <h2 className="text-b4-medium text-strong wrap-anywhere">{name}</h2>
          <p className="text-b5 text-muted">
            {`${sizeSummary(item)} · ${formatDateTime(item.createdAt)}`}
          </p>
        </div>
        <div className="border-admin-line flex items-center justify-between gap-2 border-t pt-3">
          <UsageTag usageCount={item.usageCount} />
          <div className="flex items-center gap-1">
            <AdminIconLink
              label={`${name} 다운로드`}
              icon={Download}
              href={item.url}
              download={downloadNameOf(item)}
            />
            <AdminIconButton
              label={`${name} 주소 복사`}
              icon={LinkIcon}
              onClick={() => onCopy(item)}
            />
            <AdminIconButton
              label={`${name} 삭제`}
              icon={Trash2}
              data-row-focus={rowFocusKey('delete', item.id)}
              disabled={isDeleting(item)}
              onClick={() => onDelete(item)}
            />
          </div>
        </div>
      </div>
    </li>
  );
}

/** 미디어 카드 목록 (지시서 M4-U8a 규약 2·3). 순서는 API가 정한 그대로(최신순) 그린다. */
export function MediaCardList({
  items,
  ...handlers
}: MediaCardHandlers & { items: MediaListItem[] }) {
  return (
    <ul aria-label="미디어 목록" className={GRID_CLASS}>
      {items.map((item) => (
        <MediaCard key={item.id} item={item} {...handlers} />
      ))}
    </ul>
  );
}
