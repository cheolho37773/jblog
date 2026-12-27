import type { Metadata } from 'next';
import { buildShareMetadata } from '@/lib/metadata/share-metadata';
import type { ProjectDetail } from './project-detail';

/**
 * 프로젝트 상세 메타데이터 (프론트엔드 §6.4·§9). 주소는 상대 경로로 두고 루트 metadataBase가 절대 주소로 바꾼다.
 * 공개 프로젝트는 항상 썸네일이 있어 이미지가 없는 경우를 따로 두지 않는다.
 */
export function buildProjectMetadata(project: ProjectDetail): Metadata {
  const { title, summary: description, thumbnailUrl } = project;
  const canonical = `/projects/${project.slug}`;
  const images = [thumbnailUrl];
  const share = buildShareMetadata({ description, path: canonical });

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      ...share.openGraph,
      type: 'article',
      title,
      modifiedTime: project.updatedAt,
      images,
    },
    twitter: { ...share.twitter, title, images },
  };
}
