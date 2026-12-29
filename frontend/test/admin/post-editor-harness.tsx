// M3-11 관리자 글 화면(목록·에디터·미리보기) 컴포넌트 테스트 도구.
// - 데이터 빌더(AdminPostDto·PostDraftDto·목록 행)와 상태를 가진 가짜 관리자 글 API(FakePostApi).
// - MarkdownSourceInput(CodeMirror를 감싼 유일한 지점) 대신 쓰는 <textarea> 모의 컴포넌트.
// - 가짜 타이머·창 크기(matchMedia)·beforeunload 확인 도구.
// vi.mock은 각 spec 파일에 둔다(호이스팅은 파일 단위). 여기서는 모의에 쓸 구현만 내보낸다.
import { File as NodeFile } from 'node:buffer';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import {
  createElement,
  Suspense,
  useEffect,
  useImperativeHandle,
  useRef,
  type ComponentType,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';
import { vi } from 'vitest';
import type { components } from '../../src/generated/api-types';
import {
  errorResponse,
  jsonResponse,
  bodyJsonOf,
  type HttpMock,
  type RecordedCall,
} from './browser-mocks';

type Schemas = components['schemas'];
export type AdminPost = Schemas['AdminPostDto'];
export type PostDraft = Schemas['PostDraftDto'];
export type AdminPostDetail = Schemas['AdminPostDetailDto'];
export type AdminPostSummary = Schemas['AdminPostSummaryDto'];
export type AdminPostList = Schemas['AdminPostListResponseDto'];

export const ADMIN_POSTS_PATH = '/api/admin/posts';
export const postPath = (id: number, suffix = '') => `${ADMIN_POSTS_PATH}/${id}${suffix}`;

// ───────────────────────── 데이터 ─────────────────────────

// M3-17에서 AdminCategoryDto에 순서·활성·글 수가 더해졌다. 에디터 시험은 id·name만 쓰므로 글 수는 0으로 둔다.
const CATEGORY_DEFAULTS = { isActive: true, postCount: 0, draftOnlyCount: 0 };

export const ADMIN_CATEGORIES: Schemas['AdminCategoryDto'][] = [
  { id: 1, name: '백엔드', slug: 'backend', sortOrder: 0, ...CATEGORY_DEFAULTS },
  { id: 2, name: '프론트엔드', slug: 'frontend', sortOrder: 1, ...CATEGORY_DEFAULTS },
];

/** 공개 카테고리 목록(GET /api/categories). id가 없어 categoryId를 정할 수 없다(인계 노트 판정 요청). */
export const PUBLIC_CATEGORIES: Schemas['CategoryWithCountDto'][] = ADMIN_CATEGORIES.map(
  ({ name, slug }) => ({ name, slug, postCount: 1 }),
);

export const DRAFT_ID = '0b6f3c1e-5d2a-4f7b-9c8d-1e2f3a4b5c6d';
export const NEXT_DRAFT_ID = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';
/** 새 글 생성 응답의 id. */
export const CREATED_POST_ID = 101;

/** 테스트 기준 시각. KST 10:05(UTC 01:05)라 30초·몇 초를 더해도 분이 바뀌지 않는다. */
export const NOW = new Date('2026-12-03T01:05:10.000Z');
export const NOW_KST_HHMM = '10:05';

export function adminPost(overrides: Partial<AdminPost> = {}): AdminPost {
  return {
    id: 12,
    slug: 'editor-post',
    title: '서버 제목',
    excerpt: '서버 요약',
    contentMd: '## 서버 본문\n\n서버 문단',
    coverImageUrl: '/uploads/server-cover.webp',
    categoryId: 1,
    tags: [{ name: 'NestJS', slug: 'nestjs' }],
    isFeatured: false,
    seoTitle: null,
    seoDescription: null,
    state: 'DRAFT',
    publishedAt: null,
    readingMinutes: 1,
    version: 3,
    createdAt: '2026-11-30T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

export const publishedPost = (overrides: Partial<AdminPost> = {}) =>
  adminPost({
    state: 'PUBLISHED',
    publishedAt: '2026-11-30T16:30:00.000Z',
    slug: 'published-post',
    ...overrides,
  });

export const scheduledPost = (overrides: Partial<AdminPost> = {}) =>
  adminPost({
    state: 'SCHEDULED',
    publishedAt: '2026-12-24T00:00:00.000Z',
    slug: 'scheduled-post',
    ...overrides,
  });

/** 작업본. 마지막 저장 2026-12-02T23:40Z = KST 08:40. */
export function postDraft(overrides: Partial<PostDraft> = {}): PostDraft {
  return {
    draftId: DRAFT_ID,
    baseVersion: 3,
    version: 2,
    title: '작업본 제목',
    excerpt: '작업본 요약',
    contentMd: '## 작업본 본문',
    coverImageUrl: null,
    categoryId: 2,
    tags: ['작업본태그'],
    seoTitle: null,
    seoDescription: null,
    updatedAt: '2026-12-02T23:40:00.000Z',
    ...overrides,
  };
}
export const DRAFT_SAVED_KST_HHMM = '08:40';

export function summaryOf(post: AdminPost, overrides: Partial<AdminPostSummary> = {}) {
  const category = ADMIN_CATEGORIES.find((item) => item.id === post.categoryId);
  return {
    id: post.id,
    slug: post.slug,
    title: post.title,
    state: post.state,
    hasDraft: false,
    isFeatured: post.isFeatured,
    publishedAt: post.publishedAt,
    updatedAt: post.updatedAt,
    version: post.version,
    category: category ? { name: category.name, slug: category.slug } : null,
    ...overrides,
  } satisfies AdminPostSummary;
}

export function listOf(items: AdminPostSummary[], page = 1, totalItems = items.length) {
  const size = 20;
  return {
    items,
    page,
    size,
    totalItems,
    totalPages: Math.ceil(totalItems / size),
  } satisfies AdminPostList;
}

// ───────────────────────── 충돌 응답 (M3-12b1) ─────────────────────────

/** 충돌 409 응답 본문(PostConflictErrorDto): 오류 형식 + 서버의 지금 상태 `latest`(AdminPostDetailDto). */
export function conflictResponse(code: string, latest: AdminPostDetail): Response {
  return jsonResponse(409, {
    statusCode: 409,
    code,
    message: code,
    path: '/',
    timestamp: new Date(0).toISOString(),
    latest,
  });
}

/** 409 SLUG_RESERVED 응답 본문(SlugReservedErrorDto): 오류 형식 + 대안 주소 제안(suggestions). latest는 없다. */
export function slugReservedResponse(suggestions: string[]): Response {
  return jsonResponse(409, {
    statusCode: 409,
    code: 'SLUG_RESERVED',
    message: 'SLUG_RESERVED',
    path: '/',
    timestamp: new Date(0).toISOString(),
    suggestions,
  });
}

/**
 * 다른 탭이 먼저 저장한 것처럼 만든다: 가짜 API의 상태를 latest로 바꾸고, METHOD path의 다음 응답 하나를 충돌 409(+latest)로 바꾼다.
 * 이후 같은 API의 성공 응답은 latest 위에서 만들어진다(내 버전 적용 뒤 저장 등).
 */
export function injectConflict(
  api: FakePostApi,
  request: { method: string; path: string; code: string; latest: AdminPostDetail },
): void {
  api.once(request.method, request.path, () => {
    api.post = request.latest.post;
    api.draft = request.latest.draft ?? null;
    return conflictResponse(request.code, request.latest);
  });
}

// ───────────────────────── 가짜 관리자 글 API ─────────────────────────

type Reply = (call: RecordedCall) => Response | Promise<Response>;

/** 끝을 테스트가 정하는 응답. resolve로 원하는 때에 응답을 보낸다. */
export interface Deferred {
  promise: Promise<Response>;
  resolve(response: Response): void;
}

export function deferred(): Deferred {
  let resolve: (response: Response) => void = () => {};
  const promise = new Promise<Response>((done) => (resolve = done));
  return { promise, resolve };
}

const tagRef = (name: string) => ({ name, slug: name.toLowerCase() });

/**
 * 백엔드 §5.1을 단순하게 흉내 내는 가짜 API. 요청은 http(installHttpMock)가 기록하고, 여기서는 응답만 만든다.
 * 버전은 성공할 때마다 1씩 오른다. 버전 검사는 하지 않는다(요청 본문은 테스트가 직접 단언한다).
 * once로 특정 요청(메서드+경로)의 다음 응답 하나를 바꿀 수 있다(409·지연 등).
 */
export class FakePostApi {
  post: AdminPost | null;
  draft: PostDraft | null;
  private readonly overrides: Array<{ key: string; reply: Reply }> = [];

  constructor(detail: { post: AdminPost | null; draft?: PostDraft | null }) {
    this.post = detail.post;
    this.draft = detail.draft ?? null;
  }

  /** `METHOD /path`(쿼리 제외)의 다음 응답 하나를 바꾼다. */
  once(method: string, path: string, reply: Reply): void {
    this.overrides.push({ key: `${method} ${path}`, reply });
  }

  install(http: HttpMock): void {
    http.respondWith((call) => this.handle(call));
  }

  private detail(status = 200): Response {
    return jsonResponse(status, { post: this.post, draft: this.draft });
  }

  private now(): string {
    return new Date().toISOString();
  }

  private applyTo<T extends AdminPost | PostDraft>(target: T, body: Record<string, unknown>): T {
    const next = { ...target } as Record<string, unknown>;
    for (const [key, value] of Object.entries(body)) {
      if (['expectedVersion', 'expectedPostVersion', 'draftId'].includes(key)) continue;
      next[key] = key === 'tags' && 'id' in target ? (value as string[]).map(tagRef) : value;
    }
    next.updatedAt = this.now();
    return next as T;
  }

  handle(call: RecordedCall): Response | Promise<Response> {
    const path = call.path.split('?')[0]!;
    const override = this.takeOverride(`${call.method} ${path}`);
    if (override) return override(call);
    const categories = call.method === 'GET' ? CATEGORY_REPLIES[path] : undefined;
    if (categories) return jsonResponse(200, categories);
    const body = bodyJsonOf(call) ?? {};
    if (call.method === 'POST' && path === ADMIN_POSTS_PATH) return this.create(body);
    const post = this.post;
    if (!post || !path.startsWith(postPath(post.id))) return errorResponse(404, 'POST_NOT_FOUND');
    const action = this.actions[`${call.method} ${path.slice(postPath(post.id).length)}`];
    if (!action) return errorResponse(404, 'NOT_FOUND');
    action(post, body);
    return this.detail();
  }

  private takeOverride(key: string): Reply | undefined {
    const index = this.overrides.findIndex((item) => item.key === key);
    if (index < 0) return undefined;
    return this.overrides.splice(index, 1)[0]!.reply;
  }

  private create(body: Record<string, unknown>): Response {
    const base = adminPost({
      id: CREATED_POST_ID,
      slug: (body.slug as string | undefined) ?? 'created-post',
      version: 1,
      excerpt: null,
      coverImageUrl: null,
      categoryId: null,
      tags: [],
      createdAt: this.now(),
    });
    this.post = this.applyTo(base, body);
    this.draft = null;
    return this.detail(201);
  }

  /** 작업본이 공개본에 옮기는 내용 필드. */
  private contentOfDraft(draft: PostDraft): Partial<AdminPost> {
    return {
      title: draft.title,
      contentMd: draft.contentMd,
      excerpt: draft.excerpt,
      tags: draft.tags.map(tagRef),
    };
  }

  private bumped(post: AdminPost, changes: Partial<AdminPost>): AdminPost {
    return { ...post, ...changes, version: post.version + 1, updatedAt: this.now() };
  }

  /** `METHOD /글 id 뒤 경로`별 상태 변경. 응답은 언제나 지금 상태(AdminPostDetailDto)다. */
  private readonly actions: Record<
    string,
    (post: AdminPost, body: Record<string, unknown>) => void
  > = {
    'GET ': () => {},
    'PATCH ': (post, body) => {
      this.post = { ...this.applyTo(post, body), version: post.version + 1 };
    },
    'PUT /draft': (post, body) => {
      const base = this.draft ?? postDraft({ baseVersion: post.version, version: 0 });
      this.draft = {
        ...this.applyTo(base, body),
        draftId: this.draft?.draftId ?? NEXT_DRAFT_ID,
        version: base.version + 1,
      };
    },
    'DELETE /draft': () => {
      this.draft = null;
    },
    'POST /draft/publish': (post) => {
      this.post = this.bumped(post, this.contentOfDraft(this.draft!));
      this.draft = null;
    },
    'POST /publish': (post, body) => {
      const at = typeof body.publishedAt === 'string' ? body.publishedAt : this.now();
      const scheduled = Date.parse(at) > Date.now();
      this.post = this.bumped(post, {
        state: scheduled ? 'SCHEDULED' : 'PUBLISHED',
        publishedAt: at,
      });
    },
    // 비공개: 작업본이 있으면 합침(mergeDraft)이면 내용을 공개본에 옮기고, 어느 쪽이든 작업본은 없어진다(백엔드 §5.1).
    'POST /unpublish': (post, body) => {
      const merged = body.mergeDraft === true && this.draft ? this.contentOfDraft(this.draft) : {};
      this.post = this.bumped(post, { ...merged, state: 'DRAFT', publishedAt: null });
      this.draft = null;
    },
    // 즉시 반영 필드(M3-12b2): 공개본만 바뀌고 Post.version이 오른다. 작업본은 그대로다.
    'PATCH /featured': (post, body) => {
      this.post = this.bumped(post, { isFeatured: body.isFeatured === true });
    },
    'POST /slug': (post, body) => {
      this.post = this.bumped(post, { slug: String(body.slug) });
    },
    'POST /schedule': (post, body) => {
      this.post = this.bumped(post, { publishedAt: String(body.publishedAt) });
    },
  };
}

// ───────────────────────── 미디어 API (M3-12a) ─────────────────────────

type MediaSchemas = components['schemas'];
export type MediaDtoT = MediaSchemas['MediaDto'];
export type MediaListItem = MediaSchemas['MediaListItemDto'];
export const MEDIA_PATH = '/api/admin/media';
/** 업로드한 이미지 목록 한 쪽 크기(지시서 규약 6). */
export const MEDIA_PAGE_SIZE = 24;

let mediaSeq = 0;

/** 목록 항목. 같은 이름의 항목이 겹치지 않게 id·url은 호출마다 다르다. */
export function mediaItem(overrides: Partial<MediaListItem> = {}): MediaListItem {
  mediaSeq += 1;
  const name = overrides.originalName ?? `image-${mediaSeq}.png`;
  return {
    id: `00000000-0000-4000-8000-${String(mediaSeq).padStart(12, '0')}`,
    kind: 'IMAGE',
    mimeType: 'image/png',
    originalName: name,
    sizeBytes: 2048,
    url: `/uploads/2026/12/${mediaSeq}-${name}`,
    usageCount: 0,
    width: 640,
    height: 480,
    createdAt: '2026-12-03T00:00:00.000Z',
    ...overrides,
  };
}

export const mediaItems = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    mediaItem({ originalName: `photo-${String(index + 1).padStart(2, '0')}.png` }),
  );

/** 백엔드 미디어 API(§5)를 흉내 내는 가짜. 업로드하면 목록 맨 앞(최신순)에 더한다. 요청 기록은 http가 한다. */
export class FakeMediaApi {
  items: MediaListItem[];
  private readonly overrides: Array<{ method: string; reply: Reply }> = [];

  constructor(items: MediaListItem[] = []) {
    this.items = [...items];
  }

  /** 다음 `method` 요청 하나의 응답을 바꾼다(413·400·지연 등). */
  once(method: 'GET' | 'POST', reply: Reply): void {
    this.overrides.push({ method, reply });
  }

  matches(call: RecordedCall): boolean {
    return call.path.split('?')[0] === MEDIA_PATH;
  }

  handle(call: RecordedCall): Response | Promise<Response> {
    const index = this.overrides.findIndex((item) => item.method === call.method);
    if (index >= 0) return this.overrides.splice(index, 1)[0]!.reply(call);
    if (call.method === 'POST') return this.upload(call);
    if (call.method === 'GET') return this.list(call);
    return errorResponse(405, 'METHOD_NOT_ALLOWED');
  }

  private upload(call: RecordedCall): Response {
    const name = /filename="([^"]*)"/.exec(call.body ?? '')?.[1];
    if (!name) return errorResponse(400, 'MEDIA_INVALID');
    const item = mediaItem({ originalName: name });
    this.items = [item, ...this.items];
    const dto: MediaDtoT = {
      id: item.id,
      kind: item.kind,
      mimeType: item.mimeType,
      originalName: item.originalName,
      sizeBytes: item.sizeBytes,
      url: item.url,
      width: item.width,
      height: item.height,
      createdAt: item.createdAt,
    };
    return jsonResponse(201, dto);
  }

  private list(call: RecordedCall): Response {
    const query = new URL(call.path, 'http://localhost').searchParams;
    const page = Number(query.get('page') ?? 1);
    const size = Number(query.get('size') ?? MEDIA_PAGE_SIZE);
    const body: MediaSchemas['MediaListResponseDto'] = {
      items: this.items.slice((page - 1) * size, page * size),
      page,
      size,
      totalItems: this.items.length,
      totalPages: Math.ceil(this.items.length / size),
    };
    return jsonResponse(200, body);
  }
}

