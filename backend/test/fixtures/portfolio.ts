// M4-02 프로필·기술스택·경력 테스트 공용 도구: 주소, 응답 형태, DB 직접 시드, 이벤트 기대값, 응답 단정.
// 행은 Prisma 로 직접 넣어(관리자 API 와 독립) 조회·삭제 규칙을 확인한다. 값은 모두 가짜다.
import type request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { expectErrorShape } from './error-body';

export const PROFILE_PATH = '/api/profile';
export const TECH_STACKS_PATH = '/api/tech-stacks';
export const EXPERIENCES_PATH = '/api/experiences';
export const ADMIN_PROFILE_PATH = '/api/admin/profile';
export const ADMIN_TECH_STACKS_PATH = '/api/admin/tech-stacks';
export const ADMIN_EXPERIENCES_PATH = '/api/admin/experiences';
export const techStackPath = (id: number | string): string => `${ADMIN_TECH_STACKS_PATH}/${id}`;
export const experiencePath = (id: number | string): string => `${ADMIN_EXPERIENCES_PATH}/${id}`;
export const TECH_STACK_ORDER_PATH = `${ADMIN_TECH_STACKS_PATH}/order`;
export const EXPERIENCE_ORDER_PATH = `${ADMIN_EXPERIENCES_PATH}/order`;

export const PROFILE_ROW_ID = 1;

export const TECH_STACK_CHANGED_EVENT = {
  tags: ['projects', 'tech-stacks'],
  reason: 'tech_stack_changed',
  status: 'PENDING',
};
export const EXPERIENCE_CHANGED_EVENT = {
  tags: ['experiences'],
  reason: 'experience_changed',
  status: 'PENDING',
};
export const PROFILE_CHANGED_EVENT = {
  tags: ['profile'],
  reason: 'profile_changed',
  status: 'PENDING',
};

// ---------- 응답 키(정렬) ----------

export const PROFILE_KEYS = [
  'avatarUrl',
  'bio',
  'email',
  'headline',
  'intro',
  'name',
  'resumeUrl',
  'socialLinks',
  'title',
];
export const ADMIN_PROFILE_KEYS = [...PROFILE_KEYS, 'updatedAt'].sort();
export const PUBLIC_TECH_STACK_KEYS = ['category', 'iconKey', 'name', 'slug'];
export const ADMIN_TECH_STACK_KEYS = [
  'category',
  'iconKey',
  'id',
  'name',
  'projectCount',
  'showOnHome',
  'slug',
  'sortOrder',
];
export const PUBLIC_EXPERIENCE_KEYS = [
  'company',
  'description',
  'endedOn',
  'id',
  'logoUrl',
  'role',
  'startedOn',
];
export const ADMIN_EXPERIENCE_KEYS = [...PUBLIC_EXPERIENCE_KEYS, 'sortOrder'].sort();

export type SocialLink = { type: string; url: string };
export interface ProfileBody {
  name: string;
  title: string;
  headline: string;
  intro: string;
  bio: string;
  email: string;
  avatarUrl: string | null;
  resumeUrl: string | null;
  socialLinks: SocialLink[];
}
export interface AdminProfileBody extends ProfileBody {
  updatedAt: string;
}
export interface AdminTechStackBody {
  id: number;
  name: string;
  slug: string;
  iconKey: string;
  category: string | null;
  showOnHome: boolean;
  sortOrder: number;
  projectCount: number;
}
export interface AdminExperienceBody {
  id: number;
  company: string;
  role: string;
  logoUrl: string | null;
  startedOn: string;
  endedOn: string | null;
  description: string;
  sortOrder: number;
}

/** 프로필 저장 본문(모든 필드 필수). overrides 로 일부만 바꾼다. */
export function profileBody(overrides: Partial<ProfileBody> = {}): ProfileBody {
  return {
    name: '홍길동',
    title: 'Backend Developer',
    headline: '**신뢰할 수 있는**\n서비스를 만듭니다',
    intro: '더미 소개 한 줄',
    bio: '더미 자기소개 본문',
    email: 'dev@example.com',
    avatarUrl: null,
    resumeUrl: null,
    socialLinks: [{ type: 'github', url: 'https://github.com/example' }],
    ...overrides,
  };
}

// ---------- DB 직접 시드 ----------

let seedCounter = 0;

export interface TechStackSeed {
  name?: string;
  slug?: string;
  iconKey?: string;
  category?: string | null;
  showOnHome?: boolean;
  sortOrder?: number;
}

export async function insertTechStack(prisma: PrismaClient, seed: TechStackSeed = {}) {
  seedCounter += 1;
  return prisma.techStack.create({
    data: {
      name: seed.name ?? `Stack ${seedCounter}`,
      slug: seed.slug ?? `stack-${seedCounter}`,
      iconKey: seed.iconKey ?? `icon${seedCounter}`,
      category: seed.category ?? null,
      showOnHome: seed.showOnHome ?? true,
      sortOrder: seed.sortOrder ?? 0,
    },
  });
}

