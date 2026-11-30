import { Module } from '@nestjs/common';
import { AdminCategoriesController } from './admin-categories.controller';
import { AdminPostsController } from './admin-posts.controller';
import { AdminPostsService } from './admin-posts.service';
import { PostDraftsService } from './post-drafts.service';

@Module({
  controllers: [AdminPostsController, AdminCategoriesController],
  providers: [AdminPostsService, PostDraftsService],
})
export class AdminPostsModule {}
