import type { INestApplication } from '@nestjs/common';
import { Writable } from 'node:stream';
import request from 'supertest';
import { createApiDocument, createApp } from '../src/bootstrap';
import { ERROR_CODES } from '../src/common/errors/error-codes';
import { buildUnreachableDatabaseUrl } from './fixtures/database-url';
import { withAuthEnv } from './fixtures/auth-env';
import { TEST_INTERNAL_KEY } from './fixtures/internal-key';
import { PORTFOLIO_ADMIN_ROUTES } from './fixtures/admin-routes';
import { ERROR_BODY_KEYS, expectErrorShape } from './fixtures/error-body';

// M3-01 계약: 인증·관리자 글·작업본·미디어·캐시 갱신 API (지시서 docs/work/M3/tasks/M3-01.md).
// 새 핸들러는 501 이므로 문서(OpenAPI)와 공통 에러 형식을 확인한다. M3-02 부터 관리자 경로는 가드가 먼저 401 을 낸다.
//
// 해석 약속(구현이 지킬 것):
//  - 필드 표의 "?"는 응답이면 nullable, 요청이면 선택(required 에서 빠짐). 그 밖의 필드는 모두 required.
//  - 409 응답은 문서에 해당 에러 DTO 를 직접($ref) 또는 oneOf/anyOf/allOf 안에 둔다.
//  - 보안: components.securitySchemes 에 쿠키 `jb_at` apiKey 스킴이 있고 /api/admin/* 는 그 스킴을 요구한다.
//    상태 변경 관리자 요청(POST·PUT·PATCH·DELETE)은 X-Requested-With 헤더 파라미터(필수)를 문서에 표시한다.

const JSON_MEDIA_TYPE = 'application/json';
const MULTIPART_MEDIA_TYPE = 'multipart/form-data';
const SCHEMA_PREFIX = '#/components/schemas/';
const APP_TIMEOUT_MS = 20_000;
const CSRF_HEADER = 'X-Requested-With';
const ACCESS_COOKIE_NAME = 'jb_at';
const SAMPLE_UUID = '3f2b8c1e-5a7d-4e29-9b1c-0d4e6f8a2b3c';
const NO_CONTENT_STATUS = 204;
const UNAUTHORIZED_STATUS = 401;
const FUTURE_ISO = '2999-01-01T00:00:00.000Z';

const UNREACHABLE_DB_ENV = withAuthEnv({
  NODE_ENV: 'test',
  API_PORT: '4000',
  DATABASE_URL: buildUnreachableDatabaseUrl(),
  INTERNAL_API_KEY: TEST_INTERNAL_KEY,
});

interface SchemaNode {
  $ref?: string;
  allOf?: SchemaNode[];
  oneOf?: SchemaNode[];
  anyOf?: SchemaNode[];
  items?: SchemaNode;
  properties?: Record<string, SchemaNode>;
  required?: string[];
  type?: string;
  format?: string;
  enum?: string[];
  nullable?: boolean;
  default?: unknown;
  minimum?: number;
  maximum?: number;
}

interface ParameterNode {
  name: string;
  in: string;
  required?: boolean;
  schema?: SchemaNode;
}

interface ContentNode {
  content?: Record<string, { schema?: SchemaNode }>;
}

interface OperationNode {
  parameters?: ParameterNode[];
  requestBody?: ContentNode;
  responses?: Record<string, ContentNode>;
  security?: Array<Record<string, unknown>>;
}

type ApiDocument = ReturnType<typeof createApiDocument>;

function discardLogs(): Writable {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
}

function refName(node: SchemaNode | undefined): string | undefined {
  return node?.$ref?.startsWith(SCHEMA_PREFIX) ? node.$ref.slice(SCHEMA_PREFIX.length) : undefined;
}

function component(document: ApiDocument, name: string): SchemaNode {
  const schema = document.components?.schemas?.[name];
  if (!schema) throw new Error(`components.schemas 에 ${name} 이(가) 없다`);
  return schema as SchemaNode;
}

function flatten(
  document: ApiDocument,
  node: SchemaNode,
): { fields: Record<string, SchemaNode>; required: Set<string> } {
  if (node.$ref) return flatten(document, component(document, refName(node) as string));
  const fields: Record<string, SchemaNode> = {};
  const required = new Set<string>();
  for (const member of node.allOf ?? []) {
    const part = flatten(document, member);
    Object.assign(fields, part.fields);
    part.required.forEach((key) => required.add(key));
  }
  Object.assign(fields, node.properties ?? {});
  (node.required ?? []).forEach((key) => required.add(key));
  return { fields, required };
}

function schemaOf(document: ApiDocument, name: string) {
  return flatten(document, component(document, name));
}

function targetName(field: SchemaNode | undefined): string | undefined {
  if (!field) return undefined;
  return refName(field) ?? refName(field.allOf?.[0]) ?? refName(field.items);
}

// 인라인 enum 또는 이름 있는 enum 컴포넌트($ref, allOf[$ref], 배열 items)를 풀어 값 목록을 낸다.
function enumValues(document: ApiDocument, field: SchemaNode | undefined): string[] {
  if (!field) return [];
  if (field.enum) return [...field.enum].sort();
  const name = targetName(field);
  if (name) return enumValues(document, component(document, name));
  if (field.items) return enumValues(document, field.items);
  return [];
}

// 스키마 트리에 나오는 모든 $ref 이름(참조를 따라가지는 않는다).
function referencedNames(node: SchemaNode | undefined): Set<string> {
  const names = new Set<string>();
  if (!node) return names;
  const name = refName(node);
  if (name) names.add(name);
  const children = [
    ...(node.allOf ?? []),
    ...(node.oneOf ?? []),
    ...(node.anyOf ?? []),
    ...(node.items ? [node.items] : []),
  ];
  children.forEach((child) => referencedNames(child).forEach((n) => names.add(n)));
  return names;
}

function operation(document: ApiDocument, method: string, path: string): OperationNode {
  const op = (document.paths[path] as Record<string, unknown> | undefined)?.[method.toLowerCase()];
  if (!op) throw new Error(`OpenAPI 문서에 ${method} ${path} 가 없다`);
  return op as OperationNode;
}

function responseSchema(
  op: OperationNode,
  status: string,
  media = JSON_MEDIA_TYPE,
): SchemaNode | undefined {
  return op.responses?.[status]?.content?.[media]?.schema;
}

