import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ERROR_CODES } from '../src/common/errors/error-codes';

// M3-17 규약 4~9·14·15: 관리자 카테고리 다섯 작업의 OpenAPI 계약과 생성 타입.
// 저장소에 커밋된 backend/openapi.json 과 frontend/src/generated/api-types.ts 를 읽어 고정한다(DB 불필요).
// DTO 이름은 고정하지 않고 필드·필수 여부·타입·상태 코드·오류 코드(응답 설명)만 본다. 단 AdminCategoryDto 는 계약 기준 이름이다.

const OPENAPI_PATH = resolve(__dirname, '../openapi.json');
const GENERATED_TYPES_PATH = resolve(__dirname, '../../frontend/src/generated/api-types.ts');
const JSON_MEDIA_TYPE = 'application/json';
const SCHEMA_PREFIX = '#/components/schemas/';
const CSRF_HEADER_NAME = 'X-Requested-With';

const LIST_PATH = '/api/admin/categories';
const ITEM_PATH = '/api/admin/categories/{id}';
const ORDER_PATH = '/api/admin/categories/order';

const NEW_ERROR_CODES = [
  'CATEGORY_NOT_FOUND',
  'CATEGORY_NAME_TAKEN',
  'CATEGORY_SLUG_TAKEN',
  'CATEGORY_ORDER_OUTDATED',
  'CATEGORY_HAS_POSTS',
  'CATEGORY_POSTS_CHANGED',
];

interface SchemaNode {
  $ref?: string;
  type?: string;
  enum?: unknown[];
  items?: SchemaNode;
  properties?: Record<string, SchemaNode>;
  required?: string[];
  allOf?: SchemaNode[];
  oneOf?: SchemaNode[];
  nullable?: boolean;
}
interface Parameter {
  in: string;
  name: string;
  required?: boolean;
  schema?: SchemaNode;
}
interface ResponseNode {
  description?: string;
  content?: Record<string, { schema?: SchemaNode }>;
}
interface Operation {
  parameters?: Parameter[];
  requestBody?: { required?: boolean; content?: Record<string, { schema?: SchemaNode }> };
  responses?: Record<string, ResponseNode>;
  security?: unknown[];
}

const document = JSON.parse(readFileSync(OPENAPI_PATH, 'utf8')) as {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, SchemaNode> };
};
const generatedTypes = readFileSync(GENERATED_TYPES_PATH, 'utf8');

function operation(method: string, path: string): Operation {
  const op = document.paths[path]?.[method.toLowerCase()];
  if (!op) throw new Error(`openapi.json 에 ${method} ${path} 가 없다`);
  return op;
}

function deref(node: SchemaNode | undefined): SchemaNode | undefined {
  if (!node?.$ref) return node;
  return document.components.schemas[node.$ref.slice(SCHEMA_PREFIX.length)];
}

/** allOf 를 펼친 필드·필수 목록. */
function flatten(node: SchemaNode | undefined): {
  properties: Record<string, SchemaNode>;
  required: string[];
} {
  const schema = deref(node);
  const parts = [schema, ...(schema?.allOf ?? []).map(deref)];
  const properties: Record<string, SchemaNode> = {};
  const required: string[] = [];
  for (const part of parts) {
    Object.assign(properties, part?.properties ?? {});
    required.push(...(part?.required ?? []));
  }
  return { properties, required };
}

const requestBodyOf = (method: string, path: string) =>
  flatten(operation(method, path).requestBody?.content?.[JSON_MEDIA_TYPE]?.schema);
const responseOf = (method: string, path: string, status: string) =>
  operation(method, path).responses?.[status];
const responseSchemaOf = (method: string, path: string, status: string) =>
  responseOf(method, path, status)?.content?.[JSON_MEDIA_TYPE]?.schema;
const queryOf = (method: string, path: string, name: string) =>
  operation(method, path).parameters?.find((p) => p.in === 'query' && p.name === name);
const typeOf = (node: SchemaNode | undefined) => deref(node)?.type;

