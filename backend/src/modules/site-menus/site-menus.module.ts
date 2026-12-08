import { Module } from '@nestjs/common';
import { AdminSiteMenusController } from './admin-site-menus.controller';
import { SiteMenusController } from './site-menus.controller';
import { SiteMenusService } from './site-menus.service';

@Module({
  controllers: [SiteMenusController, AdminSiteMenusController],
  providers: [SiteMenusService],
})
export class SiteMenusModule {}
