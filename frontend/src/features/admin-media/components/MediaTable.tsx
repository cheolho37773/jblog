import { Button } from '@/components/ui/Button';
import { formatDateTime } from '@/lib/format-date-time';
import type { MediaListItem } from '@/lib/media/media-api';
import { formatBytes } from '../lib/media-format';

const DOCUMENT_BADGE = 'PDF';
const UNUSED_TEXT = '미사용';
const ACTION_BUTTON = 'px-3 py-1.5 text-b5-medium';
const HEAD_CELL = 'text-b5-medium text-muted px-3 py-2 text-left whitespace-nowrap';
const CELL = 'text-b5 text-body px-3 py-3 align-middle';

const usageText = (usageCount: number) => (usageCount === 0 ? UNUSED_TEXT : `${usageCount}곳`);

function Preview({ item }: { item: MediaListItem }) {
  if (item.kind === 'DOCUMENT') {
    return (
      <span className="bg-bg-subtle border-border text-b5-medium text-muted flex size-12 items-center justify-center rounded-md border">
        {DOCUMENT_BADGE}
      </span>
    );
  }
  // 파일 이름이 옆 칸에 있으므로 썸네일은 장식이다(alt="").
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 업로드 원본 주소를 그대로 보이는 관리자 미리보기
    <img
      src={item.url}
      alt=""
      loading="lazy"
      className="border-border size-12 rounded-md border object-cover"
    />
  );
}

type RowHandlers = {
  isDeleting: (item: MediaListItem) => boolean;
  onCopy: (item: MediaListItem) => void;
  onDelete: (item: MediaListItem) => void;
};

function RowActions({ item, isDeleting, onCopy, onDelete }: { item: MediaListItem } & RowHandlers) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        className={ACTION_BUTTON}
        aria-label={`${item.originalName} 주소 복사`}
        onClick={() => onCopy(item)}
      >
        주소 복사
      </Button>
      <Button
        variant="outline"
        className={`${ACTION_BUTTON} text-danger`}
        aria-label={`${item.originalName} 삭제`}
        disabled={isDeleting(item)}
        onClick={() => onDelete(item)}
      >
        삭제
      </Button>
    </div>
  );
}

/** 미디어 목록 표 (지시서 M3-12c 규약 4). 순서는 API가 정한 그대로(최신순) 그린다. */
export function MediaTable({ items, ...handlers }: { items: MediaListItem[] } & RowHandlers) {
  return (
    <div className="border-border overflow-x-auto rounded-lg border">
      <table className="w-full min-w-200 border-collapse">
        <thead className="bg-bg-subtle">
          <tr>
            {['미리보기', '파일 이름', '크기', '사용처', '업로드일', '작업'].map((title) => (
              <th key={title} scope="col" className={HEAD_CELL}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {items.map((item) => (
            <tr key={item.id}>
              <td className={CELL}>
                <Preview item={item} />
              </td>
              <td className={`${CELL} text-b4-medium text-strong min-w-48 wrap-anywhere`}>
                {item.originalName}
              </td>
              <td className={`${CELL} whitespace-nowrap`}>{formatBytes(item.sizeBytes)}</td>
              <td className={`${CELL} whitespace-nowrap`}>{usageText(item.usageCount)}</td>
              <td className={`${CELL} whitespace-nowrap`}>{formatDateTime(item.createdAt)}</td>
              <td className={CELL}>
                <RowActions item={item} {...handlers} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
