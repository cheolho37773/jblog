import { ApiNotFoundResponse, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { type ErrorCode } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';

// 응답 설명에 오류 코드를 적는 것이 이 저장소의 OpenAPI 규칙이다.
export const ApiNotFoundCode = (code: ErrorCode): MethodDecorator =>
  ApiNotFoundResponse({ description: code, type: ErrorResponseDto });

export const ApiUnprocessableCode = (code: ErrorCode): MethodDecorator =>
  ApiUnprocessableEntityResponse({ description: code, type: ErrorResponseDto });
