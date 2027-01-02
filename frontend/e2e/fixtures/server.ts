// 픽스처 API 서버 (M2-E 동작 규약 1). 백엔드(Nest) 없이 E2E·시각 회귀가 데이터를 받을 수 있게 고정 응답을 돌려준다.
// - Node 내장 http만 쓴다. 새 의존성 없음.
// - 응답 데이터는 생성 타입(M2-01 계약)으로 satisfies 검사한다. 계약이 바뀌면 typecheck가 먼저 깨진다.
// - 이 파일은 다른 로컬 파일을 import하지 않는다. `node server.ts`로 직접 실행하려면 `.ts` 확장자 import가 필요한데
//   tsconfig가 허용하지 않기 때문이다(데이터도 이 파일 안에 둔다).
// - Playwright가 CommonJS로 불러오므로 import.meta를 쓰지 않는다. 모든 실행(node·Playwright·Vitest)은 frontend/에서 한다.
// 실행: node --no-warnings e2e/fixtures/server.ts   (frontend/에서)
//   FIXTURE_API_PORT      기본 4100
//   FIXTURE_INTERNAL_KEY  기본 e2e-internal-key-not-secret (비밀이 아닌 테스트 값)
import { randomUUID } from 'node:crypto';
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
/** M3-11b 확장 문법(이미지 폭·정렬, 갤러리) 확인용 글. 시각 회귀가 쓰지 않는 slug·본문이다(기준 이미지와 무관). */
export const LAYOUT_ARTICLE_SLUG = 'fixture-markdown-layout';
/** FIX-266 표 가로 넘침 확인용 글(넓은 표·좁은 표). 목록·검색·시각 회귀에 나오지 않고 slug로만 열린다. */
export const TABLE_ARTICLE_SLUG = 'fixture-wide-table';
/** FIX-266: 프로젝트 상세의 넓은 표. 프로젝트 목록 5개에 들지 않고 slug로만 열린다. */
export const TABLE_PROJECT_SLUG = 'fixture-project-wide-table';
/** 표 제목(헤딩)·표 칸 글자. 넓은 표는 4열이고 칸마다 공백 없는 긴 인라인 코드라 열의 최소 폭 합이 모바일 본문보다 크다. */
export const WIDE_TABLE_HEADING = '넓은 표';
export const NARROW_TABLE_HEADING = '좁은 표';
export const AFTER_TABLE_TEXT = '표 뒤 문단입니다';
const WIDE_CELL = (n: number) =>
  '`fixtureLongIdentifierWithoutAnySpaces_' + n + '_abcdefghijklmnop`';
export const WIDE_TABLE_MD = `| 이름 | 설명 | 예시 | 비고 |
| --- | --- | --- | --- |
| 첫째 | ${WIDE_CELL(1)} | ${WIDE_CELL(2)} | ${WIDE_CELL(3)} |
| 둘째 | ${WIDE_CELL(4)} | ${WIDE_CELL(5)} | ${WIDE_CELL(6)} |`;
export const NARROW_TABLE_MD = `| 항목 | 값 |
| --- | --- |
| 가 | 1 |
| 나 | 2 |`;
export const TABLE_ARTICLE_MD = `## ${WIDE_TABLE_HEADING}

${WIDE_TABLE_MD}

## ${NARROW_TABLE_HEADING}

${NARROW_TABLE_MD}

${AFTER_TABLE_TEXT}.
`;
/** FIX-266 ③: 표 안 한글 줄바꿈(규약 6)과 넘침 경계(긴 URL·긴 코드·이미지, 목록·인용문·콜아웃 안의 넓은 표) 확인용 글. slug로만 열린다. */
export const TABLE_EDGE_SLUG = 'fixture-table-edge';
export const KOREAN_TABLE_HEADING = '한글 표';
export const PARAGRAPH_WRAP_TEXT = '문단 줄바꿈 확인용 문단입니다 ';
const EDGE_LONG_URL =
  'https://example.invalid/aaaaaaaaaabbbbbbbbbbccccccccccddddddddddeeeeeeeeeeffffffffffgggggggggghhhhhhhhhh/path';
const EDGE_WIDE_TABLE_MD = WIDE_TABLE_MD;
const indentLines = (md: string, prefix: string) =>
  md
    .split('\n')
    .map((line) => `${prefix}${line}`)
    .join('\n');
export const TABLE_EDGE_MD = `## ${KOREAN_TABLE_HEADING}

| 구분 | 설명 | 비고 |
| --- | --- | --- |
| 휴대폰 | 화면에서 표 안의 글자가 단어 중간에서 나뉘면 읽기 어렵습니다 | 단어 단위로 줄을 바꿉니다 |
| 데스크톱 | 넓은 화면에서는 한 줄에 들어갑니다 | 문제없음 |

${PARAGRAPH_WRAP_TEXT.repeat(8)}

## 긴 URL 표

| 이름 | 주소 |
| --- | --- |
| 링크 | ${EDGE_LONG_URL} |

## 이미지 표

| 이름 | 그림 |
| --- | --- |
| 표지 | ![표 안 이미지](${UPLOADS_PREFIX}cover-indigo.png) |

## 목록 안의 표

- 항목

${indentLines(EDGE_WIDE_TABLE_MD, '  ')}

## 인용문 안의 표

${indentLines(EDGE_WIDE_TABLE_MD, '> ')}

## 콜아웃 안의 표

> [!NOTE]
${indentLines(EDGE_WIDE_TABLE_MD, '> ')}

${AFTER_TABLE_TEXT}.
`;
/** FIX-359: 회색 배경(표 머리글·인용문·콜아웃) 위의 인라인 코드 대비 확인용 글. 비교용으로 일반 문단·표 본문 칸에도 코드를 둔다. slug로만 열린다. */
export const CODE_CONTRAST_SLUG = 'fixture-code-contrast';
export const CODE_CONTRAST_MD = `문단의 \`paragraph\` 코드.

| \`head\` | 설명 |
| --- | --- |
| \`cell\` | 값 |

> 인용문의 \`quote\` 코드.

> [!NOTE]
> 콜아웃의 \`callout\` 코드.
`;
export const EMOJI_TITLE_SLUG = 'fixture-emoji-title'; // 제목이 글꼴에 없는 글자뿐이고 커버가 없다(공유 이미지 대체)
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

// 확장 문법 확인용 본문(M3-11b). 이미지는 alt로 구분한다. 폭·정렬 값마다 한 장, 캡션 한 장, 표시 없는 한 장,
// 성립하는 갤러리 2·3장, 성립하지 않는 갤러리(4장, 닫는 줄 없음), 글자로 남아야 하는 {…}를 담는다.
const layoutImage = (alt: string, file: string, { caption = '', marker = '' } = {}) =>
  `![${alt}](${UPLOADS_PREFIX}${file}${caption && ` "${caption}"`})${marker}`;

export const LAYOUT_ARTICLE_MD = `## 이미지 배치

${layoutImage('w50-center', 'cover-indigo.png', { marker: '{width=50%}' })}

${layoutImage('w25-left', 'cover-emerald.png', { marker: '{width=25% align=left}' })}

${layoutImage('w75-right', 'cover-amber.png', { marker: '{width=75% align=right}' })}

${layoutImage('w33-caption', 'cover-rose.png', { caption: '캡션 33', marker: '{width=33% align=center}' })}

${layoutImage('plain', 'cover-slate.png')}

${layoutImage('literal', 'cover-solid.png')} {width=50%}

## 갤러리

갤러리 앞 문단 하나입니다.

갤러리 앞 문단 둘입니다.

:::gallery
${layoutImage('g2-a', 'cover-indigo.png')}
${layoutImage('g2-b', 'cover-emerald.png')}
:::

갤러리 뒤 문단입니다.

:::gallery
${layoutImage('g3-a', 'cover-amber.png', { caption: '갤러리 캡션' })}

${layoutImage('g3-b', 'cover-rose.png')}
${layoutImage('g3-c', 'cover-slate.png')}
:::

## 성립하지 않는 갤러리

:::gallery
${layoutImage('f4-a', 'cover-indigo.png')}
${layoutImage('f4-b', 'cover-emerald.png')}
${layoutImage('f4-c', 'cover-amber.png')}
${layoutImage('f4-d', 'cover-rose.png')}
:::

:::gallery
${layoutImage('fu-a', 'cover-indigo.png')}
${layoutImage('fu-b', 'cover-emerald.png')}
`;

