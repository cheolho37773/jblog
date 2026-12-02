// 픽스처 API 서버 (M2-E 동작 규약 1). 백엔드(Nest) 없이 E2E·시각 회귀가 데이터를 받을 수 있게 고정 응답을 돌려준다.
// - Node 내장 http만 쓴다. 새 의존성 없음.
// - 응답 데이터는 생성 타입(M2-01 계약)으로 satisfies 검사한다. 계약이 바뀌면 typecheck가 먼저 깨진다.
// - 이 파일은 다른 로컬 파일을 import하지 않는다. `node server.ts`로 직접 실행하려면 `.ts` 확장자 import가 필요한데
//   tsconfig가 허용하지 않기 때문이다(데이터도 이 파일 안에 둔다).
// - Playwright가 CommonJS로 불러오므로 import.meta를 쓰지 않는다. 모든 실행(node·Playwright·Vitest)은 frontend/에서 한다.
// 실행: node --no-warnings e2e/fixtures/server.ts   (frontend/에서)
//   FIXTURE_API_PORT      기본 4100
//   FIXTURE_INTERNAL_KEY  기본 e2e-internal-key-not-secret (비밀이 아닌 테스트 값)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { components } from '../../src/generated/api-types';

type Schemas = components['schemas'];
type PostSummary = Schemas['PostSummaryDto'];
type PostDetail = Schemas['PostDetailDto'];
type InternalPost = Schemas['InternalPostDto'];
type PostLink = Schemas['PostLinkDto'];
type CategoryWithCount = Schemas['CategoryWithCountDto'];
type TagWithCount = Schemas['TagWithCountDto'];
type PostList = Schemas['PostListResponseDto'];
type ErrorBody = Schemas['ErrorResponseDto'];

// ───────────────────────── 설정 ─────────────────────────

export const DEFAULT_FIXTURE_API_PORT = 4100;
export const DEFAULT_FIXTURE_INTERNAL_KEY = 'e2e-internal-key-not-secret';

const ASSETS_DIR = path.resolve('e2e/fixtures/assets');
const UPLOADS_PREFIX = '/uploads/fixtures/';
const INTERNAL_KEY_HEADER = 'x-internal-key';

const DEFAULT_PAGE_SIZE = 9;
const MAX_PAGE_SIZE = 50;
const MIN_SEARCH_LENGTH = 2;
const MAX_RELATED_POSTS = 3;

// 백엔드 §5.7-①
export const CACHE_CONTROL = {
  public: 'public, max-age=60, stale-while-revalidate=300',
  search: 'public, max-age=30',
  internal: 'private, no-store',
  upload: 'public, max-age=31536000, immutable',
} as const;

// ───────────────────────── 데이터 ─────────────────────────

const category = (name: string, slug: string) => ({ name, slug });

export const EMPTY_CATEGORY_SLUG = 'empty-category';
const tag = (name: string, slug: string) => ({ name, slug });

export const CATEGORIES = {
  backend: category('백엔드', 'backend'),
  frontend: category('프론트엔드', 'frontend'),
  devops: category('DevOps', 'devops'),
  // 글이 0개인 카테고리(M2-07). 목록 칩·Footer에서 빠지고, 주소로 들어가면 빈 상태가 되는지 본다.
  // Footer "postCount 0 제외"가 단순 slice(0, 6)과 구분되도록 순서 가운데에 둔다.
  empty: category('빈 카테고리', EMPTY_CATEGORY_SLUG),
  database: category('데이터베이스', 'database'),
  architecture: category('아키텍처', 'architecture'),
  career: category('커리어', 'career'),
} satisfies Record<string, Schemas['CategoryRefDto']>;

export const TAGS = {
  nestjs: tag('NestJS', 'nestjs'),
  nextjs: tag('Next.js', 'nextjs'),
  postgresql: tag('PostgreSQL', 'postgresql'),
  docker: tag('Docker', 'docker'),
  cache: tag('캐시', 'cache'),
  testing: tag('테스트', 'testing'),
  security: tag('보안', 'security'),
} satisfies Record<string, Schemas['TagRefDto']>;

// 서버 조회 실패를 재현하는 시험용 태그(M2-07). 태그 목록에는 보이지만 글 조회가 500으로 답한다.
export const ERROR_TAG = tag('서버 오류 재현', 'fixture-error');
const HOOK_TAGS = [ERROR_TAG];

// 칩 클릭 전환 중 스켈레톤(M2-07 G2)을 보려는 지연 카테고리. 글 조회가 3초 걸린 뒤 frontend 카테고리 글을 돌려준다.
// 칩 순서의 맨 뒤에 둔다(글이 있는 카테고리로 보인다). Footer는 앞 6개만 보여 영향이 없고, 칩 목록 단언은 CATEGORIES_RESPONSE를 그대로 쓴다.
// 같은 주소는 서버 fetch 캐시가 재사용하므로 재시도(retry)마다 다른 것을 쓴다.
export const SLOW_CATEGORIES = [
  category('느린 조회 0', 'fixture-slow-0'),
  category('느린 조회 1', 'fixture-slow-1'),
];
export const SLOW_CATEGORY_DELAY_MS = 3000;
const isSlowCategory = (slug: string | null) => SLOW_CATEGORIES.some((hook) => hook.slug === slug);

/** 목록 응답의 정렬 순서(sortOrder)와 같다. */
const CATEGORY_ORDER = Object.values(CATEGORIES);
const TAG_ORDER = Object.values(TAGS);

/** 이전 slug 하나. 현재 slug로 301 / `{ redirectTo }`가 나간다. */
export const OLD_SLUG = 'old-internal-api-guard';
export const OLD_SLUG_TARGET = 'nestjs-internal-api-guard';
export const FEATURED_SLUG = 'designing-cache-strategy';
export const MISSING_SLUG = 'no-such-post';

export const COVER_FILES = [
  'cover-indigo.png',
  'cover-emerald.png',
  'cover-amber.png',
  'cover-rose.png',
  'cover-slate.png',
  'cover-solid.png',
] as const;

