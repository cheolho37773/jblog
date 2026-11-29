/* eslint-disable @typescript-eslint/no-unused-vars -- 계약 단계: 입력 DTO는 문서화·검증용으로만 선언하고 핸들러는 501을 던진다. 구현 작업(M3-02~)에서 쓴다 */
import { Controller, Delete, Get, HttpCode, HttpStatus, Param } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UuidIdParamDto } from '../../common/dto/id-params.dto';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { createNotImplementedException } from '../../common/errors/not-implemented';
import { AdminApi, AdminMutationApi } from '../../common/http/admin-api.decorators';
import { SecurityOverviewDto } from './dto/auth.dto';

// 보안 화면: 최근 로그인 기록과 활성 세션 (백엔드 §5.6).
@ApiTags('admin-security')
@AdminApi()
@Controller('admin/security')
export class SecurityController {
  @Get()
  @ApiOperation({ summary: '최근 로그인 기록 20건과 활성 세션 목록' })
  @ApiOkResponse({ type: SecurityOverviewDto })
  overview(): never {
    throw createNotImplementedException();
  }

  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '세션 하나 폐기 (refresh 토큰 ID)' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: ERROR_CODES.SESSION_NOT_FOUND, type: ErrorResponseDto })
  revokeSession(@Param() _params: UuidIdParamDto): never {
    throw createNotImplementedException();
  }
}