const detailOnlyRows: Array<{ row: PostRow; patch: Partial<InternalPost> }> = [
  {
    row: {
      slug: EMOJI_TITLE_SLUG,
      title: '🚀🎉',
      category: null,
      tags: [],
      publishedAt: '2026-07-25T09:00:00.000Z',
    },
    patch: { coverImageUrl: null, seoTitle: null, seoDescription: null },
  },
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
  // 기존 글의 순서(index)가 바뀌지 않도록 새 글은 맨 끝에 둔다.
  {
    row: {
      slug: LAYOUT_ARTICLE_SLUG,
      title: '확장 문법 이미지 배치와 갤러리',
      category: CATEGORIES.frontend,
      tags: [],
      publishedAt: '2026-06-05T09:00:00.000Z',
    },
    patch: { contentMd: LAYOUT_ARTICLE_MD, seoTitle: null, seoDescription: null },
  },
  {
    row: {
      slug: TABLE_ARTICLE_SLUG,
      title: '넓은 표와 좁은 표',
      category: CATEGORIES.frontend,
      tags: [],
      publishedAt: '2026-06-04T09:00:00.000Z',
    },
    patch: { contentMd: TABLE_ARTICLE_MD, seoTitle: null, seoDescription: null },
  },
  {
    row: {
      slug: TABLE_EDGE_SLUG,
      title: '표 줄바꿈과 넘침 경계',
      category: CATEGORIES.frontend,
      tags: [],
      publishedAt: '2026-06-03T09:00:00.000Z',
    },
    patch: { contentMd: TABLE_EDGE_MD, seoTitle: null, seoDescription: null },
  },
  {
    row: {
      slug: CODE_CONTRAST_SLUG,
      title: '회색 배경 위의 인라인 코드',
      category: CATEGORIES.frontend,
      tags: [],
      publishedAt: '2026-06-02T09:00:00.000Z',
    },
    patch: { contentMd: CODE_CONTRAST_MD, seoTitle: null, seoDescription: null },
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
  /** 관리자 에디터용 글 저장소(M3-11, 서버 인스턴스마다 따로). */
  adminPosts: AdminPostStore;
  /** 관리자 이미지 저장소(M3-12a, 서버 인스턴스마다 따로). */
  adminMedia: AdminMediaStore;
  /** 관리자 캐시 갱신 실패 이벤트 저장소(M3-12b3, 서버 인스턴스마다 따로). */
  adminRevalidate: AdminRevalidateStore;
  /** 이 서버 인스턴스에서 Featured 글이 하나도 없는 상태로 답한다(M3-12d). 기본 서버는 켜지 않는다. */
  featuredHidden: boolean;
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
  /** 충돌 409(PostConflictErrorDto)에 실리는 서버의 지금 상태(AdminPostDetail). M3-12b1 */
  latest?: unknown;
  /** 오류 본문에 더하는 필드(409 SLUG_RESERVED의 `suggestions`). M3-12b2 */
  extras?: Record<string, unknown>;
}

// 에러 형식은 백엔드 §4.1(ErrorResponseDto)과 같다. 에러는 공유 캐시에 남기지 않는다.
function sendError({ req, res }: Exchange, { status, code, message, latest, extras }: Failure) {
  const body: ErrorBody & Record<string, unknown> = {
    statusCode: status,
    code,
    message,
    path: (req.url ?? '').split('?')[0] ?? '',
    timestamp: new Date().toISOString(),
    ...(latest !== undefined && { latest }),
    ...extras,
  };
  sendJson(res, { status, body, cacheControl: CACHE_CONTROL.internal });
}

const NOT_FOUND: Failure = { status: 404, code: 'NOT_FOUND', message: 'Not found' };
const POST_NOT_FOUND: Failure = { status: 404, code: 'POST_NOT_FOUND', message: 'Post not found' };
const PROJECT_NOT_FOUND: Failure = {
  status: 404,
  code: 'PROJECT_NOT_FOUND',
  message: 'Project not found',
};
const UNAUTHORIZED_KEY: Failure = {
  status: 401,
  code: 'UNAUTHORIZED',
  message: 'Invalid internal key',
};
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

// Featured 글이 없는 상태(M3-12d)에서는 모든 글이 Featured가 아니다.
const isFeaturedNow = (post: InternalPost, featuredHidden: boolean) =>
  post.isFeatured && !featuredHidden;

function listPosts(query: URLSearchParams, featuredHidden = false): PostList | undefined {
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
      (featured === null || isFeaturedNow(post, featuredHidden) === (featured === 'true')),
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

// M3-20: 공개 메뉴 조회(GET /api/site-menus). 항상 5개, 모두 켜짐 — 공개 화면 시각 기준 이미지·기존 E2E가 그대로여야 한다.
// 끈 메뉴·조회 실패는 단위 테스트와 풀스택 E2E가 맡는다(공개 화면은 서버가 조회해 page.route가 닿지 않는다).
const SITE_MENUS_RESPONSE = ['HOME', 'BLOG', 'PROJECTS', 'ABOUT', 'CONTACT'].map((key) => ({
  key,
  isActive: true,
}));

// M4-T3: 공개 화면 테마 조회(GET /api/site-settings). 항상 SYSTEM — 공개 화면은 prefers-color-scheme을 따르므로
// pinTheme(색 구성 에뮬레이션)으로 라이트·다크 기준 이미지를 그대로 찍을 수 있다. LIGHT·DARK 설정은 단위 테스트와 풀스택 E2E가 맡는다.
const SITE_SETTINGS_RESPONSE = {
  publicTheme: 'SYSTEM',
  showHomeProfile: false,
  showHomeTechStacks: false,
  showHomeProjects: false,
};

// M4-06a: 공개 프로젝트·기술 스택 조회(GET /api/projects, /api/tech-stacks). 값은 모두 가짜다.
// 백엔드 계약(backend/openapi.json)과 같게 동작한다: 목록의 기술은 고른 순서의 앞 3개까지, tech 필터는 4번째 이후 기술도 포함하고
// 없는 slug면 빈 배열, featured=true만 Featured 필터(그 밖의 값은 필터 없음), home=true만 홈 노출 기술(그 밖의 값은 필터 없음).
// Home 스위치(SITE_SETTINGS_RESPONSE)는 계속 모두 꺼져 있어 기존 화면은 바뀌지 않는다.
export const HIDDEN_TECH_SLUG = 'docker'; // 어느 프로젝트에서나 4번째로만 쓰여 카드에 나오지 않는 기술
export const UNUSED_TECH_SLUG = 'redis'; // 등록만 되고 아무 프로젝트도 쓰지 않는 기술
export const MISSING_TECH_SLUG = 'no-such-tech';
export const PROJECT_CARD_TECH_LIMIT = 3;

type FixtureTech = Schemas['TechStackDto'] & { showOnHome: boolean };

// /api/tech-stacks 순서(sortOrder·id 순)이기도 하다.
const FIXTURE_TECH_ROWS: FixtureTech[] = [
  {
    name: 'TypeScript',
    slug: 'typescript',
    iconKey: 'typescript',
    category: 'Language',
    showOnHome: true,
  },
  { name: 'NestJS', slug: 'nestjs', iconKey: 'nestjs', category: 'Framework', showOnHome: true },
  {
    name: 'Next.js',
    slug: 'nextjs',
    iconKey: 'nextdotjs',
    category: 'Framework',
    showOnHome: true,
  },
  {
    name: 'PostgreSQL',
    slug: 'postgresql',
    iconKey: 'postgresql',
    category: 'DB',
    showOnHome: false,
  },
  {
    name: 'Docker',
    slug: HIDDEN_TECH_SLUG,
    iconKey: 'docker',
    category: 'Infra',
    showOnHome: false,
  },
  { name: 'Redis', slug: UNUSED_TECH_SLUG, iconKey: 'redis', category: 'DB', showOnHome: false },
];

// 공개 응답에는 홈 노출 여부를 싣지 않는다(기술 스택 응답 계약에 없는 시험용 값).
const toPublicTech = ({ name, slug, iconKey, category }: FixtureTech): Schemas['TechStackDto'] => ({
  name,
  slug,
  iconKey,
  category,
});

export const FIXTURE_TECH_STACKS: Schemas['TechStackDto'][] = FIXTURE_TECH_ROWS.map(toPublicTech);

export const PROJECT_FULL_SLUG = 'fixture-project-blog'; // 기술 4개(마지막은 카드에 안 나옴)
export const PROJECT_MINIMAL_SLUG = 'fixture-project-minimal'; // 역할·날짜 없음
export const PROJECT_LONG_SLUG = 'fixture-project-long'; // 긴 제목·요약
export const PROJECT_LONG_TITLE =
  '아주 긴 제목의 프로젝트: 카드 안에서 줄이 바뀌어도 넘치지 않아야 하는 제목 Supercalifragilisticexpialidocious';

interface FixtureProject {
  summary: Omit<Schemas['ProjectSummaryDto'], 'techStacks'>;
  /** 고른 순서의 기술 slug 전체. 목록 응답은 앞 3개만 담는다. */
  techSlugs: string[];
}

const projectSummaryOf = (
  slug: string,
  fields: Partial<Omit<Schemas['ProjectSummaryDto'], 'techStacks' | 'slug' | 'thumbnailUrl'>> & {
    title: string;
  },
  coverIndex: number,
): FixtureProject['summary'] => ({
  slug,
  summary: '',
  role: null,
  startedOn: null,
  endedOn: null,
  isFeatured: false,
  thumbnailUrl: coverUrlAt(coverIndex),
  ...fields,
});

// 응답 순서(sortOrder·id 순)대로 5개. 모두 공개 상태다.
const FIXTURE_PROJECTS: FixtureProject[] = [
  {
    summary: projectSummaryOf(
      PROJECT_FULL_SLUG,
      {
        title: 'jblog 포트폴리오 블로그',
        summary: '글과 프로젝트를 함께 보여 주는 개인 사이트',
        role: 'Full-stack',
        startedOn: '2025-03-01',
        isFeatured: true,
      },
      0,
    ),
    techSlugs: ['typescript', 'nextjs', 'nestjs', HIDDEN_TECH_SLUG],
  },
  {
    summary: projectSummaryOf(
      'fixture-project-api',
      {
        title: 'API 게이트웨이',
        summary: '요청 제한과 인증을 맡는 가짜 게이트웨이',
        role: 'Backend',
        startedOn: '2024-06-01',
        endedOn: '2024-12-31',
        isFeatured: true,
      },
      1,
    ),
    techSlugs: ['nestjs', 'postgresql'],
  },
  {
    summary: projectSummaryOf(
      PROJECT_MINIMAL_SLUG,
      { title: '역할과 날짜가 없는 프로젝트', summary: '라벨 줄이 생략되는 카드' },
      2,
    ),
    techSlugs: ['typescript'],
  },
  {
    summary: projectSummaryOf(
      PROJECT_LONG_SLUG,
      {
        title: PROJECT_LONG_TITLE,
        summary:
          '한 줄 요약도 카드 폭보다 길어서 말줄임표로 잘려야 하는 아주 아주 긴 설명 문장입니다',
        role: 'Frontend',
        startedOn: '2023-09-01',
      },
      3,
    ),
    techSlugs: ['nextjs', 'typescript'],
  },
  {
    summary: projectSummaryOf(
      'fixture-project-data',
      {
        title: '데이터 정리 도구',
        summary: '표를 정리하는 가짜 배치 도구',
        role: 'Data',
        startedOn: '2023-01-01',
        endedOn: '2023-09-30',
      },
      4,
    ),
    techSlugs: ['postgresql', 'typescript'],
  },
];

const techBySlug = (slug: string): Schemas['ProjectTechStackDto'] | undefined => {
  const row = FIXTURE_TECH_ROWS.find((tech) => tech.slug === slug);
  return row && { name: row.name, slug: row.slug, iconKey: row.iconKey };
};

function toProjectSummary({ summary, techSlugs }: FixtureProject): Schemas['ProjectSummaryDto'] {
  const techStacks = techSlugs
    .slice(0, PROJECT_CARD_TECH_LIMIT)
    .map(techBySlug)
    .filter((tech): tech is Schemas['ProjectTechStackDto'] => tech !== undefined);
  return { ...summary, techStacks };
}

function listProjects(query: URLSearchParams): Schemas['ProjectSummaryDto'][] {
  const tech = query.get('tech');
  const featuredOnly = query.get('featured') === 'true';
  return FIXTURE_PROJECTS.filter(({ summary, techSlugs }) => {
    if (featuredOnly && !summary.isFeatured) return false;
    // 필터는 카드에 안 나오는 4번째 이후 기술도 본다. 없는 slug면 아무것도 맞지 않아 빈 배열이다.
    if (tech !== null && !techSlugs.includes(tech)) return false;
    return true;
  }).map(toProjectSummary);
}

/** E2E가 기대값을 계산할 때 쓰는 응답 사본(전체 목록, 응답 순서 그대로). */
export const PROJECT_SUMMARIES: Schemas['ProjectSummaryDto'][] = listProjects(
  new URLSearchParams(),
);

/** 그 기술을 쓰는 프로젝트(4번째 이후 기술 포함). 응답 순서 그대로. */
export const projectsOfTech = (slug: string): Schemas['ProjectSummaryDto'][] =>
  listProjects(new URLSearchParams({ tech: slug }));

// ───────── 프로젝트 상세 (M4-06b) ─────────
// `/internal/projects/{slug}`는 공개 프로젝트 5개의 상세를 준다. 목록 응답(위)은 바꾸지 않아 기존 화면·기준 이미지가 그대로다.
// 상세의 기술은 목록의 앞 3개로 시작해 전부(고른 순서)를 준다. 모두 가짜 값이다.
export const PROJECT_ENDED_SLUG = 'fixture-project-api'; // 종료일이 있다 (2024.06 – 2024.12), 링크는 GitHub만
export const PROJECT_DATA_SLUG = 'fixture-project-data'; // 종료일이 있다 (2023.01 – 2023.09), 본문 헤딩 없음
export const PROJECT_MISSING_SLUG = 'no-such-project'; // 없는·비공개·삭제된 프로젝트와 같다: 404 PROJECT_NOT_FOUND
export const PROJECT_OLD_SLUG = 'fixture-project-old-slug'; // 이전 slug: 이동 없이 404 PROJECT_NOT_FOUND
/** 내부 API가 이 slug에 500 / 401로 답한다(404로 바뀌지 않고 오류로 끝나는지 보는 시험용). */
export const PROJECT_SERVER_ERROR_SLUG = 'fixture-project-error';
export const PROJECT_UNAUTHORIZED_SLUG = 'fixture-project-unauthorized';
/** 이 접두사로 시작하는 slug는 어떤 값이든 모두 채운 프로젝트(복제)로 열린다. 호출 수를 세는 시험이 새 slug를 쓰려는 용도다. */
export const PROJECT_CALL_PROBE_PREFIX = 'fixture-project-call-probe-';
/** 긴 제목 프로젝트의 마지막(4번째) 기술. 공백 없는 긴 이름이라 375px에서 넘치지 않는지 본다. 목록(앞 3개)에는 나오지 않는다. */
export const PROJECT_LONG_TECH_NAME = 'SuperLongTechnologyNameWithoutAnySpacesForOverflowChecks';
export const PROJECT_GITHUB_URL = 'https://git.example.invalid/fixture/jblog';
export const PROJECT_DEMO_URL = 'https://demo.example.invalid/fixture/jblog';
/** 내부 API 호출 수 조회(`CALLS_PATH?slug=`)에서 프로젝트 slug를 세는 키. 글 slug와 겹치지 않는다. */
export const projectCallKey = (slug: string) => `project:${slug}`;
/** 모두 채운 프로젝트 본문의 원문 조각. 렌더 결과(HTML·RSC)에는 이 문자열이 그대로 있으면 안 된다. */
export const PROJECT_RAW_FRAGMENTS = [
  '## 개요',
  '### 해결한 문제',
  '```ts',
  '| 항목 | 선택 | 이유 |',
  '- 첫째 해결 항목',
];
export const PROJECT_FULL_BODY_TEXT = '프로젝트 상세 픽스처 본문입니다'; // 모두 채운 프로젝트 본문 첫 문단의 일부
export const PROJECT_FULL_CODE_TEXT = 'describeProject'; // 코드 블록 안 식별자
export const PROJECT_FULL_HEADINGS = ['개요', '기술 선택 이유', '회고']; // h2 순서(목차 항목)
export const PROJECT_DETAIL_UPDATED_AT = '2026-12-20T03:00:00.000Z';

const PROJECT_FULL_MD = `## 개요

${PROJECT_FULL_BODY_TEXT}. 실제 프로젝트가 아니며 화면 검증에만 쓰입니다.

### 해결한 문제

- 첫째 해결 항목
- 둘째 해결 항목

## 기술 선택 이유

| 항목 | 선택 | 이유 |
|---|---|---|
| 프론트엔드 | Next.js | 서버 렌더링 |
| 백엔드 | NestJS | 구조화된 모듈 |

\`\`\`ts title="project.ts"
export function ${PROJECT_FULL_CODE_TEXT}(name: string): string {
  return \`Project: \${name}\`;
}
\`\`\`

## 회고

배운 점을 정리한 문단입니다.
`;

const PROJECT_SIMPLE_MD = `프로젝트 본문 문단입니다. 제목 없이 문단만 있습니다.

둘째 문단입니다. 목차가 만들어지지 않는 경우를 확인합니다.
`;

interface ProjectDetailExtra {
  githubUrl: string | null;
  demoUrl: string | null;
  contentMd: string | null;
  /** 목록(앞 3개)에는 없고 상세에만 더해지는 기술. */
  extraTechs?: Schemas['ProjectTechStackDto'][];
}

const NO_DETAIL_EXTRA: ProjectDetailExtra = { githubUrl: null, demoUrl: null, contentMd: null };

// 목록에 있는 5개 프로젝트의 상세 보충. 적지 않은 프로젝트(MINIMAL)는 링크·본문이 없다.
const PROJECT_DETAIL_EXTRAS: Record<string, ProjectDetailExtra> = {
  [PROJECT_FULL_SLUG]: {
    githubUrl: PROJECT_GITHUB_URL,
    demoUrl: PROJECT_DEMO_URL,
    contentMd: PROJECT_FULL_MD,
  },
  [PROJECT_ENDED_SLUG]: {
    githubUrl: PROJECT_GITHUB_URL,
    demoUrl: null,
    contentMd: PROJECT_SIMPLE_MD,
  },
  [PROJECT_LONG_SLUG]: {
    githubUrl: null,
    demoUrl: PROJECT_DEMO_URL,
    contentMd: PROJECT_FULL_MD,
    extraTechs: [{ name: PROJECT_LONG_TECH_NAME, slug: 'long-tech', iconKey: 'typescript' }],
  },
  [PROJECT_DATA_SLUG]: { githubUrl: null, demoUrl: null, contentMd: PROJECT_SIMPLE_MD },
};

function toProjectDetail(fixture: FixtureProject): Schemas['InternalProjectDetailDto'] {
  const { summary, techSlugs } = fixture;
  const extra = PROJECT_DETAIL_EXTRAS[summary.slug] ?? NO_DETAIL_EXTRA;
  const techStacks = [
    ...techSlugs
      .map(techBySlug)
      .filter((tech): tech is Schemas['ProjectTechStackDto'] => tech !== undefined),
    ...(extra.extraTechs ?? []),
  ];
  return {
    slug: summary.slug,
    title: summary.title,
    summary: summary.summary,
    role: summary.role,
    startedOn: summary.startedOn,
    endedOn: summary.endedOn,
    isFeatured: summary.isFeatured,
    thumbnailUrl: summary.thumbnailUrl,
    techStacks,
    githubUrl: extra.githubUrl,
    demoUrl: extra.demoUrl,
    contentMd: extra.contentMd,
    updatedAt: PROJECT_DETAIL_UPDATED_AT,
  };
}

/** 공개 프로젝트 5개의 상세(목록 순서). E2E가 기대값을 계산할 때 쓴다. */
export const PROJECT_DETAILS: Schemas['InternalProjectDetailDto'][] =
  FIXTURE_PROJECTS.map(toProjectDetail);

export const projectDetailOf = (slug: string): Schemas['InternalProjectDetailDto'] => {
  const detail = PROJECT_DETAILS.find((candidate) => candidate.slug === slug);
  if (!detail) throw new Error(`픽스처에 없는 프로젝트 slug: ${slug}`);
  return detail;
};

/** FIX-266: 목록(PROJECT_DETAILS) 밖에 두는 상세 전용 프로젝트. 첫 프로젝트를 바탕으로 본문만 표로 바꾼다. */
export const TABLE_PROJECT_DETAIL: Schemas['InternalProjectDetailDto'] = {
  ...PROJECT_DETAILS[0]!,
  slug: TABLE_PROJECT_SLUG,
  title: '넓은 표가 든 프로젝트',
  contentMd: `## ${WIDE_TABLE_HEADING}\n\n${WIDE_TABLE_MD}\n\n${AFTER_TABLE_TEXT}.\n`,
};

function findProjectDetail(slug: string): Schemas['InternalProjectDetailDto'] | undefined {
  const listed = [...PROJECT_DETAILS, TABLE_PROJECT_DETAIL].find((detail) => detail.slug === slug);
  if (listed) return listed;
  const [template] = PROJECT_DETAILS;
  return slug.startsWith(PROJECT_CALL_PROBE_PREFIX) && template ? { ...template, slug } : undefined;
}

// M4-09b: 기술스택은 About용(기본)·프로젝트용 두 목록이다. 픽스처는 두 목록에 같은 기술을 담아 기존 화면을 그대로 둔다.
// 다른 점은 백엔드 계약대로 하나뿐이다: scope=PROJECT 기술은 showOnHome이 항상 false라 home=true로 거르면 빈 배열이다.
// PROJECT가 아닌 값·생략·반복 키는 About 목록이다.
function listTechStacks(query: URLSearchParams): Schemas['TechStackDto'][] {
  const homeOnly = query.get('home') === 'true';
  const projectScope = query.getAll('scope').length === 1 && query.get('scope') === 'PROJECT';
  return FIXTURE_TECH_ROWS.filter((tech) => !homeOnly || (!projectScope && tech.showOnHome)).map(
    toPublicTech,
  );
}

// M4-07a: 공개 프로필·경력 조회(GET /api/profile, /api/experiences). 값은 모두 가짜다.
// Home 스위치(SITE_SETTINGS_RESPONSE)는 계속 꺼져 있다. M4-07b부터 Footer·글 하단 작성자 소개도 이 값을 쓴다(모든 공개 화면에 Footer가 있다).
// 프로필 없음(404 PROFILE_NOT_FOUND)은 풀스택 E2E가, 조회 실패(4xx·5xx·연결 실패)는 단위 테스트가 맡는다(공개 화면은 서버가 조회해 page.route가 닿지 않고, 성공 응답은 프론트 데이터 캐시에 남아 실패를 가린다).
export const PROFILE_BIO_LINES = [
  '서버와 데이터베이스를 중심으로 일하는 더미 개발자입니다.',
  '읽기 좋은 코드와 작은 함수를 좋아하고, 문서로 남기는 습관을 지킵니다.',
  '이 소개문은 픽스처 값이며 실제 사람과 관련이 없습니다. 줄바꿈이 그대로 보여야 합니다.',
  '메타데이터 설명은 이 소개문의 앞 160자만 쓰므로, 이 마지막 줄의 뒷부분은 설명에 들어가지 않습니다. 끝.',
] as const;
// 앞 160자 안에 줄바꿈이 있고 160자를 넘는 길이라, 메타 설명의 줄바꿈 치환·자르기를 함께 볼 수 있다.
export const PROFILE_BIO = PROFILE_BIO_LINES.join('\n');
// 375px에서 한 줄에 들어가지 않는 이메일(공백이 없어 줄바꿈 후보가 없다).
export const PROFILE_EMAIL = 'very.long.fixture.address.for.overflow.checks@subdomain.example.com';
// M4-07b: Footer 소개 칸에 그대로 들어가는 값이다. 줄바꿈이 있어 "공백으로 이어 보인다"를, 280px 칸 폭에서 여러 줄로 이어지는 것을 함께 본다.
export const PROFILE_INTRO =
  '서버와 데이터를 다루는 더미 개발자입니다.\n읽기 좋은 코드와 기록을 남깁니다.';
export const PROFILE_RESUME_URL = 'https://resume.example.invalid/fixture-resume.pdf';
// API 순서를 그대로 보여 주는지 보려고 일부러 type 이름 순서가 아니다.
export const PROFILE_SOCIAL_LINKS: Schemas['SocialLinkDto'][] = [
  { type: 'github', url: 'https://github.example.invalid/fixture' },
  { type: 'x', url: 'https://x.example.invalid/fixture' },
  { type: 'linkedin', url: 'https://linkedin.example.invalid/in/fixture' },
  { type: 'youtube', url: 'https://youtube.example.invalid/@fixture' },
  { type: 'website', url: 'https://site.example.invalid/' },
];

export const FIXTURE_PROFILE: Schemas['ProfileDto'] = {
  name: 'Fixture Kim',
  title: 'Backend Developer',
  headline: '더미 **헤드라인**',
  intro: PROFILE_INTRO,
  bio: PROFILE_BIO,
  email: PROFILE_EMAIL,
  avatarUrl: null,
  resumeUrl: PROFILE_RESUME_URL,
  socialLinks: PROFILE_SOCIAL_LINKS,
};

export const EXPERIENCE_LONG_COMPANY = 'Supercalifragilisticexpialidocious-Fixture-Laboratories';
export const EXPERIENCE_LONG_ROLE = 'Principal Distributed-Systems Reliability Engineer';
export const EXPERIENCE_NO_LOGO_COMPANY = 'Fixture Works';

/** 목록 순서(API 순서) 그대로다. 진행 중 → 로고 없음 → 여러 줄 긴 설명 → 긴 회사 이름. */
export const FIXTURE_EXPERIENCES: Schemas['ExperienceDto'][] = [
  {
    id: 11,
    company: 'Fixture Labs',
    role: 'Senior Backend Developer',
    startedOn: '2024-03-01',
    endedOn: null,
    logoUrl: coverUrlAt(0),
    description: '결제 서비스의 API를 설계하고 운영했습니다.',
  },
  {
    id: 12,
    company: EXPERIENCE_NO_LOGO_COMPANY,
    role: 'Backend Developer',
    startedOn: '2021-09-01',
    endedOn: '2024-02-28',
    logoUrl: null,
    description: '로고 없이 등록한 경력입니다.',
  },
  {
    id: 13,
    company: 'Fixture Systems',
    role: 'Software Engineer',
    startedOn: '2019-01-01',
    endedOn: '2019-01-31',
    logoUrl: coverUrlAt(1),
    description: [
      '첫째 줄: 배치 작업을 정리해 실행 시간을 줄였습니다.',
      '둘째 줄: 장애 대응 문서를 새로 만들고 온콜 체계를 갖췄습니다.',
      '',
      '넷째 줄: 설명이 길어도 잘리지 않고 전부 보여야 합니다. 이 문장은 일부러 길게 써서 좁은 화면에서도 여러 줄로 이어지게 합니다.',
    ].join('\n'),
  },
  {
    id: 14,
    company: EXPERIENCE_LONG_COMPANY,
    role: EXPERIENCE_LONG_ROLE,
    startedOn: '2017-05-01',
    endedOn: '2018-12-31',
    logoUrl: coverUrlAt(2),
    description: '긴 회사 이름이 좁은 화면에서 넘치지 않는지 보는 경력입니다.',
  },
];

// 요청과 상관없이 같은 값을 돌려주는 공개 조회.
const PUBLIC_STATIC_RESPONSES: Record<string, unknown> = {
  '/api/categories': CATEGORIES_RESPONSE,
  '/api/tags': TAGS_RESPONSE,
  '/api/site-menus': SITE_MENUS_RESPONSE,
  '/api/site-settings': SITE_SETTINGS_RESPONSE,
  '/api/profile': FIXTURE_PROFILE,
  '/api/experiences': FIXTURE_EXPERIENCES,
};

// 쿼리(featured·tech·home)에 따라 달라지는 공개 조회.
const PUBLIC_QUERY_RESPONSES: Record<string, (query: URLSearchParams) => unknown> = {
  '/api/projects': listProjects,
  '/api/tech-stacks': listTechStacks,
};

function handlePublicApi(exchange: Exchange, pathname: string, query: URLSearchParams) {
  const { res } = exchange;
  const ok = (body: unknown, cacheControl: string = CACHE_CONTROL.public) =>
    sendJson(res, { status: 200, body, cacheControl });

  if (pathname === '/api/posts' && handleHookTag(exchange, query)) return;
  if (pathname === '/api/posts') {
    const key = query.toString();
    exchange.listCalls.set(key, (exchange.listCalls.get(key) ?? 0) + 1);
    const list = listPosts(query, exchange.featuredHidden);
    return list ? ok(list) : sendError(exchange, INVALID_QUERY);
  }
  const queryResponse = PUBLIC_QUERY_RESPONSES[pathname];
  if (queryResponse) return ok(queryResponse(query));
  if (pathname in PUBLIC_STATIC_RESPONSES) return ok(PUBLIC_STATIC_RESPONSES[pathname]);
  if (pathname === '/api/search') return handleSearch(exchange, query);

  const slug = slugAfter(pathname, '/api/posts/');
  if (slug === undefined) return sendError(exchange, NOT_FOUND);
  return handlePublicPost(exchange, slug);
}

// 프로젝트 상세(M4-06b): 키 검사가 먼저이고, 없는·이전 slug는 이동 없이 404다.
function handleInternalProject(exchange: Exchange, slug: string, internalKey: string) {
  const { req, res, calls } = exchange;
  const key = projectCallKey(slug);
  calls.set(key, (calls.get(key) ?? 0) + 1);
  if (req.headers[INTERNAL_KEY_HEADER] !== internalKey)
    return sendError(exchange, UNAUTHORIZED_KEY);
  if (slug === PROJECT_SERVER_ERROR_SLUG) return sendError(exchange, INTERNAL_ERROR);
  if (slug === PROJECT_UNAUTHORIZED_SLUG) return sendError(exchange, UNAUTHORIZED_KEY);
  const project = findProjectDetail(slug);
  if (!project) return sendError(exchange, PROJECT_NOT_FOUND);
  const body: Schemas['InternalProjectDto'] = { project };
  return sendJson(res, { status: 200, body, cacheControl: CACHE_CONTROL.internal });
}

function handleInternalApi(exchange: Exchange, pathname: string, internalKey: string) {
  const { req, res, calls } = exchange;
  const projectSlug = slugAfter(pathname, '/internal/projects/');
  if (projectSlug !== undefined) return handleInternalProject(exchange, projectSlug, internalKey);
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

// 문서 흉내(M4-U8a): 시험 도구·업로드가 만든 문서의 주소 `document-<n>.pdf`는 아주 작은 PDF 하나로 답한다(내용은 같다).
const DOCUMENT_FILE_PATTERN = /^document-\d+\.pdf$/;
const FIXTURE_PDF = Buffer.from(
  '%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

// GIF 흉내(M4-U8a 검증): 다운로드 시험이 "저장된 파일이 GIF"인 경우를 실제 파일로 받도록 `anim-<n>.gif`는 1x1 GIF 하나로 답한다.
// (page.route로 만든 응답은 `<a download>`가 취소되어 쓸 수 없다.)
const GIF_FILE_PATTERN = /^anim-\d+\.gif$/;
const FIXTURE_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);

function handleFixtureGif(exchange: Exchange) {
  const { req, res } = exchange;
  res.writeHead(200, {
    'Content-Type': 'image/gif',
    'Content-Length': FIXTURE_GIF.length,
    'Cache-Control': CACHE_CONTROL.upload,
  });
  res.end(req.method === 'HEAD' ? undefined : FIXTURE_GIF);
}

function handleFixturePdf(exchange: Exchange) {
  const { req, res } = exchange;
  res.writeHead(200, {
    'Content-Type': 'application/pdf',
    'Content-Length': FIXTURE_PDF.length,
    'Cache-Control': CACHE_CONTROL.upload,
  });
  res.end(req.method === 'HEAD' ? undefined : FIXTURE_PDF);
}

function handleUpload(exchange: Exchange, pathname: string) {
  const { req, res } = exchange;
  const file = path.basename(pathname);
  if (pathname.startsWith(UPLOADS_PREFIX) && DOCUMENT_FILE_PATTERN.test(file)) {
    return handleFixturePdf(exchange);
  }
  if (pathname.startsWith(UPLOADS_PREFIX) && GIF_FILE_PATTERN.test(file)) {
    return handleFixtureGif(exchange);
  }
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

// ───────────────────────── 관리자 글 (M3-11) ─────────────────────────
// 픽스처 E2E가 글 목록·에디터의 요청 모양을 확인할 수 있게 계약(openapi.json)과 같은 상태 코드·응답 모양을 흉내 낸다.
// - 목록(GET /api/admin/posts)은 고정 행(ADMIN_LIST_ROWS)만 돌려준다. 병렬 테스트가 만든 글이 섞이지 않게 한다.
//   고정 행의 발행·비공개·삭제는 저장하지 않고 결과만 돌려준다(목록이 늘 같다).
// - 에디터용 글은 테스트마다 시험 도구(POST /__fixture/admin-posts)나 생성 API로 새로 만든다. 이 글은 서버 인스턴스의
//   메모리에 저장되고 버전·작업본 규칙(백엔드 §5.1)을 따른다. 테스트끼리 같은 글을 쓰지 않으므로 병렬 실행에도 안전하다.
// - 인증은 다른 관리자 경로처럼 jb_at이 "있는지"만 보고, GET이 아니면 CSRF 헤더를 요구한다.

type AdminPost = Schemas['AdminPostDto'];
type PostDraft = Schemas['PostDraftDto'];
type AdminPostDetail = Schemas['AdminPostDetailDto'];
type AdminPostSummary = Schemas['AdminPostSummaryDto'];
type AdminPostList = Schemas['AdminPostListResponseDto'];
type AdminPostState = AdminPost['state'];

export const ADMIN_POSTS_PATH = '/api/admin/posts';
export const ADMIN_CATEGORIES_PATH = '/api/admin/categories';
/** 시험 도구: 에디터용 글을 새로 만든다. 본문 `{ state, withDraft?, title?, contentMd? }` → 201 AdminPostDetailDto. 계약에 없다. */
export const ADMIN_SEED_PATH = '/__fixture/admin-posts';

const ADMIN_LIST_DEFAULT_SIZE = 20;
const ADMIN_LIST_STATUSES = ['all', 'published', 'draft', 'scheduled', 'editing'] as const;
type AdminListStatus = (typeof ADMIN_LIST_STATUSES)[number];
const MAX_TITLE_LENGTH = 200;
const MAX_EXCERPT_LENGTH = 300;
const SLUG_PATTERN = /^[a-z0-9-]+$/;
const FIRST_STORED_POST_ID = 1000;
const HOUR_MS = 60 * 60 * 1000;
const LIST_UPDATED_BASE = Date.parse('2026-12-01T09:00:00.000Z');

// M3-17에서 AdminCategoryDto에 순서·활성·글 수가 더해졌다. 에디터의 카테고리 선택은 id·name만 쓰므로
// 글 수는 계산하지 않고 0으로 둔다(카테고리 관리 화면 픽스처는 M3-18에서 정한다).
export const ADMIN_CATEGORIES: Schemas['AdminCategoryDto'][] = CATEGORY_ORDER.map((ref, index) => ({
  id: index + 1,
  name: ref.name,
  slug: ref.slug,
  sortOrder: index,
  isActive: true,
  postCount: 0,
  draftOnlyCount: 0,
}));

/** 목록 고정 행 중 시험에 쓰는 글의 id. `conflict`는 발행·비공개·삭제가 항상 409다. */
export const ADMIN_LIST_IDS = {
  draft: 1,
  published: 2,
  editing: 3,
  scheduled: 4,
  conflict: 5,
  searchable: 6,
} as const;
export const ADMIN_LIST_SEARCH_QUERY = '캐시';

interface AdminListRow {
  id: number;
  title: string;
  state: AdminPostState;
  hasDraft: boolean;
  version: number;
  publishedAt: string | null;
  categoryIndex: number | null;
}

const FILLER_ROW_COUNT = 19;
const FILLER_STATES: AdminPostState[] = ['DRAFT', 'PUBLISHED', 'PUBLISHED', 'SCHEDULED'];

const fillerRow = (offset: number): AdminListRow => {
  const state = FILLER_STATES[offset % FILLER_STATES.length]!;
  return {
    id: ADMIN_LIST_IDS.searchable + 1 + offset,
    title: `목록 채우기 글 ${offset + 1}`,
    state,
    hasDraft: state === 'PUBLISHED' && offset % 3 === 0,
    version: 1 + (offset % 4),
    publishedAt:
      state === 'DRAFT'
        ? null
        : state === 'SCHEDULED'
          ? '2027-01-15T00:00:00.000Z'
          : '2026-11-20T09:00:00.000Z',
    categoryIndex: offset % 2 === 0 ? offset % ADMIN_CATEGORIES.length : null,
  };
};

// 최근 수정순(API 고정 순서). id가 작을수록 최근에 수정한 글이다. 모두 25개라 20개씩이면 2페이지다.
export const ADMIN_LIST_ROWS: AdminListRow[] = [
  {
    id: ADMIN_LIST_IDS.draft,
    title: '픽스처 초안 글',
    state: 'DRAFT',
    hasDraft: false,
    version: 2,
    publishedAt: null,
    categoryIndex: 0,
  },
  {
    id: ADMIN_LIST_IDS.published,
    title: '픽스처 발행 글',
    state: 'PUBLISHED',
    hasDraft: false,
    version: 3,
    publishedAt: '2026-11-30T16:30:00.000Z',
    categoryIndex: 1,
  },
  {
    id: ADMIN_LIST_IDS.editing,
    title: '픽스처 편집 중 글',
    state: 'PUBLISHED',
    hasDraft: true,
    version: 4,
    publishedAt: '2026-11-28T03:00:00.000Z',
    categoryIndex: null,
  },
  {
    id: ADMIN_LIST_IDS.scheduled,
    title: '픽스처 예약 글',
    state: 'SCHEDULED',
    hasDraft: false,
    version: 1,
    publishedAt: '2027-01-01T00:00:00.000Z',
    categoryIndex: 2,
  },
  {
    id: ADMIN_LIST_IDS.conflict,
    title: '충돌 재현 글',
    state: 'DRAFT',
    hasDraft: false,
    version: 1,
    publishedAt: null,
    categoryIndex: null,
  },
  {
    id: ADMIN_LIST_IDS.searchable,
    title: '캐시 전략 메모',
    state: 'DRAFT',
    hasDraft: false,
    version: 1,
    publishedAt: null,
    categoryIndex: 3,
  },
  ...Array.from({ length: FILLER_ROW_COUNT }, (_, offset) => fillerRow(offset)),
];

const updatedAtOf = (row: AdminListRow) =>
  new Date(LIST_UPDATED_BASE - row.id * HOUR_MS).toISOString();
// 작업본은 공개본을 고친 뒤에 저장한 것이라 글의 수정 시각보다 30분 늦다.
const draftUpdatedAtOf = (row: AdminListRow) =>
  new Date(LIST_UPDATED_BASE - row.id * HOUR_MS + HOUR_MS / 2).toISOString();
const categoryAt = (index: number | null) => (index === null ? null : ADMIN_CATEGORIES[index]!);
const slugOfRow = (row: AdminListRow) => `fixture-admin-post-${row.id}`;

function toAdminSummary(row: AdminListRow): AdminPostSummary {
  const category = categoryAt(row.categoryIndex);
  return {
    id: row.id,
    slug: slugOfRow(row),
    title: row.title,
    state: row.state,
    hasDraft: row.hasDraft,
    draftUpdatedAt: row.hasDraft ? draftUpdatedAtOf(row) : null,
    isFeatured: false,
    publishedAt: row.publishedAt,
    updatedAt: updatedAtOf(row),
    version: row.version,
    category: category && { name: category.name, slug: category.slug },
  };
}

const tagRefOf = (name: string) => ({
  name,
  slug: name.trim().toLowerCase().replace(/\s+/g, '-'),
});

function adminPostOfRow(row: AdminListRow): AdminPost {
  return {
    id: row.id,
    slug: slugOfRow(row),
    title: row.title,
    excerpt: `${row.title} 요약`,
    contentMd: `## ${row.title}\n\n픽스처 관리자 본문입니다.`,
    coverImageUrl: null,
    categoryId: categoryAt(row.categoryIndex)?.id ?? null,
    tags: [tagRefOf('픽스처')],
    isFeatured: false,
    seoTitle: null,
    seoDescription: null,
    state: row.state,
    publishedAt: row.publishedAt,
    readingMinutes: 1,
    version: row.version,
    createdAt: updatedAtOf(row),
    updatedAt: updatedAtOf(row),
  };
}

function draftOf(post: AdminPost, overrides: Partial<PostDraft> = {}): PostDraft {
  return {
    draftId: randomUUID(),
    baseVersion: post.version,
    version: 1,
    title: `${post.title} (작업본)`,
    excerpt: post.excerpt,
    contentMd: `${post.contentMd}\n\n작업본에만 있는 문단입니다.`,
    coverImageUrl: post.coverImageUrl,
    categoryId: post.categoryId,
    tags: post.tags.map((tag) => tag.name),
    seoTitle: post.seoTitle,
    seoDescription: post.seoDescription,
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function rowDetail(row: AdminListRow): AdminPostDetail {
  const post = adminPostOfRow(row);
  return { post, draft: row.hasDraft ? draftOf(post, { draftId: FIXED_ROW_DRAFT_ID }) : null };
}
const FIXED_ROW_DRAFT_ID = '3f0c9a5e-1b2d-4c3e-8f4a-5b6c7d8e9f01';

interface StoredPost {
  post: AdminPost;
  draft: PostDraft | null;
}

export interface AdminPostStore {
  posts: Map<number, StoredPost>;
  nextId: number;
  /** 주소를 바꾸면서 남은 이전 주소(영구 예약, 이전 주소 → 새 주소 이동용). M3-12b2 */
  retiredSlugs: Set<string>;
}

export const createAdminPostStore = (): AdminPostStore => ({
  posts: new Map(),
  nextId: FIRST_STORED_POST_ID,
  retiredSlugs: new Set(),
});

// 충돌 409는 계약(PostConflictErrorDto)대로 서버의 지금 상태 `latest`를 싣는다. 저장된 글이 없는 목록 고정 행은 싣지 않는다(M3-12b1).
const conflict = (code: string, stored?: StoredPost): Failure => ({
  status: 409,
  code,
  message: code,
  ...(stored && { latest: { post: stored.post, draft: stored.draft } satisfies AdminPostDetail }),
});
const invalid = (message: string): Failure => ({ status: 400, code: 'VALIDATION_FAILED', message });

type JsonBody = Record<string, unknown>;

/** 응답 결과: 성공(상태·본문) 또는 실패. */
type AdminResult = { status: number; body?: unknown } | { failure: Failure };

const ok = (body: unknown, status = 200): AdminResult => ({ status, body });
const fail = (failure: Failure): AdminResult => ({ failure });

function listAdminPosts(query: URLSearchParams): AdminResult {
  const page = positiveInt(query, { name: 'page', fallback: 1 });
  const size = positiveInt(query, {
    name: 'size',
    fallback: ADMIN_LIST_DEFAULT_SIZE,
    max: MAX_PAGE_SIZE,
  });
  const status = (query.get('status') ?? 'all') as AdminListStatus;
  if (page === undefined || size === undefined || !ADMIN_LIST_STATUSES.includes(status)) {
    return fail(INVALID_QUERY);
  }
  const q = (query.get('q') ?? '').trim().toLowerCase();
  const matchesStatus: Record<AdminListStatus, (row: AdminListRow) => boolean> = {
    all: () => true,
    published: (row) => row.state === 'PUBLISHED',
    draft: (row) => row.state === 'DRAFT',
    scheduled: (row) => row.state === 'SCHEDULED',
    editing: (row) => row.hasDraft,
  };
  const rows = ADMIN_LIST_ROWS.filter(
    (row) => matchesStatus[status](row) && (q === '' || row.title.toLowerCase().includes(q)),
  );
  const start = (page - 1) * size;
  const body: AdminPostList = {
    items: rows.slice(start, start + size).map(toAdminSummary),
    page,
    size,
    totalItems: rows.length,
    totalPages: Math.ceil(rows.length / size),
  };
  return ok(body);
}

const NULLABLE_TEXT_FIELDS = ['excerpt', 'coverImageUrl', 'seoTitle', 'seoDescription'] as const;

// 보낸 필드만 반영한다. null = 비우기(M3-11a).
function validateTitle(title: unknown, requireTitle: boolean): Failure | undefined {
  if (title === undefined) return requireTitle ? invalid('title is required') : undefined;
  if (typeof title !== 'string' || title.length < 1) return invalid('title must not be empty');
  return title.length > MAX_TITLE_LENGTH ? invalid('title too long') : undefined;
}

const isValidSlug = (slug: unknown) =>
  slug === undefined || (typeof slug === 'string' && SLUG_PATTERN.test(slug));

function validateContent(body: JsonBody, { requireTitle }: { requireTitle: boolean }) {
  const titleFailure = validateTitle(body.title, requireTitle);
  if (titleFailure) return titleFailure;
  if (typeof body.excerpt === 'string' && body.excerpt.length > MAX_EXCERPT_LENGTH) {
    return invalid('excerpt too long');
  }
  if (!isValidSlug(body.slug)) return invalid('slug must match ^[a-z0-9-]+$');
  if (body.tags !== undefined && !Array.isArray(body.tags)) return invalid('tags must be an array');
  return undefined;
}

function applyContent<T extends AdminPost | PostDraft>(
  target: T,
  body: JsonBody,
  tagsAsRefs: boolean,
): T {
  const next: T = { ...target };
  const writable = next as unknown as JsonBody;
  if (typeof body.title === 'string') writable.title = body.title;
  if (typeof body.contentMd === 'string') writable.contentMd = body.contentMd;
  for (const field of NULLABLE_TEXT_FIELDS) {
    if (field in body) writable[field] = (body[field] as string | null) ?? null;
  }
  if ('categoryId' in body) writable.categoryId = (body.categoryId as number | null) ?? null;
  if (Array.isArray(body.tags)) {
    const names = (body.tags as string[]).map(String);
    writable.tags = tagsAsRefs ? names.map(tagRefOf) : names;
  }
  writable.updatedAt = new Date().toISOString();
  return next;
}

function createStoredPost(store: AdminPostStore, body: JsonBody): AdminResult {
  const invalidBody = validateContent(body, { requireTitle: true });
  if (invalidBody) return fail(invalidBody);
  const id = store.nextId++;
  const now = new Date().toISOString();
  const base: AdminPost = {
    id,
    slug: typeof body.slug === 'string' ? body.slug : `fixture-created-${id}`,
    title: '',
    excerpt: null,
    contentMd: '',
    coverImageUrl: null,
    categoryId: null,
    tags: [],
    isFeatured: body.isFeatured === true,
    seoTitle: null,
    seoDescription: null,
    state: 'DRAFT',
    publishedAt: null,
    readingMinutes: 1,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
  const stored: StoredPost = { post: applyContent(base, body, true), draft: null };
  store.posts.set(id, stored);
  return ok(stored satisfies AdminPostDetail, 201);
}

function seedStoredPost(store: AdminPostStore, body: JsonBody): AdminResult {
  const state = (body.state ?? 'DRAFT') as AdminPostState;
  if (!['DRAFT', 'PUBLISHED', 'SCHEDULED'].includes(state)) return fail(invalid('unknown state'));
  const id = store.nextId++;
  const title = typeof body.title === 'string' ? body.title : `픽스처 에디터 글 ${id}`;
  const now = new Date().toISOString();
  const publishedAt = {
    DRAFT: null,
    PUBLISHED: '2026-11-30T16:30:00.000Z',
    SCHEDULED: '2027-02-01T00:00:00.000Z',
  }[state];
  const post: AdminPost = {
    id,
    slug: `fixture-editor-${id}`,
    title,
    excerpt: `${title} 요약`,
    contentMd:
      typeof body.contentMd === 'string'
        ? body.contentMd
        : `## ${title}\n\n픽스처 에디터 본문입니다.`,
    coverImageUrl: null,
    categoryId: ADMIN_CATEGORIES[0]!.id,
    tags: [tagRefOf('픽스처')],
    isFeatured: false,
    seoTitle: null,
    seoDescription: null,
    state,
    publishedAt,
    readingMinutes: 1,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
  const stored: StoredPost = {
    post,
    draft: body.withDraft === true && state !== 'DRAFT' ? draftOf(post) : null,
  };
  store.posts.set(id, stored);
  return ok(stored satisfies AdminPostDetail, 201);
}

const bump = (post: AdminPost, changes: Partial<AdminPost> = {}): AdminPost => ({
  ...post,
  ...changes,
  version: post.version + 1,
  updatedAt: new Date().toISOString(),
});

function patchDraftPost(stored: StoredPost, body: JsonBody): AdminResult {
  if (stored.post.state !== 'DRAFT') return fail(conflict('POST_NOT_DRAFT'));
  if (body.expectedVersion !== stored.post.version) {
    return fail(conflict('VERSION_CONFLICT', stored));
  }
  const invalidBody = validateContent(body, { requireTitle: false });
  if (invalidBody) return fail(invalidBody);
  const changed = applyContent(stored.post, body, true);
  stored.post = bump(changed, {
    ...(typeof body.slug === 'string' && { slug: body.slug }),
    ...(typeof body.isFeatured === 'boolean' && { isFeatured: body.isFeatured }),
  });
  return ok(stored satisfies AdminPostDetail);
}

function saveRevisionDraft(stored: StoredPost, body: JsonBody): AdminResult {
  if (stored.post.state === 'DRAFT') return fail(conflict('POST_NOT_PUBLISHED'));
  const invalidBody = validateContent(body, { requireTitle: true });
  if (invalidBody) return fail(invalidBody);
  const { draft } = stored;
  if (!draft) {
    if (body.draftId !== undefined) return fail(conflict('DRAFT_REPLACED', stored));
    if (body.expectedPostVersion !== stored.post.version) {
      return fail(conflict('POST_CHANGED', stored));
    }
    stored.draft = applyContent(draftOf(stored.post), body, false);
    return ok(stored satisfies AdminPostDetail);
  }
  if (body.draftId === undefined) return fail(conflict('DRAFT_EXISTS', stored));
  if (body.draftId !== draft.draftId) return fail(conflict('DRAFT_REPLACED', stored));
  if (body.expectedVersion !== draft.version) return fail(conflict('VERSION_CONFLICT', stored));
  stored.draft = { ...applyContent(draft, body, false), version: draft.version + 1 };
  return ok(stored satisfies AdminPostDetail);
}

function discardRevisionDraft(stored: StoredPost, query: URLSearchParams): AdminResult {
  const { draft } = stored;
  if (!draft || query.get('draftId') !== draft.draftId) {
    return fail(conflict('DRAFT_REPLACED', stored));
  }
  if (Number(query.get('expectedVersion')) !== draft.version) {
    return fail(conflict('VERSION_CONFLICT', stored));
  }
  stored.draft = null;
  return ok(stored satisfies AdminPostDetail);
}

// 작업본을 만든 뒤 공개본이 바뀌었으면 막는다. 강제 발행(force)은 사용자가 확인창에서 본 공개본 버전(confirmedPostVersion)이
// 지금 공개본 버전과 같을 때만 통과한다(백엔드 §5.1 강제 발행). 그사이 또 바뀌었으면 다시 DRAFT_BASE_OUTDATED(재확인).
function isBaseOutdated(stored: StoredPost, draft: PostDraft, body: JsonBody): boolean {
  if (body.force === true) return body.confirmedPostVersion !== stored.post.version;
  return draft.baseVersion !== stored.post.version;
}

function publishRevisionDraft(stored: StoredPost, body: JsonBody): AdminResult {
  const { draft } = stored;
  if (!draft || body.draftId !== draft.draftId) return fail(conflict('DRAFT_REPLACED', stored));
  if (body.expectedVersion !== draft.version) return fail(conflict('VERSION_CONFLICT', stored));
  if (isBaseOutdated(stored, draft, body)) return fail(conflict('DRAFT_BASE_OUTDATED', stored));
  const { title, excerpt, contentMd, coverImageUrl, categoryId, seoTitle, seoDescription } = draft;
  stored.post = bump(stored.post, {
    title,
    excerpt,
    contentMd,
    coverImageUrl,
    categoryId,
    seoTitle,
    seoDescription,
    tags: draft.tags.map(tagRefOf),
  });
  stored.draft = null;
  return ok(stored satisfies AdminPostDetail);
}

function publishPost(stored: StoredPost, body: JsonBody): AdminResult {
  if (stored.post.state !== 'DRAFT') return fail(conflict('POST_ALREADY_PUBLISHED'));
  if (body.expectedVersion !== stored.post.version) {
    return fail(conflict('VERSION_CONFLICT', stored));
  }
  const requested = typeof body.publishedAt === 'string' ? Date.parse(body.publishedAt) : NaN;
  const scheduled = Number.isFinite(requested) && requested > Date.now();
  stored.post = bump(stored.post, {
    state: scheduled ? 'SCHEDULED' : 'PUBLISHED',
    publishedAt: scheduled ? new Date(requested).toISOString() : new Date().toISOString(),
  });
  return ok(stored satisfies AdminPostDetail);
}

// 공개본만 바꾸는 즉시 반영 필드(M3-12b2 화면 전). Post.version이 오르고 작업본은 그대로다. 테스트가 "공개본이 바뀐" 상황을 만든다.
function setFeatured(stored: StoredPost, body: JsonBody): AdminResult {
  if (body.expectedVersion !== stored.post.version) {
    return fail(conflict('VERSION_CONFLICT', stored));
  }
  if (typeof body.isFeatured !== 'boolean') return fail(invalid('isFeatured must be a boolean'));
  stored.post = bump(stored.post, { isFeatured: body.isFeatured });
  return ok(stored satisfies AdminPostDetail);
}

// 비공개(백엔드 §5.1): 작업본이 없으면 { expectedVersion }만, 있으면 mergeDraft·draftId·expectedDraftVersion을 모두 보내야 한다.
// 합침은 작업본을 만든 뒤 공개본이 바뀌었으면(또는 force인데 확인한 공개본 version이 지금과 다르면) DRAFT_BASE_OUTDATED다.
// 어느 쪽이든 Post.version은 한 번만 오르고 작업본은 없어진다. publishedAt·isFeatured는 그대로 둔다.
const DRAFT_HANDLING_KEYS = [
  'mergeDraft',
  'draftId',
  'expectedDraftVersion',
  'force',
  'confirmedPostVersion',
] as const;

function unpublishValidation(body: JsonBody): Failure | undefined {
  if (!Number.isInteger(body.expectedVersion)) return invalid('expectedVersion is required');
  if (
    body.mergeDraft === false &&
    (body.force !== undefined || body.confirmedPostVersion !== undefined)
  ) {
    return invalid('force and confirmedPostVersion are only allowed with mergeDraft=true');
  }
  if (body.force === true && body.confirmedPostVersion === undefined) {
    return invalid('force=true requires confirmedPostVersion');
  }
  if (body.force !== true && body.confirmedPostVersion !== undefined) {
    return invalid('confirmedPostVersion is only allowed with force=true');
  }
  return undefined;
}

function draftMismatch(draft: PostDraft, body: JsonBody): string | undefined {
  if (body.draftId !== draft.draftId) return 'DRAFT_REPLACED';
  return body.expectedDraftVersion === draft.version ? undefined : 'VERSION_CONFLICT';
}

function unpublishWithDraft(stored: StoredPost, draft: PostDraft, body: JsonBody): AdminResult {
  const handled = ['mergeDraft', 'draftId', 'expectedDraftVersion'].every(
    (key) => body[key] !== undefined,
  );
  if (!handled) return fail(conflict('DRAFT_EXISTS', stored));
  const mismatch = draftMismatch(draft, body);
  if (mismatch) return fail(conflict(mismatch, stored));
  if (body.mergeDraft !== true) return unpublishApplied(stored, {});
  if (isBaseOutdated(stored, draft, body)) return fail(conflict('DRAFT_BASE_OUTDATED', stored));
  const { title, excerpt, contentMd, coverImageUrl, categoryId, seoTitle, seoDescription } = draft;
  const merged = {
    title,
    excerpt,
    contentMd,
    coverImageUrl,
    categoryId,
    seoTitle,
    seoDescription,
    tags: draft.tags.map(tagRefOf),
  };
  return unpublishApplied(stored, merged);
}

function unpublishApplied(stored: StoredPost, changes: Partial<AdminPost>): AdminResult {
  stored.post = bump(stored.post, { ...changes, state: 'DRAFT' });
  stored.draft = null;
  return ok(stored satisfies AdminPostDetail);
}

function unpublishPost(stored: StoredPost, body: JsonBody): AdminResult {
  const invalidBody = unpublishValidation(body);
  if (invalidBody) return fail(invalidBody);
  if (stored.post.state === 'DRAFT') return fail(conflict('POST_NOT_PUBLISHED', stored));
  if (body.expectedVersion !== stored.post.version) {
    return fail(conflict('VERSION_CONFLICT', stored));
  }
  if (stored.draft) return unpublishWithDraft(stored, stored.draft, body);
  if (DRAFT_HANDLING_KEYS.some((key) => body[key] !== undefined)) {
    return fail(invalid('mergeDraft and draft fields are not allowed without a draft'));
  }
  return unpublishApplied(stored, {});
}

// ───────── 주소·예약 시각 즉시 반영 (M3-12b2, 백엔드 §5.1) ─────────

const SLUG_SUGGESTION_COUNT = 3;

/** 현재·이전 주소와 목록 고정 행의 주소는 모두 예약돼 있다(사용한 주소는 다시 쓸 수 없다). */
function reservedSlugs(store: AdminPostStore): Set<string> {
  const reserved = new Set(store.retiredSlugs);
  for (const { post } of store.posts.values()) reserved.add(post.slug);
  for (const row of ADMIN_LIST_ROWS) reserved.add(slugOfRow(row));
  return reserved;
}

/** 요청한 주소가 예약돼 있을 때 알려 줄 대안: `<slug>-2`부터 비어 있는 값 3개. */
function suggestSlugs(slug: string, reserved: Set<string>): string[] {
  const free: string[] = [];
  for (let suffix = 2; free.length < SLUG_SUGGESTION_COUNT; suffix += 1) {
    if (!reserved.has(`${slug}-${suffix}`)) free.push(`${slug}-${suffix}`);
  }
  return free;
}

function changeSlug(store: AdminPostStore, stored: StoredPost, body: JsonBody): AdminResult {
  const { slug } = body;
  if (typeof slug !== 'string' || !SLUG_PATTERN.test(slug)) {
    return fail(invalid('slug must match ^[a-z0-9-]+$'));
  }
  if (!Number.isInteger(body.expectedVersion)) return fail(invalid('expectedVersion is required'));
  if (stored.post.state === 'DRAFT') return fail(conflict('POST_NOT_PUBLISHED', stored));
  if (body.expectedVersion !== stored.post.version) {
    return fail(conflict('VERSION_CONFLICT', stored));
  }
  if (slug === stored.post.slug) return ok(stored satisfies AdminPostDetail);
  const reserved = reservedSlugs(store);
  if (reserved.has(slug)) {
    return fail({
      status: 409,
      code: 'SLUG_RESERVED',
      message: 'SLUG_RESERVED',
      extras: { suggestions: suggestSlugs(slug, reserved) },
    });
  }
  store.retiredSlugs.add(stored.post.slug);
  stored.post = bump(stored.post, { slug });
  return ok(stored satisfies AdminPostDetail);
}

function changeSchedule(stored: StoredPost, body: JsonBody): AdminResult {
  const requested = typeof body.publishedAt === 'string' ? Date.parse(body.publishedAt) : NaN;
  if (!Number.isInteger(body.expectedVersion) || Number.isNaN(requested)) {
    return fail(invalid('expectedVersion and publishedAt are required'));
  }
  if (requested <= Date.now()) return fail(invalid('publishedAt must be in the future'));
  if (stored.post.state !== 'SCHEDULED') return fail(conflict('POST_NOT_SCHEDULED', stored));
  if (body.expectedVersion !== stored.post.version) {
    return fail(conflict('VERSION_CONFLICT', stored));
  }
  const publishedAt = new Date(requested).toISOString();
  if (stored.post.publishedAt === publishedAt) return ok(stored satisfies AdminPostDetail);
  stored.post = bump(stored.post, { publishedAt });
  return ok(stored satisfies AdminPostDetail);
}

// 고정 행의 발행·비공개·삭제: 저장하지 않고 결과만 돌려준다(목록은 늘 같다).
function mutateListRow(row: AdminListRow, action: string, version: unknown): AdminResult {
  if (row.id === ADMIN_LIST_IDS.conflict || version !== row.version) {
    return fail(conflict('VERSION_CONFLICT'));
  }
  const { post } = rowDetail(row);
  if (action === 'DELETE') return ok(undefined, 204);
  if (action === 'publish' && row.state === 'DRAFT') {
    const published = bump(post, { state: 'PUBLISHED', publishedAt: new Date().toISOString() });
    return ok({ post: published, draft: null } satisfies AdminPostDetail);
  }
  return fail(conflict('INVALID_STATE'));
}

// 고정 행의 비공개(M3-12b2): 작업본이 있는 행(고정 작업본 id·version 1)은 합침·버림 선택을 계약대로 검사한다.
// 목록은 늘 같아서 저장하지 않고 결과(초안)만 돌려준다.
function unpublishListRow(row: AdminListRow, body: JsonBody): AdminResult {
  const invalidBody = unpublishValidation(body);
  if (invalidBody) return fail(invalidBody);
  if (row.state === 'DRAFT') return fail(conflict('POST_NOT_PUBLISHED'));
  if (row.id === ADMIN_LIST_IDS.conflict || body.expectedVersion !== row.version) {
    return fail(conflict('VERSION_CONFLICT'));
  }
  const { post, draft } = rowDetail(row);
  const rejected = draft ? draftChoiceFailure(post, draft, body) : noDraftFailure(body);
  if (rejected) return fail(rejected);
  const merged =
    draft && body.mergeDraft === true ? { title: draft.title, contentMd: draft.contentMd } : {};
  return ok({
    post: bump(post, { ...merged, state: 'DRAFT' }),
    draft: null,
  } satisfies AdminPostDetail);
}

const noDraftFailure = (body: JsonBody): Failure | undefined =>
  DRAFT_HANDLING_KEYS.some((key) => body[key] !== undefined)
    ? invalid('mergeDraft and draft fields are not allowed without a draft')
    : undefined;

function draftChoiceFailure(
  post: AdminPost,
  draft: PostDraft,
  body: JsonBody,
): Failure | undefined {
  const complete = ['mergeDraft', 'draftId', 'expectedDraftVersion'].every(
    (key) => body[key] !== undefined,
  );
  if (!complete) return conflict('DRAFT_EXISTS');
  const mismatch = draftMismatch(draft, body);
  if (mismatch) return conflict(mismatch);
  const outdated = body.mergeDraft === true && isListRowBaseOutdated(draft, post, body);
  return outdated ? conflict('DRAFT_BASE_OUTDATED') : undefined;
}

const isListRowBaseOutdated = (draft: PostDraft, post: AdminPost, body: JsonBody) =>
  (body.force === true ? body.confirmedPostVersion : draft.baseVersion) !== post.version;

/** 관리자 글 요청 하나(메서드·경로·쿼리·본문). */
interface AdminRequest {
  method: string;
  pathname: string;
  query: URLSearchParams;
  body: JsonBody;
}

interface AdminRoute {
  method: string;
  id: number;
  /** 글 id 뒤의 경로(`''`·`draft`·`draft/publish`·`publish`·`unpublish`·`featured`·`slug`·`schedule`). */
  action: string;
}

function parseAdminPostRoute(method: string, pathname: string): AdminRoute | undefined {
  const rest = pathname.slice(`${ADMIN_POSTS_PATH}/`.length);
  const match =
    /^(\d+)(?:\/(draft\/publish|draft|publish|unpublish|featured|slug|schedule))?$/.exec(rest);
  if (!match) return undefined;
  return { method, id: Number(match[1]), action: match[2] ?? '' };
}

/** 저장된 글에 대한 요청 처리기. 키는 `메서드 글 id 뒤 경로`다. */
interface StoredRequest {
  store: AdminPostStore;
  stored: StoredPost;
  request: AdminRequest;
}

const STORED_ROUTES: Record<string, (context: StoredRequest) => AdminResult> = {
  'GET ': ({ stored }) => ok(stored satisfies AdminPostDetail),
  'PATCH ': ({ stored, request }) => patchDraftPost(stored, request.body),
  'PUT draft': ({ stored, request }) => saveRevisionDraft(stored, request.body),
  'DELETE draft': ({ stored, request }) => discardRevisionDraft(stored, request.query),
  'POST draft/publish': ({ stored, request }) => publishRevisionDraft(stored, request.body),
  'POST publish': ({ stored, request }) => publishPost(stored, request.body),
  'POST unpublish': ({ stored, request }) => unpublishPost(stored, request.body),
  'PATCH featured': ({ stored, request }) => setFeatured(stored, request.body),
  'POST slug': ({ store, stored, request }) => changeSlug(store, stored, request.body),
  'POST schedule': ({ stored, request }) => changeSchedule(stored, request.body),
};

function routeStoredPost(context: StoredRequest, { action }: AdminRoute): AdminResult {
  const handler = STORED_ROUTES[`${context.request.method} ${action}`];
  return handler ? handler(context) : fail(NOT_FOUND);
}

function routeListRow(row: AdminListRow, { method, action }: AdminRoute, request: AdminRequest) {
  if (method === 'GET' && action === '') return ok(rowDetail(row));
  if (method === 'DELETE' && action === '') {
    return mutateListRow(row, 'DELETE', Number(request.query.get('expectedVersion')));
  }
  if (method === 'POST' && action === 'unpublish') return unpublishListRow(row, request.body);
  if (method === 'POST' && action === 'publish') {
    return mutateListRow(row, action, request.body.expectedVersion);
  }
  return fail(NOT_FOUND);
}

function routeCollection(store: AdminPostStore, request: AdminRequest): AdminResult | undefined {
  if (request.pathname !== ADMIN_POSTS_PATH) return undefined;
  if (request.method === 'GET') return listAdminPosts(request.query);
  if (request.method === 'POST') return createStoredPost(store, request.body);
  return fail(NOT_FOUND);
}

function routeOnePost(store: AdminPostStore, route: AdminRoute, request: AdminRequest) {
  const isPostDelete = route.method === 'DELETE' && route.action === '';
  if (isPostDelete && store.posts.has(route.id)) {
    return deleteStoredPost(store, route.id, request.query);
  }
  const stored = store.posts.get(route.id);
  if (stored) return routeStoredPost({ store, stored, request }, route);
  const row = ADMIN_LIST_ROWS.find((candidate) => candidate.id === route.id);
  return row ? routeListRow(row, route, request) : fail(POST_NOT_FOUND);
}

function routeAdminPosts(store: AdminPostStore, request: AdminRequest): AdminResult {
  const collection = routeCollection(store, request);
  if (collection) return collection;
  const route = parseAdminPostRoute(request.method, request.pathname);
  return route ? routeOnePost(store, route, request) : fail(NOT_FOUND);
}

function deleteStoredPost(store: AdminPostStore, id: number, query: URLSearchParams): AdminResult {
  const stored = store.posts.get(id)!;
  if (Number(query.get('expectedVersion')) !== stored.post.version) {
    return fail(conflict('VERSION_CONFLICT'));
  }
  store.posts.delete(id);
  return ok(undefined, 204);
}

function readJsonBody(req: http.IncomingMessage): Promise<JsonBody | undefined> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('error', reject);
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (text.trim() === '') return resolve({});
      try {
        const parsed: unknown = JSON.parse(text);
        const isObject = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
        resolve(isObject ? (parsed as JsonBody) : undefined);
      } catch {
        resolve(undefined);
      }
    });
  });
}

function sendAdminResult(exchange: Exchange, result: AdminResult) {
  if ('failure' in result) return sendError(exchange, result.failure);
  if (result.body === undefined) return sendNoContent(exchange.res);
  return sendJson(exchange.res, {
    status: result.status,
    body: result.body,
    cacheControl: CACHE_CONTROL.internal,
  });
}

const isAdminPostsPath = (pathname: string) =>
  pathname === ADMIN_POSTS_PATH || pathname.startsWith(`${ADMIN_POSTS_PATH}/`);

async function respondSeed(exchange: Exchange) {
  const body = await readJsonBody(exchange.req);
  const result = body ? seedStoredPost(exchange.adminPosts, body) : fail(invalid('invalid json'));
  return sendAdminResult(exchange, result);
}

/** 인증·CSRF 실패를 돌려준다. 통과하면 undefined. */
function adminAccessFailure(req: http.IncomingMessage, method: string): Failure | undefined {
  if (!hasAccessCookie(req)) return UNAUTHORIZED;
  if (method !== 'GET' && !hasCsrfHeader(req)) return CSRF_REQUIRED;
  return undefined;
}

async function respondAdminPosts(exchange: Exchange, url: URL) {
  const { req } = exchange;
  const method = req.method ?? 'GET';
  if (url.pathname === ADMIN_SEED_PATH) return respondSeed(exchange);
  const accessFailure = adminAccessFailure(req, method);
  if (accessFailure) return sendError(exchange, accessFailure);
  if (url.pathname === ADMIN_CATEGORIES_PATH) return sendPrivateJson(exchange, ADMIN_CATEGORIES);
  const hasBody = method !== 'GET' && method !== 'DELETE';
  const body = hasBody ? await readJsonBody(req) : {};
  if (!body) return sendError(exchange, invalid('invalid json'));
  const request: AdminRequest = { method, pathname: url.pathname, query: url.searchParams, body };
  return sendAdminResult(exchange, routeAdminPosts(exchange.adminPosts, request));
}

// ───────────────────────── 관리자 이미지 (M3-12a) ─────────────────────────
// 이미지 선택 창 E2E용 흉내. 계약은 backend/openapi.json의 POST·GET /api/admin/media와 같다.
// - POST(multipart `file`·`kind=image`): 파일이 있으면 201 MediaDto. 파일 이름에 `too-large`가 들어가면 413 MEDIA_TOO_LARGE,
//   `invalid`면 400 MEDIA_INVALID(서버 판정 거부 흉내). 파일 내용은 보지 않는다. 응답 url은 픽스처가 서빙하는 커버 이미지 중 하나다.
//   M4-U8a: `kind=document`로 올리면 DOCUMENT(application/pdf, 가로·세로 없음)로 더하고 url은 `document-<n>.pdf`(작은 PDF로 답한다)다.
// - GET(?kind=image&page&size): 서버 메모리 목록(최신순). 병렬 테스트가 함께 올리므로 테스트는 자기 파일 이름으로 찾는다.
// - 인증은 다른 관리자 경로처럼 jb_at이 "있는지"만 보고, GET이 아니면 CSRF 헤더를 요구한다.
// - 시험 도구 POST /__fixture/admin-media `{ count, prefix, kind?, usages? }`: `<prefix>-01.png`(kind가 'document'면 `.pdf`)…를 count장 더한다
//   (쪽 넘김 확인용). `usages`(MediaUsageDto[])를 주면 그 파일들에 사용처를 달아 usageCount를 채우고 삭제를 거부(409)하게 한다.
//   응답 `{ created, ids }`(ids는 만든 순서). 계약에 없다.
// - M3-12c: GET은 `kind=image|document`·`unused=true`(usageCount 0만)를 걸러 준다. M4-U8d: `q`(파일 이름 부분 일치)도 걸러 준다. DELETE /api/admin/media/{id}(CSRF 필요):
//   없는 id는 404 MEDIA_NOT_FOUND, 사용처가 있으면 409 MEDIA_IN_USE(+usages), 그 밖은 204로 지운다.
// - M4-U8f: GET /api/admin/media/{id}/usages(백엔드 §5.5 "사용처 보기") → `{ items: [{ ownerType, ownerId, title, postId }] }`.
//   없는 id는 404 MEDIA_NOT_FOUND, 사용처가 없으면 빈 배열이다. 순서는 시험 도구가 준 그대로다(정렬은 서버의 일이라 흉내 내지 않는다).
//   시험 도구 `usages`의 `title`·`postId`는 선택(없으면 null)이다. 409 본문의 `usages`는 지금처럼 `ownerType`·`ownerId`만 담는다.

type MediaDto = Schemas['MediaDto'];
type MediaListItem = Schemas['MediaListItemDto'];
export const ADMIN_MEDIA_PATH = '/api/admin/media';
export const ADMIN_MEDIA_SEED_PATH = '/__fixture/admin-media';
const MEDIA_LIST_DEFAULT_SIZE = 20;
const MEDIA_LIST_MAX_SIZE = 50;
const MEDIA_TOO_LARGE_MARK = 'too-large';
const MEDIA_INVALID_MARK = 'invalid';
const MEDIA_TOO_LARGE: Failure = {
  status: 413,
  code: 'MEDIA_TOO_LARGE',
  message: 'File too large',
};
const MEDIA_INVALID: Failure = { status: 400, code: 'MEDIA_INVALID', message: 'Invalid media' };

type MediaUsage = Schemas['MediaUsageDto'];
type MediaInUseBody = Schemas['MediaInUseErrorDto'];
type MediaUsageItem = Schemas['MediaUsageItemDto'];
const MEDIA_ID_PREFIX = `${ADMIN_MEDIA_PATH}/`;
const MEDIA_USAGES_SUFFIX = '/usages';
const MEDIA_IN_USE_STATUS = 409;
const MEDIA_NOT_FOUND: Failure = {
  status: 404,
  code: 'MEDIA_NOT_FOUND',
  message: 'Media not found',
};

interface AdminMediaStore {
  /** 최신순(맨 앞이 가장 최근). */
  items: MediaListItem[];
  /** 파일 id → 사용처. 없으면 미사용이다. */
  usagesById: Map<string, MediaUsageItem[]>;
  seq: number;
}

const createAdminMediaStore = (): AdminMediaStore => ({
  items: [],
  usagesById: new Map(),
  seq: 0,
});

interface StoredMediaOptions {
  kind?: 'IMAGE' | 'DOCUMENT';
  usages?: MediaUsageItem[];
  /** 고정 업로드 시각(ISO). 없으면 지금. 시각 회귀가 화면에 나오는 날짜를 고정할 때 쓴다(M3-13b). */
  createdAt?: string;
}

function addStoredMedia(
  store: AdminMediaStore,
  originalName: string,
  { kind = 'IMAGE', usages = [], createdAt }: StoredMediaOptions = {},
): MediaListItem {
  store.seq += 1;
  const isImage = kind === 'IMAGE';
  const item: MediaListItem = {
    id: `00000000-0000-4000-8000-${String(store.seq).padStart(12, '0')}`,
    kind,
    mimeType: isImage ? 'image/png' : 'application/pdf',
    originalName,
    sizeBytes: 2048,
    url: isImage ? coverUrlAt(store.seq) : `${UPLOADS_PREFIX}document-${store.seq}.pdf`,
    usageCount: usages.length,
    width: isImage ? 640 : null,
    height: isImage ? 360 : null,
    createdAt: createdAt ?? new Date().toISOString(),
  };
  if (usages.length > 0) store.usagesById.set(item.id, usages);
  store.items.unshift(item);
  return item;
}

function mediaDtoOf(item: MediaListItem): MediaDto {
  const { id, kind, mimeType, originalName, sizeBytes, url, width, height, createdAt } = item;
  return { id, kind, mimeType, originalName, sizeBytes, url, width, height, createdAt };
}

function readRawBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('error', reject);
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

/** multipart 본문에서 `file` 파트의 파일 이름을 읽는다(내용은 보지 않는다). 없으면 undefined. */
function uploadedFileName(contentType: string | undefined, raw: Buffer): string | undefined {
  if (!contentType?.startsWith('multipart/form-data')) return undefined;
  const name = /name="file"; filename="([^"]*)"/.exec(raw.toString('utf8'))?.[1];
  return name === undefined || name === '' ? undefined : name;
}

/** multipart 본문의 `kind` 필드(image·document). 없거나 다른 값이면 이미지로 본다. */
function uploadedKind(raw: Buffer): 'IMAGE' | 'DOCUMENT' {
  const kind = /name="kind"\r\n\r\n([^\r]*)/.exec(raw.toString('utf8'))?.[1];
  return kind === 'document' ? 'DOCUMENT' : 'IMAGE';
}

function uploadStoredMedia(
  store: AdminMediaStore,
  fileName: string | undefined,
  kind: 'IMAGE' | 'DOCUMENT' = 'IMAGE',
): AdminResult {
  if (fileName === undefined) return fail(MEDIA_INVALID);
  if (fileName.includes(MEDIA_TOO_LARGE_MARK)) return fail(MEDIA_TOO_LARGE);
  if (fileName.includes(MEDIA_INVALID_MARK)) return fail(MEDIA_INVALID);
  return ok(mediaDtoOf(addStoredMedia(store, fileName, { kind })), 201);
}

/**
 * 서버(M4-U8c)와 같은 파일 이름 검색: 앞뒤 공백을 빼고, 대소문자를 구분하지 않는 부분 일치다.
 * `%`·`_`는 글자 그대로 찾는다. 검색어를 조합형(NFC)과 풀린 형태(NFD) 둘 다로 찾으므로 어느 형태로 저장된 이름이든 찾힌다.
 */
export function mediaNameMatches(originalName: string, rawQuery: string): boolean {
  const query = rawQuery.trim();
  if (query === '') return true;
  const name = originalName.toLowerCase();
  return [query.normalize('NFC'), query.normalize('NFD')].some((form) =>
    name.includes(form.toLowerCase()),
  );
}

function listStoredMedia(store: AdminMediaStore, query: URLSearchParams): AdminResult {
  const page = positiveInt(query, { name: 'page', fallback: 1 });
  const size = positiveInt(query, {
    name: 'size',
    fallback: MEDIA_LIST_DEFAULT_SIZE,
    max: MEDIA_LIST_MAX_SIZE,
  });
  if (page === undefined || size === undefined) return fail(INVALID_QUERY);
  const kind = query.get('kind');
  const unusedOnly = query.get('unused') === 'true';
  const nameQuery = query.get('q') ?? '';
  const matching = store.items.filter(
    (item) =>
      (kind === null || item.kind === kind.toUpperCase()) &&
      (!unusedOnly || item.usageCount === 0) &&
      mediaNameMatches(item.originalName, nameQuery),
  );
  const body: Schemas['MediaListResponseDto'] = {
    items: matching.slice((page - 1) * size, page * size),
    page,
    size,
    totalItems: matching.length,
    totalPages: Math.ceil(matching.length / size),
  };
  return ok(body);
}

function deleteStoredMedia(store: AdminMediaStore, id: string): AdminResult {
  const index = store.items.findIndex((item) => item.id === id);
  if (index < 0) return fail(MEDIA_NOT_FOUND);
  const usages = store.usagesById.get(id) ?? [];
  if (usages.length > 0) {
    const body: MediaInUseBody = {
      statusCode: MEDIA_IN_USE_STATUS,
      code: 'MEDIA_IN_USE',
      message: 'Media is in use',
      path: `${MEDIA_ID_PREFIX}${id}`,
      timestamp: new Date().toISOString(),
      // 409 본문은 예전 모양 그대로다: 이름은 사용처 조회가 준다.
      usages: usages.map(({ ownerType, ownerId }) => ({ ownerType, ownerId })),
    };
    return ok(body, MEDIA_IN_USE_STATUS);
  }
  store.items.splice(index, 1);
  return ok(undefined, 204);
}

function listStoredUsages(store: AdminMediaStore, id: string): AdminResult {
  if (!store.items.some((item) => item.id === id)) return fail(MEDIA_NOT_FOUND);
  return ok({ items: store.usagesById.get(id) ?? [] });
}

const isOptionalTitle = (value: unknown): boolean =>
  value === undefined || value === null || typeof value === 'string';
const isOptionalPostId = (value: unknown): boolean =>
  value === undefined || value === null || typeof value === 'number';

function usagesOf(value: unknown): MediaUsageItem[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return undefined;
  const valid = value.every(
    (usage) =>
      typeof usage === 'object' &&
      usage !== null &&
      typeof (usage as MediaUsage).ownerType === 'string' &&
      typeof (usage as MediaUsage).ownerId === 'string' &&
      isOptionalTitle((usage as { title?: unknown }).title) &&
      isOptionalPostId((usage as { postId?: unknown }).postId),
  );
  if (!valid) return undefined;
  return (value as Array<Partial<MediaUsageItem> & MediaUsage>).map((usage) => ({
    ownerType: usage.ownerType,
    ownerId: usage.ownerId,
    title: usage.title ?? null,
    postId: usage.postId ?? null,
  }));
}

interface MediaSeed {
  count: number;
  prefix: string;
  isDocument: boolean;
  usages: MediaUsageItem[];
  createdAt?: string;
}

const isSeedCount = (count: unknown): count is number =>
  typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= 200;

const isOptionalIsoDate = (value: unknown): value is string | undefined =>
  value === undefined || (typeof value === 'string' && !Number.isNaN(Date.parse(value)));

/** 시험 도구 본문을 검사한다. 잘못되면 400 사유를 돌려준다. */
function readMediaSeed(body: JsonBody): MediaSeed | Failure {
  const { count, prefix, kind, createdAt } = body;
  const usages = usagesOf(body.usages);
  if (!isSeedCount(count)) return invalid('count must be 1..200');
  if (typeof prefix !== 'string' || !/^[a-z0-9-]+$/.test(prefix)) {
    return invalid('prefix must match ^[a-z0-9-]+$');
  }
  if (kind !== undefined && kind !== 'image' && kind !== 'document') {
    return invalid('kind must be image or document');
  }
  if (usages === undefined)
    return invalid('usages must be [{ ownerType, ownerId, title?, postId? }]');
  if (!isOptionalIsoDate(createdAt)) return invalid('createdAt must be an ISO date string');
  return { count, prefix, isDocument: kind === 'document', usages, createdAt };
}

function seedStoredMedia(store: AdminMediaStore, body: JsonBody): AdminResult {
  const seed = readMediaSeed(body);
  if ('status' in seed) return fail(seed);
  const { count, prefix, isDocument, usages, createdAt } = seed;
  const ids: string[] = [];
  for (let index = 1; index <= count; index += 1) {
    const name = `${prefix}-${String(index).padStart(2, '0')}.${isDocument ? 'pdf' : 'png'}`;
    ids.push(
      addStoredMedia(store, name, {
        kind: isDocument ? 'DOCUMENT' : 'IMAGE',
        usages,
        createdAt,
      }).id,
    );
  }
  return ok({ created: count, ids }, 201);
}

/** `/api/admin/media/{id}` 아래: GET `.../usages`(사용처 조회)와 DELETE `{id}`. 그 밖은 404. */
function respondMediaById(exchange: Exchange, method: string, rest: string) {
  if (method === 'GET' && rest.endsWith(MEDIA_USAGES_SUFFIX)) {
    const usagesId = decodeURIComponent(rest.slice(0, -MEDIA_USAGES_SUFFIX.length));
    return sendAdminResult(exchange, listStoredUsages(exchange.adminMedia, usagesId));
  }
  if (method !== 'DELETE') return sendError(exchange, NOT_FOUND);
  return sendAdminResult(
    exchange,
    deleteStoredMedia(exchange.adminMedia, decodeURIComponent(rest)),
  );
}

async function respondAdminMedia(exchange: Exchange, url: URL) {
  const { req } = exchange;
  const method = req.method ?? 'GET';
  if (url.pathname === ADMIN_MEDIA_SEED_PATH) {
    const body = await readJsonBody(req);
    const result = body
      ? seedStoredMedia(exchange.adminMedia, body)
      : fail(invalid('invalid json'));
    return sendAdminResult(exchange, result);
  }
  const accessFailure = adminAccessFailure(req, method);
  if (accessFailure) return sendError(exchange, accessFailure);
  if (url.pathname.startsWith(MEDIA_ID_PREFIX)) {
    return respondMediaById(exchange, method, url.pathname.slice(MEDIA_ID_PREFIX.length));
  }
  if (method === 'GET') {
    return sendAdminResult(exchange, listStoredMedia(exchange.adminMedia, url.searchParams));
  }
  if (method !== 'POST') return sendError(exchange, NOT_FOUND);
  const raw = await readRawBody(req);
  const fileName = uploadedFileName(req.headers['content-type'], raw);
  return sendAdminResult(
    exchange,
    uploadStoredMedia(exchange.adminMedia, fileName, uploadedKind(raw)),
  );
}

/** 관리자 이미지 경로(및 시험 도구)면 처리하고 true. 본문을 읽어야 해서 응답은 비동기로 보낸다. */
function handleAdminMedia(exchange: Exchange, url: URL): boolean {
  const isSeed = url.pathname === ADMIN_MEDIA_SEED_PATH && exchange.req.method === 'POST';
  const isMediaPath = url.pathname === ADMIN_MEDIA_PATH || url.pathname.startsWith(MEDIA_ID_PREFIX);
  if (!isSeed && !isMediaPath) return false;
  respondAdminMedia(exchange, url).catch((error: unknown) => respondToFailure(exchange, error));
  return true;
}

/** 관리자 글·카테고리 경로(및 시험 도구)면 처리하고 true. 본문을 읽어야 해서 응답은 비동기로 보낸다. */
function handleAdminPosts(exchange: Exchange, url: URL): boolean {
  const { pathname } = url;
  const isSeed = pathname === ADMIN_SEED_PATH && exchange.req.method === 'POST';
  if (!isSeed && pathname !== ADMIN_CATEGORIES_PATH && !isAdminPostsPath(pathname)) return false;
  respondAdminPosts(exchange, url).catch((error: unknown) => respondToFailure(exchange, error));
  return true;
}

// ───────────────────────── 관리자 캐시 갱신 실패 이벤트 (M3-12b3) ─────────────────────────
// 관리자 배너 E2E용 흉내. 계약은 backend/openapi.json의 GET /api/admin/revalidate/events(status·page·size)와
// POST /api/admin/revalidate/events/{id}/retry(204 / 404)와 같다.
// - 격리: 이벤트는 요청의 jb_at 쿠키에 담긴 `sid`(세션 ID) 클레임별로 따로 둔다(서명은 보지 않는다 — 다른 관리자 경로처럼 쿠키 유무만 본다).
//   다른 테스트는 저마다 새 sid로 로그인하므로 이 시험 도구가 넣은 실패 이벤트가 그들의 관리자 화면에 배너를 띄우지 않는다.
//   sid를 읽을 수 없거나 이벤트가 없으면 FAILED 0건이다.
// - GET: status=FAILED만 의미가 있다(다른 상태는 빈 목록). id 오름차순, page·size를 지킨다(size 최대 50).
// - POST retry(CSRF 필요): 그 sid의 FAILED 이벤트면 동작 지정(retry)에 따라 'ok'(기본) 204로 목록에서 빼고(PENDING이 됨),
//   'gone' 404 REVALIDATE_EVENT_NOT_FOUND로 빼고(이미 처리됨), 'error' 500(FAILED로 남음). 목록에 없는 id는 404.
// - 시험 도구 POST /__fixture/admin-revalidate `{ sid, count, retry? }`: count건을 더한다. retry는 이벤트별 동작(만든 순서, 모자라면 'ok').
//   응답 201 `{ ids }`. GET /__fixture/admin-revalidate?sid= → `{ failedIds, retryCalls }`(retryCalls = 재시도 요청이 온 id 순서).
//   DELETE /__fixture/admin-revalidate?sid= → 그 sid의 이벤트·기록을 지운다(204). 계약에 없다.

type RevalidateEvent = Schemas['RevalidateEventDto'];
type RetryBehavior = 'ok' | 'error' | 'gone';
export const ADMIN_REVALIDATE_EVENTS_PATH = '/api/admin/revalidate/events';
export const ADMIN_REVALIDATE_SEED_PATH = '/__fixture/admin-revalidate';
const REVALIDATE_EVENT_PREFIX = `${ADMIN_REVALIDATE_EVENTS_PATH}/`;
const REVALIDATE_RETRY_SUFFIX = '/retry';
const REVALIDATE_LIST_MAX_SIZE = 50;
const REVALIDATE_LIST_DEFAULT_SIZE = 20;
const FAILED_STATUS = 'FAILED';
const REVALIDATE_NOT_FOUND: Failure = {
  status: 404,
  code: 'REVALIDATE_EVENT_NOT_FOUND',
  message: 'Revalidate event not found',
};
const REVALIDATE_RETRY_ERROR: Failure = {
  status: 500,
  code: 'INTERNAL_ERROR',
  message: 'Retry failed (fixture)',
};

interface SidEvents {
  events: RevalidateEvent[];
  behaviorById: Map<string, RetryBehavior>;
  retryCalls: string[];
}

interface AdminRevalidateStore {
  bySid: Map<string, SidEvents>;
  seq: number;
}

const createAdminRevalidateStore = (): AdminRevalidateStore => ({ bySid: new Map(), seq: 0 });

function sidEventsOf(store: AdminRevalidateStore, sid: string): SidEvents {
  const existing = store.bySid.get(sid);
  if (existing) return existing;
  const created: SidEvents = { events: [], behaviorById: new Map(), retryCalls: [] };
  store.bySid.set(sid, created);
  return created;
}

/** jb_at 쿠키 JWT payload의 sid. 읽을 수 없으면 undefined(서명은 검증하지 않는다). */
function sidOfRequest(req: http.IncomingMessage): string | undefined {
  const prefix = `${ACCESS_COOKIE_NAME}=`;
  const cookie = (req.headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  const payload = cookie?.slice(prefix.length).split('.')[1];
  if (!payload) return undefined;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sid?: unknown;
    };
    return typeof claims.sid === 'string' ? claims.sid : undefined;
  } catch {
    return undefined;
  }
}