const coverUrlAt = (index: number) => `${UPLOADS_PREFIX}${COVER_FILES[index % COVER_FILES.length]}`;

// 본문은 파이프라인이 처리할 요소(h2·h3, 코드 블록, 콜아웃, 이미지 캡션)를 모두 담는다.
// 콜아웃·캡션의 정확한 문법은 M2 본문 렌더 작업에서 확정되므로 여기서는 일반적인 Markdown 형태를 쓴다.
const contentMdOf = (title: string, imageUrl: string) => `## ${title}을 시작하며

이 글은 픽스처 데이터입니다. 실제 글이 아니며 화면 검증에만 쓰입니다.

### 먼저 알아둘 점

> [!NOTE]
> 콜아웃 예시입니다. 중요한 내용을 눈에 띄게 보여 줍니다.

\`\`\`ts title="example.ts"
export function greet(name: string): string {
  return \`Hello, \${name}\`;
}
\`\`\`

![픽스처 이미지](${imageUrl} "그림 1. 직접 만든 그라디언트 이미지")

## 정리

- 첫째 항목
- 둘째 항목

본문 끝입니다.
`;

interface PostRow {
  slug: string;
  title: string;
  category: Schemas['CategoryRefDto'] | null;
  tags: Schemas['TagRefDto'][];
  publishedAt: string;
  isFeatured?: boolean;
}

// 최신 글이 앞에 온다(publishedAt 내림차순). 13개, featured 1개, 분류 없는 글 1개.
const POST_ROWS: PostRow[] = [
  {
    slug: 'nextjs-request-time-rendering',
    title: 'Next.js 요청 시 렌더링 정리',
    category: CATEGORIES.frontend,
    tags: [TAGS.nextjs, TAGS.cache],
    publishedAt: '2026-11-20T09:00:00.000Z',
  },
  {
    slug: 'prisma-transaction-isolation',
    title: 'Prisma 트랜잭션과 격리 수준',
    category: CATEGORIES.database,
    tags: [TAGS.postgresql, TAGS.nestjs],
    publishedAt: '2026-11-15T09:00:00.000Z',
  },
  {
    slug: FEATURED_SLUG,
    title: '캐시 전략 설계하기',
    category: CATEGORIES.architecture,
    tags: [TAGS.cache, TAGS.nextjs, TAGS.nestjs],
    publishedAt: '2026-11-10T09:00:00.000Z',
    isFeatured: true,
  },
  {
    slug: 'docker-multistage-build',
    title: 'Docker 멀티 스테이지 빌드',
    category: CATEGORIES.devops,
    tags: [TAGS.docker],
    publishedAt: '2026-11-05T09:00:00.000Z',
  },
  {
    slug: OLD_SLUG_TARGET,
    title: 'NestJS 내부 API 가드 만들기',
    category: CATEGORIES.backend,
    tags: [TAGS.nestjs, TAGS.security],
    publishedAt: '2026-10-28T09:00:00.000Z',
  },
  {
    slug: 'testcontainers-integration-tests',
    title: 'Testcontainers로 통합 테스트하기',
    category: CATEGORIES.backend,
    tags: [TAGS.testing, TAGS.postgresql, TAGS.docker],
    publishedAt: '2026-10-20T09:00:00.000Z',
  },
  {
    slug: 'tailwind-design-tokens',
    title: 'Tailwind로 디자인 토큰 다루기',
    category: CATEGORIES.frontend,
    tags: [TAGS.nextjs],
    publishedAt: '2026-10-12T09:00:00.000Z',
  },
  {
    slug: 'postgresql-index-basics',
    title: 'PostgreSQL 인덱스 기초',
    category: CATEGORIES.database,
    tags: [TAGS.postgresql],
    publishedAt: '2026-10-04T09:00:00.000Z',
  },
  {
    slug: 'github-actions-ci-pipeline',
    title: 'GitHub Actions CI 파이프라인',
    category: CATEGORIES.devops,
    tags: [TAGS.docker, TAGS.testing],
    publishedAt: '2026-09-25T09:00:00.000Z',
  },
  {
    slug: 'monorepo-without-shared-package',
    title: '공용 패키지 없는 모노레포',
    category: CATEGORIES.architecture,
    tags: [TAGS.nextjs, TAGS.nestjs],
    publishedAt: '2026-09-15T09:00:00.000Z',
  },
  {
    slug: 'playwright-visual-regression',
    title: 'Playwright 시각 회귀 운용',
    category: CATEGORIES.frontend,
    tags: [TAGS.testing],
    publishedAt: '2026-09-05T09:00:00.000Z',
  },
  {
    slug: 'writing-a-tech-blog',
    title: '기술 블로그를 운영하며',
    category: CATEGORIES.career,
    tags: [],
    publishedAt: '2026-08-25T09:00:00.000Z',
  },
  {
    slug: 'uncategorized-memo',
    title: '분류 없는 메모',
    category: null,
    tags: [],
    publishedAt: '2026-08-10T09:00:00.000Z',
  },
];

function toInternalPost(row: PostRow, index: number): InternalPost {
  const coverImageUrl = coverUrlAt(index);
  const hasSeo = index % 2 === 0;
  return {
    slug: row.slug,
    title: row.title,
    excerpt: `${row.title}에 대한 요약입니다. 카드와 목록에 쓰이는 한두 문장 길이의 발췌문입니다.`,
    coverImageUrl,
    category: row.category,
    tags: row.tags,
    publishedAt: row.publishedAt,
    updatedAt: row.publishedAt,
    isFeatured: row.isFeatured ?? false,
    readingMinutes: 3 + (index % 7),
    viewCount: 100 + index * 13,
    likeCount: index * 2,
    // 사이트 이름(`| jblog`)은 title 템플릿이 붙인다(M2-08 판정). seoTitle에는 글 제목 부분만 둔다.
    seoTitle: hasSeo ? row.title : null,
    seoDescription: hasSeo ? `${row.title}의 SEO 설명입니다.` : null,
    contentMd: contentMdOf(row.title, coverImageUrl),
    version: 1 + (index % 3),
  } satisfies InternalPost;
}

