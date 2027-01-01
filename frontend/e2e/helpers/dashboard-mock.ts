import type { Page, Route } from '@playwright/test';
import type { components } from '../../src/generated/api-types';

// M5-04: 대시보드가 부르는 두 API(글 목록·캐시 갱신 이벤트)를 이 페이지에서만 흉내 낸다.
// 픽스처 서버의 글 목록은 여러 시험이 같이 쓰고, "3일 뒤" 같은 글자는 시험을 돌린 날짜에 따라 달라지므로 시계도 고정한다.

type Summary = components['schemas']['AdminPostSummaryDto'];
type PostStatus = 'all' | 'published' | 'draft' | 'scheduled' | 'editing';

/** 2027-01-01 12:00 (한국) */
export const DASHBOARD_NOW = new Date('2027-01-01T03:00:00.000Z');

export interface DashboardData {
  counts: Record<PostStatus, number>;
  drafts: Summary[];
  editing: Summary[];
  scheduled: Summary[];
  pending: number;
  failed: number;
  lastDoneAt: string | null;
  /** 이 상태의 글 목록 조회를 실패시킨다. */
  failing?: PostStatus[];
}

const BACKEND = { name: '백엔드', slug: 'backend' };
const DEVOPS = { name: 'DevOps', slug: 'devops' };

const summary = (id: number, title: string, rest: Partial<Summary>): Summary => ({
  id,
  slug: `dashboard-${id}`,
  title,
  state: 'DRAFT',
  hasDraft: false,
  draftUpdatedAt: null,
  isFeatured: false,
  publishedAt: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
  version: 1,
  category: BACKEND,
  ...rest,
});

/** 시각 회귀·axe·규칙 검사용 고정 내용(긴 제목, 카테고리 없음 포함). */
export const FIXED_DASHBOARD: DashboardData = {
  counts: { all: 24, published: 17, draft: 5, scheduled: 2, editing: 1 },
  drafts: [
    summary(1, '낙관적 락으로 동시 편집 막기', { updatedAt: '2026-12-30T14:40:00.000Z' }),
    summary(2, '읽기 전용 컨테이너로 옮기며 배운 것과 다시 한다면 다르게 할 것들', {
      updatedAt: '2026-12-25T13:15:00.000Z',
      category: DEVOPS,
    }),
    summary(3, 'GitHub Actions 비밀값을 나누어 두는 기준', {
      updatedAt: '2026-12-20T23:05:00.000Z',
      category: DEVOPS,
    }),
    summary(4, '검색 결과가 비어 있을 때 보여 줄 것', {
      updatedAt: '2026-12-18T10:32:00.000Z',
      category: null,
    }),
  ],
  editing: [
    summary(5, 'Prisma 마이그레이션을 배포와 분리하기', {
      state: 'PUBLISHED',
      hasDraft: true,
      publishedAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
      draftUpdatedAt: '2026-12-27T12:14:00.000Z',
    }),
  ],
  scheduled: [
    summary(7, 'Tailscale로 집 서버에 안전하게 들어가기', {
      state: 'SCHEDULED',
      publishedAt: '2027-01-11T00:00:00.000Z',
    }),
    summary(6, '백업에서 되살리는 연습을 해 봤다', {
      state: 'SCHEDULED',
      publishedAt: '2027-01-04T00:00:00.000Z',
    }),
  ],
  pending: 0,
  failed: 0,
  lastDoneAt: '2026-12-30T14:41:00.000Z',
};

export const EMPTY_DASHBOARD: DashboardData = {
  counts: { all: 0, published: 0, draft: 0, scheduled: 0, editing: 0 },
  drafts: [],
  editing: [],
  scheduled: [],
  pending: 0,
  failed: 0,
  lastDoneAt: null,
};

const pageOf = (items: unknown[], totalItems: number) => ({
  items,
  page: 1,
  size: 50,
  totalItems,
  totalPages: totalItems > 0 ? 1 : 0,
});

const doneEvent = (processedAt: string) => ({
  id: '1',
  tags: ['posts'],
  reason: 'post.publish',
  status: 'DONE',
  attempts: 1,
  lastError: null,
  nextAttemptAt: processedAt,
  createdAt: processedAt,
  processedAt,
});

const reply = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, json: body, headers: { 'Cache-Control': 'no-store' } });

/** 페이지를 열기 전에 부른다. 돌려준 객체의 값을 바꾸면 다음 조회부터 그 값으로 답한다. */
export async function mockDashboardApi(
  page: Page,
  initial: DashboardData = FIXED_DASHBOARD,
): Promise<DashboardData> {
  const answers = { ...initial };
  await page.clock.setFixedTime(DASHBOARD_NOW);

  await page.route('**/api/admin/posts?**', (route) => {
    const status = (new URL(route.request().url()).searchParams.get('status') ??
      'all') as PostStatus;
    if (answers.failing?.includes(status)) return reply(route, { code: 'INTERNAL_ERROR' }, 500);
    const items: Partial<Record<PostStatus, Summary[]>> = {
      draft: answers.drafts,
      editing: answers.editing,
      scheduled: answers.scheduled,
    };
    return reply(route, pageOf(items[status] ?? [], answers.counts[status]));
  });
  await page.route('**/api/admin/revalidate/events?**', (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    if (status === 'PENDING') return reply(route, pageOf([], answers.pending));
    if (status === 'FAILED') return reply(route, pageOf([], answers.failed));
    return reply(
      route,
      answers.lastDoneAt ? pageOf([doneEvent(answers.lastDoneAt)], 1) : pageOf([], 0),
    );
  });
  return answers;
}
