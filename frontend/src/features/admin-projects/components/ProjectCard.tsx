import { ImageOff, Pencil, Trash2 } from 'lucide-react';
import { rowFocusKey } from '@/components/admin/use-row-removed-focus';
import Link from 'next/link';
import { OrderButtons, type OrderDirection } from '@/components/admin/OrderButtons';
import { AdminIconButton, AdminIconLink } from '@/components/admin/ui/AdminIconButton';
import { StatusTag } from '@/components/admin/ui/StatusTag';
import type { AdminProjectListItem } from '../lib/project-api';
import { LIST_MESSAGES } from '../lib/project-messages';

const NO_THUMBNAIL_ICON_SIZE = 28;

export type ProjectCardHandlers = {
  /** 순서 변경 요청 중이면 모든 순서 버튼을 잠근다(중복 요청 방지). */
  orderLocked: boolean;
  onMove: (project: AdminProjectListItem, direction: OrderDirection) => void;
  onDelete: (project: AdminProjectListItem) => void;
};

/** 썸네일이 있으면 그림, 없으면 같은 크기의 점선 상자. 어느 쪽이든 카드 폭 전체의 16:9다. */
function Thumbnail({ url }: { url: string | null }) {
  if (url === null) {
    return (
      <div className="border-border-strong bg-bg-subtle text-muted flex aspect-video w-full items-center justify-center border border-dashed">
        <ImageOff aria-hidden="true" size={NO_THUMBNAIL_ICON_SIZE} />
        <span className="sr-only">{LIST_MESSAGES.noThumbnail}</span>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 직접 입력한 주소일 수 있어 최적화 대상이 아니다
    <img src={url} alt="" className="bg-bg-subtle aspect-video w-full object-cover" />
  );
}

function StateTags({ project }: { project: AdminProjectListItem }) {
  return (
    <div className="flex flex-wrap gap-2">
      <StatusTag tone={project.isPublished ? 'success' : 'neutral'}>
        {project.isPublished ? '공개' : '비공개'}
      </StatusTag>
      {project.isFeatured && (
        <StatusTag tone="warning" dot={false}>
          Featured
        </StatusTag>
      )}
    </div>
  );
}

/** 프로젝트 카드 하나 (지시서 M4-U7 규약 3): 썸네일 → 상태 → 제목 → 요약 → 선 → 작업 줄. */
export function ProjectCard({
  project,
  index,
  lastIndex,
  orderLocked,
  onMove,
  onDelete,
}: ProjectCardHandlers & { project: AdminProjectListItem; index: number; lastIndex: number }) {
  const editPath = `/admin/projects/${project.id}`;
  return (
    <li className="border-admin-line bg-surface flex min-w-0 flex-col overflow-hidden rounded-lg border">
      <Thumbnail url={project.thumbnailUrl} />
      <div className="flex grow flex-col p-5">
        {/* 같은 줄의 카드 높이가 같아도 작업 줄이 바닥에 맞도록, 위쪽 덩어리가 남는 높이를 차지한다. */}
        <div className="flex grow flex-col gap-2 pb-4">
          <StateTags project={project} />
          <h2 className="text-b4-medium text-strong wrap-anywhere">
            <Link href={editPath} className="hover:text-primary-text">
              {project.title}
            </Link>
          </h2>
          <p className="text-b5 text-muted wrap-anywhere">{project.summary}</p>
        </div>
        <div className="border-admin-line flex items-center justify-between gap-2 border-t pt-3">
          <OrderButtons
            id={project.id}
            name={project.title}
            index={index}
            lastIndex={lastIndex}
            locked={orderLocked}
            showPosition
            onMove={(direction) => onMove(project, direction)}
          />
          <div className="flex items-center gap-1">
            <AdminIconLink label={`${project.title} 편집`} icon={Pencil} href={editPath} />
            <AdminIconButton
              label={`${project.title} 삭제`}
              icon={Trash2}
              data-row-focus={rowFocusKey('delete', project.id)}
              onClick={() => onDelete(project)}
            />
          </div>
        </div>
      </div>
    </li>
  );
}
