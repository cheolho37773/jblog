// id·version 열은 PostgreSQL int4이고 1부터 시작한다. 범위를 넘는 값을 DB에 넘기면 "범위 초과" 오류로 500이 된다.
export const POSTGRES_INT_MAX = 2_147_483_647;

const isPositiveInt4 = (value: number): boolean => value >= 1 && value <= POSTGRES_INT_MAX;

// 범위를 벗어난 id는 어떤 행도 가질 수 없으므로, 조회하지 않고 없는 행으로 다룬다.
export const isPossibleRowId = (id: number): boolean => isPositiveInt4(id);

// 범위를 벗어난 version은 어떤 행과도 맞지 않으므로, 비교하지 않고 버전 불일치로 다룬다.
export const isPossibleVersion = (version: number): boolean => isPositiveInt4(version);