function requestSchema(op: OperationNode, media = JSON_MEDIA_TYPE): SchemaNode | undefined {
  return op.requestBody?.content?.[media]?.schema;
}

function parameter(op: OperationNode, name: string) {
  const found = op.parameters?.find((p) => p.name === name);
  if (!found) throw new Error(`파라미터 ${name} 이(가) 없다`);
  return found;
}

// [메서드, 경로, 요청 DTO, 성공 코드, 응답 DTO(배열이면 [DTO]), 문서에 있어야 하는 그 밖의 응답 코드]
type OperationRow = [string, string, string | null, string, string | string[] | null, string[]];

const ADMIN_POST_DETAIL = 'AdminPostDetailDto';
const OPERATIONS: OperationRow[] = [
  ['GET', '/api/auth/github', null, '302', null, ['429']],
  ['GET', '/api/auth/github/callback', null, '302', null, ['429']],
  ['POST', '/api/auth/refresh', null, '204', null, ['401', '409']],
  ['POST', '/api/auth/logout', null, '204', null, []],
  ['GET', '/api/auth/me', null, '200', 'MeDto', ['401']],
  ['GET', '/api/admin/security', null, '200', 'SecurityOverviewDto', ['401']],
  ['DELETE', '/api/admin/security/sessions/{id}', null, '204', null, ['401', '404']],
  ['GET', '/api/admin/posts', null, '200', 'AdminPostListResponseDto', ['400', '401']],
  ['GET', '/api/admin/posts/{id}', null, '200', ADMIN_POST_DETAIL, ['401', '404']],
  [
    'POST',
    '/api/admin/posts',
    'CreatePostDto',
    '201',
    ADMIN_POST_DETAIL,
    ['400', '401', '403', '409'],
  ],
  ['PATCH', '/api/admin/posts/{id}', 'UpdateDraftPostDto', '200', ADMIN_POST_DETAIL, ['409']],
  ['DELETE', '/api/admin/posts/{id}', null, '204', null, ['409']],
  ['POST', '/api/admin/posts/{id}/publish', 'PublishPostDto', '200', ADMIN_POST_DETAIL, ['409']],
  [
    'POST',
    '/api/admin/posts/{id}/unpublish',
    'UnpublishPostDto',
    '200',
    ADMIN_POST_DETAIL,
    ['400', '409'],
  ],
  ['PUT', '/api/admin/posts/{id}/draft', 'SaveDraftDto', '200', ADMIN_POST_DETAIL, ['409']],
  [
    'POST',
    '/api/admin/posts/{id}/draft/publish',
    'PublishDraftDto',
    '200',
    ADMIN_POST_DETAIL,
    ['409'],
  ],
  ['DELETE', '/api/admin/posts/{id}/draft', null, '200', ADMIN_POST_DETAIL, ['409']],
  ['PATCH', '/api/admin/posts/{id}/featured', 'SetFeaturedDto', '200', ADMIN_POST_DETAIL, ['409']],
  ['POST', '/api/admin/posts/{id}/slug', 'ChangeSlugDto', '200', ADMIN_POST_DETAIL, ['409']],
  [
    'POST',
    '/api/admin/posts/{id}/schedule',
    'ChangeScheduleDto',
    '200',
    ADMIN_POST_DETAIL,
    ['409'],
  ],
  ['GET', '/api/admin/categories', null, '200', ['AdminCategoryDto'], ['401']],
  // M3-17 카테고리 관리. 요청 DTO 이름은 고정하지 않는다(필드는 openapi-admin-categories.e2e-spec.ts 가 본다).
  ['POST', '/api/admin/categories', null, '201', 'AdminCategoryDto', ['400', '401', '403', '409']],
  ['PATCH', '/api/admin/categories/order', null, '200', ['AdminCategoryDto'], ['400', '409']],
  ['PATCH', '/api/admin/categories/{id}', null, '200', 'AdminCategoryDto', ['400', '404', '409']],
  ['DELETE', '/api/admin/categories/{id}', null, '204', null, ['400', '404', '409']],
  // M3-19 공개 메뉴(필드는 openapi-site-menus.e2e-spec.ts 가 본다).
  ['GET', '/api/admin/site-menus', null, '200', ['SiteMenuDto'], ['401']],
  [
    'PATCH',
    '/api/admin/site-menus/{key}',
    'UpdateSiteMenuDto',
    '200',
    'SiteMenuDto',
    ['400', '401', '403', '404'],
  ],
  // M4-T2 사이트 설정(필드는 openapi-site-settings.e2e-spec.ts 가 본다).
  ['GET', '/api/admin/site-settings', null, '200', 'SiteSettingsDto', ['401']],
  [
    'PATCH',
    '/api/admin/site-settings',
    'UpdateSiteSettingsDto',
    '200',
    'SiteSettingsDto',
    ['400', '401', '403'],
  ],
  // M4-01 포트폴리오(필드·오류 코드는 openapi-portfolio-*.e2e-spec.ts 가 본다). 목록 응답(배열)은 응답 DTO 칸을 비운다.
  ['GET', '/api/admin/projects', null, '200', null, ['400', '401']],
  ['GET', '/api/admin/projects/{id}', null, '200', 'AdminProjectDto', ['400', '401', '404']],
  [
    'POST',
    '/api/admin/projects',
    'CreateProjectDto',
    '201',
    'AdminProjectDto',
    ['400', '401', '403', '409', '422'],
  ],
  [
    'PATCH',
    '/api/admin/projects/{id}',
    'UpdateProjectDto',
    '200',
    'AdminProjectDto',
    ['400', '401', '403', '404', '409', '422'],
  ],
  ['DELETE', '/api/admin/projects/{id}', null, '204', null, ['400', '401', '403', '404']],
  ['PATCH', '/api/admin/projects/order', null, '200', null, ['400', '401', '403', '409']],
  ['GET', '/api/admin/experiences', null, '200', null, ['400', '401']],
  [
    'POST',
    '/api/admin/experiences',
    'CreateExperienceDto',
    '201',
    'AdminExperienceDto',
    ['400', '401', '403'],
  ],
  [
    'PATCH',
    '/api/admin/experiences/{id}',
    'UpdateExperienceDto',
    '200',
    'AdminExperienceDto',
    ['400', '401', '403', '404'],
  ],
  ['DELETE', '/api/admin/experiences/{id}', null, '204', null, ['400', '401', '403', '404']],
  ['PATCH', '/api/admin/experiences/order', null, '200', null, ['400', '401', '403', '409']],
  ['GET', '/api/admin/tech-stacks', null, '200', null, ['400', '401']],
  [
    'POST',
    '/api/admin/tech-stacks',
    'CreateTechStackDto',
    '201',
    'AdminTechStackDto',
    ['400', '401', '403', '409'],
  ],
  [
    'PATCH',
    '/api/admin/tech-stacks/{id}',
    'UpdateTechStackDto',
    '200',
    'AdminTechStackDto',
    ['400', '401', '403', '404', '409'],
  ],
  ['DELETE', '/api/admin/tech-stacks/{id}', null, '204', null, ['400', '401', '403', '404']],
  ['PATCH', '/api/admin/tech-stacks/order', null, '200', null, ['400', '401', '403', '409']],
  ['GET', '/api/admin/profile', null, '200', 'AdminProfileDto', ['400', '401', '404']],
  [
    'PUT',
    '/api/admin/profile',
    'UpdateProfileDto',
    '200',
    'AdminProfileDto',
    ['400', '401', '403'],
  ],
  // MD1-04: 저장소 오류는 503 MEDIA_STORAGE_UNAVAILABLE.
  ['POST', '/api/admin/media', null, '201', 'MediaDto', ['400', '413', '503']],
  // MD1-04: 업로드 파일 공개 라우트. 전역 prefix(/api) 밖, 인증 없음.
  ['GET', '/uploads/{key}', null, '200', null, ['404', '503']],
  ['GET', '/api/admin/media', null, '200', 'MediaListResponseDto', []],
  // M4-U8e: 사용처 조회(읽기). 없는 미디어 404, UUID 아님 400.
  [
    'GET',
    '/api/admin/media/{id}/usages',
    null,
    '200',
    'MediaUsageListResponseDto',
    ['400', '401', '404'],
  ],
  ['DELETE', '/api/admin/media/{id}', null, '204', null, ['404', '409']],
  ['GET', '/api/admin/revalidate/events', null, '200', 'RevalidateEventListResponseDto', []],
  ['POST', '/api/admin/revalidate/events/{id}/retry', null, '204', null, ['404']],
  ['POST', '/api/admin/revalidate/all', null, '202', null, []],
];

