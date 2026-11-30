import { Module } from '@nestjs/common';
import { AdminCategoriesController } from './admin-categories.controller';
import { AdminPostsController } from './admin-posts.controller';
import { AdminPostsService } from './admin-posts.service';

@Module({
  controllers: [AdminPostsController, AdminCategoriesController],
  providers: [AdminPostsService],
})
export class AdminPostsModule {}
