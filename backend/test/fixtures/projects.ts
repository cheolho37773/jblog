// M4-03 프로젝트 테스트 공용 도구: 주소, 응답 키·형태, DB 직접 시드, 상태 조회, 이벤트 기대값.
// 행은 Prisma 로 직접 넣어(관리자 API 와 독립) 규칙을 확인한다. 값은 모두 가짜다.
import type { PrismaClient } from '../../src/generated/prisma/client';
import { type EventRow, eventsOf, sortedTags } from './admin-posts-app';
import { dateOf } from './portfolio';

export const PROJECTS_PATH = '/api/projects';
export const publicProjectPath = (slug: string): string => `${PROJECTS_PATH}/${slug}`;
export const internalProjectPath = (slug: string): string => `/internal/projects/${slug}`;
export const ADMIN_PROJECTS_PATH = '/api/admin/projects';
export const adminProjectPath = (id: number | string): string => `${ADMIN_PROJECTS_PATH}/${id}`;
export const PROJECT_ORDER_PATH = `${ADMIN_PROJECTS_PATH}/order`;

export const EXTERNAL_THUMBNAIL = 'https://example.com/thumb.png';
export const SLUG_MAX_LENGTH = 100;

// ---------- 응답 키(정렬) ----------

export const PROJECT_SUMMARY_KEYS = [
  'endedOn',
  'isFeatured',
  'role',
  'slug',
  'startedOn',
  'summary',
  'techStacks',
  'thumbnailUrl',
  'title',
];
export const PROJECT_DETAIL_KEYS = [
  ...PROJECT_SUMMARY_KEYS,
  'demoUrl',
  'githubUrl',
  'updatedAt',
].sort();
export const INTERNAL_PROJECT_KEYS = [...PROJECT_DETAIL_KEYS, 'contentMd'].sort();
export const PROJECT_TECH_KEYS = ['iconKey', 'name', 'slug'];
export const ADMIN_PROJECT_ITEM_KEYS = [
  'id',
  'isFeatured',
  'isPublished',
  'slug',
  'sortOrder',
  'summary',
  'thumbnailUrl',
  'title',
  'updatedAt',
];
export const ADMIN_PROJECT_KEYS = [
  ...ADMIN_PROJECT_ITEM_KEYS,
  'contentMd',
  'demoUrl',
  'endedOn',
  'githubUrl',
  'role',
  'startedOn',
  'techStacks',
].sort();
export const ADMIN_PROJECT_TECH_KEYS = ['iconKey', 'id', 'name', 'slug'];

export interface ProjectTechBody {
  name: string;
  slug: string;
  iconKey: string;
}
export interface AdminProjectItemBody {
  id: number;
  slug: string;
  title: string;
  summary: string;
  thumbnailUrl: string | null;
  isPublished: boolean;
  isFeatured: boolean;
  sortOrder: number;
  updatedAt: string;
}
export interface AdminProjectBody extends AdminProjectItemBody {
  contentMd: string | null;
  role: string | null;
  startedOn: string | null;
  endedOn: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
  techStacks: (ProjectTechBody & { id: number })[];
}

// ---------- DB 직접 시드 ----------

// 방금 넣은 행과 구분되도록 과거 시각으로 둔다. updatedAt 이 바뀌었는지 비교하기 쉽다.
export const SEEDED_UPDATED_AT = new Date('2026-01-01T00:00:00.000Z');

let seedCounter = 0;

export interface ProjectSeed {
  slug?: string;
  title?: string;
  summary?: string;
  contentMd?: string | null;
  thumbnailUrl?: string | null;
  role?: string | null;
  startedOn?: string | null;
  endedOn?: string | null;
  githubUrl?: string | null;
  demoUrl?: string | null;
  isFeatured?: boolean;
  isPublished?: boolean;
  sortOrder?: number;
  /** 배열 순서가 연결 sort_order(0부터)다. */
  techStackIds?: number[];
}

const nullableDate = (value: string | null | undefined): Date | null =>
  value === undefined || value === null ? null : dateOf(value);

/** 공개로 넣으면서 썸네일을 적지 않으면 더미 썸네일을 채운다(공개 = 썸네일 필수). */
export async function insertProject(prisma: PrismaClient, seed: ProjectSeed = {}) {
  seedCounter += 1;
  const { techStackIds = [], startedOn, endedOn, ...fields } = seed;
  return prisma.project.create({
    data: {
      slug: `seed-project-${seedCounter}`,
      title: `더미 프로젝트 ${seedCounter}`,
      summary: '더미 요약',
      thumbnailUrl: seed.isPublished ? EXTERNAL_THUMBNAIL : null,
      updatedAt: SEEDED_UPDATED_AT,
      ...fields,
      startedOn: nullableDate(startedOn),
      endedOn: nullableDate(endedOn),
      techStacks: {
        create: techStackIds.map((techStackId, sortOrder) => ({ techStackId, sortOrder })),
      },
    },
  });
}

// ---------- DB 조회 ----------

export async function storedProject(prisma: PrismaClient, id: number) {
  return prisma.project.findUniqueOrThrow({ where: { id } });
}

/** 한 프로젝트의 기술 연결을 [techStackId, sortOrder] 로, 고른 순서대로. */
export async function storedLinks(
  prisma: PrismaClient,
  projectId: number,
): Promise<[number, number][]> {
  const rows = await prisma.projectTechStack.findMany({
    where: { projectId },
    orderBy: [{ sortOrder: 'asc' }, { techStackId: 'asc' }],
  });
  return rows.map((row) => [row.techStackId, row.sortOrder]);
}

/** 거부된 요청이 아무것도 바꾸지 않았는지 비교할 상태(규약 A13: 행·연결·사용처·이벤트). */
export async function projectState(prisma: PrismaClient) {
  return {
    projects: await prisma.project.findMany({ orderBy: { id: 'asc' } }),
    links: await prisma.projectTechStack.findMany({
      orderBy: [{ projectId: 'asc' }, { techStackId: 'asc' }],
    }),
    usages: await prisma.mediaUsage.findMany({
      orderBy: [{ mediaId: 'asc' }, { ownerType: 'asc' }, { ownerId: 'asc' }],
    }),
    events: await eventsOf(prisma),
  };
}

/** 프로젝트 sortOrder 를 정렬해 준다(중복 확인용). */
export async function projectSortOrders(prisma: PrismaClient): Promise<number[]> {
  const rows = await prisma.project.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
  return rows.map((row) => row.sortOrder);
}

// ---------- 이벤트 기대값 (규약 3절) ----------

const PROJECT_CHANGED_REASON = 'project_changed';

/** 태그 projects 와 주어진 slug 들의 project:<slug> 를 담은 이벤트 1건. slug 가 없으면 순서 변경 이벤트다. */
export const projectEvent = (...slugs: string[]): EventRow => ({
  tags: sortedTags('projects', ...slugs.map((slug) => `project:${slug}`)),
  reason: PROJECT_CHANGED_REASON,
  status: 'PENDING',
});
