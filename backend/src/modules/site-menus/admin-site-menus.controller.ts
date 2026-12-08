import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { AdminApi, AdminMutationApi } from '../../common/http/admin-api.decorators';
import type { SiteMenuKey } from '../../generated/prisma/client';
import { SITE_MENU_ORDER, SiteMenuDto, UpdateSiteMenuDto } from './dto/site-menu.dto';
import { SiteMenuKeyPipe } from './site-menu-key.pipe';
import { SiteMenusService } from './site-menus.service';

// 관리자 메뉴 API (백엔드 §4.4·§5.1-c)
@ApiTags('admin-site-menus')
@AdminApi()
@Controller('admin/site-menus')
export class AdminSiteMenusController {
  constructor(private readonly menus: SiteMenusService) {}

  @Get()
  @ApiOperation({ summary: '메인메뉴 표시 여부 (공개 조회와 같은 형식·순서)' })
  @ApiOkResponse({ type: [SiteMenuDto] })
  list(): Promise<SiteMenuDto[]> {
    return this.menus.list();
  }

  @Patch(':key')
  @AdminMutationApi()
  @ApiOperation({ summary: '메뉴 표시 여부 변경 (행이 없으면 만든다, 같은 값이면 이벤트 없음)' })
  @ApiParam({ name: 'key', enum: SITE_MENU_ORDER })
  @ApiOkResponse({ type: SiteMenuDto })
  @ApiNotFoundResponse({ description: ERROR_CODES.SITE_MENU_NOT_FOUND, type: ErrorResponseDto })
  update(
    @Param('key', SiteMenuKeyPipe) key: SiteMenuKey,
    @Body() body: UpdateSiteMenuDto,
  ): Promise<SiteMenuDto> {
    return this.menus.setActive(key, body.isActive);
  }
}