/** 발행 글 전체(최신순). 내부 API 원문 포함 형태. */
export const INTERNAL_POSTS: InternalPost[] = POST_ROWS.map(toInternalPost);

// ───────── 상세 전용 글 (M2-08) ─────────
// 목록·카테고리 수·검색·Footer·시각 회귀에 영향이 없도록 INTERNAL_POSTS 밖에 둔다. 내부 API(`/internal/posts/{slug}`)로만 열린다.
export const NO_COVER_SLUG = 'fixture-no-cover'; // 커버 없음, frontend 카테고리(관련 글 3개), prev·next 모두 null
export const NO_HEADINGS_SLUG = 'fixture-no-headings'; // 헤딩 없음(TOC 없음), 카테고리·태그 없음, 관련 글 0개
export const LONG_SLUG = 'fixture-long-article'; // 헤딩 h2 5개·h3 1개, 긴 본문(스크롤로 TOC 현재 항목이 바뀐다)
export const LONG_SEO_TITLE = '긴 글 SEO 제목';
export const LONG_SEO_DESCRIPTION = '긴 글 SEO 설명입니다.';
/** M2-11 디자인 검수 전용: 원본 상세 화면(문단·h2·인용문·본문 이미지)과 같은 순서로 쌓은 글. 목록·검색에 나오지 않는다. */
export const DESIGN_ARTICLE_SLUG = 'fixture-design-article';
export const SCRIPT_TITLE_SLUG = 'fixture-script-title'; // 제목에 `</script>`가 들어 있다(JSON-LD 탈출 방지)
export const SCRIPT_TITLE = '</script><script>window.__pwned = 1</script> 위험한 제목';
/** 이 접두사로 시작하는 slug는 어떤 값이든 같은 글(첫 글 복제)로 열린다. 호출 수를 세는 테스트가 재시도마다 새 slug를 쓰려는 용도다. */
export const CALL_PROBE_PREFIX = 'fixture-call-probe-';
/** 내부 API가 이 slug에 500 / 401로 답한다(404로 바뀌지 않고 오류로 끝나는지 보는 시험용). */
export const SERVER_ERROR_POST_SLUG = 'fixture-internal-error';
export const UNAUTHORIZED_POST_SLUG = 'fixture-internal-unauthorized';
/** 호출 수 조회 경로. 쿼리 `slug`(없으면 전체). 시험 도구 전용이며 계약에 없다. */
export const CALLS_PATH = '/__fixture/internal-calls';

const NO_HEADINGS_MD = `헤딩이 없는 글입니다. 문단만 있습니다.

둘째 문단입니다. 목차(TOC)가 만들어지지 않는 경우를 확인합니다.
`;

const longSection = (n: number) =>
  `## 긴 글 섹션 ${n}\n\n` +
  Array.from({ length: 6 }, (_, i) =>
    `섹션 ${n}의 ${i + 1}번째 문단입니다. 스크롤에 따라 목차의 현재 항목이 바뀌는지 보려고 충분히 긴 본문을 채웁니다. `.repeat(
      4,
    ),
  ).join('\n\n') +
  (n === 2
    ? '\n\n### 섹션 2의 소제목\n\n소제목 아래 문단입니다. '.concat('길이를 채웁니다. '.repeat(40))
    : '') +
  '\n\n';

const LONG_MD = [1, 2, 3, 4, 5].map(longSection).join('');

const designParagraph = (seed: string) =>
  `${seed} 여행은 새로운 시야를 열어 주고 지역 문화와 사람을 만나게 하며 오래 남는 기억을 만든다. 하지만 계획과 준비가 부족하면 스트레스가 되기도 한다. 이 글에서는 기억에 남는 여행을 위한 요령과 가장 알차게 보내는 방법을 정리한다. 현지 음식을 맛보고 문화 행사에 참여하며 현지인과 이야기하는 일도 포함된다.`;

const designArticleMd = (imageUrl: string) => `${designParagraph('첫 문단입니다.')}

${designParagraph('둘째 문단입니다.')}

## 목적지를 조사하세요

${designParagraph('조사 단계의 문단입니다.')}

${designParagraph('이어지는 문단입니다.')}

## 일정을 계획하세요

${designParagraph('일정 단계의 문단입니다.')}

> 여행은 새로운 환경과 건강 위험에 노출될 수 있으므로, 안전하고 건강하게 지내기 위한 예방책이 중요하다.

![디자인 검수용 본문 이미지](${imageUrl})

## 가볍고 똑똑하게 짐 싸기

${designParagraph('마지막 문단입니다.')}
`;

const detailOnlyRows: Array<{ row: PostRow; patch: Partial<InternalPost> }> = [
  {
    row: {
      slug: NO_COVER_SLUG,
      title: '커버 없는 글',
      category: CATEGORIES.frontend,
      tags: [TAGS.nextjs],
      publishedAt: '2026-07-20T09:00:00.000Z',
    },
    patch: { coverImageUrl: null, seoTitle: null, seoDescription: null },
  },
  {
    row: {
      slug: NO_HEADINGS_SLUG,
      title: '헤딩 없는 글',
      category: null,
      tags: [],
      publishedAt: '2026-07-10T09:00:00.000Z',
    },
    patch: { contentMd: NO_HEADINGS_MD, seoTitle: null, seoDescription: null },
  },
  {
    row: {
      slug: LONG_SLUG,
      title: '긴 글 목차 확인',
      category: CATEGORIES.backend,
      tags: [TAGS.nestjs],
      publishedAt: '2026-07-01T09:00:00.000Z',
    },
    patch: { contentMd: LONG_MD, seoTitle: LONG_SEO_TITLE, seoDescription: LONG_SEO_DESCRIPTION },
  },
  {
    row: {
      slug: SCRIPT_TITLE_SLUG,
      title: SCRIPT_TITLE,
      category: CATEGORIES.backend,
      tags: [TAGS.security],
      publishedAt: '2026-06-20T09:00:00.000Z',
    },
    patch: { seoTitle: null, seoDescription: null },
  },
  {
    row: {
      slug: DESIGN_ARTICLE_SLUG,
      title: '여행 준비 요령과 현지 문화 즐기기',
      category: CATEGORIES.frontend,
      tags: [],
      publishedAt: '2026-06-10T09:00:00.000Z',
    },
    patch: { seoTitle: null, seoDescription: null },
  },
];

