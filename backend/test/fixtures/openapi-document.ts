import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// 저장소에 커밋된 backend/openapi.json 과 frontend/src/generated/api-types.ts 를 읽는 계약 테스트 공용 도구(DB 불필요).
// 포트폴리오 계약 테스트(M4-01)가 DTO·작업 검사를 같은 방식으로 하려고 모았다.

const OPENAPI_PATH = resolve(__dirname, '../../openapi.json');
const GENERATED_TYPES_PATH = resolve(__dirname, '../../../frontend/src/generated/api-types.ts');
export const JSON_MEDIA_TYPE = 'application/json';
export const SCHEMA_PREFIX = '#/components/schemas/';
export const CSRF_HEADER_NAME = 'X-Requested-With';
export const INTERNAL_KEY_HEADER = 'X-Internal-Key';

export interface SchemaNode {
  $ref?: string;
  type?: string;
  format?: string;
  enum?: unknown[];
  default?: unknown;
  items?: SchemaNode;
  properties?: Record<string, SchemaNode>;
  required?: string[];
  allOf?: SchemaNode[];
  oneOf?: SchemaNode[];
  nullable?: boolean;
  minLength?: number;
  maxLength?: number;
  maxItems?: number;
  pattern?: string;
}
export interface Parameter {
  in: string;
  name: string;
  required?: boolean;
  schema?: SchemaNode;
}
export interface ResponseNode {
  description?: string;
  content?: Record<string, { schema?: SchemaNode }>;
}
export interface Operation {
  tags?: string[];
  parameters?: Parameter[];
  requestBody?: { required?: boolean; content?: Record<string, { schema?: SchemaNode }> };
  responses?: Record<string, ResponseNode>;
  security?: unknown[];
}

export const document = JSON.parse(readFileSync(OPENAPI_PATH, 'utf8')) as {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, SchemaNode> };
};
export const generatedTypes = readFileSync(GENERATED_TYPES_PATH, 'utf8');

export function operation(method: string, path: string): Operation {
  const op = document.paths[path]?.[method.toLowerCase()];
  if (!op) throw new Error(`openapi.json 에 ${method} ${path} 가 없다`);
  return op;
}

export function deref(node: SchemaNode | undefined): SchemaNode | undefined {
  if (!node?.$ref) return node;
  const schema = document.components.schemas[node.$ref.slice(SCHEMA_PREFIX.length)];
  if (!schema) throw new Error(`openapi.json 에 ${node.$ref} 가 없다`);
  return schema;
}

export interface Flat {
  properties: Record<string, SchemaNode>;
  required: string[];
}

/** $ref·allOf·oneOf 를 펼친 필드·필수 목록(oneOf 는 합집합). */
export function flatten(node: SchemaNode | undefined): Flat {
  const schema = deref(node);
  const properties: Record<string, SchemaNode> = { ...(schema?.properties ?? {}) };
  const required: string[] = [...(schema?.required ?? [])];
  for (const part of [...(schema?.allOf ?? []), ...(schema?.oneOf ?? [])]) {
    const inner = flatten(part);
    Object.assign(properties, inner.properties);
    required.push(...inner.required);
  }
  return { properties, required };
}

export const dtoFields = (name: string): Flat => {
  if (!document.components.schemas[name]) throw new Error(`openapi.json 에 ${name} 이 없다`);
  return flatten({ $ref: `${SCHEMA_PREFIX}${name}` });
};

export const responseOf = (method: string, path: string, status: string) =>
  operation(method, path).responses?.[status];
export const responseSchemaOf = (method: string, path: string, status: string) =>
  responseOf(method, path, status)?.content?.[JSON_MEDIA_TYPE]?.schema;
export const requestSchemaOf = (method: string, path: string) =>
  operation(method, path).requestBody?.content?.[JSON_MEDIA_TYPE]?.schema;
export const parameterOf = (method: string, path: string, target: { in: string; name: string }) =>
  operation(method, path).parameters?.find((p) => p.in === target.in && p.name === target.name);

/** 스키마 노드가 가리키는 DTO 이름(직접 $ref 또는 allOf·oneOf 의 첫 $ref). */
export function refNameOf(node: SchemaNode | undefined): string | undefined {
  const candidates = [node, node?.allOf?.[0], node?.oneOf?.[0]];
  const ref = candidates.map((candidate) => candidate?.$ref).find((value) => value !== undefined);
  return ref?.startsWith(SCHEMA_PREFIX) ? ref.slice(SCHEMA_PREFIX.length) : undefined;
}

/** 생성 타입에서 `        Name: {` 한 블록. */
export function generatedSchemaBlock(name: string): string {
  const start = generatedTypes.indexOf(`        ${name}: {`);
  if (start < 0) throw new Error(`api-types.ts 에 ${name} 이 없다`);
  return generatedTypes.slice(start, generatedTypes.indexOf('\n        };', start));
}