/** 글 API와 미디어 API를 한 fetch 모의에 함께 건다(미디어 경로는 media, 나머지는 post). */
export function installApis(http: HttpMock, post: FakePostApi, media: FakeMediaApi): void {
  http.respondWith((call) => (media.matches(call) ? media.handle(call) : post.handle(call)));
}

/** 다음 업로드(POST) 응답을 테스트가 풀 때까지 늦춘다. 풀면 가짜 API의 정상 응답(또는 reply)을 준다. */
export function holdNextUpload(media: FakeMediaApi, reply?: (call: RecordedCall) => Response) {
  let release: () => void = () => {};
  const gate = new Promise<void>((done) => (release = done));
  media.once('POST', async (call) => {
    await gate;
    return reply ? reply(call) : media.handle(call);
  });
  return () => release();
}

/**
 * 업로드 테스트용 파일. jsdom의 File·FormData는 Node(undici) Request가 읽지 못해 본문이 비므로
 * Node의 File(node:buffer)을 쓴다. size를 주면 file.size가 그 값으로 보인다(10MB 초과 검사용, 실제 바이트는 작다).
 */
export function imageFile(name = 'photo.png', type = 'image/png', size?: number): File {
  const file = new NodeFile([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe])], name, {
    type,
  });
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  return file as unknown as File;
}

