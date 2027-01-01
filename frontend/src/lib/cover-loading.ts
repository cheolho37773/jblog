// 첫 화면에 보이는 그림만 먼저 받고 나머지는 화면에 가까워질 때 받는다 (프론트엔드 §9 성능 목표).

/** 목록 격자의 가장 넓은 열 수. 이만큼이 첫 줄이다. */
const FIRST_ROW_COUNT = 3;

/** first: 맨 먼저 받을 그림 하나, early: 첫 줄의 나머지, lazy: 화면 밖 */
export type CoverLoading = 'first' | 'early' | 'lazy';

/** 화면 맨 위에 오는 목록의 index번째 카드가 그림을 받는 시점. 여러 장을 똑같이 앞세우면 서로 늦추므로 하나만 first다. */
export function topListCoverLoading(index: number): CoverLoading {
  if (index === 0) return 'first';
  return index < FIRST_ROW_COUNT ? 'early' : 'lazy';
}

/** `<img>`에 넣을 속성 */
export function coverLoadingProps(loading: CoverLoading) {
  if (loading === 'lazy') return { loading: 'lazy' } as const;
  return loading === 'first' ? ({ fetchPriority: 'high' } as const) : {};
}
