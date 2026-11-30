import type { INestApplication } from '@nestjs/common';
import { Writable } from 'node:stream';
import { createApiDocument, createApp } from '../src/bootstrap';
import { ERROR_CODES } from '../src/common/errors/error-codes';
import { buildUnreachableDatabaseUrl } from './fixtures/database-url';
import { withAuthEnv } from './fixtures/auth-env';
import { TEST_INTERNAL_KEY } from './fixtures/internal-key';

// M3-05a 계약: 관리자 글 API 의 404(POST_NOT_FOUND)와 상태 불일치 409 선언 (지시서 docs/work/M3/tasks/M3-05a.md, 백엔드 v0.3.2 §4.4·§5.1).
// 핸들러가 계속 501 인지는 admin-api-contract.e2e-spec.ts·auth-guard.int-spec.ts 가 이미 확인한다.

const APP_TIMEOUT_MS = 20_000;
const JSON_MEDIA_TYPE = 'application/json';
const SCHEMA_PREFIX = '#/components/schemas/';
const CONFLICT_SEPARATOR = ' · ';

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
}

interface ResponseNode {
  description?: string;
  content?: Record<string, { schema?: SchemaNode }>;
}

type ApiDocument = ReturnType<typeof createApiDocument>;

// 글 id 로 글을 찾는 변경 요청 11개 (지시서 계약 표 1번)
const NOT_FOUND_OPERATIONS: Array<[string, string]> = [
  ['PATCH', '/api/admin/posts/{id}'],
  ['DELETE', '/api/admin/posts/{id}'],
  ['POST', '/api/admin/posts/{id}/publish'],
  ['POST', '/api/admin/posts/{id}/unpublish'],
  ['PUT', '/api/admin/posts/{id}/draft'],
  ['DELETE', '/api/admin/posts/{id}/draft'],
  ['POST', '/api/admin/posts/{id}/draft/publish'],
  ['PATCH', '/api/admin/posts/{id}/featured'],
  ['POST', '/api/admin/posts/{id}/slug'],
  ['POST', '/api/admin/posts/{id}/schedule'],
];

// 409 설명 코드 (계약 표 3~5번). 새 코드는 기존 코드 뒤에 붙는다.
const NOT_PUBLISHED_CONFLICT: Array<[string, string]> = [
  ['POST', '/api/admin/posts/{id}/unpublish'],
  ['PATCH', '/api/admin/posts/{id}/featured'],
  ['POST', '/api/admin/posts/{id}/slug'],
];
const POST_CONFLICT_DTO = 'PostConflictErrorDto';

function discardLogs(): Writable {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
}

function refNames(node: SchemaNode | undefined): string[] {
  if (!node) return [];
  const own = node.$ref?.startsWith(SCHEMA_PREFIX) ? [node.$ref.slice(SCHEMA_PREFIX.length)] : [];
  const children = [...(node.allOf ?? []), ...(node.oneOf ?? []), ...(node.anyOf ?? [])];
  return [...own, ...children.flatMap(refNames)];
}

function responseOf(
  document: ApiDocument,
  target: readonly [string, string],
  status: string,
): ResponseNode | undefined {
  const [method, path] = target;
  const op = (document.paths[path] as Record<string, unknown> | undefined)?.[method.toLowerCase()];
  return (op as { responses?: Record<string, ResponseNode> } | undefined)?.responses?.[status];
}

function descriptionCodes(response: ResponseNode | undefined): string[] {
  return (response?.description ?? '').split(CONFLICT_SEPARATOR);
}

function bodyRefs(response: ResponseNode | undefined): string[] {
  return refNames(response?.content?.[JSON_MEDIA_TYPE]?.schema);
}

describe('M3-05a 계약: 관리자 글 API 404·상태 불일치 409', () => {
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

  it('오류 코드 목록에 POST_ALREADY_PUBLISHED 가 있다', () => {
    expect((ERROR_CODES as Record<string, string>).POST_ALREADY_PUBLISHED).toBe(
      'POST_ALREADY_PUBLISHED',
    );
  });

  it('POST_ALREADY_PUBLISHED 를 추가해도 기존 POST_NOT_PUBLISHED 코드는 그대로다', () => {
    expect(ERROR_CODES.POST_NOT_PUBLISHED).toBe('POST_NOT_PUBLISHED');
  });

  describe('글을 찾는 변경 요청의 404', () => {
    it.each(NOT_FOUND_OPERATIONS)('%s %s 는 404 POST_NOT_FOUND 를 선언한다', (method, path) => {
      const response = responseOf(document, [method, path], '404');
      expect(response?.description).toBe(ERROR_CODES.POST_NOT_FOUND);
    });

    it.each(NOT_FOUND_OPERATIONS)('%s %s 의 404 본문은 ErrorResponseDto 다', (method, path) => {
      expect(bodyRefs(responseOf(document, [method, path], '404'))).toContain('ErrorResponseDto');
    });

    it('회귀: GET /api/admin/posts/{id} 의 404 는 기존 선언 그대로다', () => {
      const response = responseOf(document, ['GET', '/api/admin/posts/{id}'], '404');
      expect(response?.description).toBe(ERROR_CODES.POST_NOT_FOUND);
      expect(bodyRefs(response)).toContain('ErrorResponseDto');
    });
  });

  describe('publish 409: 이미 발행된 글', () => {
    const publish = ['POST', '/api/admin/posts/{id}/publish'] as const;

    it('설명에 VERSION_CONFLICT · POST_ALREADY_PUBLISHED 가 이 순서로 있다', () => {
      const response = responseOf(document, publish, '409');
      expect(response?.description).toBe(
        [ERROR_CODES.VERSION_CONFLICT, 'POST_ALREADY_PUBLISHED'].join(CONFLICT_SEPARATOR),
      );
    });

    it('본문은 최신 내용을 담는 PostConflictErrorDto 를 포함한다', () => {
      expect(bodyRefs(responseOf(document, publish, '409'))).toContain(POST_CONFLICT_DTO);
    });
  });

  describe('DRAFT 글에 발행 글 전용 요청을 보내면 409 POST_NOT_PUBLISHED', () => {
    it.each(NOT_PUBLISHED_CONFLICT)('%s %s 의 409 설명에 POST_NOT_PUBLISHED 가 있다', (m, p) => {
      expect(descriptionCodes(responseOf(document, [m, p], '409'))).toContain(
        ERROR_CODES.POST_NOT_PUBLISHED,
      );
    });

    it.each(NOT_PUBLISHED_CONFLICT)(
      '%s %s 의 409 본문은 PostConflictErrorDto 를 포함한다',
      (m, p) => {
        expect(bodyRefs(responseOf(document, [m, p], '409'))).toContain(POST_CONFLICT_DTO);
      },
    );

    it('unpublish 409 는 기존 코드 뒤에 POST_NOT_PUBLISHED 가 마지막으로 붙는다', () => {
      const codes = descriptionCodes(
        responseOf(document, ['POST', '/api/admin/posts/{id}/unpublish'], '409'),
      );
      expect(codes.length).toBeGreaterThan(1);
      expect(codes[codes.length - 1]).toBe(ERROR_CODES.POST_NOT_PUBLISHED);
    });

    it('회귀: featured 409 는 기존 VERSION_CONFLICT 를 유지한다', () => {
      const codes = descriptionCodes(
        responseOf(document, ['PATCH', '/api/admin/posts/{id}/featured'], '409'),
      );
      expect(codes).toContain(ERROR_CODES.VERSION_CONFLICT);
    });
  });
});