// 경로마다 문서에 선언돼야 하는 409 에러 DTO (지시서 "409 응답 형태" 표).
const CONFLICT_DTO: Array<[string, string, string]> = [
  ['PATCH', '/api/admin/posts/{id}', 'PostConflictErrorDto'],
  ['DELETE', '/api/admin/posts/{id}', 'PostConflictErrorDto'],
  ['POST', '/api/admin/posts/{id}/publish', 'PostConflictErrorDto'],
  ['POST', '/api/admin/posts/{id}/unpublish', 'PostConflictErrorDto'],
  ['PUT', '/api/admin/posts/{id}/draft', 'PostConflictErrorDto'],
  ['POST', '/api/admin/posts/{id}/draft/publish', 'PostConflictErrorDto'],
  ['DELETE', '/api/admin/posts/{id}/draft', 'PostConflictErrorDto'],
  ['PATCH', '/api/admin/posts/{id}/featured', 'PostConflictErrorDto'],
  ['POST', '/api/admin/posts/{id}/slug', 'PostConflictErrorDto'],
  ['POST', '/api/admin/posts/{id}/schedule', 'PostConflictErrorDto'],
  ['POST', '/api/admin/posts', 'SlugReservedErrorDto'],
  ['PATCH', '/api/admin/posts/{id}', 'SlugReservedErrorDto'],
  ['POST', '/api/admin/posts/{id}/slug', 'SlugReservedErrorDto'],
  ['DELETE', '/api/admin/media/{id}', 'MediaInUseErrorDto'],
];

// DTO -> 필드. optional: 요청에서 선택(required 아님). nullable: 응답에서 null 가능. ref: 가리키는 DTO.
interface FieldSpec {
  optional?: boolean;
  nullable?: boolean;
  ref?: string;
}
const CONTENT_FIELDS: Record<string, FieldSpec> = {
  title: {},
  excerpt: { optional: true },
  contentMd: {},
  coverImageUrl: { optional: true },
  categoryId: { optional: true },
  tags: {},
  seoTitle: { optional: true },
  seoDescription: { optional: true },
};
const OPTIONAL_CONTENT_FIELDS = Object.fromEntries(
  Object.keys(CONTENT_FIELDS).map((key) => [key, { optional: true }]),
);
const PAGE_FIELDS = { page: {}, size: {}, totalItems: {}, totalPages: {} };