function failedEventOf(store: AdminRevalidateStore, sid: string | undefined): RevalidateEvent[] {
  return sid ? (store.bySid.get(sid)?.events ?? []) : [];
}

function listRevalidateEvents(
  store: AdminRevalidateStore,
  sid: string | undefined,
  query: URLSearchParams,
): AdminResult {
  const page = positiveInt(query, { name: 'page', fallback: 1 });
  const size = positiveInt(query, {
    name: 'size',
    fallback: REVALIDATE_LIST_DEFAULT_SIZE,
    max: REVALIDATE_LIST_MAX_SIZE,
  });
  if (page === undefined || size === undefined) return fail(INVALID_QUERY);
  const all = query.get('status') === FAILED_STATUS ? failedEventOf(store, sid) : [];
  const start = (page - 1) * size;
  return ok({
    items: all.slice(start, start + size),
    page,
    size,
    totalItems: all.length,
    totalPages: Math.ceil(all.length / size),
  });
}

function retryRevalidateEvent(
  store: AdminRevalidateStore,
  sid: string | undefined,
  id: string,
): AdminResult {
  const mine = sid ? store.bySid.get(sid) : undefined;
  const index = mine?.events.findIndex((event) => event.id === id) ?? -1;
  if (!mine || index < 0) return fail(REVALIDATE_NOT_FOUND);
  mine.retryCalls.push(id);
  const behavior = mine.behaviorById.get(id) ?? 'ok';
  if (behavior === 'error') return fail(REVALIDATE_RETRY_ERROR);
  mine.events.splice(index, 1);
  return behavior === 'gone' ? fail(REVALIDATE_NOT_FOUND) : ok(undefined, 204);
}

