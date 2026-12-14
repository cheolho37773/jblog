// 제목·태그 이름으로 slug를 만든다 (백엔드 §5.1 자동 생성).
// 소문자화 → 영문·숫자가 아닌 글자 묶음을 하이픈 하나로 → 앞뒤 하이픈 제거.
// 한글처럼 영문·숫자가 없으면 빈 문자열이다. 그때의 대체값(post-<id>, tag-<id>)은 호출하는 쪽이 정한다.
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// 이미 쓰인 slug와 겹치면 붙이는 접미사는 -2부터 시작한다.
const FIRST_SUFFIX = 2;

/** base, base-2, base-3 … 순서로 무한히 만든다. 호출 쪽이 비어 있는 값을 찾으면 멈춘다. */
export function* slugCandidates(base: string): Generator<string> {
  yield base;
  for (let suffix = FIRST_SUFFIX; ; suffix += 1) yield `${base}-${suffix}`;
}

/** 쓰인 값(taken)을 건너뛰고 비어 있는 첫 후보 count개를 돌려준다. */
export function firstFreeSlugs(base: string, taken: ReadonlySet<string>, count: number): string[] {
  const free: string[] = [];
  for (const candidate of slugCandidates(base)) {
    if (!taken.has(candidate)) free.push(candidate);
    if (free.length === count) return free;
  }
  return free;
}
