import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Container } from '@/components/layout/Container';
import { DesktopTableOfContents } from '@/features/posts/components/DesktopTableOfContents';
import { siteOrigin } from '@/features/posts/lib/post-url';
import { ProjectInfoPanel } from '@/features/projects/components/ProjectInfoPanel';
import { loadProjectDetail } from '@/features/projects/lib/project-detail-api';
import { buildProjectMetadata } from '@/features/projects/lib/project-metadata';
import { cn } from '@/lib/cn';
import { env } from '@/lib/env';
import { extractHeadings, renderMarkdown } from '@/lib/markdown';
import { Prose } from '@/lib/markdown/Prose';

type ProjectPageProps = {
  params: Promise<{ slug: string }>;
};

// 본문 열: 폭 800 가운데, 좁으면 Container의 좌우 gutter를 뺀 화면 폭 (UI §4.2·§7.3). 글 상세와 같다.
const COLUMN = 'mx-auto w-full max-w-200';
// ≥1280: [빈 칸 | 본문 800 | 목차] 3칸으로 두어 본문은 화면 가운데에 그대로 있고 목차는 오른쪽 칸에 붙는다.
const BODY_ROW = 'desktop:grid desktop:grid-cols-[1fr_minmax(0,800px)_1fr]';
// 목차는 sticky Navbar(높이 100 + 테두리 1) 아래 32에 붙는다. 헤딩 scroll-margin-top(prose-jblog.css)과 같은 값이다.
const TOC_PLACEMENT =
  'desktop:col-start-3 desktop:row-start-1 sticky top-[133px] self-start justify-self-end';

export async function generateMetadata({ params }: ProjectPageProps): Promise<Metadata> {
  const { slug } = await params;
  return buildProjectMetadata(await loadProjectDetail(slug));
}

function ProjectCover({ src }: { src: string }) {
  // 첫 화면의 큰 이미지라 lazy로 두지 않고 먼저 받는다. /uploads 이미지는 최적화 대상이 아니라 일반 img다 (프론트엔드 §5.3).
  // 제목이 바로 위에 있어 장식 이미지로 둔다.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      data-testid="project-cover"
      src={src}
      alt=""
      draggable={false}
      fetchPriority="high"
      className={cn(COLUMN, 'aspect-[800/462] rounded-lg object-cover')}
    />
  );
}

/**
 * 프로젝트 상세 (UI §7.4, 프론트엔드 §6.4). 내부 API 한 번으로 받은 원문을 서버에서 렌더한다.
 * 원문(contentMd)은 이 서버 컴포넌트 안에서만 쓰고 클라이언트 컴포넌트에는 헤딩 목록만 넘긴다.
 */
export default async function ProjectPage({ params }: ProjectPageProps) {
  // 요청 시 렌더: 빌드(백엔드 없음)에서 조회하지 않게 한다 (프론트엔드 §4 "빌드와 데이터").
  await connection();
  const { slug } = await params;
  const project = await loadProjectDetail(slug);
  const { contentMd } = project;
  const content = contentMd
    ? await renderMarkdown(contentMd, { siteOrigin: siteOrigin(env.public.NEXT_PUBLIC_SITE_URL) })
    : null;

  return (
    <Container className="pt-8 pb-16">
      <article className="flex flex-col gap-8">
        <h1 className={cn(COLUMN, 'text-h1 text-strong wrap-anywhere break-keep')}>
          {project.title}
        </h1>
        <ProjectInfoPanel project={project} className={COLUMN} />
        <ProjectCover src={project.thumbnailUrl} />
        {content && contentMd && (
          <div className={BODY_ROW}>
            <Prose
              data-testid="project-body"
              className={cn(COLUMN, 'desktop:col-start-2 desktop:row-start-1')}
            >
              {content}
            </Prose>
            <DesktopTableOfContents
              headings={extractHeadings(contentMd)}
              className={TOC_PLACEMENT}
            />
          </div>
        )}
      </article>
    </Container>
  );
}