function failedEventAt(store: AdminRevalidateStore): RevalidateEvent {
  store.seq += 1;
  const now = new Date().toISOString();
  return {
    id: String(store.seq),
    reason: 'post.publish',
    tags: ['posts'],
    status: FAILED_STATUS,
    attempts: 5,
    lastError: 'fixture failure',
    nextAttemptAt: now,
    processedAt: null,
    createdAt: now,
  };
}

function seedRevalidateEvents(store: AdminRevalidateStore, body: JsonBody): AdminResult {
  const { sid, count, retry } = body as { sid?: unknown; count?: unknown; retry?: unknown };
  if (typeof sid !== 'string' || sid === '') return fail(invalid('sid required'));
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
    return fail(invalid('count required'));
  }
  const behaviors = Array.isArray(retry) ? (retry as RetryBehavior[]) : [];
  const mine = sidEventsOf(store, sid);
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const event = failedEventAt(store);
    mine.events.push(event);
    mine.behaviorById.set(event.id, behaviors[index] ?? 'ok');
    ids.push(event.id);
  }
  return ok({ ids }, 201);
}

function inspectRevalidateEvents(store: AdminRevalidateStore, sid: string | null): AdminResult {
  const mine = sid ? store.bySid.get(sid) : undefined;
  return ok({
    failedIds: (mine?.events ?? []).map((event) => event.id),
    retryCalls: mine?.retryCalls ?? [],
  });
}

