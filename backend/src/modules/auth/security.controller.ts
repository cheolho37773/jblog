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
import { AdminApi, AdminMutationApi } from '../../common/http/admin-api.decorators';
import { type AuthenticatedAdmin, CurrentAdmin } from './authenticated-admin';
import { SecurityOverviewDto } from './dto/auth.dto';
import { SecurityService } from './security.service';

// 보안 화면: 최근 로그인 기록과 활성 세션 (백엔드 §5.6).
@ApiTags('admin-security')
@AdminApi()
@Controller('admin/security')
export class SecurityController {
  constructor(private readonly security: SecurityService) {}

  @Get()
  @ApiOperation({ summary: '최근 로그인 기록 20건과 활성 세션 목록' })
  @ApiOkResponse({ type: SecurityOverviewDto })
  overview(@CurrentAdmin() admin: AuthenticatedAdmin): Promise<SecurityOverviewDto> {
    return this.security.overview(admin);
  }

  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AdminMutationApi()
  @ApiOperation({ summary: '세션 하나 폐기 (refresh 토큰 ID)' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: ERROR_CODES.SESSION_NOT_FOUND, type: ErrorResponseDto })
  revokeSession(
    @Param() params: UuidIdParamDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
  ): Promise<void> {
    return this.security.revokeSession(admin.id, params.id);
  }
}
