import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// M4-T2 규약 4~6·10: 사이트 설정 세 작업의 OpenAPI 계약과 생성 타입.
// 저장소에 커밋된 backend/openapi.json 과 frontend/src/generated/api-types.ts 를 읽어 고정한다(DB 불필요).

const OPENAPI_PATH = resolve(__dirname, '../openapi.json');
const GENERATED_TYPES_PATH = resolve(__dirname, '../../frontend/src/generated/api-types.ts');
const JSON_MEDIA_TYPE = 'application/json';
const SCHEMA_PREFIX = '#/components/schemas/';
const CSRF_HEADER_NAME = 'X-Requested-With';

const PUBLIC_PATH = '/api/site-settings';
const ADMIN_PATH = '/api/admin/site-settings';
const THEMES = ['DARK', 'LIGHT', 'SYSTEM'];
// M4-05a: 네 필드(사전순).
const SECTION_FIELDS = ['showHomeProfile', 'showHomeTechStacks', 'showHomeProjects'];
const ALL_FIELDS = ['publicTheme', ...SECTION_FIELDS].sort();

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

describe('OpenAPI 계약: 사이트 설정 (M4-T2·M4-05a)', () => {
  describe.each(['SiteSettingsDto', 'UpdateSiteSettingsDto'])('%s (규약 4·6·10)', (name) => {
    const fields = () => flatten({ $ref: `${SCHEMA_PREFIX}${name}` });

    it('필드는 정확히 publicTheme 과 Home 섹션 스위치 셋이다', () => {
      const { properties } = fields();

      expect(Object.keys(properties).sort()).toEqual(ALL_FIELDS);
    });

    it(
      name === 'SiteSettingsDto' ? '네 필드가 모두 필수다' : '네 필드가 모두 선택(필수 없음)이다',
      () => {
        const { required } = fields();

        expect([...required].sort()).toEqual(name === 'SiteSettingsDto' ? ALL_FIELDS : []);
      },
    );

    it.each(SECTION_FIELDS)('%s 는 null 불가 boolean 이다', (field) => {
      const { properties } = fields();

      expect(properties[field]?.type).toBe('boolean');
      expect(properties[field]?.nullable).toBeUndefined();
      expect(properties[field]?.$ref).toBeUndefined();
    });

    it.each(SECTION_FIELDS)('생성 타입의 %s 는 boolean 이다', (field) => {
      const block = generatedSchemaBlock(name);
      const optional = name === 'SiteSettingsDto' ? '' : '\\?';

      expect(block).toMatch(new RegExp(`\\n\\s+${field}${optional}: boolean;`));
    });

    it('publicTheme 는 null 불가이고 LIGHT·DARK·SYSTEM 인라인 enum 이다', () => {
      const { properties } = fields();

      expect(properties.publicTheme?.nullable).toBeUndefined();
      expect(properties.publicTheme?.$ref).toBeUndefined();
      expect(properties.publicTheme?.type).toBe('string');
      expect(enumValuesOf(properties.publicTheme)).toEqual(THEMES);
    });

    it('생성 타입의 publicTheme 는 세 문자열의 합집합이다', () => {
      const block = generatedSchemaBlock(name);

      expect(block).toMatch(/\n\s+publicTheme\??: [^\n]*"LIGHT"/);
      for (const theme of THEMES) expect(block).toContain(`"${theme}"`);
    });
  });

  describe('작업과 응답', () => {
    it.each([
      ['GET', PUBLIC_PATH],
      ['GET', ADMIN_PATH],
      ['PATCH', ADMIN_PATH],
    ])('%s %s 성공 200 본문은 SiteSettingsDto 단일 객체다', (method, path) => {
      expect(responseSchemaOf(method, path, '200')?.$ref).toBe(`${SCHEMA_PREFIX}SiteSettingsDto`);
    });

    it('PATCH 요청 본문은 UpdateSiteSettingsDto 다', () => {
      const schema = operation('PATCH', ADMIN_PATH).requestBody?.content?.[JSON_MEDIA_TYPE]?.schema;

      expect(schema?.$ref).toBe(`${SCHEMA_PREFIX}UpdateSiteSettingsDto`);
    });

    it('공개 경로에는 GET 만 있고 보안 요구가 없다', () => {
      expect(Object.keys(document.paths[PUBLIC_PATH] ?? {})).toEqual(['get']);
      expect(operation('GET', PUBLIC_PATH).security ?? []).toEqual([]);
    });

    it('관리자 경로는 GET·PATCH 뿐이다', () => {
      expect(Object.keys(document.paths[ADMIN_PATH] ?? {}).sort()).toEqual(['get', 'patch']);
    });

    it.each([
      ['GET', ADMIN_PATH],
      ['PATCH', ADMIN_PATH],
    ])('%s %s 는 관리자 인증·400·401 을 선언하고 태그는 admin-site-settings 다', (method, path) => {
      const op = operation(method, path);

      expect(op.security).toEqual([{ jb_at: [] }]);
      expect(op.tags).toEqual(['admin-site-settings']);
      for (const status of ['400', '401']) {
        expect([status, responseOf(method, path, status) !== undefined]).toEqual([status, true]);
      }
    });

    it('PATCH 는 CSRF 헤더(필수)와 403 을 선언하고 GET 들은 CSRF 헤더가 없다', () => {
      const header = (method: string, path: string) =>
        operation(method, path).parameters?.find(
          (p) => p.in === 'header' && p.name === CSRF_HEADER_NAME,
        );

      expect(header('PATCH', ADMIN_PATH)?.required).toBe(true);
      expect(responseOf('PATCH', ADMIN_PATH, '403')).toBeDefined();
      expect(header('GET', ADMIN_PATH)).toBeUndefined();
      expect(header('GET', PUBLIC_PATH)).toBeUndefined();
    });

    it('생성 타입에 두 경로가 있다', () => {
      expect(generatedTypes).toContain(`"${PUBLIC_PATH}": {`);
      expect(generatedTypes).toContain(`"${ADMIN_PATH}": {`);
    });
  });
});