export const DETAIL_ONLY_POSTS: InternalPost[] = detailOnlyRows.map(({ row, patch }, index) => {
  const post = { ...toInternalPost(row, index), ...patch };
  // 본문에 쓸 이미지 주소는 글마다 정해지므로 만든 뒤에 채운다.
  return row.slug === DESIGN_ARTICLE_SLUG
    ? { ...post, contentMd: designArticleMd(post.coverImageUrl ?? '') }
    : post;
});

function toSummary(post: InternalPost): PostSummary {
  return {
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    coverImageUrl: post.coverImageUrl,
    category: post.category,
    publishedAt: post.publishedAt,
    readingMinutes: post.readingMinutes,
    viewCount: post.viewCount,
    likeCount: post.likeCount,
  } satisfies PostSummary;
}

// 공개 상세는 contentMd·version을 담지 않는다(백엔드 §4.2). 빼는 방식이 아니라 필드를 직접 나열해 새 필드가 실수로 새지 않게 한다.
function toPublicDetail(post: InternalPost): PostDetail {
  return {
    ...toSummary(post),
    tags: post.tags,
    isFeatured: post.isFeatured,
    seoTitle: post.seoTitle,
    seoDescription: post.seoDescription,
    updatedAt: post.updatedAt,
  } satisfies PostDetail;
}

export const POST_SUMMARIES: PostSummary[] = INTERNAL_POSTS.map(toSummary);

export const CATEGORIES_RESPONSE: CategoryWithCount[] = [
  ...CATEGORY_ORDER.map((ref) => ({
    ...ref,
    postCount: INTERNAL_POSTS.filter((post) => post.category?.slug === ref.slug).length,
  })),
  // 지연 카테고리는 목록에 있는 slug(404 아님)여야 해서 postCount를 1로 둔다. 글 조회는 handleHookTag가 가로챈다.
  ...SLOW_CATEGORIES.map((ref) => ({ ...ref, postCount: 1 })),
];

export const TAGS_RESPONSE: TagWithCount[] = [
  ...TAG_ORDER.map((ref) => ({
    ...ref,
    postCount: INTERNAL_POSTS.filter((post) => post.tags.some((t) => t.slug === ref.slug)).length,
  })),
  // 시험용 태그는 목록에 있는 slug(404 아님)여야 해서 postCount를 1로 둔다. 글 조회는 아래 handlePublicApi가 가로챈다.
  ...HOOK_TAGS.map((ref) => ({ ...ref, postCount: 1 })),
];

// ───────────────────────── 조회 규칙 ─────────────────────────

const toLink = (post: InternalPost): PostLink => ({ slug: post.slug, title: post.title });

// prev는 더 오래된 글, next는 더 최근 글이다(M2-01 계약). INTERNAL_POSTS는 최신순이다.
function neighbours(post: InternalPost) {
  const index = INTERNAL_POSTS.indexOf(post);
  // 목록 밖 글(상세 전용)은 이웃이 없다. 관련 글은 같은 카테고리의 목록 글에서 고른다.
  const next = index < 0 ? undefined : INTERNAL_POSTS[index - 1];
  const prev = index < 0 ? undefined : INTERNAL_POSTS[index + 1];
  const related = INTERNAL_POSTS.filter(
    (other) =>
      other !== post && post.category !== null && other.category?.slug === post.category.slug,
  )
    .slice(0, MAX_RELATED_POSTS)
    .map(toSummary);
  return { prev: prev ? toLink(prev) : null, next: next ? toLink(next) : null, related };
}

const findPost = (slug: string) => INTERNAL_POSTS.find((post) => post.slug === slug);

// 내부 API는 목록 밖 상세 전용 글과 호출 확인용 slug도 연다. 공개 API(findPost)는 목록 글만 안다.
function findInternalPost(slug: string): InternalPost | undefined {
  const listed = findPost(slug) ?? DETAIL_ONLY_POSTS.find((post) => post.slug === slug);
  if (listed) return listed;
  const [template] = INTERNAL_POSTS;
  return slug.startsWith(CALL_PROBE_PREFIX) && template ? { ...template, slug } : undefined;
}

interface Paging {
  page: number;
  size: number;
}

function paginate(posts: InternalPost[], { page, size }: Paging): PostList {
  const start = (page - 1) * size;
  return {
    items: posts.slice(start, start + size).map(toSummary),
    page,
    size,
    totalItems: posts.length,
    totalPages: Math.ceil(posts.length / size),
  };
}

// ───────── 검색 전용 글 (M2-09) ─────────
// 목록·카테고리 수·Footer·시각 회귀에 영향이 없도록 INTERNAL_POSTS 밖에 둔다. 검색 응답에만 나온다(상세는 열리지 않는다).
/** 제목은 `캐시`와 무관하고 발췌문에만 `캐시`가 있는 글. `캐시` 검색에서 제목 일치 글(캐시 전략 설계하기) 뒤에 나온다. */
export const EXCERPT_ONLY_QUERY = '캐시';
export const EXCERPT_ONLY_SLUG = 'fixture-search-excerpt-only';
export const EXCERPT_ONLY_TITLE = '응답 시간 줄이기 메모';
/** 결과가 0개인 검색어. */
export const NO_RESULT_QUERY = '없는검색어';
/** 이 검색어는 글 55개(50개 초과)에 제목으로 일치한다. */
export const BULK_SEARCH_QUERY = '대량결과';
export const BULK_SEARCH_COUNT = 55;
/** 이 검색어는 검색 API가 500으로 답한다(결과 없음으로 바뀌지 않고 오류 화면으로 끝나는지 보는 시험용). */
export const SEARCH_ERROR_QUERY = 'fixture-search-error';
/** 검색 호출 수 조회 경로. 쿼리 `q`(원문 그대로)면 `{ q, count }`, 없으면 `{ total, rejected }`(rejected = 앞뒤 공백 뺀 길이 2 미만 호출 수). 시험 도구 전용이며 계약에 없다. */
export const SEARCH_CALLS_PATH = '/__fixture/search-calls';
/** 공개 글 목록 호출 수 조회 경로. 쿼리 `query`(예: `page=1&size=20`)면 `{ query, count }`. 시험 도구 전용이며 계약에 없다. */
export const LIST_CALLS_PATH = '/__fixture/list-calls';

