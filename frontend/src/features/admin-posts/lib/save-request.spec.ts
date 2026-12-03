import { describe, expect, it } from 'vitest';

/**
 * M3-11 ① 선작성: 저장 요청 만들기 buildSaveRequest (지시서 동작 규약 4, 백엔드 §5.1, M3-11a).
 * - new: POST /api/admin/posts, 빈 문자열인 비울 수 있는 필드는 null, 빈 slug는 보내지 않는다(서버가 만든다).
 * - draft: PATCH /api/admin/posts/{id}, 바뀐 필드만 + expectedVersion. 비우면 null.
 * - revision: PUT /api/admin/posts/{id}/draft, 전체 내용 필드 + (최초) expectedPostVersion / (재저장) draftId+expectedVersion.
 *   isFeatured·slug는 보내지 않는다(즉시 반영 필드, M3-12).
 * 구현 전이라 동적 import 한다(모듈이 없으면 "모듈 없음"으로 실패).
 */

interface EditorFields {
  title: string;
  slug: string;
  contentMd: string;
  excerpt: string;
  coverImageUrl: string;
  categoryId: number | null;
  tags: string[];
  seoTitle: string;
  seoDescription: string;
  isFeatured: boolean;
}

interface SaveInput {
  mode: 'new' | 'draft' | 'revision';
  postId?: number;
  fields: EditorFields;
  changed?: ReadonlyArray<keyof EditorFields>;
  postVersion?: number;
  draft?: { draftId: string; version: number } | null;
}

interface SaveRequest {
  method: 'POST' | 'PATCH' | 'PUT';
  path: string;
  body: Record<string, unknown>;
}

type BuildSaveRequest = (input: SaveInput) => SaveRequest;

async function loadBuild(): Promise<BuildSaveRequest> {
  const path = './save-request';
  const loaded = (await import(/* @vite-ignore */ path)) as { buildSaveRequest?: BuildSaveRequest };
  if (!loaded.buildSaveRequest) throw new Error('buildSaveRequest가 없다');
  return loaded.buildSaveRequest;
}

const POST_ID = 12;
const DRAFT_ID = '0b6f3c1e-5d2a-4f7b-9c8d-1e2f3a4b5c6d';
const NULLABLE_TEXT_FIELDS = ['excerpt', 'coverImageUrl', 'seoTitle', 'seoDescription'] as const;
const CONTENT_FIELDS = [
  'title',
  'contentMd',
  'excerpt',
  'coverImageUrl',
  'categoryId',
  'tags',
  'seoTitle',
  'seoDescription',
] as const;

const filledFields = (overrides: Partial<EditorFields> = {}): EditorFields => ({
  title: '테스트 제목',
  slug: 'test-slug',
  contentMd: '## 본문\n\n내용',
  excerpt: '요약 문장',
  coverImageUrl: '/uploads/cover.webp',
  categoryId: 3,
  tags: ['NestJS', '캐시'],
  seoTitle: 'SEO 제목',
  seoDescription: 'SEO 설명',
  isFeatured: true,
  ...overrides,
});

const emptyOptionalFields = (overrides: Partial<EditorFields> = {}): EditorFields =>
  filledFields({
    slug: '',
    excerpt: '',
    coverImageUrl: '',
    categoryId: null,
    seoTitle: '',
    seoDescription: '',
    tags: [],
    isFeatured: false,
    ...overrides,
  });

describe('buildSaveRequest: new (아직 서버에 없음)', () => {
  it('POST /api/admin/posts 이고 모든 내용 필드를 보낸다(버전 없음)', async () => {
    const build = await loadBuild();
    const request = build({ mode: 'new', fields: filledFields() });

    expect(request.method).toBe('POST');
    expect(request.path).toBe('/api/admin/posts');
    expect(request.body).toEqual({
      title: '테스트 제목',
      slug: 'test-slug',
      contentMd: '## 본문\n\n내용',
      excerpt: '요약 문장',
      coverImageUrl: '/uploads/cover.webp',
      categoryId: 3,
      tags: ['NestJS', '캐시'],
      seoTitle: 'SEO 제목',
      seoDescription: 'SEO 설명',
      isFeatured: true,
    });
  });

  it('빈 문자열인 비울 수 있는 필드는 null, 카테고리 없음은 null이다', async () => {
    const build = await loadBuild();
    const { body } = build({ mode: 'new', fields: emptyOptionalFields() });

    for (const field of NULLABLE_TEXT_FIELDS) expect(body[field], field).toBeNull();
    expect(body.categoryId).toBeNull();
    expect(body.tags).toEqual([]);
    expect(body.title).toBe('테스트 제목');
  });

  it('빈 slug는 보내지 않는다(서버가 제목으로 만든다)', async () => {
    const build = await loadBuild();
    const { body } = build({ mode: 'new', fields: emptyOptionalFields() });

    expect(body).not.toHaveProperty('slug');
  });

  it('버전 필드(expectedVersion·expectedPostVersion·draftId)를 보내지 않는다', async () => {
    const build = await loadBuild();
    const { body } = build({ mode: 'new', fields: filledFields(), postVersion: 4 });

    expect(body).not.toHaveProperty('expectedVersion');
    expect(body).not.toHaveProperty('expectedPostVersion');
    expect(body).not.toHaveProperty('draftId');
  });
});

