import {
  CSRF_HEADER_NAME,
  generatedTypes,
  operation,
  parameterOf,
  refNameOf,
  responseOf,
  responseSchemaOf,
} from './fixtures/openapi-document';

// M6-01: POST /api/posts/{slug}/views 의 OpenAPI 계약과 생성 타입(DB 불필요).

const PATH = '/api/posts/{slug}/views';

describe('OpenAPI 계약: 조회 기록 (M6-01)', () => {
  it('slug 는 필수 path 파라미터이고 CSRF 헤더가 필수다', () => {
    expect(parameterOf('POST', PATH, { in: 'path', name: 'slug' })?.required).toBe(true);
    expect(parameterOf('POST', PATH, { in: 'header', name: CSRF_HEADER_NAME })?.required).toBe(
      true,
    );
  });

  it('요청 본문과 로그인 요구가 없다', () => {
    expect(operation('POST', PATH).requestBody).toBeUndefined();
    expect(operation('POST', PATH).security).toBeUndefined();
  });

  it('성공은 본문 없는 204 다', () => {
    expect(responseOf('POST', PATH, '204')).toBeDefined();
    expect(responseOf('POST', PATH, '204')?.content).toBeUndefined();
    expect(responseOf('POST', PATH, '201')).toBeUndefined();
  });

  it.each(['403', '404', '429'])('%s 는 공통 오류 형식이다', (status) => {
    expect(refNameOf(responseSchemaOf('POST', PATH, status))).toBe('ErrorResponseDto');
  });

  it('생성 타입에 경로가 있다', () => {
    expect(generatedTypes).toContain(`"${PATH}"`);
  });
});