const SEARCH_ONLY_POSTS: InternalPost[] = [
  {
    ...toInternalPost(
      {
        slug: EXCERPT_ONLY_SLUG,
        title: EXCERPT_ONLY_TITLE,
        category: CATEGORIES.architecture,
        tags: [],
        publishedAt: '2026-06-10T09:00:00.000Z',
      },
      1,
    ),
    excerpt: '캐시를 도입해 응답 시간을 줄인 과정을 정리한 메모입니다.',
  },
  ...Array.from({ length: BULK_SEARCH_COUNT }, (_, n) => ({
    ...toInternalPost(
      {
        slug: `fixture-search-bulk-${n + 1}`,
        title: `${BULK_SEARCH_QUERY} 시험 글 ${n + 1}`,
        category: CATEGORIES.career,
        tags: [],
        publishedAt: '2026-05-01T09:00:00.000Z',
      },
      n,
    ),
    excerpt: `검색 결과 개수를 확인하는 시험용 글 ${n + 1}번입니다.`,
  })),
];

// 제목 일치를 먼저, 그다음 발췌문 일치(백엔드 §4.2 검색 비고). 부분 문자열, 대소문자 무시.
function searchPosts(query: string): InternalPost[] {
  const needle = query.toLowerCase();
  const corpus = [...INTERNAL_POSTS, ...SEARCH_ONLY_POSTS];
  const inTitle = corpus.filter((post) => post.title.toLowerCase().includes(needle));
  const inExcerptOnly = corpus.filter(
    (post) => !inTitle.includes(post) && post.excerpt.toLowerCase().includes(needle),
  );
  return [...inTitle, ...inExcerptOnly];
}

// ───────────────────────── HTTP ─────────────────────────

interface Exchange {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  /** 내부 API slug별 호출 수(서버 인스턴스마다 따로). */
  calls: Map<string, number>;
  /** 검색 API 원문 `q`별 호출 수(없으면 빈 문자열). */
  searchCalls: Map<string, number>;
  /** 공개 글 목록(`/api/posts`) 쿼리 문자열별 호출 수. 피드·사이트맵의 데이터 캐시 검증용(M3-09). */
  listCalls: Map<string, number>;
}

interface JsonReply {
  status: number;
  body: unknown;
  cacheControl: string;
  headers?: http.OutgoingHttpHeaders;
}

function sendJson(res: http.ServerResponse, reply: JsonReply) {
  const payload = JSON.stringify(reply.body);
  res.writeHead(reply.status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': reply.cacheControl,
    ...reply.headers,
  });
  res.end(payload);
}

interface Failure {
  status: number;
  code: string;
  message: string;
}

// 에러 형식은 백엔드 §4.1(ErrorResponseDto)과 같다. 에러는 공유 캐시에 남기지 않는다.
function sendError({ req, res }: Exchange, { status, code, message }: Failure) {
  const body: ErrorBody = {
    statusCode: status,
    code,
    message,
    path: (req.url ?? '').split('?')[0] ?? '',
    timestamp: new Date().toISOString(),
  };
  sendJson(res, { status, body, cacheControl: CACHE_CONTROL.internal });
}

const NOT_FOUND: Failure = { status: 404, code: 'NOT_FOUND', message: 'Not found' };
const POST_NOT_FOUND: Failure = { status: 404, code: 'POST_NOT_FOUND', message: 'Post not found' };
const INVALID_PATH: Failure = {
  status: 400,
  code: 'VALIDATION_FAILED',
  message: 'Malformed URL encoding',
};
const INTERNAL_ERROR: Failure = {
  status: 500,
  code: 'INTERNAL_ERROR',
  message: 'Unexpected fixture server error',
};
const INVALID_QUERY: Failure = {
  status: 400,
  code: 'VALIDATION_FAILED',
  message: 'Invalid query',
};

interface IntegerOption {
  name: string;
  fallback: number;
  max?: number;
}

// 1 이상의 정수만 받는다. 없으면 기본값, 잘못되면 undefined(=400).
function positiveInt(query: URLSearchParams, { name, fallback, max }: IntegerOption) {
  const raw = query.get(name);
  if (raw === null) return fallback;
  if (!/^\d+$/.test(raw)) return undefined;
  const value = Number(raw);
  return value >= 1 && value <= (max ?? Number.MAX_SAFE_INTEGER) ? value : undefined;
}

function pagingOf(query: URLSearchParams): Paging | undefined {
  const page = positiveInt(query, { name: 'page', fallback: 1 });
  const size = positiveInt(query, {
    name: 'size',
    fallback: DEFAULT_PAGE_SIZE,
    max: MAX_PAGE_SIZE,
  });
  return page === undefined || size === undefined ? undefined : { page, size };
}

function listPosts(query: URLSearchParams): PostList | undefined {
  const paging = pagingOf(query);
  const featured = query.get('featured');
  if (!paging || (featured !== null && featured !== 'true' && featured !== 'false')) {
    return undefined;
  }

  const categorySlug = query.get('category');
  const tagSlug = query.get('tag');
  const filtered = INTERNAL_POSTS.filter(
    (post) =>
      (categorySlug === null || post.category?.slug === categorySlug) &&
      (tagSlug === null || post.tags.some((t) => t.slug === tagSlug)) &&
      (featured === null || post.isFeatured === (featured === 'true')),
  );
  return paginate(filtered, paging);
}