/**
 * 전역 FormData를 Node의 것으로 바꿔 multipart 본문(파일 바이트 포함)이 실제로 실리게 한다(client.spec.ts와 같은 방식).
 * 돌려주는 함수로 되돌린다. beforeEach에서 await 하고 afterEach에서 되돌린다.
 */
export async function installNodeFormData(): Promise<() => void> {
  const original = globalThis.FormData;
  const nodeFormData = (await new Response(new URLSearchParams('probe=1')).formData())
    .constructor as typeof FormData;
  globalThis.FormData = nodeFormData;
  return () => {
    globalThis.FormData = original;
  };
}

const CATEGORY_REPLIES: Record<string, unknown> = {
  '/api/admin/categories': ADMIN_CATEGORIES,
  '/api/categories': PUBLIC_CATEGORIES,
};

// ───────────────────────── MarkdownSourceInput 모의 ─────────────────────────

export interface MarkdownSourceHandle {
  getSelection(): { from: number; to: number };
  replace(text: string, from: number, to: number): void;
  focus(): void;
}

export interface MarkdownSourceInputProps {
  value: string;
  onChange(value: string): void;
  label: string;
  onSelectionChange?(from: number, to: number): void;
  inputRef?: Ref<MarkdownSourceHandle>;
  /** 발행·작업본 폐기 요청 중 편집 잠금(Codex r1 판정 8). CodeMirror의 읽기 전용처럼 입력·치환을 받지 않는다. */
  readOnly?: boolean;
  /** M3-12a: 파일 붙여넣기·드롭. 기본 동작을 막고 파일과 넣을 위치(붙여넣기=선택 시작, 드롭=놓은 위치)를 알린다. 텍스트만이면 부르지 않는다. */
  onFiles?(files: File[], at: number): void;
}

