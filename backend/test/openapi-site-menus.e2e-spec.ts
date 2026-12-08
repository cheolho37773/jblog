import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ERROR_CODES } from '../src/common/errors/error-codes';

// M3-19 규약 4~6·10·12: 공개 메뉴 세 작업의 OpenAPI 계약과 생성 타입.
// 저장소에 커밋된 backend/openapi.json 과 frontend/src/generated/api-types.ts 를 읽어 고정한다(DB 불필요).
// 요청 DTO 이름은 계약 기준(UpdateSiteMenuDto)이고 응답 DTO 이름은 SiteMenuDto 다.

const OPENAPI_PATH = resolve(__dirname, '../openapi.json');
const GENERATED_TYPES_PATH = resolve(__dirname, '../../frontend/src/generated/api-types.ts');
const JSON_MEDIA_TYPE = 'application/json';
const SCHEMA_PREFIX = '#/components/schemas/';
const CSRF_HEADER_NAME = 'X-Requested-With';

const PUBLIC_PATH = '/api/site-menus';
const ADMIN_LIST_PATH = '/api/admin/site-menus';
const ADMIN_ITEM_PATH = '/api/admin/site-menus/{key}';
// M3-19b 규약 1: HOME 이 더해진 다섯 값(정렬한 목록으로 비교한다).
const MENU_KEYS = ['ABOUT', 'BLOG', 'CONTACT', 'HOME', 'PROJECTS'];

