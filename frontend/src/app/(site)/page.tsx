import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { Container } from '@/components/layout/Container';
import { Button } from '@/components/ui/Button';
import { HomePortfolio } from './_home/HomePortfolio';
import { loadHomePortfolio } from './_home/load-home-portfolio';
import { FeaturedHeroCard } from '@/features/posts/components/FeaturedHeroCard';
import { PostCardGrid } from '@/features/posts/components/PostCardGrid';
import { POST_GRID_CLASS } from '@/features/posts/components/post-grid-class';
import { env } from '@/lib/env';
import { loadHomePosts } from '@/features/posts/lib/home-api';
import { cn } from '@/lib/cn';
import { topListCoverLoading } from '@/lib/cover-loading';
import { buildShareMetadata } from '@/lib/metadata/share-metadata';

export const metadata: Metadata = {
  alternates: { canonical: new URL('/', env.public.NEXT_PUBLIC_SITE_URL) },
  ...buildShareMetadata({ path: '/' }),
};

export default async function HomePage() {
  // 요청 시 렌더: 빌드(백엔드 없음)에서 조회하지 않게 한다 (프론트엔드 §4 "빌드와 데이터").
  await connection();
  // 포트폴리오 조회와 글 조회는 서로 기다리지 않는다
  const [{ featured, latest }, portfolio] = await Promise.all([
    loadHomePosts(),
    loadHomePortfolio(),
  ]);
  const hasHero = portfolio.profile !== null;
  const hasPortfolio = hasHero || portfolio.techStacks.length > 0 || portfolio.projects.length > 0;
  const isLatestFirst = !hasPortfolio && !featured;

  return (
    // Hero가 있으면 Navbar 아래 96px, 없으면 지금처럼 24px (UI §6.1)
    <Container className={cn('pb-25', hasHero ? 'pt-24' : 'pt-6')}>
      {/* h1은 언제나 하나다. Hero가 있으면 헤드라인이 h1이라 숨긴 h1을 두지 않는다.
          sr-only의 margin -1px을 지워 Navbar 아래 24 간격 측정이 어긋나지 않게 한다 */}
      {!hasHero && <h1 className="sr-only m-0!">jblog</h1>}
      <HomePortfolio {...portfolio} />
      {featured && (
        <div className="mb-20">
          <FeaturedHeroCard post={featured} headingLevel={2} isFirstView={!hasPortfolio} />
        </div>
      )}
      <section>
        <h2 className="text-h3-bold text-strong mb-8">Latest Post</h2>
        {latest.length === 0 ? (
          <p className="text-h4 text-strong py-16 text-center">아직 글이 없습니다</p>
        ) : (
          <>
            <ul aria-label="최신 글" className={POST_GRID_CLASS}>
              {latest.map((post, index) => (
                <li key={post.slug}>
                  <PostCardGrid
                    post={post}
                    headingLevel={3}
                    coverLoading={isLatestFirst ? topListCoverLoading(index) : 'lazy'}
                  />
                </li>
              ))}
            </ul>
            <div className="mt-8 flex justify-center">
              <Button asChild variant="outline">
                <Link href="/blog">View All Post</Link>
              </Button>
            </div>
          </>
        )}
      </section>
    </Container>
  );
}