async function respondAdminRevalidateTool(exchange: Exchange, url: URL) {
  const { req } = exchange;
  const store = exchange.adminRevalidate;
  if (req.method === 'DELETE') {
    store.bySid.delete(url.searchParams.get('sid') ?? '');
    return sendAdminResult(exchange, ok(undefined, 204));
  }
  if (req.method === 'GET') {
    return sendAdminResult(exchange, inspectRevalidateEvents(store, url.searchParams.get('sid')));
  }
  const body = await readJsonBody(req);
  return sendAdminResult(
    exchange,
    body ? seedRevalidateEvents(store, body) : fail(invalid('invalid json')),
  );
}

function respondAdminRevalidate(exchange: Exchange, url: URL) {
  const { req } = exchange;
  const method = req.method ?? 'GET';
  const accessFailure = adminAccessFailure(req, method);
  if (accessFailure) return sendError(exchange, accessFailure);
  const sid = sidOfRequest(req);
  const store = exchange.adminRevalidate;
  if (url.pathname === ADMIN_REVALIDATE_EVENTS_PATH && method === 'GET') {
    return sendAdminResult(exchange, listRevalidateEvents(store, sid, url.searchParams));
  }
  const isRetry =
    url.pathname.startsWith(REVALIDATE_EVENT_PREFIX) &&
    url.pathname.endsWith(REVALIDATE_RETRY_SUFFIX) &&
    method === 'POST';
  if (!isRetry) return sendError(exchange, NOT_FOUND);
  const id = url.pathname.slice(
    REVALIDATE_EVENT_PREFIX.length,
    url.pathname.length - REVALIDATE_RETRY_SUFFIX.length,
  );
  return sendAdminResult(exchange, retryRevalidateEvent(store, sid, id));
}

