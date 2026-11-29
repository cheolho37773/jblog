import { Module } from '@nestjs/common';
import { AdminCategoriesController } from './admin-categories.controller';
import { AdminPostsController } from './admin-posts.controller';

@Module({ controllers: [AdminPostsController, AdminCategoriesController] })
export class AdminPostsModule {}