// `/api/posts/` 뒤에 slug 한 조각만 있는 경로만 받는다(`/api/posts/x/views` 같은 건 이 서버가 흉내 내지 않는다).
function slugAfter(pathname: string, prefix: string): string | undefined {
  if (!pathname.startsWith(prefix)) return undefined;
  const rest = decodeURIComponent(pathname.slice(prefix.length));
  return rest !== '' && !rest.includes('/') ? rest : undefined;
}

// 백엔드 `@MinLength(2)`(class-validator → validator@13.15.35 `lib/isLength.js`)와 같은 길이 계산이다.
// 정규식·계산식은 원본 그대로다. 변형 선택자(U+FE0E·U+FE0F)는 "앞 글자(변형 선택자가 아닌)와 붙은 시퀀스"만 뺀다:
// 연속·단독 변형 선택자는 모두 빼지 않는다. 이모지 1자는 length가 2여도 길이 1이다.
// 프론트 판정(`parseSearchQuery`)이 이 계산과 어긋나면 백엔드가 400을 내는 것을 이 픽스처가 그대로 재현해야 한다.
export function validatorLength(text: string): number {
  const presentationSequences = text.match(/[^\uFE0F\uFE0E][\uFE0F\uFE0E]/g) || [];
  const surrogatePairs = text.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g) || [];
  return text.length - presentationSequences.length - surrogatePairs.length;
}

function handleSearch(exchange: Exchange, query: URLSearchParams) {
  const q = query.get('q') ?? '';
  exchange.searchCalls.set(q, (exchange.searchCalls.get(q) ?? 0) + 1);
  if (q === SEARCH_ERROR_QUERY) return sendError(exchange, INTERNAL_ERROR);
  const paging = pagingOf(query);
  if (validatorLength(q.trim()) < MIN_SEARCH_LENGTH || !paging) {
    return sendError(exchange, { ...INVALID_QUERY, message: 'q must be at least 2 characters' });
  }
  const body = paginate(searchPosts(q), paging);
  return sendJson(exchange.res, { status: 200, body, cacheControl: CACHE_CONTROL.search });
}

function handlePublicPost(exchange: Exchange, slug: string) {
  if (slug === OLD_SLUG) {
    return sendJson(exchange.res, {
      status: 301,
      body: {},
      cacheControl: CACHE_CONTROL.public,
      headers: { Location: `/api/posts/${OLD_SLUG_TARGET}` },
    });
  }
  const post = findPost(slug);
  if (!post) return sendError(exchange, POST_NOT_FOUND);
  const body: Schemas['PostDetailResponseDto'] = {
    post: toPublicDetail(post),
    ...neighbours(post),
  };
  return sendJson(exchange.res, { status: 200, body, cacheControl: CACHE_CONTROL.public });
}

// 시험용 태그(오류)·지연 카테고리의 글 조회를 가로챈다. 가로챘으면 true.
function handleHookTag(exchange: Exchange, query: URLSearchParams): boolean {
  const tagSlug = query.get('tag');
  if (tagSlug === ERROR_TAG.slug) {
    sendError(exchange, INTERNAL_ERROR);
    return true;
  }
  if (tagSlug !== null || !isSlowCategory(query.get('category'))) return false;
  const slowPosts = INTERNAL_POSTS.filter(
    (post) => post.category?.slug === CATEGORIES.frontend.slug,
  );
  const list = paginate(slowPosts, pagingOf(query) ?? { page: 1, size: DEFAULT_PAGE_SIZE });
  setTimeout(
    () => sendJson(exchange.res, { status: 200, body: list, cacheControl: CACHE_CONTROL.public }),
    SLOW_CATEGORY_DELAY_MS,
  );
  return true;
}

function handlePublicApi(exchange: Exchange, pathname: string, query: URLSearchParams) {
  const { res } = exchange;
  const ok = (body: unknown, cacheControl: string = CACHE_CONTROL.public) =>
    sendJson(res, { status: 200, body, cacheControl });

  if (pathname === '/api/posts' && handleHookTag(exchange, query)) return;
  if (pathname === '/api/posts') {
    const key = query.toString();
    exchange.listCalls.set(key, (exchange.listCalls.get(key) ?? 0) + 1);
    const list = listPosts(query);
    return list ? ok(list) : sendError(exchange, INVALID_QUERY);
  }
  if (pathname === '/api/categories') return ok(CATEGORIES_RESPONSE);
  if (pathname === '/api/tags') return ok(TAGS_RESPONSE);
  if (pathname === '/api/search') return handleSearch(exchange, query);

  const slug = slugAfter(pathname, '/api/posts/');
  if (slug === undefined) return sendError(exchange, NOT_FOUND);
  return handlePublicPost(exchange, slug);
}

function handleInternalApi(exchange: Exchange, pathname: string, internalKey: string) {
  const { req, res, calls } = exchange;
  const slug = slugAfter(pathname, '/internal/posts/');
  if (slug === undefined) return sendError(exchange, NOT_FOUND);
  calls.set(slug, (calls.get(slug) ?? 0) + 1);
  // 키 검사가 먼저다. 틀린 키로는 글이 있는지 없는지도 알 수 없어야 한다.
  if (req.headers[INTERNAL_KEY_HEADER] !== internalKey) {
    return sendError(exchange, {
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Invalid internal key',
    });
  }
  const cacheControl = CACHE_CONTROL.internal;
  if (slug === SERVER_ERROR_POST_SLUG) return sendError(exchange, INTERNAL_ERROR);
  if (slug === UNAUTHORIZED_POST_SLUG) {
    return sendError(exchange, {
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Invalid internal key',
    });
  }
  if (slug === OLD_SLUG) {
    const body: Schemas['InternalPostRedirectDto'] = { redirectTo: OLD_SLUG_TARGET };
    return sendJson(res, { status: 200, body, cacheControl });
  }
  const post = findInternalPost(slug);
  if (!post) return sendError(exchange, POST_NOT_FOUND);
  const body: Schemas['InternalPostResponseDto'] = { post, ...neighbours(post) };
  return sendJson(res, { status: 200, body, cacheControl });
}

