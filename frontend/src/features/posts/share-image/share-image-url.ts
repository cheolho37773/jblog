import { createHash } from 'node:crypto';
import type { components } from '@/generated/api-types';

type PostShareSource = Pick<components['schemas']['InternalPostDto'], 'slug' | 'title'> & {
  category: { name: string } | null;
};

/** 그림 모양을 바꾸면 올린다. 메신저가 이미지를 주소로 캐시해서, 주소가 그대로면 옛 그림이 계속 나온다. */
const DESIGN_VERSION = 1;
const VERSION_LENGTH = 10;

export const shareImagePathOf = (slug: string) => `/blog/${slug}/share-image.png`;

/** 글별 공유 이미지 주소. 그림에 들어가는 값(제목·카테고리)이 바뀔 때만 달라진다. */
export function postShareImagePath({ slug, title, category }: PostShareSource): string {
  const version = createHash('sha256')
    .update(JSON.stringify([DESIGN_VERSION, title, category?.name ?? null]))
    .digest('hex')
    .slice(0, VERSION_LENGTH);
  return `${shareImagePathOf(slug)}?v=${version}`;
}