/** 모의 입력 상자를 찾는 test id. 접근 가능한 이름은 구현이 넘긴 label이다. */
export const SOURCE_TEST_ID = 'markdown-source-mock';

/**
 * 모의 입력 상자의 replace() 호출 기록(M3-12a). "한 번에 되돌아간다"는 CodeMirror에서 한 번의 replace(=트랜잭션 한 번)이므로
 * 화면이 선택·치환을 replace 한 번으로 처리하는지 본다. 테스트마다 `sourceReplaceCalls.length = 0`으로 비운다.
 */
export const sourceReplaceCalls: Array<{ text: string; from: number; to: number }> = [];

/**
 * CodeMirror 대신 쓰는 <textarea>. 핸들 계약(테스트 쪽 해석, 인계 노트 가정):
 * - getSelection(): 지금 선택 범위
 * - replace(text, from, to): 문서 전체를 text로 바꾸고 선택을 [from, to]로 둔다(applyMarkdownCommand 결과를 그대로 넣는 용도).
 *   CodeMirror처럼 문서가 바뀌면 onChange도 부른다.
 */
export function MockMarkdownSourceInput({
  value,
  onChange,
  label,
  onSelectionChange,
  inputRef,
  readOnly = false,
  onFiles,
}: MarkdownSourceInputProps) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const pendingSelection = useRef<{ from: number; to: number } | null>(null);

  useImperativeHandle(inputRef, () => ({
    getSelection() {
      const element = textarea.current;
      return { from: element?.selectionStart ?? 0, to: element?.selectionEnd ?? 0 };
    },
    replace(text, from, to) {
      if (readOnly) return;
      sourceReplaceCalls.push({ text, from, to });
      pendingSelection.current = { from, to };
      if (textarea.current) textarea.current.value = text;
      onChange(text);
      textarea.current?.setSelectionRange(from, to);
    },
    focus() {
      textarea.current?.focus();
    },
  }));

  useEffect(() => {
    const selection = pendingSelection.current;
    if (!selection || !textarea.current) return;
    textarea.current.setSelectionRange(selection.from, selection.to);
    pendingSelection.current = null;
  });

  const reportSelection = () => {
    const element = textarea.current;
    if (element) onSelectionChange?.(element.selectionStart, element.selectionEnd);
  };

  return (
    <textarea
      ref={textarea}
      aria-label={label}
      data-testid={SOURCE_TEST_ID}
      value={value}
      readOnly={readOnly}
      onChange={(event) => {
        // 읽기 전용 CodeMirror는 문서 변경을 내보내지 않는다. fireEvent.change로 바꿔도 알리지 않는다.
        if (!readOnly) onChange(event.target.value);
      }}
      onSelect={reportSelection}
      onKeyUp={reportSelection}
      onMouseUp={reportSelection}
      onPaste={(event) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (files.length === 0) return;
        event.preventDefault();
        onFiles?.(files, event.currentTarget.selectionStart);
      }}
      onDrop={(event) => {
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (files.length === 0) return;
        event.preventDefault();
        // 놓은 위치는 jsdom에서 알 수 없어 테스트가 dataTransfer.dropAt으로 준다. 없으면 선택 시작.
        const dropAt = (event.dataTransfer as unknown as { dropAt?: number }).dropAt;
        onFiles?.(files, dropAt ?? event.currentTarget.selectionStart);
      }}
    />
  );
}