interface SchemaNode {
  $ref?: string;
  type?: string;
  enum?: unknown[];
  items?: SchemaNode;
  properties?: Record<string, SchemaNode>;
  required?: string[];
  allOf?: SchemaNode[];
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
  tags?: string[];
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

const responseOf = (method: string, path: string, status: string) =>
  operation(method, path).responses?.[status];
const responseSchemaOf = (method: string, path: string, status: string) =>
  responseOf(method, path, status)?.content?.[JSON_MEDIA_TYPE]?.schema;

/** 이름 있는 enum 컴포넌트이든 인라인이든 값 목록(정렬)을 낸다. */
function enumValuesOf(node: SchemaNode | undefined): string[] {
  const direct = deref(node)?.enum;
  const viaAllOf = (node?.allOf ?? []).flatMap((part) => deref(part)?.enum ?? []);
  return ([...(direct ?? viaAllOf)] as string[]).sort();
}

/** 생성 타입에서 `        Name: {` 한 블록. */
function generatedSchemaBlock(name: string): string {
  const start = generatedTypes.indexOf(`        ${name}: {`);
  if (start < 0) throw new Error(`api-types.ts 에 ${name} 이 없다`);
  return generatedTypes.slice(start, generatedTypes.indexOf('\n        };', start));
}

describe('OpenAPI 계약: 공개 메뉴 (M3-19)', () => {
  describe('SiteMenuDto (규약 4·12)', () => {
    const fields = () => flatten({ $ref: `${SCHEMA_PREFIX}SiteMenuDto` });

    it('필드는 정확히 key·isActive 이고 모두 필수다', () => {
      const { properties, required } = fields();

      expect(Object.keys(properties).sort()).toEqual(['isActive', 'key']);
      expect([...required].sort()).toEqual(['isActive', 'key']);
    });

    it('isActive 는 null 불가 불리언, key 는 HOME·BLOG·PROJECTS·ABOUT·CONTACT enum 5개다', () => {
      const { properties } = fields();

      expect(properties.isActive?.type).toBe('boolean');
      expect(properties.isActive?.nullable).toBeUndefined();
      expect(properties.key?.nullable).toBeUndefined();
      expect(enumValuesOf(properties.key)).toEqual(MENU_KEYS);
    });

    it('생성 타입 SiteMenuDto 의 key 는 다섯 값의 문자열 합집합이고 isActive 는 boolean 이다', () => {
      const block = generatedSchemaBlock('SiteMenuDto');

      expect(block).toMatch(/\n\s+isActive: boolean;/);
      expect(block).toMatch(/\n\s+key: [^\n]*"BLOG"/);
      for (const key of MENU_KEYS) expect(block).toContain(`"${key}"`);
    });
  });

  describe('UpdateSiteMenuDto (규약 6)', () => {
    it('본문은 isActive 하나뿐이고 필수 불리언이며 null 불가다', () => {
      const { properties, required } = flatten({ $ref: `${SCHEMA_PREFIX}UpdateSiteMenuDto` });

      expect(Object.keys(properties)).toEqual(['isActive']);
      expect(required).toEqual(['isActive']);
      expect(properties.isActive?.type).toBe('boolean');
      expect(properties.isActive?.nullable).toBeUndefined();
    });

    it('PATCH 요청 본문은 UpdateSiteMenuDto 다', () => {
      const schema = operation('PATCH', ADMIN_ITEM_PATH).requestBody?.content?.[JSON_MEDIA_TYPE]
        ?.schema;

      expect(schema?.$ref).toBe(`${SCHEMA_PREFIX}UpdateSiteMenuDto`);
    });

    it('생성 타입 UpdateSiteMenuDto 에 isActive: boolean 이 있다', () => {
      expect(generatedSchemaBlock('UpdateSiteMenuDto')).toMatch(/\n\s+isActive: boolean;/);
    });
  });

  describe('작업과 응답', () => {
    it.each([
      ['GET', PUBLIC_PATH],
      ['GET', ADMIN_LIST_PATH],
    ])('%s %s 성공 200 본문은 SiteMenuDto 배열이다', (method, path) => {
      const schema = responseSchemaOf(method, path, '200');

      expect(schema?.type).toBe('array');
      expect(schema?.items?.$ref).toBe(`${SCHEMA_PREFIX}SiteMenuDto`);
    });

    it('PATCH /api/admin/site-menus/{key} 성공 200 본문은 SiteMenuDto 단일 객체다', () => {
      expect(responseSchemaOf('PATCH', ADMIN_ITEM_PATH, '200')?.$ref).toBe(
        `${SCHEMA_PREFIX}SiteMenuDto`,
      );
    });

    it('공개 경로에는 GET 만 있고 보안 요구가 없다', () => {
      expect(Object.keys(document.paths[PUBLIC_PATH] ?? {})).toEqual(['get']);
      expect(operation('GET', PUBLIC_PATH).security ?? []).toEqual([]);
    });

    it('관리자 경로는 GET 목록, PATCH {key} 뿐이다(추가·삭제·순서 없음)', () => {
      expect(Object.keys(document.paths[ADMIN_LIST_PATH] ?? {})).toEqual(['get']);
      expect(Object.keys(document.paths[ADMIN_ITEM_PATH] ?? {})).toEqual(['patch']);
    });

    it.each([
      ['GET', ADMIN_LIST_PATH],
      ['PATCH', ADMIN_ITEM_PATH],
    ])('%s %s 는 관리자 인증·400·401 을 선언하고 태그는 admin-site-menus 다', (method, path) => {
      const op = operation(method, path);

      expect(op.security).toEqual([{ jb_at: [] }]);
      expect(op.tags).toEqual(['admin-site-menus']);
      for (const status of ['400', '401']) {
        expect([status, responseOf(method, path, status) !== undefined]).toEqual([status, true]);
      }
    });

    it('PATCH 는 CSRF 헤더(필수)와 403 을 선언하고 GET 들은 CSRF 헤더가 없다', () => {
      const header = (method: string, path: string) =>
        operation(method, path).parameters?.find(
          (p) => p.in === 'header' && p.name === CSRF_HEADER_NAME,
        );

      expect(header('PATCH', ADMIN_ITEM_PATH)?.required).toBe(true);
      expect(responseOf('PATCH', ADMIN_ITEM_PATH, '403')).toBeDefined();
      expect(header('GET', ADMIN_LIST_PATH)).toBeUndefined();
      expect(header('GET', PUBLIC_PATH)).toBeUndefined();
    });

    it('PATCH 의 404 응답 설명에 SITE_MENU_NOT_FOUND 가 있다', () => {
      expect(responseOf('PATCH', ADMIN_ITEM_PATH, '404')?.description ?? '').toContain(
        'SITE_MENU_NOT_FOUND',
      );
    });

    it('경로 매개변수 key 는 필수 문자열이고 enum 은 HOME 을 포함한 5개다 (M3-19b 규약 6)', () => {
      const key = operation('PATCH', ADMIN_ITEM_PATH).parameters?.find(
        (p) => p.in === 'path' && p.name === 'key',
      );

      expect(key?.required).toBe(true);
      expect(deref(key?.schema)?.type).toBe('string');
      expect(enumValuesOf(key?.schema)).toEqual(MENU_KEYS);
    });

    it('생성 타입의 PATCH 경로 key 매개변수에도 HOME 이 있다', () => {
      // 경로 매개변수는 operations 절에 있고, 그 요청 본문(UpdateSiteMenuDto) 바로 앞에 나온다.
      const bodyAt = generatedTypes.indexOf('components["schemas"]["UpdateSiteMenuDto"]');
      const block = generatedTypes.slice(Math.max(0, bodyAt - 600), bodyAt);

      expect(block).toMatch(/key: [^\n]*"HOME"/);
    });

    it('생성 타입에 세 경로가 있다', () => {
      expect(generatedTypes).toContain(`"${PUBLIC_PATH}": {`);
      expect(generatedTypes).toContain(`"${ADMIN_LIST_PATH}": {`);
      expect(generatedTypes).toContain(`"${ADMIN_ITEM_PATH}": {`);
    });
  });

  describe('오류 코드 상수 (규약 10)', () => {
    it('ERROR_CODES.SITE_MENU_NOT_FOUND 가 같은 문자열이다', () => {
      expect((ERROR_CODES as Record<string, string>).SITE_MENU_NOT_FOUND).toBe(
        'SITE_MENU_NOT_FOUND',
      );
    });
  });
});
