import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminApi, AdminMutationApi } from '../../common/http/admin-api.decorators';
import { SiteSettingsDto, UpdateSiteSettingsDto } from './dto/site-settings.dto';
import { SiteSettingsService } from './site-settings.service';

// 관리자 사이트 설정 API (백엔드 §4.4·§5.1-d)
@ApiTags('admin-site-settings')
@AdminApi()
@Controller('admin/site-settings')
export class AdminSiteSettingsController {
  constructor(private readonly settings: SiteSettingsService) {}

  @Get()
  @ApiOperation({ summary: '공개 화면 테마와 Home 섹션 표시 설정 (공개 조회와 같은 형식)' })
  @ApiOkResponse({ type: SiteSettingsDto })
  get(): Promise<SiteSettingsDto> {
    return this.settings.get();
  }

  @Patch()
  @AdminMutationApi()
  @ApiOperation({
    summary:
      '사이트 설정 변경: 보낸 필드만 바꾼다, 빈 요청은 400 (행이 없으면 만든다, 모두 같은 값이면 이벤트 없음)',
  })
  @ApiOkResponse({ type: SiteSettingsDto })
  update(@Body() body: UpdateSiteSettingsDto): Promise<SiteSettingsDto> {
    return this.settings.update(body);
  }
}