describe('buildSaveRequest: draft (한 번도 발행하지 않은 글)', () => {
  it('PATCH /api/admin/posts/{id} 이고 바뀐 필드만 + expectedVersion(post.version)이다', async () => {
    const build = await loadBuild();
    const request = build({
      mode: 'draft',
      postId: POST_ID,
      fields: filledFields({ title: '바뀐 제목' }),
      changed: ['title'],
      postVersion: 5,
    });

    expect(request.method).toBe('PATCH');
    expect(request.path).toBe(`/api/admin/posts/${POST_ID}`);
    expect(request.body).toEqual({ title: '바뀐 제목', expectedVersion: 5 });
  });

  it('비운 필드는 null로 보낸다(M3-11a: null = 비우기)', async () => {
    const build = await loadBuild();
    const { body } = build({
      mode: 'draft',
      postId: POST_ID,
      fields: emptyOptionalFields(),
      changed: [...NULLABLE_TEXT_FIELDS, 'categoryId'],
      postVersion: 2,
    });

    expect(body).toEqual({
      excerpt: null,
      coverImageUrl: null,
      seoTitle: null,
      seoDescription: null,
      categoryId: null,
      expectedVersion: 2,
    });
  });

  it('본문·태그·Featured·slug도 바뀌었으면 그대로 보낸다', async () => {
    const build = await loadBuild();
    const { body } = build({
      mode: 'draft',
      postId: POST_ID,
      fields: filledFields({ slug: 'new-slug', tags: ['a'], isFeatured: false }),
      changed: ['contentMd', 'tags', 'isFeatured', 'slug'],
      postVersion: 7,
    });

    expect(body).toEqual({
      contentMd: '## 본문\n\n내용',
      tags: ['a'],
      isFeatured: false,
      slug: 'new-slug',
      expectedVersion: 7,
    });
  });

  it('slug를 비웠으면 보내지 않는다(빈 slug는 계약 패턴에 어긋난다)', async () => {
    const build = await loadBuild();
    const { body } = build({
      mode: 'draft',
      postId: POST_ID,
      fields: filledFields({ slug: '' }),
      changed: ['slug', 'title'],
      postVersion: 3,
    });

    expect(body).not.toHaveProperty('slug');
    expect(body).toMatchObject({ title: '테스트 제목', expectedVersion: 3 });
  });

  it('바뀌지 않은 필드는 보내지 않는다', async () => {
    const build = await loadBuild();
    const { body } = build({
      mode: 'draft',
      postId: POST_ID,
      fields: filledFields(),
      changed: ['excerpt'],
      postVersion: 1,
    });

    expect(Object.keys(body).sort()).toEqual(['excerpt', 'expectedVersion']);
  });
});

describe('buildSaveRequest: revision (발행·예약 글의 작업본)', () => {
  it('작업본이 없으면 PUT /api/admin/posts/{id}/draft, 전체 내용 필드 + expectedPostVersion', async () => {
    const build = await loadBuild();
    const request = build({
      mode: 'revision',
      postId: POST_ID,
      fields: filledFields(),
      changed: ['title'],
      postVersion: 8,
      draft: null,
    });

    expect(request.method).toBe('PUT');
    expect(request.path).toBe(`/api/admin/posts/${POST_ID}/draft`);
    expect(request.body).toEqual({
      title: '테스트 제목',
      contentMd: '## 본문\n\n내용',
      excerpt: '요약 문장',
      coverImageUrl: '/uploads/cover.webp',
      categoryId: 3,
      tags: ['NestJS', '캐시'],
      seoTitle: 'SEO 제목',
      seoDescription: 'SEO 설명',
      expectedPostVersion: 8,
    });
  });

  it('작업본이 있으면 draftId + expectedVersion(draft.version)이고 expectedPostVersion은 없다', async () => {
    const build = await loadBuild();
    const { body } = build({
      mode: 'revision',
      postId: POST_ID,
      fields: filledFields(),
      postVersion: 8,
      draft: { draftId: DRAFT_ID, version: 4 },
    });

    expect(body).toMatchObject({ draftId: DRAFT_ID, expectedVersion: 4 });
    expect(body).not.toHaveProperty('expectedPostVersion');
    for (const field of CONTENT_FIELDS) expect(body, field).toHaveProperty(field);
  });

  it('isFeatured·slug는 보내지 않는다(즉시 반영 필드, M3-12)', async () => {
    const build = await loadBuild();
    for (const draft of [null, { draftId: DRAFT_ID, version: 1 }]) {
      const { body } = build({
        mode: 'revision',
        postId: POST_ID,
        fields: filledFields({ isFeatured: true, slug: 'changed-slug' }),
        changed: ['isFeatured', 'slug'],
        postVersion: 2,
        draft,
      });

      expect(body).not.toHaveProperty('isFeatured');
      expect(body).not.toHaveProperty('slug');
    }
  });

  it('비운 필드는 null로 보낸다', async () => {
    const build = await loadBuild();
    const { body } = build({
      mode: 'revision',
      postId: POST_ID,
      fields: emptyOptionalFields(),
      postVersion: 2,
      draft: { draftId: DRAFT_ID, version: 2 },
    });

    for (const field of NULLABLE_TEXT_FIELDS) expect(body[field], field).toBeNull();
    expect(body.categoryId).toBeNull();
  });
});
