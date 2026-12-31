// 개발·디자인 검수용 기본 데이터 (백엔드 §3.3). `pnpm --filter @jblog/backend db:seed`(= prisma db seed)로 실행한다.
//
// 여러 번 실행해도 같은 상태가 된다: 이미 있는 행은 건너뛰고 바꾸지 않는다(관리자 화면에서 고친 내용 보존).
// 관리자 계정(User)은 넣지 않는다: 허용된 GitHub 계정의 최초 로그인 때 만들어진다.
import { readProcessEnv } from '../src/config/env.source';
import { isDatabaseUrl } from '../src/config/env.validation';
import { PostStatus, PrismaClient, TechStackScope } from '../src/generated/prisma/client';
import { createPrismaAdapter } from '../src/prisma/prisma-adapter';
import {
  PROFILE_SINGLETON_ID,
  SAMPLE_POSTS,
  SAMPLE_PROFILE,
  SAMPLE_PROJECTS,
  type SamplePost,
  type SampleProject,
  SEED_CATEGORIES,
  SEED_EXPERIENCES,
  SEED_TECH_STACKS,
  SEED_TAGS,
  sampleContentMarkdown,
  sampleExcerpt,
  sampleProjectMarkdown,
} from './seed-content';

async function seedProfile(prisma: PrismaClient): Promise<void> {
  await prisma.profile.upsert({
    where: { id: PROFILE_SINGLETON_ID },
    create: { id: PROFILE_SINGLETON_ID, ...SAMPLE_PROFILE },
    update: {},
  });
}

// 카테고리 이름 → id. 글을 넣을 때 쓴다.
async function seedCategories(prisma: PrismaClient): Promise<Map<string, number>> {
  const categoryIds = new Map<string, number>();
  for (const [sortOrder, category] of SEED_CATEGORIES.entries()) {
    const saved = await prisma.category.upsert({
      where: { name: category.name },
      create: { ...category, sortOrder },
      update: {},
      select: { id: true },
    });
    categoryIds.set(category.name, saved.id);
  }
  return categoryIds;
}

// 태그 slug → id. 글에 태그를 연결할 때 쓴다.
async function seedTags(prisma: PrismaClient): Promise<Map<string, number>> {
  const tagIds = new Map<string, number>();
  for (const tag of SEED_TAGS) {
    const saved = await prisma.tag.upsert({
      where: { slug: tag.slug },
      create: tag,
      update: {},
      select: { id: true },
    });
    tagIds.set(tag.slug, saved.id);
  }
  return tagIds;
}

// 두 목록(About용·프로젝트용)을 같은 기술로 채운다. 이름·slug가 같은 목록 안에 이미 있는 기술스택은 건너뛰고
// (관리자가 고친 값 보존) 빠진 것만 채운다. 프로젝트용은 Home 로고 줄에 나오지 않으므로 showOnHome이 항상 false다.
async function seedTechStacks(prisma: PrismaClient): Promise<void> {
  const aboutStacks = SEED_TECH_STACKS.map((stack, sortOrder) => ({
    ...stack,
    scope: TechStackScope.ABOUT,
    sortOrder,
  }));
  const projectStacks = aboutStacks.map((stack) => ({
    ...stack,
    scope: TechStackScope.PROJECT,
    showOnHome: false,
  }));
  await prisma.techStack.createMany({
    data: [...aboutStacks, ...projectStacks],
    skipDuplicates: true,
  });
}

// 경력은 유일 키가 없어 표가 비었을 때만 넣는다(다시 실행해도 중복되지 않고, 관리자가 지운 샘플도 되살리지 않는다).
async function seedExperiences(prisma: PrismaClient): Promise<void> {
  if ((await prisma.experience.count()) > 0) return;
  await prisma.experience.createMany({
    data: SEED_EXPERIENCES.map((experience, sortOrder) => ({ ...experience, sortOrder })),
  });
}

