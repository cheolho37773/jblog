import { Controller, Get, Header } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth/auth-method.decorators';
import { CACHE_CONTROL_PUBLIC } from '../../common/http/cache-control';
import { SiteSettingsDto } from './dto/site-settings.dto';
import { SiteSettingsService } from './site-settings.service';

@ApiTags('site-settings')
@Controller('site-settings')
@Public()
export class SiteSettingsController {
  constructor(private readonly settings: SiteSettingsService) {}

  @Get()
  @Header('Cache-Control', CACHE_CONTROL_PUBLIC)
  @ApiOperation({
    summary:
      '공개 화면 테마(LIGHT·DARK·SYSTEM)와 Home 섹션 표시 설정. 설정이 없으면 SYSTEM·모두 꺼짐',
  })
  @ApiOkResponse({ type: SiteSettingsDto })
  get(): Promise<SiteSettingsDto> {
    return this.settings.get();
  }
}
