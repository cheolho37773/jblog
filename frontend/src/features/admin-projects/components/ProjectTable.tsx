import Link from 'next/link';
import { OrderButtons, type OrderDirection } from '@/components/admin/OrderButtons';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { formatDateTime } from '@/lib/format-date-time';
import type { AdminProjectListItem } from '../lib/project-api';
import { LIST_MESSAGES } from '../lib/project-messages';

const COLUMN_TITLES = ['순서', '썸네일', '제목', '상태', '수정일', '작업'];
const ACTION_BUTTON = 'px-3 py-1.5 text-b5-medium';
const HEAD_CELL = 'text-b5-medium text-muted px-3 py-2 text-left whitespace-nowrap';
const CELL = 'text-b5 text-body px-3 py-3 align-middle';
// 공용 Badge의 wrap-anywhere는 좁은 열에서 배지를 글자 단위로 끊는다. 상태 배지는 짧은 고정 문구라 끊지 않는다.
const STATE_BADGE = 'wrap-normal whitespace-nowrap';

const editPath = (project: AdminProjectListItem) => `/admin/projects/${project.id}`;

export type ProjectRowHandlers = {
  /** 순서 변경 요청 중이면 모든 순서 버튼을 잠근다(중복 요청 방지). */
  orderLocked: boolean;
  onMove: (project: AdminProjectListItem, direction: OrderDirection) => void;
  onDelete: (project: AdminProjectListItem) => void;
};

function Thumbnail({ url }: { url: string | null }) {
  if (url === null) {
    return <span className="text-muted whitespace-nowrap">{LIST_MESSAGES.noThumbnail}</span>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 직접 입력한 주소일 수 있어 최적화 대상이 아니다
    <img
      src={url}
      alt=""
      className="bg-bg-subtle aspect-video w-24 max-w-none rounded-sm object-cover"
    />
  );
}

function StateBadges({ project }: { project: AdminProjectListItem }) {
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant={project.isPublished ? 'solid' : 'soft'} className={STATE_BADGE}>
        {project.isPublished ? '공개' : '비공개'}
      </Badge>
      {project.isFeatured && (
        <Badge variant="soft" className={`border-primary-text border ${STATE_BADGE}`}>
          Featured
        </Badge>
      )}
    </span>
  );
}

function RowActions({
  project,
  onDelete,
}: {
  project: AdminProjectListItem;
  onDelete: ProjectRowHandlers['onDelete'];
}) {
  return (
    <div className="flex gap-2 whitespace-nowrap">
      <Button asChild variant="outline" className={ACTION_BUTTON}>
        <Link href={editPath(project)} aria-label={`${project.title} 편집`}>
          편집
        </Link>
      </Button>
      <Button
        variant="outline"
        className={`${ACTION_BUTTON} text-danger`}
        aria-label={`${project.title} 삭제`}
        onClick={() => onDelete(project)}
      >
        삭제
      </Button>
    </div>
  );
}

/** 프로젝트 목록 표 (지시서 M4-10b 규약 2~5). 서버 순서 그대로 전체를 그리고, 좁은 폭에서는 표 안에서만 가로로 스크롤한다. */
export function ProjectTable({
  projects,
  orderLocked,
  onMove,
  onDelete,
}: ProjectRowHandlers & { projects: AdminProjectListItem[] }) {
  return (
    <div className="border-border overflow-x-auto rounded-lg border">
      <table className="w-full min-w-200 border-collapse">
        <thead className="bg-bg-subtle">
          <tr>
            {COLUMN_TITLES.map((title) => (
              <th key={title} scope="col" className={HEAD_CELL}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {projects.map((project, index) => (
            <tr key={project.id}>
              <td className={CELL}>
                <OrderButtons
                  id={project.id}
                  name={project.title}
                  index={index}
                  lastIndex={projects.length - 1}
                  locked={orderLocked}
                  onMove={(direction) => onMove(project, direction)}
                />
              </td>
              <td className={CELL}>
                <Thumbnail url={project.thumbnailUrl} />
              </td>
              <td className={`${CELL} min-w-60`}>
                <Link
                  href={editPath(project)}
                  className="text-b4-medium text-strong hover:text-primary-text wrap-anywhere"
                >
                  {project.title}
                </Link>
                <p className="text-muted wrap-anywhere">{project.summary}</p>
              </td>
              <td className={CELL}>
                <StateBadges project={project} />
              </td>
              <td className={`${CELL} whitespace-nowrap`}>{formatDateTime(project.updatedAt)}</td>
              <td className={CELL}>
                <RowActions project={project} onDelete={onDelete} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
