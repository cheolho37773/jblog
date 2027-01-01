import { loadPostOutcome } from '@/features/posts/lib/post-detail-api';
import { renderPostShareImage } from '@/features/posts/share-image/render-post-share-image';
import { shareImagePathOf } from '@/features/posts/share-image/share-image-url';
import { DEFAULT_SHARE_IMAGE } from '@/lib/metadata/share-metadata';

const NOT_FOUND_STATUS = 404;
const TEMPORARY_REDIRECT = 307;
const PERMANENT_REDIRECT = 308;

// 요청 주소는 프록시 뒤의 내부 주소라, 절대 주소를 만들지 않고 상대 경로로 보낸다.
const redirectTo = (location: string, status: number) =>
  new Response(null, { status, headers: { Location: location } });

/**
 * 커버 없는 글의 공유 이미지 (프론트 §9). 파일 규칙(opengraph-image.tsx)을 쓰면 커버가 있는 글까지 덮으므로
 * 일반 경로로 두고 buildPostMetadata가 커버 없는 글에만 이 주소를 넣는다.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const outcome = await loadPostOutcome(slug);
  if (outcome.kind === 'redirect') {
    return redirectTo(shareImagePathOf(outcome.redirectTo), PERMANENT_REDIRECT);
  }
  if (outcome.kind === 'not-found' || outcome.detail.post.coverImageUrl) {
    return new Response(null, { status: NOT_FOUND_STATUS });
  }

  const { title, category } = outcome.detail.post;
  const image = await renderPostShareImage({ title, categoryName: category?.name ?? null });
  return image ?? redirectTo(DEFAULT_SHARE_IMAGE.url, TEMPORARY_REDIRECT);
}
