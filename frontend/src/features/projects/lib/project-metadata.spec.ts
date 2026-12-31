import { describe, expect, it } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-06b ① 선작성: 프로젝트 상세 메타데이터 (지시서 규약 3).
 * 계약: features/projects/lib/project-metadata.ts  buildProjectMetadata(project: InternalProjectDetailDto): Metadata
 *   제목 = 프로젝트명(루트 템플릿 `%s | jblog`가 붙는다), 설명 = summary, canonical = /projects/<slug>(상대 경로, metadataBase가 절대화),
 *   OG type article(modifiedTime = updatedAt, 이미지 = 썸네일), Twitter summary_large_image(이미지 = 썸네일).
 */

type Project = components['schemas']['InternalProjectDetailDto'];
type BuildMetadata = (project: Project) => {
  title?: unknown;
  description?: unknown;
  alternates?: { canonical?: unknown };
  openGraph?: Record<string, unknown>;
  twitter?: Record<string, unknown>;
};

async function load(): Promise<BuildMetadata> {
  const path = './project-metadata';
  const mod = (await import(/* @vite-ignore */ path)) as { buildProjectMetadata: BuildMetadata };
  return mod.buildProjectMetadata;
}

const project: Project = {
  slug: 'dummy-project',
  title: '더미 프로젝트',
  summary: '더미 한 줄 요약',
  role: null,
  startedOn: null,
  endedOn: null,
  isFeatured: false,
  thumbnailUrl: '/uploads/dummy-thumb.png',
  techStacks: [],
  githubUrl: null,
  demoUrl: null,
  contentMd: '본문',
  updatedAt: '2026-12-20T03:00:00.000Z',
};

describe('buildProjectMetadata', () => {
  it('제목은 프로젝트명, 설명은 summary다', async () => {
    const meta = (await load())(project);

    expect(meta.title).toBe('더미 프로젝트');
    expect(meta.description).toBe('더미 한 줄 요약');
  });

  it('canonical은 /projects/<slug> 상대 경로다', async () => {
    const meta = (await load())(project);

    expect(meta.alternates?.canonical).toBe('/projects/dummy-project');
  });

  it('OG는 article이고 제목·설명·주소·수정 시각·썸네일을 담는다(제목 템플릿 없음)', async () => {
    const { openGraph } = (await load())(project);

    expect(openGraph).toMatchObject({
      type: 'article',
      url: '/projects/dummy-project',
      title: '더미 프로젝트',
      description: '더미 한 줄 요약',
      modifiedTime: '2026-12-20T03:00:00.000Z',
    });
    expect(openGraph?.images).toEqual(['/uploads/dummy-thumb.png']);
  });

  it('Twitter 카드는 summary_large_image이고 썸네일을 쓴다', async () => {
    const { twitter } = (await load())(project);

    expect(twitter).toMatchObject({
      card: 'summary_large_image',
      title: '더미 프로젝트',
      description: '더미 한 줄 요약',
    });
    expect(twitter?.images).toEqual(['/uploads/dummy-thumb.png']);
  });

  it('프로젝트마다 자기 slug·썸네일·수정 시각을 쓴다', async () => {
    const meta = (await load())({
      ...project,
      slug: 'another',
      thumbnailUrl: '/uploads/another.png',
      updatedAt: '2027-01-02T00:00:00.000Z',
    });

    expect(meta.alternates?.canonical).toBe('/projects/another');
    expect(meta.openGraph?.modifiedTime).toBe('2027-01-02T00:00:00.000Z');
    expect(meta.openGraph?.images).toEqual(['/uploads/another.png']);
  });

  // FEAT-273 규약 6·7: 프로젝트 이미지는 지금 그대로(썸네일 하나), 기본 이미지는 섞이지 않고 site_name만 붙는다.
  it('og:site_name은 jblog이고 기본 이미지가 섞이지 않는다', async () => {
    const { openGraph, twitter } = (await load())(project);

    expect(openGraph?.siteName).toBe('jblog');
    expect(JSON.stringify([openGraph?.images, twitter?.images])).not.toContain('og-default');
    expect(openGraph?.title).toBe('더미 프로젝트');
  });
});