// slug가 이미 있으면 건너뛴다(관리자가 고친 값·연결 보존).
async function seedProject(
  prisma: PrismaClient,
  project: SampleProject,
  { sortOrder, techStackIds }: { sortOrder: number; techStackIds: Map<string, number> },
): Promise<void> {
  const { techStackSlugs, ...fields } = project;
  const existing = await prisma.project.findUnique({ where: { slug: project.slug } });
  if (existing) return;

  // 관리자가 slug를 바꿔 찾을 수 없는 기술스택은 그 연결만 빼고 만든다.
  const linkedIds = techStackSlugs
    .map((slug) => techStackIds.get(slug))
    .filter((id) => id !== undefined);
  await prisma.project.create({
    data: {
      ...fields,
      contentMd: sampleProjectMarkdown(project),
      sortOrder,
      techStacks: {
        create: linkedIds.map((techStackId, linkOrder) => ({ techStackId, sortOrder: linkOrder })),
      },
    },
  });
}

async function seedProjects(prisma: PrismaClient): Promise<void> {
  // 샘플 프로젝트는 프로젝트용(PROJECT) 기술에만 연결한다.
  const stacks = await prisma.techStack.findMany({
    where: { scope: TechStackScope.PROJECT },
    select: { id: true, slug: true },
  });
  const techStackIds = new Map(stacks.map((stack) => [stack.slug, stack.id]));
  for (const [sortOrder, project] of SAMPLE_PROJECTS.entries()) {
    await seedProject(prisma, project, { sortOrder, techStackIds });
  }
}

interface SeedLookups {
  categoryIds: Map<string, number>;
  tagIds: Map<string, number>;
}

// slug는 한 번 쓰면 영구 예약이다(개요 D20). 이미 예약된 slug면 글이 지워졌거나 slug가 바뀐 경우이므로
// 같은 slug로 새 글을 만들지 않고 건너뛴다. 글과 현재 PostSlug는 중첩 생성으로 함께 커밋된다.
async function seedPost(
  prisma: PrismaClient,
  post: SamplePost,
  { categoryIds, tagIds }: SeedLookups,
): Promise<void> {
  const reserved = await prisma.postSlug.findUnique({ where: { slug: post.slug } });
  if (reserved) return;

  await prisma.post.create({
    data: {
      slug: post.slug,
      title: post.title,
      excerpt: sampleExcerpt(post),
      contentMd: sampleContentMarkdown(post),
      // 예약 글은 별도 상태 없이 PUBLISHED + 미래 publishedAt이다 (백엔드 §5.1).
      status: post.publishedAt ? PostStatus.PUBLISHED : PostStatus.DRAFT,
      publishedAt: post.publishedAt,
      coverImageUrl: post.coverImageUrl,
      isFeatured: post.isFeatured,
      readingMinutes: post.readingMinutes,
      categoryId: categoryIds.get(post.categoryName) ?? null,
      slugs: {
        create: [
          { slug: post.slug, isCurrent: true },
          ...post.previousSlugs.map((slug) => ({ slug, isCurrent: false })),
        ],
      },
      tags: { create: post.tagSlugs.map((slug) => ({ tagId: requireId(tagIds, slug) })) },
    },
  });
}

function requireId(ids: Map<string, number>, key: string): number {
  const id = ids.get(key);
  if (id === undefined) throw new Error(`seed 정의 오류: 알 수 없는 키 ${key}`);
  return id;
}

export async function seedDatabase(prisma: PrismaClient): Promise<void> {
  await seedProfile(prisma);
  await seedTechStacks(prisma);
  await seedExperiences(prisma);
  await seedProjects(prisma);
  const lookups = { categoryIds: await seedCategories(prisma), tagIds: await seedTags(prisma) };
  for (const post of SAMPLE_POSTS) {
    await seedPost(prisma, post, lookups);
  }
}

// CLI 진입점. 접속 URL은 앱과 같은 설정 모듈(backend/.env + 셸 값)에서 읽고, 오류 메시지에는 값을 넣지 않는다.
async function main(): Promise<void> {
  const databaseUrl = readProcessEnv().DATABASE_URL;
  if (!isDatabaseUrl(databaseUrl)) {
    throw new Error('DATABASE_URL이 없거나 형식이 올바르지 않습니다 (backend/.env.example 참고)');
  }
  const prisma = new PrismaClient({ adapter: createPrismaAdapter(databaseUrl) });
  try {
    await seedDatabase(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

// 통합 테스트는 seedDatabase만 import해 쓰므로, 직접 실행했을 때만 main을 돈다.
if (require.main === module) {
  main().catch((error: unknown) => {
    console.error('seed 실패', error);
    process.exitCode = 1;
  });
}