export interface ExperienceSeed {
  company?: string;
  role?: string;
  logoUrl?: string | null;
  startedOn?: string;
  endedOn?: string | null;
  description?: string;
  sortOrder?: number;
}

/** 날짜 문자열(YYYY-MM-DD)은 UTC 자정으로 넣는다. */
export const dateOf = (value: string): Date => new Date(`${value}T00:00:00.000Z`);

export async function insertExperience(prisma: PrismaClient, seed: ExperienceSeed = {}) {
  seedCounter += 1;
  return prisma.experience.create({
    data: {
      company: seed.company ?? `Company ${seedCounter}`,
      role: seed.role ?? 'Engineer',
      logoUrl: seed.logoUrl ?? null,
      startedOn: dateOf(seed.startedOn ?? '2024-01-01'),
      endedOn: seed.endedOn === undefined || seed.endedOn === null ? null : dateOf(seed.endedOn),
      description: seed.description ?? '더미 업무 설명',
      sortOrder: seed.sortOrder ?? 0,
    },
  });
}

export async function insertProfile(prisma: PrismaClient, overrides: Partial<ProfileBody> = {}) {
  const body = profileBody(overrides);
  return prisma.profile.create({
    data: { id: PROFILE_ROW_ID, ...body, socialLinks: body.socialLinks },
  });
}

/** 프로젝트 한 개와 기술스택 연결(배열 순서가 연결 sort_order). */
export async function insertProjectWith(
  prisma: PrismaClient,
  techStackIds: number[],
  options: { slug?: string; isPublished?: boolean } = {},
) {
  seedCounter += 1;
  const slug = options.slug ?? `project-${seedCounter}`;
  const project = await prisma.project.create({
    data: {
      slug,
      title: `더미 프로젝트 ${seedCounter}`,
      summary: '더미 요약',
      isPublished: options.isPublished ?? false,
      thumbnailUrl: options.isPublished ? '/uploads/seed/thumb.png' : null,
    },
  });
  await prisma.projectTechStack.createMany({
    data: techStackIds.map((techStackId, index) => ({
      projectId: project.id,
      techStackId,
      sortOrder: index,
    })),
  });
  return project;
}

// ---------- DB 조회 ----------

export async function storedTechStacks(prisma: PrismaClient) {
  return prisma.techStack.findMany({ orderBy: { id: 'asc' } });
}
export async function storedExperiences(prisma: PrismaClient) {
  return prisma.experience.findMany({ orderBy: { id: 'asc' } });
}
export const experienceDates = (row: { startedOn: Date; endedOn: Date | null }) => ({
  startedOn: row.startedOn.toISOString().slice(0, 10),
  endedOn: row.endedOn === null ? null : row.endedOn.toISOString().slice(0, 10),
});

/** 같은 sortOrder 가 둘 이상이면 그 값들(비어 있어야 한다). */
export async function duplicateSortOrders(
  prisma: PrismaClient,
  table: 'tech_stacks' | 'experiences',
): Promise<number[]> {
  const rows = await prisma.$queryRawUnsafe<{ sort_order: number }[]>(
    `SELECT sort_order FROM "${table}" GROUP BY sort_order HAVING count(*) > 1`,
  );
  return rows.map((row) => row.sort_order);
}

export async function sortOrdersOf(
  prisma: PrismaClient,
  table: 'tech_stacks' | 'experiences',
): Promise<number[]> {
  const rows = await prisma.$queryRawUnsafe<{ sort_order: number }[]>(
    `SELECT sort_order FROM "${table}" ORDER BY sort_order, id`,
  );
  return rows.map((row) => row.sort_order);
}

// ---------- 응답 단정 ----------

export interface ExpectedApiError {
  status: number;
  code: string;
  path: string;
  extraKeys?: string[];
}

export function expectApiError(response: request.Response, expected: ExpectedApiError): void {
  expect(response.status).toBe(expected.status);
  expectErrorShape(response.body, {
    statusCode: expected.status,
    code: expected.code,
    path: expected.path,
    extraKeys: expected.extraKeys,
  });
}

/**
 * 서버 시간대(TZ)를 잠시 바꿔 run 을 실행하고 되돌린다. DATE 열이 시간대에 따라 하루 밀리는지 보려는 장치다.
 * 설정 모듈 밖 process.env 금지 규칙의 예외: 테스트가 프로세스 시간대만 바꾸고 값을 읽지 않는다.
 */
export async function withServerTimeZone<T>(zone: string, run: () => Promise<T>): Promise<T> {
  /* eslint-disable no-restricted-properties -- 테스트 전용: 프로세스 시간대(TZ)만 바꾸고 원래대로 돌린다 */
  const original = process.env.TZ;
  process.env.TZ = zone;
  try {
    return await run();
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
  /* eslint-enable no-restricted-properties */
}

export interface Outcome {
  status: number;
  code?: string;
}
export const outcomeOf = (response: request.Response): Outcome => ({
  status: response.status,
  code: (response.body as { code?: string } | undefined)?.code,
});
