import { Controller, Get, Header } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth/auth-method.decorators';
import { CACHE_CONTROL_PUBLIC } from '../../common/http/cache-control';
import { SiteMenuDto } from './dto/site-menu.dto';
import { SiteMenusService } from './site-menus.service';

@ApiTags('site-menus')
@Controller('site-menus')
@Public()
export class SiteMenusController {
  constructor(private readonly menus: SiteMenusService) {}

  @Get()
  @Header('Cache-Control', CACHE_CONTROL_PUBLIC)
  @ApiOperation({ summary: '공개 메인메뉴 표시 여부 (BLOG·PROJECTS·ABOUT·CONTACT 순, Home 제외)' })
  @ApiOkResponse({ type: [SiteMenuDto] })
  list(): Promise<SiteMenuDto[]> {
    return this.menus.list();
  }
}
