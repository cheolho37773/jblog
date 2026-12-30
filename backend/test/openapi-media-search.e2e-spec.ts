import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// M4-U8c 규약 9: GET /api/admin/media 에 선택 문자열 쿼리 q("원래 파일 이름 검색어")가 있다.
// 저장소에 커밋된 backend/openapi.json 과 frontend/src/generated/api-types.ts 를 읽어 고정한다(DB 불필요).

const OPENAPI_PATH = resolve(__dirname, '../openapi.json');
const GENERATED_TYPES_PATH = resolve(__dirname, '../../frontend/src/generated/api-types.ts');
const MEDIA_LIST_PATH = '/api/admin/media';
const EXISTING_QUERY_NAMES = ['page', 'size', 'kind', 'unused'];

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

describe('OpenAPI 계약: 미디어 목록 파일 이름 검색 (M4-U8c)', () => {
  it('GET /api/admin/media 에 선택 문자열 쿼리 q 가 있다', () => {
    const q = queryParameters().find((p) => p.name === 'q');

    expect(q).toBeDefined();
    expect(q?.required).toBe(false);
    expect(q?.schema?.type).toBe('string');
  });

  it('q 설명은 "원래 파일 이름 검색어"다', () => {
    const q = queryParameters().find((p) => p.name === 'q');

    expect(q?.description).toContain('원래 파일 이름 검색어');
  });

  it('기존 쿼리(page·size·kind·unused)는 그대로 남는다', () => {
    const names = queryParameters().map((p) => p.name);

    expect(names).toEqual(expect.arrayContaining(EXISTING_QUERY_NAMES));
  });

  it('생성 타입(api-types.ts)의 쿼리에 q?: string 이 있다', () => {
    expect(generatedQueryBlock()).toMatch(/\n\s+q\?: string;/);
  });

  it('생성 타입의 기존 쿼리(page·size·kind·unused)는 그대로다', () => {
    const block = generatedQueryBlock();

    expect(block).toMatch(/\n\s+page\?: number;/);
    expect(block).toMatch(/\n\s+size\?: number;/);
    expect(block).toMatch(/\n\s+kind\?: "image" \| "document";/);
    expect(block).toMatch(/\n\s+unused\?: boolean;/);
  });
});