/** 생성 타입에서 `        Name: {` 한 블록. */
function generatedSchemaBlock(name: string): string {
  const start = generatedTypes.indexOf(`        ${name}: {`);
  if (start < 0) throw new Error(`api-types.ts 에 ${name} 이 없다`);
  return generatedTypes.slice(start, generatedTypes.indexOf('\n        };', start));
}

describe('OpenAPI 계약: 관리자 카테고리 (M3-17)', () => {
  describe('AdminCategoryDto (규약 4)', () => {
    const fields = () => flatten({ $ref: `${SCHEMA_PREFIX}AdminCategoryDto` });

    it('필드는 정확히 id·name·slug·sortOrder·isActive·postCount·draftOnlyCount 이고 모두 필수다', () => {
      const { properties, required } = fields();

      const expected = [
        'draftOnlyCount',
        'id',
        'isActive',
        'name',
        'postCount',
        'slug',
        'sortOrder',
      ];
      expect(Object.keys(properties).sort()).toEqual(expected);
      expect([...required].sort()).toEqual(expected);
    });

    it('타입: 정수 id·sortOrder·postCount·draftOnlyCount, 문자열 name·slug, 불리언 isActive, null 불가', () => {
      const { properties } = fields();

      for (const name of ['id', 'sortOrder', 'postCount', 'draftOnlyCount']) {
        expect([name, properties[name]?.type]).toEqual([name, 'integer']);
      }
      expect(properties.name?.type).toBe('string');
      expect(properties.slug?.type).toBe('string');
      expect(properties.isActive?.type).toBe('boolean');
      for (const [name, schema] of Object.entries(properties)) {
        expect([name, schema.nullable]).toEqual([name, undefined]);
      }
    });

    it('생성 타입 AdminCategoryDto 에 새 필드가 있다', () => {
      const block = generatedSchemaBlock('AdminCategoryDto');

      expect(block).toMatch(/\n\s+id: number;/);
      expect(block).toMatch(/\n\s+name: string;/);
      expect(block).toMatch(/\n\s+slug: string;/);
      expect(block).toMatch(/\n\s+sortOrder: number;/);
      expect(block).toMatch(/\n\s+isActive: boolean;/);
      expect(block).toMatch(/\n\s+postCount: number;/);
      expect(block).toMatch(/\n\s+draftOnlyCount: number;/);
    });
  });

  describe('작업과 응답', () => {
    it.each([
      ['GET', LIST_PATH, '200'],
      ['POST', LIST_PATH, '201'],
      ['PATCH', ITEM_PATH, '200'],
      ['PATCH', ORDER_PATH, '200'],
      ['DELETE', ITEM_PATH, '204'],
    ])('%s %s 가 있고 성공 응답은 %s 다', (method, path, status) => {
      expect(responseOf(method, path, status)).toBeDefined();
    });

    it.each([
      ['POST', LIST_PATH, '201'],
      ['PATCH', ITEM_PATH, '200'],
    ])('%s %s 성공 본문은 AdminCategoryDto 다', (method, path, status) => {
      expect(responseSchemaOf(method, path, status)?.$ref).toBe(`${SCHEMA_PREFIX}AdminCategoryDto`);
    });

    it('PATCH /order 성공 본문은 AdminCategoryDto 배열이다', () => {
      const schema = responseSchemaOf('PATCH', ORDER_PATH, '200');

      expect(schema?.type).toBe('array');
      expect(schema?.items?.$ref).toBe(`${SCHEMA_PREFIX}AdminCategoryDto`);
    });

    it.each([
      ['POST', LIST_PATH],
      ['PATCH', ITEM_PATH],
      ['PATCH', ORDER_PATH],
      ['DELETE', ITEM_PATH],
    ])('%s %s 는 관리자 인증·CSRF 헤더·400·401·403 을 선언한다', (method, path) => {
      const op = operation(method, path);
      const csrf = op.parameters?.find((p) => p.in === 'header' && p.name === CSRF_HEADER_NAME);

      expect(op.security).toEqual([{ jb_at: [] }]);
      expect(csrf?.required).toBe(true);
      for (const status of ['400', '401', '403']) {
        expect([status, responseOf(method, path, status) !== undefined]).toEqual([status, true]);
      }
    });

    it.each([
      ['POST', LIST_PATH, '409', ['CATEGORY_NAME_TAKEN', 'CATEGORY_SLUG_TAKEN']],
      ['PATCH', ITEM_PATH, '404', ['CATEGORY_NOT_FOUND']],
      ['PATCH', ITEM_PATH, '409', ['CATEGORY_NAME_TAKEN', 'CATEGORY_SLUG_TAKEN']],
      ['PATCH', ORDER_PATH, '409', ['CATEGORY_ORDER_OUTDATED']],
      ['DELETE', ITEM_PATH, '404', ['CATEGORY_NOT_FOUND']],
      ['DELETE', ITEM_PATH, '409', ['CATEGORY_HAS_POSTS', 'CATEGORY_POSTS_CHANGED']],
    ] as Array<[string, string, string, string[]]>)(
      '%s %s 의 %s 응답 설명에 %j 가 있다',
      (...row) => {
        const [method, path, status, codes] = row;
        const description = responseOf(method, path, status)?.description ?? '';

        for (const code of codes) expect(description).toContain(code);
      },
    );
  });

  describe('요청 형식', () => {
    it('POST 본문: name 필수 문자열, slug·isActive 선택', () => {
      const { properties, required } = requestBodyOf('POST', LIST_PATH);

      expect(Object.keys(properties).sort()).toEqual(['isActive', 'name', 'slug']);
      expect(required).toEqual(['name']);
      expect(properties.name?.type).toBe('string');
      expect(properties.slug?.type).toBe('string');
      expect(properties.isActive?.type).toBe('boolean');
    });

    it('PATCH :id 본문: name·slug·isActive 모두 선택, null 불가', () => {
      const { properties, required } = requestBodyOf('PATCH', ITEM_PATH);

      expect(Object.keys(properties).sort()).toEqual(['isActive', 'name', 'slug']);
      expect(required).toEqual([]);
      for (const [name, schema] of Object.entries(properties)) {
        expect([name, schema.nullable]).toEqual([name, undefined]);
      }
    });

    it('PATCH /order 본문: ids 필수 정수 배열', () => {
      const { properties, required } = requestBodyOf('PATCH', ORDER_PATH);

      expect(Object.keys(properties)).toEqual(['ids']);
      expect(required).toEqual(['ids']);
      expect(properties.ids?.type).toBe('array');
      expect(properties.ids?.items?.type).toBe('integer');
    });

    it('DELETE 쿼리: postAction(UNSET·MOVE·DELETE_POSTS)·targetCategoryId·expectedPostCount 모두 선택', () => {
      const postAction = queryOf('DELETE', ITEM_PATH, 'postAction');
      const target = queryOf('DELETE', ITEM_PATH, 'targetCategoryId');
      const expected = queryOf('DELETE', ITEM_PATH, 'expectedPostCount');

      expect(postAction?.required).toBe(false);
      expect([...(deref(postAction?.schema)?.enum ?? [])].sort()).toEqual([
        'DELETE_POSTS',
        'MOVE',
        'UNSET',
      ]);
      expect(target?.required).toBe(false);
      expect(typeOf(target?.schema)).toBe('integer');
      expect(expected?.required).toBe(false);
      expect(typeOf(expected?.schema)).toBe('integer');
    });

    it('생성 타입에 order·{id} 경로가 있다', () => {
      expect(generatedTypes).toContain('"/api/admin/categories/order": {');
      expect(generatedTypes).toContain('"/api/admin/categories/{id}": {');
    });
  });

  describe('오류 코드 상수 (규약 14)', () => {
    it.each(NEW_ERROR_CODES)('ERROR_CODES.%s 가 같은 문자열이다', (code) => {
      expect((ERROR_CODES as Record<string, string>)[code]).toBe(code);
    });
  });
});
