import { diffLines, type Change } from 'diff';
import { changedFieldNames, type EditorFieldName, type EditorFields } from './editor-fields';

// 충돌 확인창의 "변경 비교" 계산 (지시서 M3-12b1 규약 4, 프론트 §7.3 "충돌 처리").
// 본문은 jsdiff 줄 비교로 서버 버전 → 내 버전 차이를 만들고, 본문 밖 필드는 값이 다른 것만 사람이 읽는 문자열로 바꾼다.
// diff 패키지는 공개 사이트 번들에 들어가지 않도록 관리자 에디터 기능(features/admin-posts) 안에서만 불러온다.

/**
 * 비교 한 줄. text는 표시 글자(`+ `·`- `)를 뺀 줄 내용이다(표시 글자는 화면이 붙인다).
 * added = 내 버전에만, removed = 서버 버전에만, same = 같음, folded = 접은 같은 줄(count = 접은 줄 수).
 */
export type DiffLine = {
  kind: 'added' | 'removed' | 'same' | 'folded';
  text: string;
  count?: number;
};

export interface FieldDiff {
  name: EditorFieldName;
  label: string;
  server: string;
  mine: string;
}

/** 변경 줄 앞뒤로 남겨 두는 같은 줄 수(규약 4). */
const CONTEXT_LINES = 3;
// 한 줄만 접으면 "… 같은 줄 1개" 줄이 그 줄을 대신할 뿐 짧아지지 않으므로 두 줄 이상일 때만 접는다.
const MIN_FOLDED_LINES = 2;
// 아주 긴 두 본문이 크게 다르면 줄 비교가 오래 걸릴 수 있다. 이 시간을 넘기면 계산을 멈추고 통째로 바뀐 것으로 보인다.
const DIFF_TIMEOUT_MS = 1_000;

/** 본문 밖 필드. 본문(contentMd)은 줄 비교가 맡는다. */
type OutsideBodyField = Exclude<EditorFieldName, 'contentMd'>;

// 화면 문구는 "이름: 서버 값 → 내 값"이다.
const FIELD_LABELS: Record<OutsideBodyField, string> = {
  title: '제목',
  slug: '주소',
  excerpt: '요약',
  coverImageUrl: '커버',
  categoryId: '카테고리',
  tags: '태그',
  seoTitle: 'SEO 제목',
  seoDescription: 'SEO 설명',
  isFeatured: 'Featured',
};

const EMPTY_VALUE = '(없음)';
const FEATURED_YES = '예';
const FEATURED_NO = '아니오';
const TAG_SEPARATOR = ', ';

// ───────────── 본문 줄 비교 ─────────────

/** 바뀐 덩어리 하나를 줄로 나눈다. 끝 줄바꿈은 빈 줄을 하나 더 만들지 않는다. */
function splitLines(value: string): string[] {
  const lines = value.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

function kindOf(change: Change): DiffLine['kind'] {
  if (change.added) return 'added';
  if (change.removed) return 'removed';
  return 'same';
}

function linesOf(changes: Change[]): DiffLine[] {
  return changes.flatMap((change) => {
    const kind = kindOf(change);
    return splitLines(change.value).map((text) => ({ kind, text }));
  });
}

/** 비교 계산이 시간을 넘겼을 때: 서버 줄은 모두 빠지고 내 줄이 모두 들어온 것으로 보인다. */
function replacedWhole(server: string, mine: string): DiffLine[] {
  return [
    ...splitLines(server).map((text) => ({ kind: 'removed' as const, text })),
    ...splitLines(mine).map((text) => ({ kind: 'added' as const, text })),
  ];
}

/**
 * 같은 줄 한 덩어리를 접는다. 앞에 변경이 있으면 앞쪽 3줄, 뒤에 변경이 있으면 뒤쪽 3줄을 남기고 나머지를 한 줄로 바꾼다.
 */
function foldRun(
  run: DiffLine[],
  around: { afterChange: boolean; beforeChange: boolean },
): DiffLine[] {
  const keepHead = around.afterChange ? CONTEXT_LINES : 0;
  const keepTail = around.beforeChange ? CONTEXT_LINES : 0;
  const hidden = run.length - keepHead - keepTail;
  if (hidden < MIN_FOLDED_LINES) return run;
  return [
    ...run.slice(0, keepHead),
    { kind: 'folded', text: '', count: hidden },
    ...run.slice(run.length - keepTail),
  ];
}

/** start부터 이어지는 같은 줄 덩어리가 끝나는 위치(끝 다음 인덱스). */
function endOfSameRun(lines: DiffLine[], start: number): number {
  let end = start;
  while (end < lines.length && lines[end]!.kind === 'same') end += 1;
  return end;
}

function foldSameRuns(lines: DiffLine[]): DiffLine[] {
  const folded: DiffLine[] = [];
  let index = 0;
  while (index < lines.length) {
    const end = endOfSameRun(lines, index);
    if (end === index) {
      folded.push(lines[index]!);
      index += 1;
      continue;
    }
    const around = { afterChange: index > 0, beforeChange: end < lines.length };
    folded.push(...foldRun(lines.slice(index, end), around));
    index = end;
  }
  return folded;
}

/** 서버 본문 → 내 본문 줄 비교(규약 4(a)). 같은 줄이 길게 이어지면 변경 앞뒤 3줄만 두고 접는다. */
export function diffBody(server: string, mine: string): DiffLine[] {
  // 마지막 줄의 줄바꿈 유무나 CRLF 차이만으로 같은 줄을 바뀐 줄로 보이지 않게 한다.
  const changes = diffLines(server, mine, {
    ignoreNewlineAtEof: true,
    stripTrailingCr: true,
    timeout: DIFF_TIMEOUT_MS,
  });
  const lines = changes ? linesOf(changes) : replacedWhole(server, mine);
  return foldSameRuns(lines);
}

// ───────────── 본문 밖 필드 ─────────────

/** 필드 값을 사람이 읽는 문자열로. 태그는 ", "로 잇고, 카테고리는 id, Featured는 예·아니오, 빈 값은 "(없음)". */
function displayValue(fields: EditorFields, name: EditorFieldName): string {
  const value = fields[name];
  if (typeof value === 'boolean') return value ? FEATURED_YES : FEATURED_NO;
  if (Array.isArray(value)) return value.length > 0 ? value.join(TAG_SEPARATOR) : EMPTY_VALUE;
  if (value === null || value === '') return EMPTY_VALUE;
  return String(value);
}

/** 본문 밖 필드 중 값이 다른 것만, 편집 필드 순서대로(규약 4(b)). */
export function diffFields(server: EditorFields, mine: EditorFields): FieldDiff[] {
  const isOutsideBody = (name: EditorFieldName): name is OutsideBodyField => name !== 'contentMd';
  return changedFieldNames(mine, server)
    .filter(isOutsideBody)
    .map((name) => ({
      name,
      label: FIELD_LABELS[name],
      server: displayValue(server, name),
      mine: displayValue(mine, name),
    }));
}