/**
 * 이미지·파일을 붙여넣는다. 돌려주는 값은 dispatchEvent 결과다(false면 기본 동작이 막힌 것).
 * files가 비면 텍스트 붙여넣기다.
 */
export async function pasteFiles(files: File[]): Promise<boolean> {
  const textarea = await sourceInput();
  return fireEvent.paste(textarea, { clipboardData: { files, types: ['Files'] } });
}

/** 파일을 at 위치에 끌어 놓는다. 돌려주는 값은 dispatchEvent 결과(false면 기본 동작이 막힘). */
export async function dropFiles(files: File[], at: number): Promise<boolean> {
  const textarea = await sourceInput();
  return fireEvent.drop(textarea, { dataTransfer: { files, types: ['Files'], dropAt: at } });
}

/** 모의 본문 입력 상자. */
export const sourceInput = async () =>
  (await screen.findByTestId(SOURCE_TEST_ID)) as HTMLTextAreaElement;

/** 본문 전체를 바꾼다(입력 이벤트 한 번). */
export async function setSource(text: string) {
  const textarea = await sourceInput();
  fireEvent.change(textarea, { target: { value: text } });
}

/** 본문에서 [from, to]를 선택한 것처럼 한다. */
export async function selectSource(from: number, to: number) {
  const textarea = await sourceInput();
  textarea.focus();
  textarea.setSelectionRange(from, to);
  fireEvent.select(textarea);
}

