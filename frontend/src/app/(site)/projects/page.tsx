import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Container } from '@/components/layout/Container';
import { PageInfo } from '@/components/layout/PageInfo';
import { Button } from '@/components/ui/Button';
import { ProjectGrid } from '@/features/projects/components/ProjectGrid';
import { TechFilterChips } from '@/features/projects/components/TechFilterChips';
import { loadProjects, loadTechStacks } from '@/features/projects/lib/project-list-api';
import {
  parseProjectQuery,
  projectsCanonicalPath,
} from '@/features/projects/lib/project-list-query';
import { visibleTechStacks } from '@/features/projects/lib/project-tech-filter';
import { buildShareMetadata } from '@/lib/metadata/share-metadata';

type ProjectsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const TITLE = 'Projects';

// 칩 영역의 위아래 여백(py-2 8px)이 간격 24·48에 포함되도록 그만큼 줄인 바깥 여백이다 (블로그 목록과 같다, UI §7.2).
const CHIPS_SPACING = 'mt-4 mb-10';
// 칩이 없으면 제목 아래 48
const NO_CHIPS_SPACING = 'mt-12';

const BREADCRUMB = [{ label: 'Home', href: '/' }, { label: TITLE }];

export async function generateMetadata({ searchParams }: ProjectsPageProps): Promise<Metadata> {
  const query = parseProjectQuery(await searchParams);
  const title = await listTitleOf(query.tech);
  const canonical = projectsCanonicalPath(query);
  return {
    title,
    alternates: { canonical },
    ...buildShareMetadata({ title, path: canonical }),
  };
}

// 등록되지 않은 기술은 제목만 기본값으로 둔다. 404는 페이지가 낸다.
async function listTitleOf(tech: string | undefined): Promise<string> {
  if (!tech) return TITLE;
  const found = (await loadTechStacks()).find((item) => item.slug === tech);
  return found ? `${found.name} · ${TITLE}` : TITLE;
}

function EmptyState() {
  return (
    <div
      data-testid="projects-empty"
      className="flex flex-col items-center gap-6 py-16 text-center"
    >
      <p className="text-h4 text-strong">아직 프로젝트가 없습니다</p>
      <Button asChild variant="outline">
        <Link href="/">Home</Link>
      </Button>
    </div>
  );
}

export default async function ProjectsPage({ searchParams }: ProjectsPageProps) {
  // 요청 시 렌더: 빌드(백엔드 없음)에서 조회하지 않게 한다 (프론트엔드 §4 "빌드와 데이터").
  await connection();
  const { tech } = parseProjectQuery(await searchParams);

  // 서로 기다리지 않게 함께 시작한다. 필터가 없으면 전체 목록이 곧 보일 목록이다(같은 인자라 cache가 한 번만 부른다).
  const [allProjects, techStacks, shownProjects] = await Promise.all([
    loadProjects(),
    loadTechStacks(),
    tech ? loadProjects(tech) : undefined,
  ]);

  // 없는 slug는 404다. 프로젝트가 0개인 등록 기술은 있는 slug라 통과한다.
  if (tech && !techStacks.some((item) => item.slug === tech)) notFound();

  const projects = shownProjects ?? allProjects;
  const chipTechStacks = visibleTechStacks({ techStacks, projects: allProjects, activeSlug: tech });
  const hasChips = allProjects.length > 0;

  return (
    <Container className="pt-6 pb-16">
      <PageInfo title={TITLE} breadcrumb={BREADCRUMB} />
      {hasChips && (
        <div className={CHIPS_SPACING}>
          <TechFilterChips techStacks={chipTechStacks} activeSlug={tech} />
        </div>
      )}
      <div className={hasChips ? undefined : NO_CHIPS_SPACING}>
        {projects.length === 0 ? <EmptyState /> : <ProjectGrid projects={projects} />}
      </div>
    </Container>
  );
}
