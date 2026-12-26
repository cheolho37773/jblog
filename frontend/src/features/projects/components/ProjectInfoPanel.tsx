import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { formatPeriod } from '@/lib/format-period';
import type { ProjectDetail } from '../lib/project-detail';

type ProjectInfoPanelProps = {
  project: Pick<
    ProjectDetail,
    'startedOn' | 'endedOn' | 'role' | 'techStacks' | 'githubUrl' | 'demoUrl'
  >;
  className?: string;
};

// 정보 패널 (UI §7.4): 테두리 1, radius 12, padding 24(mobile 16)
const PANEL = 'border-border rounded-lg border p-4 tablet:p-6';
// 항목 이름 폭 80 + 열 간격 16, 줄 간격 16. 이름(14/20)과 값(16/24, 배지 28)의 높이가 달라
// 위쪽 정렬이면 이름이 떠 보이므로 첫 줄의 글자 기준선을 맞춘다.
const ROW = 'grid grid-cols-[80px_minmax(0,1fr)] items-baseline gap-x-4';

function InfoRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className={ROW}>
      <dt className="text-b5 text-muted">{term}</dt>
      <dd className="text-b4 text-body wrap-anywhere">{children}</dd>
    </div>
  );
}

function ExternalButton({
  href,
  variant,
  label,
}: {
  href: string;
  variant: 'pillSolid' | 'pillOutline';
  label: string;
}) {
  return (
    <Button variant={variant} asChild>
      <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label} (새 탭)`}>
        {label}
      </a>
    </Button>
  );
}

function InfoRows({ project }: Pick<ProjectInfoPanelProps, 'project'>) {
  const period = formatPeriod(project.startedOn, project.endedOn);
  return (
    <dl className="flex flex-col gap-4">
      {period && <InfoRow term="기간">{period}</InfoRow>}
      {project.role && <InfoRow term="역할">{project.role}</InfoRow>}
      {project.techStacks.length > 0 && (
        <InfoRow term="기술 스택">
          <div className="flex flex-wrap gap-2">
            {project.techStacks.map((tech) => (
              <Badge key={tech.slug} variant="soft" size="md">
                {tech.name}
              </Badge>
            ))}
          </div>
        </InfoRow>
      )}
    </dl>
  );
}

function InfoButtons({
  project,
  className,
}: Pick<ProjectInfoPanelProps, 'project'> & { className?: string }) {
  return (
    <div className={cn('flex flex-wrap gap-3', className)}>
      {project.githubUrl && (
        <ExternalButton href={project.githubUrl} variant="pillSolid" label="GitHub" />
      )}
      {project.demoUrl && (
        <ExternalButton href={project.demoUrl} variant="pillOutline" label="Demo" />
      )}
    </div>
  );
}

/**
 * 프로젝트 상세의 정보 패널 (UI §7.4). 값이 없는 줄·버튼은 생략하고, 보일 것이 없으면 패널 자체를 그리지 않는다.
 */
export function ProjectInfoPanel({ project, className }: ProjectInfoPanelProps) {
  const hasRows = Boolean(
    formatPeriod(project.startedOn, project.endedOn) ||
    project.role ||
    project.techStacks.length > 0,
  );
  const hasButtons = Boolean(project.githubUrl || project.demoUrl);
  if (!hasRows && !hasButtons) return null;

  return (
    <div data-testid="project-info" className={cn(PANEL, className)}>
      {hasRows && <InfoRows project={project} />}
      {hasButtons && <InfoButtons project={project} className={hasRows ? 'mt-6' : undefined} />}
    </div>
  );
}
