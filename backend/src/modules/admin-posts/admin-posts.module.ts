import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { AdminCategoriesController } from './admin-categories.controller';
import { AdminCategoriesService } from './admin-categories.service';
import { AdminPostsController } from './admin-posts.controller';
import { AdminPostsService } from './admin-posts.service';
import { PostInstantActionsService } from './post-instant-actions.service';
import { PostDraftsService } from './post-drafts.service';

@Module({
  imports: [MediaModule],
  controllers: [AdminPostsController, AdminCategoriesController],
  providers: [
    AdminCategoriesService,
    AdminPostsService,
    PostDraftsService,
    PostInstantActionsService,
  ],
})
export class AdminPostsModule {}