/** 관리자 캐시 갱신 이벤트 경로(및 시험 도구)면 처리하고 true. */
function handleAdminRevalidate(exchange: Exchange, url: URL): boolean {
  const isTool = url.pathname === ADMIN_REVALIDATE_SEED_PATH;
  const isApi =
    url.pathname === ADMIN_REVALIDATE_EVENTS_PATH ||
    url.pathname.startsWith(REVALIDATE_EVENT_PREFIX);
  if (!isTool && !isApi) return false;
  const work = isTool
    ? respondAdminRevalidateTool(exchange, url)
    : Promise.resolve(respondAdminRevalidate(exchange, url));
  work.catch((error: unknown) => respondToFailure(exchange, error));
  return true;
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

export interface FixtureServerOptions {
  /** true면 공개 목록에서 Featured 글이 하나도 없는 서버가 된다(기본 false: 기본 픽스처 그대로). */
  featuredHidden?: boolean;
}

export function createFixtureServer(
  internalKey: string = DEFAULT_FIXTURE_INTERNAL_KEY,
  { featuredHidden = false }: FixtureServerOptions = {},
): http.Server {
  const calls = new Map<string, number>();
  const searchCalls = new Map<string, number>();
  const listCalls = new Map<string, number>();
  const adminPosts = createAdminPostStore();
  const adminMedia = createAdminMediaStore();
  const adminRevalidate = createAdminRevalidateStore();
  return http.createServer((req, res) => {
    const exchange: Exchange = {
      req,
      res,
      calls,
      searchCalls,
      listCalls,
      adminPosts,
      adminMedia,
      adminRevalidate,
      featuredHidden,
    };
    try {
      // 관리자 인증·글 경로는 GET 외 메서드도 받으므로 공개 API의 메서드 검사보다 먼저 본다.
      const url = new URL(req.url ?? '/', 'http://fixture.local');
      if (handleAdminAuth(exchange, url.pathname)) return;
      if (handleAdminMedia(exchange, url)) return;
      if (handleAdminRevalidate(exchange, url)) return;
      if (handleAdminPosts(exchange, url)) return;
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