const RESPONSE_DTO_FIELDS: Record<string, Record<string, FieldSpec>> = {
  MeDto: { id: {}, githubLogin: {}, avatarUrl: { nullable: true } },
  LoginAuditDto: {
    id: {},
    result: {},
    githubLogin: { nullable: true },
    userAgent: { nullable: true },
    createdAt: {},
  },
  SessionDto: { id: {}, createdAt: {}, expiresAt: {}, current: {} },
  SecurityOverviewDto: { loginAudits: { ref: 'LoginAuditDto' }, sessions: { ref: 'SessionDto' } },
  // M3-17 규약 4: 관리자 목록·생성·수정 응답 항목(§5.1-b 글 수 정의 포함)
  AdminCategoryDto: {
    id: {},
    name: {},
    slug: {},
    sortOrder: {},
    isActive: {},
    postCount: {},
    draftOnlyCount: {},
  },
  AdminPostSummaryDto: {
    id: {},
    slug: {},
    title: {},
    state: {},
    hasDraft: {},
    draftUpdatedAt: { nullable: true },
    isFeatured: {},
    publishedAt: { nullable: true },
    updatedAt: {},
    version: {},
    category: { nullable: true, ref: 'CategoryRefDto' },
  },
  AdminPostListResponseDto: { items: { ref: 'AdminPostSummaryDto' }, ...PAGE_FIELDS },
  AdminPostDto: {
    id: {},
    slug: {},
    title: {},
    excerpt: { nullable: true },
    contentMd: {},
    coverImageUrl: { nullable: true },
    categoryId: { nullable: true },
    tags: { ref: 'TagRefDto' },
    isFeatured: {},
    seoTitle: { nullable: true },
    seoDescription: { nullable: true },
    state: {},
    publishedAt: { nullable: true },
    readingMinutes: {},
    version: {},
    createdAt: {},
    updatedAt: {},
  },
  PostDraftDto: {
    draftId: {},
    baseVersion: {},
    version: {},
    title: {},
    excerpt: { nullable: true },
    contentMd: {},
    coverImageUrl: { nullable: true },
    categoryId: { nullable: true },
    tags: {},
    seoTitle: { nullable: true },
    seoDescription: { nullable: true },
    updatedAt: {},
  },
  AdminPostDetailDto: {
    post: { ref: 'AdminPostDto' },
    draft: { nullable: true, ref: 'PostDraftDto' },
  },
  MediaDto: {
    id: {},
    kind: {},
    url: {},
    originalName: {},
    mimeType: {},
    sizeBytes: {},
    width: { nullable: true },
    height: { nullable: true },
    createdAt: {},
  },
  MediaListItemDto: {
    id: {},
    kind: {},
    url: {},
    originalName: {},
    mimeType: {},
    sizeBytes: {},
    width: { nullable: true },
    height: { nullable: true },
    createdAt: {},
    usageCount: {},
  },
  MediaListResponseDto: { items: { ref: 'MediaListItemDto' }, ...PAGE_FIELDS },
  MediaUsageDto: { ownerType: {}, ownerId: {} },
  // M4-U8e: title·postId 는 필수이면서 null 가능.
  MediaUsageItemDto: {
    ownerType: {},
    ownerId: {},
    title: { nullable: true },
    postId: { nullable: true },
  },
  MediaUsageListResponseDto: { items: { ref: 'MediaUsageItemDto' } },
  RevalidateEventDto: {
    id: {},
    tags: {},
    reason: {},
    status: {},
    attempts: {},
    lastError: { nullable: true },
    nextAttemptAt: {},
    createdAt: {},
    processedAt: { nullable: true },
  },
  RevalidateEventListResponseDto: { items: { ref: 'RevalidateEventDto' }, ...PAGE_FIELDS },
};

const REQUEST_DTO_FIELDS: Record<string, Record<string, FieldSpec>> = {
  CreatePostDto: { ...CONTENT_FIELDS, slug: { optional: true }, isFeatured: { optional: true } },
  UpdateDraftPostDto: {
    ...OPTIONAL_CONTENT_FIELDS,
    slug: { optional: true },
    isFeatured: { optional: true },
    expectedVersion: {},
  },
  PublishPostDto: { expectedVersion: {}, publishedAt: { optional: true } },
  UnpublishPostDto: {
    expectedVersion: {},
    mergeDraft: { optional: true },
    draftId: { optional: true },
    expectedDraftVersion: { optional: true },
    force: { optional: true },
    confirmedPostVersion: { optional: true },
  },
  SaveDraftDto: {
    ...CONTENT_FIELDS,
    expectedPostVersion: { optional: true },
    draftId: { optional: true },
    expectedVersion: { optional: true },
  },
  PublishDraftDto: {
    draftId: {},
    expectedVersion: {},
    force: { optional: true },
    confirmedPostVersion: { optional: true },
  },
  SetFeaturedDto: { expectedVersion: {}, isFeatured: {} },
  ChangeSlugDto: { expectedVersion: {}, slug: {} },
  ChangeScheduleDto: { expectedVersion: {}, publishedAt: {} },
};

// 409 에러 DTO: 공통 에러 형식 5개 키 + 추가 필드(모두 required).
const CONFLICT_EXTRA_FIELDS: Record<string, Record<string, FieldSpec>> = {
  PostConflictErrorDto: { latest: { ref: 'AdminPostDetailDto' } },
  SlugReservedErrorDto: { suggestions: {} },
  MediaInUseErrorDto: { usages: { ref: 'MediaUsageDto' } },
};

const ENUM_FIELDS: Array<[string, string, string[]]> = [
  ['LoginAuditDto', 'result', ['DENIED', 'ERROR', 'SUCCESS']],
  ['AdminPostSummaryDto', 'state', ['DRAFT', 'PUBLISHED', 'SCHEDULED']],
  ['AdminPostDto', 'state', ['DRAFT', 'PUBLISHED', 'SCHEDULED']],
  ['MediaDto', 'kind', ['DOCUMENT', 'IMAGE']],
  ['MediaListItemDto', 'kind', ['DOCUMENT', 'IMAGE']],
  ['MediaUsageDto', 'ownerType', ['experience', 'post', 'post_draft', 'profile', 'project']],
  ['MediaUsageItemDto', 'ownerType', ['experience', 'post', 'post_draft', 'profile', 'project']],
];

function expectFields(
  document: ApiDocument,
  name: string,
  { spec, mode }: { spec: Record<string, FieldSpec>; mode: 'response' | 'request' },
): void {
  const { fields, required } = schemaOf(document, name);
  const expectedRequired = Object.entries(spec)
    .filter(([, field]) => !field.optional)
    .map(([key]) => key)
    .sort();
  expect(Object.keys(fields).sort()).toEqual(Object.keys(spec).sort());
  expect([...required].sort()).toEqual(expectedRequired);
  for (const [key, expected] of Object.entries(spec)) {
    if (mode === 'response') {
      expect({ key, nullable: fields[key]?.nullable === true }).toEqual({
        key,
        nullable: expected.nullable === true,
      });
    }
    if (expected.ref)
      expect({ key, ref: targetName(fields[key]) }).toEqual({ key, ref: expected.ref });
  }
}

