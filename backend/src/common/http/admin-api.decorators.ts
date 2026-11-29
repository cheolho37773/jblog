import { applyDecorators } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiHeader,
  ApiResponse,
  ApiUnauthorizedResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { ERROR_CODES } from '../errors/error-codes';
import { ErrorResponseDto } from '../errors/error-response.dto';

// 액세스 토큰 쿠키. 문서의 보안 스킴 이름과 같아야 한다(bootstrap의 addCookieAuth).
export const ACCESS_COOKIE_NAME = 'jb_at';
export const CSRF_HEADER_NAME = 'X-Requested-With';
export const CSRF_HEADER_VALUE = 'jblog';

// 컨트롤러 클래스에 붙인다. 문서에 쿠키 인증 요구와 401을 표시한다 (가드는 M3-02에서 붙는다).
export function AdminApi(): ClassDecorator & MethodDecorator {
  return applyDecorators(
    ApiCookieAuth(ACCESS_COOKIE_NAME),
    ApiBadRequestResponse({ description: 'VALIDATION_FAILED', type: ErrorResponseDto }),
    ApiUnauthorizedResponse({ description: ERROR_CODES.UNAUTHORIZED, type: ErrorResponseDto }),
  );
}

// 쿠키로 인증하는 상태 변경 요청(관리자 변경, refresh, logout)에 붙인다. CSRF 헤더 요구와 403을 표시한다.
export function CsrfProtectedApi(): MethodDecorator {
  return applyDecorators(
    ApiHeader({
      name: CSRF_HEADER_NAME,
      required: true,
      description: `CSRF 방어용 고정 헤더. 값은 ${CSRF_HEADER_VALUE}. 없으면 403 ${ERROR_CODES.CSRF_REQUIRED}`,
      schema: { type: 'string', enum: [CSRF_HEADER_VALUE] },
    }),
    ApiForbiddenResponse({ description: ERROR_CODES.CSRF_REQUIRED, type: ErrorResponseDto }),
  );
}

// 상태를 바꾸는 관리자 핸들러에 붙인다. 400은 AdminApi가 이미 선언한다.
export function AdminMutationApi(): MethodDecorator {
  return CsrfProtectedApi();
}

// 같은 상태 코드(409)에 에러 DTO가 둘 이상일 때 oneOf로 모두 선언한다.
export function ApiConflictOneOf(
  description: string,
  ...dtos: Array<new () => ErrorResponseDto>
): MethodDecorator {
  return applyDecorators(
    ApiExtraModels(...dtos),
    ApiResponse({
      status: 409,
      description,
      schema: { oneOf: dtos.map((dto) => ({ $ref: getSchemaPath(dto) })) },
    }),
  );
}
