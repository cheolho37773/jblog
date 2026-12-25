import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { AdminExperiencesController } from './admin-experiences.controller';
import { AdminExperiencesService } from './admin-experiences.service';
import { AdminProfileController } from './admin-profile.controller';
import { AdminProfileService } from './admin-profile.service';
import { AdminProjectsController } from './admin-projects.controller';
import { AdminTechStacksController } from './admin-tech-stacks.controller';
import { AdminTechStacksService } from './admin-tech-stacks.service';
import { InternalProjectsController } from './internal-projects.controller';
import { PortfolioController } from './portfolio.controller';
import { PortfolioPublicService } from './portfolio-public.service';

// 포트폴리오 API. 프로필·기술스택·경력은 M4-02에서 구현했고 프로젝트 핸들러는 M4-03까지 501이다.
@Module({
  imports: [MediaModule],
  controllers: [
    PortfolioController,
    InternalProjectsController,
    AdminProjectsController,
    AdminExperiencesController,
    AdminTechStacksController,
    AdminProfileController,
  ],
  providers: [
    PortfolioPublicService,
    AdminTechStacksService,
    AdminExperiencesService,
    AdminProfileService,
  ],
})
export class PortfolioModule {}