describe('M3-01 계약: 인증·관리자 API (OpenAPI 문서)', () => {
  let app: INestApplication;
  let document: ApiDocument;

  beforeAll(async () => {
    app = await createApp(UNREACHABLE_DB_ENV, { logStream: discardLogs() });
    await app.init();
    document = createApiDocument(app);
  }, APP_TIMEOUT_MS);

  afterAll(async () => {
    await app?.close();
  });

  describe('경로·메서드·요청/응답 스키마 이름', () => {
    it.each(OPERATIONS)('%s %s 가 문서에 있다', (method, path) => {
      expect(operation(document, method, path)).toBeDefined();
    });

    it.each(OPERATIONS)('%s %s 의 성공 코드와 그 밖의 응답 코드가 표와 같다', (...row) => {
      const [method, path, , success, , others] = row;
      const codes = Object.keys(operation(document, method, path).responses ?? {});
      expect(codes).toEqual(expect.arrayContaining([success, ...others]));
    });

    it.each(OPERATIONS.filter((row) => row[2] !== null))(
      '%s %s 의 요청 본문은 %s 이다',
      (...row) => {
        const [method, path, requestDto] = row;
        expect(refName(requestSchema(operation(document, method, path)))).toBe(requestDto);
      },
    );

    it.each(OPERATIONS.filter((row) => typeof row[4] === 'string'))(
      '%s %s 의 성공 응답은 %s 단일 객체다',
      (...row) => {
        const [method, path, , success, responseDto] = row;
        expect(refName(responseSchema(operation(document, method, path), success))).toBe(
          responseDto,
        );
      },
    );

    it('GET /api/admin/categories 는 AdminCategoryDto 배열이다', () => {
      const schema = responseSchema(operation(document, 'GET', '/api/admin/categories'), '200');
      expect(schema?.type).toBe('array');
      expect(refName(schema?.items)).toBe('AdminCategoryDto');
    });

    it('POST /api/admin/media 는 multipart 로 file(binary)과 kind(image·document)를 받는다', () => {
      const schema = requestSchema(
        operation(document, 'POST', '/api/admin/media'),
        MULTIPART_MEDIA_TYPE,
      );
      expect(schema).toBeDefined();
      const { fields, required } = flatten(document, schema as SchemaNode);
      expect(fields.file?.format).toBe('binary');
      expect([...required].sort()).toEqual(['file', 'kind']);
      expect(enumValues(document, fields.kind).map((v) => v.toLowerCase())).toEqual([
        'document',
        'image',
      ]);
    });

    it('GET /api/auth/github/callback 은 code·state 쿼리를 받는다', () => {
      for (const name of ['code', 'state']) {
        expect(parameter(operation(document, 'GET', '/api/auth/github/callback'), name).in).toBe(
          'query',
        );
      }
    });

    it('POST /api/auth/logout 의 all 은 선택 boolean 쿼리 파라미터이고 요청 본문은 없다', () => {
      const logout = operation(document, 'POST', '/api/auth/logout');
      const all = parameter(logout, 'all');
      expect(all.in).toBe('query');
      expect(all.required).toBeFalsy();
      expect(all.schema?.type).toBe('boolean');
      expect(logout.requestBody).toBeUndefined();
    });
  });

  describe('쿼리·경로 파라미터', () => {
    it('GET /api/admin/posts 쿼리: status(all·published·draft·scheduled·editing, 기본 all), q, page, size(1~50, 기본 20) 모두 선택', () => {
      const path = '/api/admin/posts';
      const status = parameter(operation(document, 'GET', path), 'status');
      expect(status.required).toBeFalsy();
      expect(enumValues(document, status.schema).sort()).toEqual([
        'all',
        'draft',
        'editing',
        'published',
        'scheduled',
      ]);
      expect(status.schema?.default).toBe('all');
      expect(parameter(operation(document, 'GET', path), 'q').required).toBeFalsy();
      expect(parameter(operation(document, 'GET', path), 'page').schema?.type).toBe('integer');
      const size = parameter(operation(document, 'GET', path), 'size');
      expect(size.required).toBeFalsy();
      expect(size.schema?.default).toBe(20);
      expect(size.schema?.minimum).toBe(1);
      expect(size.schema?.maximum).toBe(50);
    });

    it.each([
      ['DELETE', '/api/admin/posts/{id}', ['expectedVersion']],
      ['DELETE', '/api/admin/posts/{id}/draft', ['draftId', 'expectedVersion']],
    ])('%s %s 는 필수 쿼리 %j 를 받는다', (method, path, names) => {
      for (const name of names) {
        const param = parameter(operation(document, method, path), name);
        expect({ name, in: param.in, required: param.required }).toEqual({
          name,
          in: 'query',
          required: true,
        });
      }
    });

    it.each([
      '/api/admin/posts/{id}',
      '/api/admin/posts/{id}/publish',
      '/api/admin/posts/{id}/draft',
    ])('%s 의 id 는 정수 path 파라미터다', (path) => {
      const method = path.endsWith('publish') ? 'POST' : 'DELETE';
      const id = parameter(operation(document, method, path), 'id');
      expect(id.in).toBe('path');
      expect(id.required).toBe(true);
      expect(id.schema?.type).toBe('integer');
    });

    it('DELETE /api/admin/media/{id} 와 세션 삭제의 id 는 uuid path 파라미터다', () => {
      for (const path of ['/api/admin/media/{id}', '/api/admin/security/sessions/{id}']) {
        const id = parameter(operation(document, 'DELETE', path), 'id');
        expect(id.in).toBe('path');
        expect(id.schema?.format).toBe('uuid');
      }
    });

    it('GET /api/admin/media 쿼리: page, size, kind 모두 선택', () => {
      for (const name of ['page', 'size', 'kind']) {
        const param = parameter(operation(document, 'GET', '/api/admin/media'), name);
        expect({ name, in: param.in, required: param.required ?? false }).toEqual({
          name,
          in: 'query',
          required: false,
        });
      }
    });

    it('GET /api/admin/revalidate/events 쿼리 status 는 PENDING·DONE·FAILED 선택, page·size 도 선택', () => {
      const path = '/api/admin/revalidate/events';
      const status = parameter(operation(document, 'GET', path), 'status');
      expect(status.required ?? false).toBe(false);
      expect(enumValues(document, status.schema)).toEqual(['DONE', 'FAILED', 'PENDING']);
      expect(parameter(operation(document, 'GET', path), 'page').required ?? false).toBe(false);
      expect(parameter(operation(document, 'GET', path), 'size').required ?? false).toBe(false);
    });
  });

  describe('DTO 필드·required·nullable', () => {
    it.each(Object.entries(RESPONSE_DTO_FIELDS))(
      '응답 %s 의 필드는 표와 같고 모두 required 이다',
      (name, spec) => {
        expectFields(document, name, { spec, mode: 'response' });
      },
    );

    it.each(Object.entries(REQUEST_DTO_FIELDS))(
      '요청 %s 의 필드는 표와 같고 ?가 붙은 것만 선택이다',
      (name, spec) => {
        expectFields(document, name, { spec, mode: 'request' });
      },
    );

    it.each(ENUM_FIELDS)('%s.%s 의 enum 값은 %j 이다', (dto, field, values) => {
      expect(enumValues(document, schemaOf(document, dto).fields[field])).toEqual(values);
    });

    it('AdminPostState 는 DRAFT·PUBLISHED·SCHEDULED 이름 있는 enum 이다', () => {
      expect([...(component(document, 'AdminPostState').enum ?? [])].sort()).toEqual([
        'DRAFT',
        'PUBLISHED',
        'SCHEDULED',
      ]);
    });

    it('AdminPostDto.version 과 PostDraftDto.draftId·version 은 필수이며 draftId 는 uuid 다', () => {
      expect(schemaOf(document, 'AdminPostDto').required.has('version')).toBe(true);
      const draft = schemaOf(document, 'PostDraftDto');
      expect(draft.required.has('draftId')).toBe(true);
      expect(draft.fields.draftId?.format).toBe('uuid');
    });

    it('UnpublishPostDto.mergeDraft 는 선택 boolean 이다', () => {
      const dto = schemaOf(document, 'UnpublishPostDto');
      expect(dto.fields.mergeDraft?.type).toBe('boolean');
      expect(dto.required.has('mergeDraft')).toBe(false);
    });

    it('CreatePostDto 와 ChangeSlugDto 의 slug 는 ^[a-z0-9-]+$ 패턴이다', () => {
      for (const name of ['CreatePostDto', 'ChangeSlugDto']) {
        const slug = schemaOf(document, name).fields.slug as SchemaNode & { pattern?: string };
        expect({ name, pattern: slug.pattern }).toEqual({ name, pattern: '^[a-z0-9-]+$' });
      }
    });
  });

  describe('409 응답 스키마 (§5.1: 충돌 응답에 서버의 최신 내용)', () => {
    it.each(Object.entries(CONFLICT_EXTRA_FIELDS))(
      '%s 는 공통 에러 형식 5개 키 + 추가 필드를 모두 required 로 갖는다',
      (name, extra) => {
        expectFields(document, name, {
          spec: { ...Object.fromEntries(ERROR_BODY_KEYS.map((k) => [k, {}])), ...extra },
          mode: 'response',
        });
      },
    );

    it('SlugReservedErrorDto.suggestions 는 문자열 배열이다', () => {
      const field = schemaOf(document, 'SlugReservedErrorDto').fields.suggestions;
      expect(field?.type).toBe('array');
      expect(field?.items?.type).toBe('string');
    });

    it.each(CONFLICT_DTO)('%s %s 의 409 응답은 %s 를 선언한다', (method, path, dto) => {
      const schema = responseSchema(operation(document, method, path), '409');
      expect(referencedNames(schema)).toContain(dto);
    });

    it('POST /api/auth/refresh 의 409(REFRESH_IN_PROGRESS)는 공통 에러 형식이다', () => {
      expect(
        referencedNames(responseSchema(operation(document, 'POST', '/api/auth/refresh'), '409')),
      ).toContain('ErrorResponseDto');
    });
  });

  describe('보안 표시 (§5.6)', () => {
    it(`쿠키 ${ACCESS_COOKIE_NAME} apiKey 보안 스킴이 문서에 있다`, () => {
      const schemes = Object.values(document.components?.securitySchemes ?? {}) as Array<{
        type?: string;
        in?: string;
        name?: string;
      }>;
      expect(schemes).toContainEqual(
        expect.objectContaining({ type: 'apiKey', in: 'cookie', name: ACCESS_COOKIE_NAME }),
      );
    });

    it('/api/admin/* 와 /api/auth/me 모든 연산이 보안 스킴을 요구한다', () => {
      const rows = OPERATIONS.filter(
        ([, path]) => path.startsWith('/api/admin') || path === '/api/auth/me',
      );
      for (const [method, path] of rows) {
        const security = operation(document, method, path).security ?? [];
        expect({ method, path, secured: security.length > 0 }).toEqual({
          method,
          path,
          secured: true,
        });
      }
    });

    it(`상태 변경 관리자 요청은 ${CSRF_HEADER} 헤더 파라미터를 필수로 표시한다`, () => {
      const rows = OPERATIONS.filter(
        ([method, path]) => path.startsWith('/api/admin') && method !== 'GET',
      );
      for (const [method, path] of rows) {
        const header = parameter(operation(document, method, path), CSRF_HEADER);
        expect({ method, path, in: header.in, required: header.required }).toEqual({
          method,
          path,
          in: 'header',
          required: true,
        });
      }
    });
  });

  describe('경로별 공통 응답·CSRF 헤더 (백엔드 §5.6 경로별 인증·CSRF 표, Codex r1)', () => {
    const adminRows = OPERATIONS.filter(([, path]) => path.startsWith('/api/admin'));
    const stateChangingAdminRows = adminRows.filter(([method]) => method !== 'GET');
    const refreshAuthRows: Array<[string, string]> = [
      ['POST', '/api/auth/refresh'],
      ['POST', '/api/auth/logout'],
    ];

    function hasHeader(method: string, path: string): boolean {
      const params = operation(document, method, path).parameters ?? [];
      return params.some((p) => p.in === 'header' && p.name === CSRF_HEADER);
    }

    it.each(adminRows.map(([method, path]) => [method, path]))(
      '관리자 연산 %s %s 는 400 VALIDATION_FAILED(ErrorResponseDto)를 선언한다 (조회 포함)',
      (method, path) => {
        const schema = responseSchema(operation(document, method, path), '400');
        expect({ method, path, refs: [...referencedNames(schema)] }).toEqual({
          method,
          path,
          refs: ['ErrorResponseDto'],
        });
      },
    );

    it.each(adminRows.map(([method, path]) => [method, path]))(
      '관리자 연산 %s %s 는 401 UNAUTHORIZED(ErrorResponseDto)를 선언한다',
      (method, path) => {
        const schema = responseSchema(operation(document, method, path), '401');
        expect(referencedNames(schema)).toContain('ErrorResponseDto');
      },
    );

    it.each(stateChangingAdminRows.map(([method, path]) => [method, path]))(
      '상태 변경 관리자 연산 %s %s 는 403 CSRF_REQUIRED(ErrorResponseDto)를 선언한다',
      (method, path) => {
        const schema = responseSchema(operation(document, method, path), '403');
        expect(referencedNames(schema)).toContain('ErrorResponseDto');
      },
    );

    it.each(refreshAuthRows)(
      '%s %s 는 X-Requested-With 필수 header 파라미터와 403 응답을 선언한다 (refresh·logout 적용)',
      (method, path) => {
        const op = operation(document, method, path);
        const header = parameter(op, CSRF_HEADER);
        expect({ in: header.in, required: header.required }).toEqual({
          in: 'header',
          required: true,
        });
        expect(referencedNames(responseSchema(op, '403'))).toContain('ErrorResponseDto');
      },
    );

    it('POST /api/auth/refresh 는 401 UNAUTHORIZED 도 선언한다', () => {
      const schema = responseSchema(operation(document, 'POST', '/api/auth/refresh'), '401');
      expect(referencedNames(schema)).toContain('ErrorResponseDto');
    });

    it.each([
      ['GET', '/api/auth/github'],
      ['GET', '/api/auth/github/callback'],
      ['GET', '/api/auth/me'],
      ['GET', '/api/health'],
      ['GET', '/api/health/live'],
      ['GET', '/internal/posts/{slug}'],
      ['GET', '/api/posts'],
      ['GET', '/api/posts/{slug}'],
      ['GET', '/api/categories'],
      ['GET', '/api/site-menus'],
      ['GET', '/api/site-settings'],
      ['GET', '/api/profile'],
      ['GET', '/api/tech-stacks'],
      ['GET', '/api/experiences'],
      ['GET', '/api/projects'],
      ['GET', '/api/projects/{slug}'],
      ['GET', '/internal/projects/{slug}'],
      ['GET', '/api/tags'],
      ['GET', '/api/search'],
      ['GET', '/api/admin/posts'],
      ['GET', '/api/admin/media'],
    ])(
      '%s %s 에는 X-Requested-With 헤더가 없다 (GET·OAuth·internal·공개: 해당 없음)',
      (method, path) => {
        expect({ method, path, hasHeader: hasHeader(method, path) }).toEqual({
          method,
          path,
          hasHeader: false,
        });
      },
    );

    it('/internal/** 는 X-Internal-Key 만 요구하고 jb_at 보안 스킴을 요구하지 않는다', () => {
      const op = operation(document, 'GET', '/internal/posts/{slug}');
      expect(op.security ?? []).toEqual([]);
    });

    it('OAuth 시작·콜백은 관리자 쿠키 보안 스킴을 요구하지 않는다', () => {
      for (const path of ['/api/auth/github', '/api/auth/github/callback']) {
        expect({ path, security: operation(document, 'GET', path).security ?? [] }).toEqual({
          path,
          security: [],
        });
      }
    });
  });

  describe('문서 내부 참조 정합성 (Codex r2)', () => {
    type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

    function collectRefs(node: Json, found: string[] = []): string[] {
      if (Array.isArray(node)) node.forEach((child) => collectRefs(child, found));
      else if (node && typeof node === 'object') {
        for (const [key, value] of Object.entries(node)) {
          if (key === '$ref' && typeof value === 'string') found.push(value);
          else collectRefs(value, found);
        }
      }
      return found;
    }

    // "#/components/schemas/X" 형태의 JSON 포인터를 문서에서 따라가 실제로 있는지 본다.
    function resolves(reference: string): boolean {
      if (!reference.startsWith('#/')) return false;
      let current: unknown = document;
      for (const part of reference.slice(2).split('/')) {
        if (!current || typeof current !== 'object' || !(part in current)) return false;
        current = (current as Record<string, unknown>)[part];
      }
      return current !== undefined;
    }

    it('등록된 쿠키 보안 스킴의 이름은 jb_at 이고 in 은 cookie 이며 type 은 apiKey 다', () => {
      const registered = document.components?.securitySchemes ?? {};
      expect(registered[ACCESS_COOKIE_NAME]).toEqual(
        expect.objectContaining({ type: 'apiKey', in: 'cookie', name: ACCESS_COOKIE_NAME }),
      );
    });

    it('모든 연산의 security 키는 components.securitySchemes 에 등록된 이름이다', () => {
      const registered = Object.keys(document.components?.securitySchemes ?? {});
      const used = new Set<string>();
      for (const item of Object.values(document.paths)) {
        for (const op of Object.values(item as Record<string, OperationNode>)) {
          (op.security ?? []).forEach((requirement) =>
            Object.keys(requirement).forEach((name) => used.add(name)),
          );
        }
      }
      expect(used.size).toBeGreaterThan(0);
      expect([...used].filter((name) => !registered.includes(name))).toEqual([]);
    });

    it('문서 전체의 $ref 는 모두 존재하는 컴포넌트를 가리킨다 (미해결 참조 0)', () => {
      const refs = collectRefs(document as unknown as Json);
      expect(refs.length).toBeGreaterThan(0);
      expect(refs.filter((reference) => !resolves(reference))).toEqual([]);
    });
  });

  describe('회귀: 기존 공개·내부 경로 불변', () => {
    it.each([
      '/api/posts',
      '/api/posts/{slug}',
      '/api/categories',
      '/api/site-menus',
      '/api/site-settings',
      '/api/tags',
      '/api/search',
      '/internal/posts/{slug}',
      '/api/health',
      '/api/health/live',
      '/uploads/{key}',
    ])('%s 는 여전히 문서에 있다', (path) => {
      expect(document.paths[path]).toBeDefined();
    });

    it('MD1-04: GET /uploads/{key} 는 보안 스킴을 요구하지 않고 key 는 path 파라미터다', () => {
      const op = operation(document, 'GET', '/uploads/{key}');
      expect(op.security ?? []).toEqual([]);
      expect(parameter(op, 'key').in).toBe('path');
    });

    it('MD1-04: 오류 코드 MEDIA_STORAGE_UNAVAILABLE 이 정의돼 있다', () => {
      expect((ERROR_CODES as Record<string, string>).MEDIA_STORAGE_UNAVAILABLE).toBe(
        'MEDIA_STORAGE_UNAVAILABLE',
      );
    });

    it('공개 경로(/api/posts·categories·tags·search)에는 GET 외 메서드가 없다', () => {
      for (const path of [
        '/api/posts',
        '/api/posts/{slug}',
        '/api/categories',
        '/api/tags',
        '/api/search',
      ]) {
        expect(Object.keys(document.paths[path] ?? {})).toEqual(['get']);
      }
    });
  });
});