// 내부 API 호출 수 확인(시험 도구). `?slug=x`는 `{ slug, count }`, 없으면 `{ total, bySlug }`.
function handleCalls({ res, calls }: Exchange, query: URLSearchParams) {
  const slug = query.get('slug');
  const body =
    slug === null
      ? {
          total: [...calls.values()].reduce((sum, n) => sum + n, 0),
          bySlug: Object.fromEntries(calls),
        }
      : { slug, count: calls.get(slug) ?? 0 };
  sendJson(res, { status: 200, body, cacheControl: CACHE_CONTROL.internal });
}

// 글 목록 호출 수 확인(시험 도구). `?query=page=1%26size=20`처럼 인코딩된 쿼리 문자열을 그대로 준다.
function handleListCalls({ res, listCalls }: Exchange, query: URLSearchParams) {
  const key = query.get('query') ?? '';
  sendJson(res, {
    status: 200,
    body: { query: key, count: listCalls.get(key) ?? 0 },
    cacheControl: CACHE_CONTROL.internal,
  });
}

// 검색 호출 수 확인(시험 도구). `?q=x`는 `{ q, count }`, 없으면 `{ total, rejected }`.
function handleSearchCalls({ res, searchCalls }: Exchange, query: URLSearchParams) {
  const q = query.get('q');
  const sum = (keys: string[]) =>
    keys.reduce((total, key) => total + (searchCalls.get(key) ?? 0), 0);
  const allKeys = [...searchCalls.keys()];
  const body =
    q === null
      ? {
          total: sum(allKeys),
          rejected: sum(allKeys.filter((key) => validatorLength(key.trim()) < MIN_SEARCH_LENGTH)),
        }
      : { q, count: searchCalls.get(q) ?? 0 };
  sendJson(res, { status: 200, body, cacheControl: CACHE_CONTROL.internal });
}

function handleUpload(exchange: Exchange, pathname: string) {
  const { req, res } = exchange;
  const file = path.basename(pathname);
  const isKnown =
    pathname.startsWith(UPLOADS_PREFIX) && (COVER_FILES as readonly string[]).includes(file);
  const filePath = path.join(ASSETS_DIR, file);
  if (!isKnown || !fs.existsSync(filePath)) return sendError(exchange, NOT_FOUND);

  const bytes = fs.readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': 'image/png',
    'Content-Length': bytes.length,
    'Cache-Control': CACHE_CONTROL.upload,
  });
  res.end(req.method === 'HEAD' ? undefined : bytes);
}

// ───────────────────────── 관리자 인증 (M3-10) ─────────────────────────
// 픽스처 E2E는 관리자 화면 흐름(로그인 페이지·보호 레이아웃·보안 화면)만 본다. jb_at 서명 검증은 프론트 proxy가 하므로
// 여기서는 jb_at 쿠키가 "있는지"만 본다. refresh할 세션은 없으므로 refresh는 항상 401이다(로그인 버튼 노출 확인용).

const ACCESS_COOKIE_NAME = 'jb_at';
const CSRF_HEADER = 'x-requested-with';
const CSRF_VALUE = 'jblog';
const ADMIN_SESSION_PREFIX = '/api/admin/security/sessions/';

export const ADMIN_FIXTURE_ME: Schemas['MeDto'] = {
  id: '5d0c4c55-7d3f-4c2a-9a52-0f1e7e0c9a11',
  githubLogin: 'fixture-admin',
  avatarUrl: null,
};

export const ADMIN_FIXTURE_SESSION_IDS = {
  current: '7a7c1f0e-0b0a-4d43-8b1e-6f0f5b2f0a01',
  other: '7a7c1f0e-0b0a-4d43-8b1e-6f0f5b2f0a02',
} as const;

export const ADMIN_FIXTURE_SECURITY: Schemas['SecurityOverviewDto'] = {
  loginAudits: [
    {
      id: '2',
      createdAt: '2026-11-30T16:30:00.000Z',
      result: 'SUCCESS',
      githubLogin: 'fixture-admin',
      userAgent: 'fixture-user-agent',
    },
    {
      id: '1',
      createdAt: '2026-11-29T01:00:00.000Z',
      result: 'DENIED',
      githubLogin: 'fixture-intruder',
      userAgent: null,
    },
  ],
  sessions: [
    {
      id: ADMIN_FIXTURE_SESSION_IDS.current,
      createdAt: '2026-11-30T16:30:00.000Z',
      expiresAt: '2026-12-07T16:30:00.000Z',
      current: true,
    },
    {
      id: ADMIN_FIXTURE_SESSION_IDS.other,
      createdAt: '2026-11-29T01:00:00.000Z',
      expiresAt: '2026-12-06T01:00:00.000Z',
      current: false,
    },
  ],
};

const UNAUTHORIZED: Failure = { status: 401, code: 'UNAUTHORIZED', message: 'Unauthorized' };
const CSRF_REQUIRED: Failure = {
  status: 403,
  code: 'CSRF_REQUIRED',
  message: 'CSRF header required',
};
const SESSION_NOT_FOUND: Failure = {
  status: 404,
  code: 'SESSION_NOT_FOUND',
  message: 'Session not found',
};

// 로그아웃은 백엔드처럼 두 쿠키를 지운다(같은 Path여야 브라우저가 지운다).
const CLEAR_SESSION_COOKIES = [
  `${ACCESS_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`,
  'jb_rt=; Path=/api/auth; Max-Age=0; HttpOnly; SameSite=Strict',
];

// 값이 비어 있지 않은 jb_at 쿠키가 있는가(서명은 보지 않는다).
function hasAccessCookie(req: http.IncomingMessage): boolean {
  const prefix = `${ACCESS_COOKIE_NAME}=`;
  const cookies = (req.headers.cookie ?? '').split(';').map((part) => part.trim());
  return cookies.some((cookie) => cookie.startsWith(prefix) && cookie.length > prefix.length);
}

const hasCsrfHeader = (req: http.IncomingMessage) => req.headers[CSRF_HEADER] === CSRF_VALUE;

