/* eslint-disable @typescript-eslint/no-unused-vars -- 501 핸들러라 매개변수를 쓰지 않는다. 요청 검증(DTO)만 먼저 동작시키려고 선언했고, M4-02·M4-03이 구현하며 이 줄을 지운다 */
import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { createNotImplementedException } from '../../common/errors/not-implemented';
import { AdminApi, AdminMutationApi } from '../../common/http/admin-api.decorators';
import { UpdateProfileDto } from './dto/portfolio-request.dto';
import { AdminProfileDto } from './dto/portfolio-response.dto';
import { ApiNotFoundCode } from './portfolio-api.decorators';

// 관리자 프로필 API (백엔드 §4.4·§5.1-e). 동작은 M4-03에서 구현하므로 지금은 가드·검증 뒤 501이다.
@ApiTags('admin-portfolio')
@AdminApi()
@Controller('admin/profile')
export class AdminProfileController {
  @Get()
  @ApiOperation({ summary: '프로필 조회 (아직 입력 전이면 404, 화면은 빈 폼)' })
  @ApiOkResponse({ type: AdminProfileDto })
  @ApiNotFoundCode(ERROR_CODES.PROFILE_NOT_FOUND)
  get(): Promise<AdminProfileDto> {
    throw createNotImplementedException();
  }

  @Put()
  @AdminMutationApi()
  @ApiOperation({ summary: '프로필 전체 교체 (없으면 만든다)' })
  @ApiOkResponse({ type: AdminProfileDto })
  replace(@Body() _body: UpdateProfileDto): Promise<AdminProfileDto> {
    throw createNotImplementedException();
  }
}
