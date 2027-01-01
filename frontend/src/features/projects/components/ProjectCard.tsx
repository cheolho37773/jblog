import Link from 'next/link';
import { useId } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Icon } from '@/components/ui/Icon';
import type { components } from '@/generated/api-types';
import { coverLoadingProps, type CoverLoading } from '@/lib/cover-loading';

type ProjectSummaryDto = components['schemas']['ProjectSummaryDto'];

type ProjectCardProps = {
  project: ProjectSummaryDto;
  headingLevel?: 2 | 3;
  coverLoading?: CoverLoading;
};

const BADGE_COUNT = 3;
const YEAR_LENGTH = 4;
const LABEL_SEPARATOR = ' · ';

// Light는 surface, Dark는 surface-2 (UI §6.3). 움직임 줄이기면 화살표 이동 없이 그림자만 남는다
const CARD_LINK =
  'group border-border bg-surface dark:bg-surface-2 flex h-full flex-col overflow-hidden rounded-lg border hover:[box-shadow:var(--shadow-md)]';
const ARROW_CLASS =
  'text-muted mt-0.5 shrink-0 motion-safe:transition-transform motion-safe:group-hover:[transform:translate(2px,-2px)]';

/** "역할 · 시작 연도". 없는 값은 빼고, 둘 다 없으면 null(줄 생략). 날짜 문자열의 연도를 그대로 잘라 시간대로 밀리지 않는다. */
function buildLabel(project: ProjectSummaryDto): string | null {
  const year = project.startedOn?.slice(0, YEAR_LENGTH);
  const parts = [project.role, year].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(LABEL_SEPARATOR) : null;
}

/** 프로젝트 카드 (UI §6.3). 카드 전체가 프로젝트 링크 하나이고, 기술 배지는 링크가 아니다. */
export function ProjectCard({
  project,
  headingLevel = 3,
  coverLoading = 'lazy',
}: ProjectCardProps) {
  const Heading = `h${headingLevel}` as const;
  // 링크 안에 라벨·요약·배지도 있어, 접근 가능한 이름을 제목으로 고정한다
  const titleId = useId();
  const label = buildLabel(project);
  return (
    <article className="h-full">
      <Link href={`/projects/${project.slug}`} aria-labelledby={titleId} className={CARD_LINK}>
        <div className="bg-bg-subtle aspect-[390/235] w-full overflow-hidden">
          {project.thumbnailUrl && (
            // /uploads 이미지는 최적화 대상이 아니라 일반 img를 쓴다 (프론트엔드 §5.3). 제목이 링크 이름이라 장식이다.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={project.thumbnailUrl}
              alt=""
              draggable={false}
              {...coverLoadingProps(coverLoading)}
              decoding="async"
              className="size-full object-cover"
            />
          )}
        </div>
        <div className="flex items-start justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            {label && (
              <p className="text-project-label font-display text-muted mb-1 uppercase">{label}</p>
            )}
            <Heading
              id={titleId}
              className="text-project-title font-display text-strong wrap-anywhere break-keep"
            >
              {project.title}
            </Heading>
            <p className="text-b5 text-body mt-1 truncate">{project.summary}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {project.techStacks.slice(0, BADGE_COUNT).map((tech) => (
                <Badge key={tech.slug} variant="soft" size="sm">
                  {tech.name}
                </Badge>
              ))}
            </div>
          </div>
          <Icon name="arrow-up-right" size={16} className={ARROW_CLASS} />
        </div>
      </Link>
    </article>
  );
}