// ───────────────────────── renderPreview 모의 ─────────────────────────

export type PreviewResult =
  { ok: true; node: ReactNode } | { ok: false; reason: 'unauthorized' | 'too_large' };

/** 미리보기 서버 액션 모의. 기본은 입력을 그대로 <p data-preview>로 그린 결과다. */
export const previewNodeOf = (markdown: string): ReactNode =>
  createElement('p', { 'data-preview-result': '' }, `렌더 결과: ${markdown}`);

// ───────────────────────── 시간·창·이탈 ─────────────────────────

/**
 * 가짜 타이머(실제 시간도 함께 흐름 — Testing Library의 findBy·waitFor가 멈추지 않게). Date도 NOW로 고정 후 흐른다.
 */
export function useEditorFakeTimers() {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
}

/** 가짜 시계를 ms만큼 앞으로 돌리고 그 사이 예약된 일·응답 처리를 끝낸다. */
export async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** 대기 중인 Promise·effect를 흘려보낸다(시간은 거의 흐르지 않는다). */
export async function flush() {
  await advance(0);
  await advance(0);
}

/**
 * jsdom에는 matchMedia가 없다. 데스크톱 폭(1280px)으로 `(min-width: Npx)`·`(max-width: Npx)`만 해석한다.
 * 구현이 CSS만으로 배치를 바꿔도(태블릿 미만 Split 숨김) 테스트는 영향이 없다.
 */