describe('M3-01 계약 런타임: 가드(M3-02) 뒤의 공통 에러 형식', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp(UNREACHABLE_DB_ENV, { logStream: discardLogs() });
    await app.init();
  }, APP_TIMEOUT_MS);

  afterAll(async () => {
    await app?.close();
  });

  // M3-02 부터 관리자 경로는 글로벌 AuthGuard 가 막는다. 자격이 없으면 핸들러(501)까지 가지 않고 401 이다.
  // 유효한 jb_at 으로 핸들러(501)까지 닿는지는 auth-guard.int-spec.ts 가 확인한다(DB 필요).
  const content = { title: '제목', contentMd: '본문', tags: [] };
  type Call = [string, string, Record<string, unknown> | undefined];
  const ADMIN_CALLS: Call[] = [
    ['get', '/api/auth/me', undefined],
    ['get', '/api/admin/security', undefined],
    ['delete', `/api/admin/security/sessions/${SAMPLE_UUID}`, undefined],
    ['get', '/api/admin/posts', undefined],
    ['get', '/api/admin/posts/1', undefined],
    ['post', '/api/admin/posts', content],
    ['patch', '/api/admin/posts/1', { expectedVersion: 1 }],
    ['delete', '/api/admin/posts/1?expectedVersion=1', undefined],
    ['post', '/api/admin/posts/1/publish', { expectedVersion: 1 }],
    ['post', '/api/admin/posts/1/unpublish', { expectedVersion: 1 }],
    ['put', '/api/admin/posts/1/draft', { ...content, expectedPostVersion: 1 }],
    ['post', '/api/admin/posts/1/draft/publish', { draftId: SAMPLE_UUID, expectedVersion: 1 }],
    ['delete', `/api/admin/posts/1/draft?draftId=${SAMPLE_UUID}&expectedVersion=1`, undefined],
    ['patch', '/api/admin/posts/1/featured', { expectedVersion: 1, isFeatured: true }],
    ['post', '/api/admin/posts/1/slug', { expectedVersion: 1, slug: 'new-slug' }],
    ['post', '/api/admin/posts/1/schedule', { expectedVersion: 1, publishedAt: FUTURE_ISO }],
    ['get', '/api/admin/categories', undefined],
    ['post', '/api/admin/categories', { name: 'Guard Category' }],
    ['patch', '/api/admin/categories/order', { ids: [1] }],
    ['patch', '/api/admin/categories/1', { name: 'Renamed' }],
    ['delete', '/api/admin/categories/1', undefined],
    ['get', '/api/admin/site-menus', undefined],
    ['patch', '/api/admin/site-menus/BLOG', { isActive: true }],
    ['get', '/api/admin/site-settings', undefined],
    ['patch', '/api/admin/site-settings', { publicTheme: 'SYSTEM' }],
    ...PORTFOLIO_ADMIN_ROUTES,
    ['get', '/api/admin/media', undefined],
    ['get', `/api/admin/media/${SAMPLE_UUID}/usages`, undefined],
    ['delete', `/api/admin/media/${SAMPLE_UUID}`, undefined],
    ['get', '/api/admin/revalidate/events', undefined],
    ['post', '/api/admin/revalidate/events/1/retry', undefined],
    ['post', '/api/admin/revalidate/all', undefined],
  ];

  it.each(ADMIN_CALLS)(
    '%s %s 는 자격 없이 401 UNAUTHORIZED 공통 에러 형식이다',
    async (method, url, body) => {
      const call = request(app.getHttpServer())[method as 'get'](url).set(CSRF_HEADER, 'jblog');
      const response = await (body ? call.send(body) : call);
      expect(response.status).toBe(UNAUTHORIZED_STATUS);
      expectErrorShape(response.body, {
        statusCode: UNAUTHORIZED_STATUS,
        code: 'UNAUTHORIZED',
        path: url.split('?')[0] ?? url,
      });
    },
  );

  // refresh·logout 은 CSRF 만 가드가 보고 쿠키 판정은 핸들러(M3-03)가 한다. jb_rt 가 없으면 DB 없이 끝난다.
  it('POST /api/auth/refresh 는 CSRF 헤더가 있고 jb_rt 가 없으면 401 UNAUTHORIZED 공통 에러 형식이다', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set(CSRF_HEADER, 'jblog');
    expect(response.status).toBe(UNAUTHORIZED_STATUS);
    expectErrorShape(response.body, {
      statusCode: UNAUTHORIZED_STATUS,
      code: 'UNAUTHORIZED',
      path: '/api/auth/refresh',
    });
  });

  it('POST /api/auth/logout?all=true 는 CSRF 헤더가 있고 jb_rt 가 없으면 본문 없는 204 다', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/logout?all=true')
      .set(CSRF_HEADER, 'jblog');
    expect(response.status).toBe(NO_CONTENT_STATUS);
    expect(response.text).toBe('');
  });

  it('POST /api/admin/media (multipart) 도 자격 없이 401 UNAUTHORIZED 다', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/admin/media')
      .set(CSRF_HEADER, 'jblog')
      .field('kind', 'image')
      .attach('file', Buffer.from('dummy'), { filename: 'a.png', contentType: 'image/png' });
    expect(response.status).toBe(UNAUTHORIZED_STATUS);
    expect(response.body.code).toBe('UNAUTHORIZED');
  });

  it('기존 내부 경로는 불변: 키 없이 401 UNAUTHORIZED', async () => {
    const response = await request(app.getHttpServer()).get('/internal/posts/some-slug');
    expect(response.status).toBe(401);
    expectErrorShape(response.body, {
      statusCode: 401,
      code: 'UNAUTHORIZED',
      path: '/internal/posts/some-slug',
    });
  });

  it('계약에 없는 관리자 경로는 404 다', async () => {
    const response = await request(app.getHttpServer()).get('/api/admin/nothing');
    expect(response.status).toBe(404);
  });
});
