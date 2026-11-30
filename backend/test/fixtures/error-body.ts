// 전역 에러 필터의 응답 형식(백엔드 §4.1) 단정. 여러 e2e·통합 테스트가 같은 기준을 쓴다.

export interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  path: string;
  timestamp: string;
}

export const ERROR_BODY_KEYS = ['code', 'message', 'path', 'statusCode', 'timestamp'];
const ISO_8601_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

export function expectErrorShape(
  body: ErrorBody,
  expected: { statusCode: number; code: string; path: string; extraKeys?: string[] },
): void {
  // 기본은 공통 5개 키만 허용한다(내부 정보가 새지 않는지 보는 기준). 409 처럼 계약이 추가 키를 정한 응답은
  // extraKeys 로 그 키를 정확히 적는다(예: latest, suggestions). 적지 않은 키가 있으면 실패한다.
  const expectedKeys = [...ERROR_BODY_KEYS, ...(expected.extraKeys ?? [])].sort();
  expect(Object.keys(body).sort()).toEqual(expectedKeys);
  expect(body.statusCode).toBe(expected.statusCode);
  expect(body.code).toBe(expected.code);
  expect(body.path).toBe(expected.path);
  expect(typeof body.message).toBe('string');
  expect(body.timestamp).toMatch(ISO_8601_UTC);
  expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
}
