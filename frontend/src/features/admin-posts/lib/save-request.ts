import type { EditorFieldName, EditorFields, EditorMode } from './editor-fields';

export type { EditorFields } from './editor-fields';

// 저장 요청 만들기 (지시서 M3-11 규약 4, 백엔드 §5.1, M3-11a). 화면 상태와 상관없는 순수 함수다.

export interface SaveInput {
  mode: EditorMode;
  postId?: number;
  fields: EditorFields;
  /** draft 모드에서 보낼 필드(서버에 저장된 값과 다른 것). */
  changed?: ReadonlyArray<EditorFieldName>;
  /** draft: 지금 post.version / revision: 편집을 시작할 때 불러온 post.version(작업본 최초 생성용). */
  postVersion?: number;
  draft?: { draftId: string; version: number } | null;
}

export interface SaveRequest {
  method: 'POST' | 'PATCH' | 'PUT';
  path: string;
  body: Record<string, unknown>;
}

const POSTS_PATH = '/api/admin/posts';

// 비울 수 있는 글자 필드. 빈 문자열은 null(PATCH는 "비우기", 생성·작업본은 "없음")로 보낸다(M3-11a).
const NULLABLE_TEXT_FIELDS = new Set<EditorFieldName>([
  'excerpt',
  'coverImageUrl',
  'seoTitle',
  'seoDescription',
]);

// 작업본이 담는 내용 필드. slug·isFeatured는 발행 글에서 즉시 반영 필드라 작업본에 넣지 않는다(M3-12).
const REVISION_FIELDS: readonly EditorFieldName[] = [
  'title',
  'contentMd',
  'excerpt',
  'coverImageUrl',
  'categoryId',
  'tags',
  'seoTitle',
  'seoDescription',
];

const NEW_POST_FIELDS: readonly EditorFieldName[] = [...REVISION_FIELDS, 'slug', 'isFeatured'];

function wireValue(fields: EditorFields, name: EditorFieldName): unknown {
  const value = fields[name];
  if (NULLABLE_TEXT_FIELDS.has(name) && value === '') return null;
  return value;
}

/** 빈 slug는 계약 패턴에 맞지 않는다. 보내지 않으면 서버가 제목으로 만들거나(생성) 그대로 둔다(PATCH). */
const isEmptySlug = (fields: EditorFields, name: EditorFieldName) =>
  name === 'slug' && fields.slug === '';

function pickFields(fields: EditorFields, names: ReadonlyArray<EditorFieldName>) {
  const body: Record<string, unknown> = {};
  for (const name of names) {
    if (isEmptySlug(fields, name)) continue;
    body[name] = wireValue(fields, name);
  }
  return body;
}

function requireNumber(value: number | undefined, name: string): number {
  if (value === undefined) throw new Error(`저장 요청에 ${name}가 필요합니다`);
  return value;
}

function revisionVersionFields(input: SaveInput) {
  if (input.draft) return { draftId: input.draft.draftId, expectedVersion: input.draft.version };
  return { expectedPostVersion: requireNumber(input.postVersion, 'postVersion') };
}

export function buildSaveRequest(input: SaveInput): SaveRequest {
  const { mode, fields } = input;
  if (mode === 'new') {
    return { method: 'POST', path: POSTS_PATH, body: pickFields(fields, NEW_POST_FIELDS) };
  }

  const postPath = `${POSTS_PATH}/${requireNumber(input.postId, 'postId')}`;
  if (mode === 'draft') {
    return {
      method: 'PATCH',
      path: postPath,
      body: {
        ...pickFields(fields, input.changed ?? []),
        expectedVersion: requireNumber(input.postVersion, 'postVersion'),
      },
    };
  }

  return {
    method: 'PUT',
    path: `${postPath}/draft`,
    body: { ...pickFields(fields, REVISION_FIELDS), ...revisionVersionFields(input) },
  };
}
