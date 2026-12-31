import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { AdminApi, AdminMutationApi } from '../../common/http/admin-api.decorators';
import { UpdateProfileDto } from './dto/portfolio-request.dto';
import { AdminProfileDto } from './dto/portfolio-response.dto';
import { AdminProfileService } from './admin-profile.service';
import { ApiNotFoundCode } from './portfolio-api.decorators';

// 관리자 프로필 API (백엔드 §4.4·§5.1-e). 규칙·잠금·캐시 이벤트는 모두 Service가 맡는다.
@ApiTags('admin-portfolio')
@AdminApi()
@Controller('admin/profile')
export class AdminProfileController {
  constructor(private readonly profile: AdminProfileService) {}

  @Get()
  @ApiOperation({ summary: '프로필 조회 (아직 입력 전이면 404, 화면은 빈 폼)' })
  @ApiOkResponse({ type: AdminProfileDto })
  @ApiNotFoundCode(ERROR_CODES.PROFILE_NOT_FOUND)
  get(): Promise<AdminProfileDto> {
    return this.profile.get();
  }

  @Put()
  @AdminMutationApi()
  @ApiOperation({ summary: '프로필 전체 교체 (없으면 만든다)' })
  @ApiOkResponse({ type: AdminProfileDto })
  replace(@Body() body: UpdateProfileDto): Promise<AdminProfileDto> {
    return this.profile.replace(body);
  }
}
