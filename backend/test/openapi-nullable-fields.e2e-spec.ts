import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// M3-11a 규약 6: 비울 수 있는 필드만 OpenAPI·생성 타입에서 null 을 허용한다.
// 저장소에 커밋된 backend/openapi.json 과 frontend/src/generated/api-types.ts 를 읽어 고정한다(DB 불필요).

const OPENAPI_PATH = resolve(__dirname, '../openapi.json');
const GENERATED_TYPES_PATH = resolve(__dirname, '../../frontend/src/generated/api-types.ts');

const NULLABLE_FIELDS = ['coverImageUrl', 'categoryId', 'excerpt', 'seoTitle', 'seoDescription'];
const REQUEST_DTOS = ['CreatePostDto', 'UpdateDraftPostDto', 'SaveDraftDto'];

interface PropertySchema {
  nullable?: boolean;
  type?: string;
}
interface DtoSchema {
  properties: Record<string, PropertySchema>;
}

const document = JSON.parse(readFileSync(OPENAPI_PATH, 'utf8')) as {
  components: { schemas: Record<string, DtoSchema> };
};
const generatedTypes = readFileSync(GENERATED_TYPES_PATH, 'utf8');

const dtoOf = (name: string): DtoSchema => {
  const schema = document.components.schemas[name];
  if (!schema) throw new Error(`openapi.json 에 ${name} 이 없다`);
  return schema;
};

/** 생성 타입에서 `Name: { ... }` 한 블록의 본문. */
function typeBlockOf(name: string): string {
  const start = generatedTypes.indexOf(`        ${name}: {`);
  if (start < 0) throw new Error(`api-types.ts 에 ${name} 이 없다`);
  return generatedTypes.slice(start, generatedTypes.indexOf('\n        };', start));
}

describe.each(REQUEST_DTOS)('OpenAPI 계약: %s 의 null 허용 (M3-11a)', (dtoName) => {
  const properties = dtoOf(dtoName).properties;

  it.each(NULLABLE_FIELDS)('%s 는 nullable: true 다', (field) => {
    expect(properties[field]?.nullable).toBe(true);
  });

  it('비울 수 있는 필드가 아닌 필드는 nullable 이 아니다', () => {
    const others = Object.entries(properties).filter(([name]) => !NULLABLE_FIELDS.includes(name));
    expect(others.length).toBeGreaterThan(0);
    for (const [name, schema] of others) {
      expect([name, schema.nullable]).toEqual([name, undefined]);
    }
  });

  it('비울 수 있는 필드는 type 을 유지한다(문자열 또는 정수)', () => {
    expect(properties.categoryId?.type).toBe('integer');
    for (const field of ['coverImageUrl', 'excerpt', 'seoTitle', 'seoDescription']) {
      expect(properties[field]?.type).toBe('string');
    }
  });

  it('생성 타입(api-types.ts)이 비울 수 있는 필드에 | null 을 포함한다', () => {
    const block = typeBlockOf(dtoName);
    for (const field of NULLABLE_FIELDS) {
      expect(block).toMatch(new RegExp(`\\n\\s+${field}\\?: (string|number) \\| null;`));
    }
  });

  it('생성 타입에서 비울 수 없는 필드는 | null 을 포함하지 않는다', () => {
    const block = typeBlockOf(dtoName);
    const nullLines = block.split('\n').filter((line) => line.includes('| null'));
    expect(nullLines).toHaveLength(NULLABLE_FIELDS.length);
  });
});

describe('OpenAPI 계약: 필수 필드는 바뀌지 않는다 (M3-11a)', () => {
  it('요청 DTO 의 required 는 그대로다', () => {
    const schemas = document.components.schemas as unknown as Record<
      string,
      { required?: string[] }
    >;
    expect(schemas.CreatePostDto?.required).toEqual(['title', 'contentMd', 'tags']);
    expect(schemas.UpdateDraftPostDto?.required).toEqual(['expectedVersion']);
  });
});
