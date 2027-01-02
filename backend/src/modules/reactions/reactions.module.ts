import { Module } from '@nestjs/common';
import { SessionModule } from '../auth/session.module';
import { PostViewsController } from './post-views.controller';
import { PostViewsService } from './post-views.service';
import { ViewLogCleanup } from './view-log-cleanup.job';
import { ViewLogCleanupScheduler } from './view-log-cleanup.scheduler';

// 조회수·좋아요 (백엔드 §5.2·§5.3). FEATURE_REACTIONS가 꺼져 있으면 모든 라우트가 404다.
@Module({
  imports: [SessionModule],
  controllers: [PostViewsController],
  providers: [PostViewsService, ViewLogCleanup, ViewLogCleanupScheduler],
})
export class ReactionsModule {}
