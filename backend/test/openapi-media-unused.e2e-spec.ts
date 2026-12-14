import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// M3-12c0 규약 6: GET /api/admin/media 에 선택 불리언 쿼리 unused 가 있다.
// 저장소에 커밋된 backend/openapi.json 과 frontend/src/generated/api-types.ts 를 읽어 고정한다(DB 불필요).

const OPENAPI_PATH = resolve(__dirname, '../openapi.json');
const GENERATED_TYPES_PATH = resolve(__dirname, '../../frontend/src/generated/api-types.ts');
const MEDIA_LIST_PATH = '/api/admin/media';
const EXISTING_QUERY_NAMES = ['page', 'size', 'kind'];

interface QueryParameter {
  in: string;
  name: string;
  required?: boolean;
  description?: string;
  schema?: { type?: string; default?: unknown };
}

const document = JSON.parse(readFileSync(OPENAPI_PATH, 'utf8')) as {
  paths: Record<string, { get?: { parameters?: QueryParameter[] } }>;
};
const generatedTypes = readFileSync(GENERATED_TYPES_PATH, 'utf8');

const queryParameters = (): QueryParameter[] =>
  (document.paths[MEDIA_LIST_PATH]?.get?.parameters ?? []).filter((p) => p.in === 'query');

/** 생성 타입에서 MediaController_list 작업의 query 블록. */
function generatedQueryBlock(): string {
  const start = generatedTypes.indexOf('    MediaController_list: {');
  if (start < 0) throw new Error('api-types.ts 에 MediaController_list 가 없다');
  const queryStart = generatedTypes.indexOf('query?: {', start);
  return generatedTypes.slice(queryStart, generatedTypes.indexOf('};', queryStart));
}

describe('OpenAPI 계약: 미디어 목록 unused 필터 (M3-12c0)', () => {
  it('GET /api/admin/media 에 선택 불리언 쿼리 unused 가 있다', () => {
    const unused = queryParameters().find((p) => p.name === 'unused');

    expect(unused).toBeDefined();
    expect(unused?.required).toBe(false);
    expect(unused?.schema?.type).toBe('boolean');
  });

  it('unused 설명은 "사용처 0건"을 말한다', () => {
    const unused = queryParameters().find((p) => p.name === 'unused');

    expect(unused?.description).toContain('사용처 0건');
  });

  it('기존 쿼리(page·size·kind)는 그대로 남는다', () => {
    const names = queryParameters().map((p) => p.name);

    expect(names).toEqual(expect.arrayContaining(EXISTING_QUERY_NAMES));
  });

  it('생성 타입(api-types.ts)의 쿼리에 unused?: boolean 이 있다', () => {
    expect(generatedQueryBlock()).toMatch(/\n\s+unused\?: boolean;/);
  });

  it('생성 타입의 기존 쿼리(page·size·kind)는 그대로다', () => {
    const block = generatedQueryBlock();

    expect(block).toMatch(/\n\s+page\?: number;/);
    expect(block).toMatch(/\n\s+size\?: number;/);
    expect(block).toMatch(/\n\s+kind\?: "image" \| "document";/);
  });
});