function sendNoContent(res: http.ServerResponse, headers: http.OutgoingHttpHeaders = {}) {
  res.writeHead(204, { 'Cache-Control': CACHE_CONTROL.internal, ...headers });
  res.end();
}

function sendPrivateJson(exchange: Exchange, body: unknown) {
  sendJson(exchange.res, { status: 200, body, cacheControl: CACHE_CONTROL.internal });
}

function handleRevokeSession(exchange: Exchange, sessionId: string) {
  const { req, res } = exchange;
  if (!hasAccessCookie(req)) return sendError(exchange, UNAUTHORIZED);
  if (!hasCsrfHeader(req)) return sendError(exchange, CSRF_REQUIRED);
  if (sessionId !== ADMIN_FIXTURE_SESSION_IDS.other) return sendError(exchange, SESSION_NOT_FOUND);
  return sendNoContent(res);
}

// 메서드+경로별 처리. 쿠키·CSRF 조건은 백엔드 계약(openapi.json)과 같은 상태 코드를 준다.
const ADMIN_AUTH_ROUTES: Record<string, (exchange: Exchange) => void> = {
  'GET /api/auth/me': (exchange) =>
    hasAccessCookie(exchange.req)
      ? sendPrivateJson(exchange, ADMIN_FIXTURE_ME)
      : sendError(exchange, UNAUTHORIZED),
  'POST /api/auth/refresh': (exchange) =>
    sendError(exchange, hasCsrfHeader(exchange.req) ? UNAUTHORIZED : CSRF_REQUIRED),
  'POST /api/auth/logout': (exchange) =>
    hasCsrfHeader(exchange.req)
      ? sendNoContent(exchange.res, { 'Set-Cookie': CLEAR_SESSION_COOKIES })
      : sendError(exchange, CSRF_REQUIRED),
  'GET /api/admin/security': (exchange) =>
    hasAccessCookie(exchange.req)
      ? sendPrivateJson(exchange, ADMIN_FIXTURE_SECURITY)
      : sendError(exchange, UNAUTHORIZED),
};

/** 관리자 인증 경로면 처리하고 true. GET 외 메서드도 받는다(공개 API는 GET만). */
function handleAdminAuth(exchange: Exchange, pathname: string): boolean {
  const method = exchange.req.method ?? 'GET';
  const route = ADMIN_AUTH_ROUTES[`${method} ${pathname}`];
  if (route) {
    route(exchange);
    return true;
  }
  if (method === 'DELETE' && pathname.startsWith(ADMIN_SESSION_PREFIX)) {
    handleRevokeSession(exchange, pathname.slice(ADMIN_SESSION_PREFIX.length));
    return true;
  }
  return false;
}

// 시험 도구 경로(호출 수 조회)별 처리 함수.
const TOOL_HANDLERS: Record<string, (exchange: Exchange, query: URLSearchParams) => void> = {
  [CALLS_PATH]: handleCalls,
  [LIST_CALLS_PATH]: handleListCalls,
  [SEARCH_CALLS_PATH]: handleSearchCalls,
};

// 잘못된 퍼센트 인코딩(`%`)은 decodeURIComponent가 URIError를 던진다. 클라이언트 입력 문제이므로 400이다.
function routeOf(exchange: Exchange, internalKey: string) {
  const { req, res } = exchange;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendError(exchange, {
      status: 405,
      code: 'METHOD_NOT_ALLOWED',
      message: 'Only GET is supported',
    });
  }
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://fixture.local');

  if (pathname === '/__fixture/health') {
    return sendJson(res, {
      status: 200,
      body: { status: 'ok' },
      cacheControl: CACHE_CONTROL.internal,
    });
  }
  const toolHandler = TOOL_HANDLERS[pathname];
  if (toolHandler) return toolHandler(exchange, searchParams);
  if (pathname.startsWith('/api/')) return handlePublicApi(exchange, pathname, searchParams);
  if (pathname.startsWith('/internal/')) return handleInternalApi(exchange, pathname, internalKey);
  if (pathname.startsWith('/uploads/')) return handleUpload(exchange, pathname);
  return sendError(exchange, NOT_FOUND);
}

// 어떤 요청도 프로세스를 죽이면 안 된다. 예상 못 한 예외는 로그를 남기고 500으로 답한다.
function respondToFailure(exchange: Exchange, error: unknown) {
  if (error instanceof URIError) return sendError(exchange, INVALID_PATH);
  console.error('fixture api unexpected error', error);
  if (exchange.res.headersSent) return exchange.res.destroy();
  return sendError(exchange, INTERNAL_ERROR);
}

export function createFixtureServer(
  internalKey: string = DEFAULT_FIXTURE_INTERNAL_KEY,
): http.Server {
  const calls = new Map<string, number>();
  const searchCalls = new Map<string, number>();
  const listCalls = new Map<string, number>();
  return http.createServer((req, res) => {
    const exchange: Exchange = { req, res, calls, searchCalls, listCalls };
    try {
      // 관리자 인증 경로는 GET 외 메서드도 받으므로 공개 API의 메서드 검사보다 먼저 본다.
      if (handleAdminAuth(exchange, new URL(req.url ?? '/', 'http://fixture.local').pathname))
        return;
      routeOf(exchange, internalKey);
    } catch (error) {
      respondToFailure(exchange, error);
    }
  });
}

// ───────────────────────── 직접 실행 ─────────────────────────

function isMainModule(): boolean {
  const entry = process.argv[1];
  return entry !== undefined && path.basename(entry) === 'server.ts';
}

// 이 도구 서버의 포트·테스트 키만 읽는 단독 실행 진입점이라 설정 모듈을 따로 두지 않는다.
function readFixtureSettings() {
  return {
    port: Number(process.env.FIXTURE_API_PORT ?? DEFAULT_FIXTURE_API_PORT),
    internalKey: process.env.FIXTURE_INTERNAL_KEY ?? DEFAULT_FIXTURE_INTERNAL_KEY,
  };
}

if (isMainModule()) {
  const { port, internalKey } = readFixtureSettings();
  createFixtureServer(internalKey).listen(port, () => {
    console.log(`fixture api listening on :${port}`);
  });
}
