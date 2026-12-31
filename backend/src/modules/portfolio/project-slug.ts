import { slugify } from '../admin-posts/slug';
import { SLUG_MAX_LENGTH } from './dto/portfolio-field-decorators';

// 이미 쓰인 slug와 겹치면 붙이는 접미사는 -2부터 시작한다(카테고리·기술스택과 같다).
const FIRST_SUFFIX = 2;

// 자른 끝에 하이픈이 남으면 접미사와 이어져 `--2`가 되므로 함께 뺀다.
function cutSlug(slug: string, maxLength: number): string {
  return slug.slice(0, maxLength).replace(/-+$/, '');
}

/**
 * 자동 slug 후보를 base, base-2, base-3 … 순서로 끝없이 만든다. 호출 쪽이 비어 있는 값을 찾으면 멈춘다.
 * 제목은 200자까지라 접미사를 포함해도 slug 최대 길이를 넘지 않게 앞부분을 자른다(규약 A2).
 */
export function* projectSlugCandidates(title: string, id: number): Generator<string> {
  const base = slugify(title) || `project-${id}`;
  yield cutSlug(base, SLUG_MAX_LENGTH);
  for (let number = FIRST_SUFFIX; ; number += 1) {
    const suffix = `-${number}`;
    yield `${cutSlug(base, SLUG_MAX_LENGTH - suffix.length)}${suffix}`;
  }
}