export function installDesktopMatchMedia(width = 1280) {
  const matches = (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+)px/.exec(query);
    if (min) return width >= Number(min[1]);
    if (max) return width <= Number(max[1]);
    return false;
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: matches(query),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

/** beforeunload를 보내 기본 경고(preventDefault)를 요청했는지 돌려준다. */
export function beforeUnloadBlocked(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** aria-live="polite" 영역의 글자를 모두 모은다(저장 상태 문구 확인용). */
export function politeText(container: ParentNode = document.body): string {
  return [...container.querySelectorAll('[aria-live="polite"]')]
    .map((element) => element.textContent ?? '')
    .join(' | ');
}

/** 확인창(<dialog>)의 "확인"을 누른다. */
export async function confirmDialog() {
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: '확인' }));
  await flush();
}

// ───────────────────────── 작업 줄·⋯ 메뉴 (M4-U6) ─────────────────────────

const EDITOR_MENU = { name: '글 작업 더 보기' };

/** 에디터 맨 위 작업 줄(상태 표시·저장 안내·버튼). */
export const workRow = () => screen.getByRole('group', { name: '글 작업' });

export const editorMenuButton = () => within(workRow()).getByRole('button', EDITOR_MENU);
export const queryEditorMenuButton = () => screen.queryByRole('button', EDITOR_MENU);

/** ⋯ 메뉴를 열고 메뉴를 돌려준다. 이미 열려 있으면 그대로 쓴다. 메뉴는 body로 portal되어 화면 전체에서 찾는다. */
export function openEditorMenu(): HTMLElement {
  const opened = screen.queryByRole('menu', EDITOR_MENU);
  if (opened) return opened;
  fireEvent.click(editorMenuButton());
  return screen.getByRole('menu', EDITOR_MENU);
}

export const editorMenuItem = (name: string) =>
  within(openEditorMenu()).getByRole('menuitem', { name });

/** ⋯ 메뉴에서 항목을 고른다. 끈 항목이면 아무 일도 없고 메뉴가 열린 채 남는다. */
export function chooseEditorAction(name: string) {
  fireEvent.click(editorMenuItem(name));
}

/** 항목이 꺼져 있는지 메뉴를 열어 읽고 Esc로 닫는다(포커스는 ⋯ 버튼에 남는다). */
export function isEditorActionDisabled(name: string): boolean {
  const disabled = editorMenuItem(name).getAttribute('aria-disabled') === 'true';
  fireEvent.keyDown(openEditorMenu(), { key: 'Escape' });
  return disabled;
}

const STATE_TEXTS = ['새 글', '초안', '발행', '예약', '편집 중'];

/** 작업 줄의 상태 표시 글자를 보이는 순서대로. 같은 글자를 쓰는 버튼·링크·저장 안내는 뺀다. */
export function editorStates(): string[] {
  const ownText = (element: Element) =>
    [...element.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .trim();
  return [...workRow().querySelectorAll('*')]
    .filter((element) => !element.closest('button, a, [aria-live]'))
    .map(ownText)
    .filter((text) => STATE_TEXTS.includes(text));
}

/** 접혀 있는 SEO 칸을 편다(처음에는 닫혀 있다). */
export function openSeoFields() {
  const toggle = screen.getByRole('button', { name: 'SEO 제목과 설명' });
  if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
}

/** 요청 기록 중 메서드+경로(쿼리 제외)가 같은 것만. */
export const callsOf = (http: HttpMock, method: string, path: string) =>
  http.calls.filter((call) => call.method === method && call.path.split('?')[0] === path);

const POST_ITEM_PATH = /^\/api\/admin\/posts\/\d+$/;
const POST_DRAFT_PATH = /^\/api\/admin\/posts\/\d+\/draft$/;
const INSTANT_PATH = /^\/api\/admin\/posts\/\d+\/(featured|slug|schedule)$/;

/** 글 저장 요청(POST 생성·PATCH 글·PUT 작업본)만. featured·slug·schedule 같은 즉시 반영 요청은 세지 않는다. */
export const saveCalls = (http: HttpMock) =>
  http.calls.filter((call) => {
    const path = call.path.split('?')[0]!;
    return (
      (call.method === 'POST' && path === ADMIN_POSTS_PATH) ||
      (call.method === 'PATCH' && POST_ITEM_PATH.test(path)) ||
      (call.method === 'PUT' && POST_DRAFT_PATH.test(path))
    );
  });

/** 즉시 반영 요청(PATCH .../featured · POST .../slug · POST .../schedule)만. */
export const instantCalls = (http: HttpMock) =>
  http.calls.filter((call) => INSTANT_PATH.test(call.path.split('?')[0]!));

// ───────────────────────── next/font 모의 ─────────────────────────

/**
 * next/font/google 모의 모듈. 글꼴 함수는 Next 컴파일러(SWC)가 바꿔 주는 것이라 Vitest에서는 부를 수 없다.
 * Prose(관리자 미리보기의 `.prose-jblog` 컨테이너)가 Noto Serif KR을 불러오므로 에디터·미리보기 테스트에서 쓴다.
 * 사용: `vi.mock('next/font/google', async () => (await import('…/post-editor-harness')).nextFontGoogleMock())`
 */
export function nextFontGoogleMock(): Record<string, unknown> {
  const font = () => ({
    className: 'font-mock',
    variable: '--font-mock',
    style: { fontFamily: "'Font Mock'" },
  });
  // Vitest는 모의 모듈에 실제로 있는 이름만 내보낸다. 프로젝트가 쓰는 글꼴 이름을 적는다(늘면 여기에 더한다).
  return { Noto_Serif_KR: font, Noto_Sans_KR: font, Inter: font, JetBrains_Mono: font };
}

// ───────────────────────── 페이지 그리기 ─────────────────────────

/**
 * 이미 풀린 Promise. React의 use()는 status·value가 붙은 thenable을 멈추지 않고 바로 읽는다.
 * page props(params·searchParams)를 이것으로 주면 use()로 읽는 구현도 다시 그릴 때 Suspense에 걸리지 않는다
 * (async 서버 컴포넌트의 await도 그대로 동작한다).
 */
export function settledPromise<T>(value: T): Promise<T> {
  return Object.assign(Promise.resolve(value), { status: 'fulfilled', value });
}

type PageComponent<P> = (props: P) => unknown;

/**
 * App Router 페이지를 그린다. 서버 컴포넌트(async 함수)면 결과를 기다려 그리고,
 * 클라이언트 컴포넌트(훅 사용)면 Suspense 안에서 그대로 그린다. 구현이 어느 쪽이어도 같은 테스트가 돈다.
 */
export async function renderPage<P extends object>(
  Page: PageComponent<P>,
  props: P,
  wrap: (node: ReactNode) => ReactNode = (node) => node,
) {
  let output: unknown;
  try {
    output = Page(props);
  } catch {
    output = undefined;
  }
  const isAsync = Boolean(output && typeof (output as Promise<unknown>).then === 'function');
  const node = isAsync
    ? ((await output) as ReactNode)
    : createElement(Page as unknown as ComponentType<P>, props);
  return renderSuspended(wrap(createElement(Suspense, { fallback: null }, node)) as ReactElement);
}

/**
 * Suspense 안에서 Promise(`use(params)` 등)를 기다리는 화면을 그린다. React 19는 act 밖에서 다시 그리기를 미루므로
 * 첫 그리기를 async act로 감싸야 Promise가 풀린 뒤 내용이 나타난다.
 */
export async function renderSuspended(element: ReactElement) {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = render(element);
  });
  return view!;
}
